// 엑셀(.xlsx) 설문 양식 만들기 · 읽기 (외부 라이브러리 없이 동작)
// .xlsx 는 XML 파일 여러 개를 묶은 ZIP 이다. 만들 때는 압축 없이 묶고,
// 읽을 때는 브라우저 내장 DecompressionStream 으로 압축을 푼다.

var SURVEY_TYPES = { '객관식': 'radio', '체크박스': 'check', '장문형': 'text', '단답형': 'short' };
var MAX_OPTIONS = 10;

// ---------- ZIP ----------
var CRC_TABLE = (function () {
  var t = [];
  for (var n = 0; n < 256; n++) {
    var c = n;
    for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  var c = 0xFFFFFFFF;
  for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function makeZip(files) { // files: [{name, text}]
  var enc = new TextEncoder(), parts = [], central = [], offset = 0;
  files.forEach(function (f) {
    var name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
    var h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint16(8, 0, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    var c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + data.length;
  });
  var cdSize = central.reduce(function (s, p) { return s + p.length; }, 0);
  var e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
  var all = parts.concat(central, [new Uint8Array(e.buffer)]);
  var out = new Uint8Array(all.reduce(function (s, p) { return s + p.length; }, 0)), pos = 0;
  all.forEach(function (p) { out.set(p, pos); pos += p.length; });
  return out;
}

async function inflateRaw(bytes) {
  var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readZip(buffer) { // 파일 이름 -> 글자 내용
  var b = new Uint8Array(buffer), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  var eocd = -1;
  for (var i = b.length - 22; i >= 0; i--) { if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
  if (eocd < 0) throw new Error('엑셀(.xlsx) 파일이 아닙니다');
  var count = v.getUint16(eocd + 10, true), p = v.getUint32(eocd + 16, true);
  var dec = new TextDecoder('utf-8'), out = {};
  for (var n = 0; n < count; n++) {
    var method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true);
    var nlen = v.getUint16(p + 28, true), elen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
    var local = v.getUint32(p + 42, true), name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    var start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    var data = b.subarray(start, start + csize);
    if (method === 8) data = await inflateRaw(data);
    else if (method !== 0) throw new Error('지원하지 않는 압축 형식입니다');
    out[name] = dec.decode(data);
    p += 46 + nlen + elen + clen;
  }
  return out;
}

// ---------- XML 도우미 ----------
function xmlEsc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function xmlUnesc(s) {
  return s.replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCodePoint(parseInt(h, 16)); })
    .replace(/&#(\d+);/g, function (_, d) { return String.fromCodePoint(+d); })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
function colName(i) { var s = ''; i++; while (i) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; }
function colIndex(ref) { var m = ref.match(/^[A-Z]+/), n = 0; for (var i = 0; i < m[0].length; i++) n = n * 26 + m[0].charCodeAt(i) - 64; return n - 1; }
function allText(xml) {
  var t = '', re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, m;
  while ((m = re.exec(xml))) t += m[1];
  return xmlUnesc(t);
}

// ---------- 양식 만들기 ----------
var TEMPLATE_EXAMPLE = {
  title: '제주 여행 불편 사항 설문지',
  description: '제주 여행 앱을 만들기 위해 여행자가 겪는 불편을 알아보는 설문입니다. 응답은 약 3분 걸리며, 앱 개선 목적으로만 사용합니다.',
  questions: [
    ['연령대를 선택해 주세요.', '객관식', 'O', ['10대 이하', '20대', '30대', '40대', '50대', '60대 이상']],
    ['누구와 함께 제주를 여행하셨나요?', '객관식', 'O', ['혼자', '친구', '연인·부부', '아이를 동반한 가족', '부모님 등 어르신을 동반한 가족']],
    ['제주에서 가장 많이 이용한 교통수단은 무엇인가요?', '객관식', 'O', ['렌터카', '택시', '버스', '자전거·전동 킥보드', '투어 버스·단체 차량']],
    ['이동할 때 가장 불편했던 점은 무엇인가요? (1개 선택)', '객관식', 'O', ['버스 배차 간격이 길거나 시간표를 알기 어려움', '택시를 잡기 어렵거나 요금이 불확실함', '주차 공간 부족', '길 찾기·내비게이션 정보가 부정확함', '관광지 간 이동 시간 예측이 어려움', '불편한 점 없음']],
    ['여행 계획을 세울 때 가장 어려웠던 점은 무엇인가요? (1개 선택)', '객관식', 'O', ['정보가 너무 많아 믿을 만한 곳을 고르기 어려움', '지역별 거리·동선을 파악하기 어려움', '날씨에 따른 일정 변경이 어려움', '예약(숙소·식당·체험)이 번거로움', '성수기 혼잡·대기 시간을 예측하기 어려움']],
    ['식당·카페를 고를 때 가장 불편했던 점은 무엇인가요? (1개 선택)', '객관식', 'O', ['후기가 광고인지 진짜인지 구분하기 어려움', '영업시간·휴무일 정보가 다름', '대기 시간을 알 수 없음', '현지인이 가는 맛집을 찾기 어려움', '가격 정보가 불투명함', '불편한 점 없음']],
    ['여행 중 사용한 정보 수단은 무엇인가요? (복수 선택 가능)', '체크박스', 'O', ['포털 지도·검색', 'SNS(인스타그램, 유튜브 등)', '여행 전용 앱', '블로그·후기 글', '현지 안내소·지인 추천']],
    ['여행 중 겪은 상황 가운데 해당하는 것을 모두 골라 주세요. (복수 선택 가능)', '체크박스', 'O', ['갑작스러운 날씨 변화(비, 강풍, 안개)로 일정이 틀어짐', '도로·관광지가 혼잡해 시간이 지연됨', '외국어·사투리 때문에 소통이 어려움', '휴대폰 신호나 데이터가 약한 지역이 있었음', '화장실·쉼터 등 편의시설을 찾기 어려움', '해당 없음']],
    ['제주 여행 앱에 가장 필요한 기능은 무엇이라고 생각하시나요? (1개 선택)', '객관식', 'O', ['실시간 날씨·혼잡도에 맞춘 일정 추천', '대중교통·주차 정보 통합 안내', '식당·카페 실시간 대기·영업 정보', '내 위치 주변 편의시설 찾기', '통합 예약 기능', '오프라인에서도 쓸 수 있는 지도']],
    ['제주 여행 중 가장 불편했던 경험과, 앱이 있었다면 어떻게 도움이 되었을지 자유롭게 적어 주세요.', '장문형', 'X', []]
  ]
};

function sheetXml(rows, opts) { // rows: [[{v, s}...]]
  opts = opts || {};
  var x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
  if (opts.freezeRow) {
    x += '<sheetViews><sheetView workbookViewId="0"><pane ySplit="' + opts.freezeRow + '" topLeftCell="A' + (opts.freezeRow + 1) +
      '" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
  }
  if (opts.widths) {
    x += '<cols>' + opts.widths.map(function (w, i) {
      return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
    }).join('') + '</cols>';
  }
  x += '<sheetData>';
  rows.forEach(function (row, r) {
    x += '<row r="' + (r + 1) + '">';
    row.forEach(function (cell, c) {
      if (cell == null || cell.v === '' || cell.v == null) return;
      var ref = colName(c) + (r + 1), s = cell.s ? ' s="' + cell.s + '"' : '';
      if (typeof cell.v === 'number') x += '<c r="' + ref + '"' + s + '><v>' + cell.v + '</v></c>';
      else x += '<c r="' + ref + '"' + s + ' t="inlineStr"><is><t xml:space="preserve">' + xmlEsc(cell.v) + '</t></is></c>';
    });
    x += '</row>';
  });
  x += '</sheetData>';
  if (opts.validations) {
    x += '<dataValidations count="' + opts.validations.length + '">' + opts.validations.map(function (d) {
      return '<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="' + d.ref + '"><formula1>"' +
        xmlEsc(d.list.join(',')) + '"</formula1></dataValidation>';
    }).join('') + '</dataValidations>';
  }
  return x + '</worksheet>';
}

function buildTemplateXlsx() {
  var H = 1, L = 2; // 스타일 번호: 1 머리글(굵게+색), 2 굵게
  var head = [{ v: '번호', s: H }, { v: '질문', s: H }, { v: '유형', s: H }, { v: '필수', s: H }];
  for (var i = 1; i <= MAX_OPTIONS; i++) head.push({ v: '보기' + i, s: H });
  var rows = [
    [{ v: '설문 제목', s: L }, { v: TEMPLATE_EXAMPLE.title }],
    [{ v: '설문 설명', s: L }, { v: TEMPLATE_EXAMPLE.description }],
    [],
    head
  ];
  TEMPLATE_EXAMPLE.questions.forEach(function (q, n) {
    rows.push([{ v: n + 1 }, { v: q[0] }, { v: q[1] }, { v: q[2] }].concat(q[3].map(function (o) { return { v: o }; })));
  });
  var widths = [10, 60, 11, 7]; for (var w = 0; w < MAX_OPTIONS; w++) widths.push(28);
  var main = sheetXml(rows, {
    freezeRow: 4, widths: widths,
    validations: [{ ref: 'C5:C204', list: Object.keys(SURVEY_TYPES) }, { ref: 'D5:D204', list: ['O', 'X'] }]
  });
  var guide = sheetXml([
    [{ v: '작성 방법', s: H }],
    [{ v: '1. "설문지" 시트의 예시를 지우고 내 설문으로 바꿔 쓰세요.' }],
    [{ v: '2. 설문 제목(B1)과 설문 설명(B2)을 적습니다.' }],
    [{ v: '3. 5행부터 한 줄에 질문 하나씩 적습니다. 빈 줄은 건너뜁니다.' }],
    [{ v: '4. 유형: 객관식(하나 선택), 체크박스(여러 개 선택), 장문형(긴 글), 단답형(짧은 글) 중에서 고릅니다.' }],
    [{ v: '5. 필수: O(꼭 답해야 함) 또는 X(선택)를 적습니다.' }],
    [{ v: '6. 객관식·체크박스는 보기1부터 차례로 적습니다. (최대 ' + MAX_OPTIONS + '개) 장문형·단답형은 보기를 비워 둡니다.' }],
    [{ v: '7. 저장한 뒤 확장프로그램에서 이 파일을 올리고 "폼에 입력하기"를 누르세요.' }]
  ], { widths: [110] });

  var files = [
    { name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
    { name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="설문지" sheetId="1" r:id="rId1"/><sheet name="작성 방법" sheetId="2" r:id="rId2"/></sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: 'xl/styles.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFDE3C8"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' },
    { name: 'xl/worksheets/sheet1.xml', text: main },
    { name: 'xl/worksheets/sheet2.xml', text: guide }
  ];
  return makeZip(files);
}

// ---------- 양식 읽기 ----------
async function parseSurveyXlsx(buffer) {
  var z = await readZip(buffer);
  var shared = [];
  if (z['xl/sharedStrings.xml']) {
    var re = /<si>([\s\S]*?)<\/si>/g, m;
    while ((m = re.exec(z['xl/sharedStrings.xml']))) shared.push(allText(m[1]));
  }
  // 첫 번째 시트 찾기
  var wb = z['xl/workbook.xml'] || '';
  var rid = (wb.match(/<sheet\b[^>]*\br:id="([^"]+)"/) || [])[1];
  var rels = z['xl/_rels/workbook.xml.rels'] || '', path = 'xl/worksheets/sheet1.xml';
  if (rid) {
    var rel = rels.match(new RegExp('<Relationship\\b[^>]*Id="' + rid + '"[^>]*>')) || [];
    var target = rel[0] && (rel[0].match(/Target="([^"]+)"/) || [])[1];
    if (target) path = target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target;
  }
  var sheet = z[path];
  if (!sheet) throw new Error('엑셀 시트를 찾지 못했습니다');

  var grid = []; // grid[행][열] = 글자
  var rowRe = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g, rm;
  while ((rm = rowRe.exec(sheet))) {
    var rnum = +((rm[0].match(/\br="(\d+)"/) || [])[1] || grid.length + 1) - 1, row = [];
    var cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, cm;
    while ((cm = cellRe.exec(rm[1] || ''))) {
      var ref = (cm[1].match(/\br="([A-Z]+\d+)"/) || [])[1];
      var t = (cm[1].match(/\bt="([^"]+)"/) || [])[1], inner = cm[2] || '', val = '';
      var v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      if (t === 's') val = shared[+v] || '';
      else if (t === 'inlineStr') val = allText(inner);
      else if (v != null) val = xmlUnesc(v);
      if (ref) row[colIndex(ref)] = String(val).trim();
    }
    grid[rnum] = row;
  }

  var data = { title: '', description: '', questions: [] };
  var hr = -1, col = {}, optCols = [];
  for (var r = 0; r < grid.length; r++) {
    var row2 = grid[r] || [];
    if (hr < 0) {
      if (row2[0] === '설문 제목') data.title = row2[1] || '';
      else if (row2[0] === '설문 설명') data.description = row2[1] || '';
      else if (row2.indexOf('질문') >= 0) {
        hr = r;
        row2.forEach(function (h, c) {
          if (!h) return;
          if (/^보기/.test(h)) optCols.push(c); else col[h] = c;
        });
      }
      continue;
    }
    var title = row2[col['질문']];
    if (!title) continue;
    var typeText = (row2[col['유형']] || '').replace(/\s/g, '');
    var options = optCols.map(function (c) { return row2[c]; }).filter(function (o) { return o; });
    var type = SURVEY_TYPES[typeText] || (typeText ? null : (options.length ? 'radio' : 'text'));
    if (!type) throw new Error((r + 1) + '행: 유형 "' + typeText + '"을 알 수 없습니다 (객관식·체크박스·장문형·단답형)');
    if ((type === 'radio' || type === 'check') && !options.length) throw new Error((r + 1) + '행: ' + typeText + ' 질문에 보기가 없습니다');
    if (type === 'text' || type === 'short') options = [];
    var req = (row2[col['필수']] || '').toUpperCase();
    data.questions.push({ title: title, options: options, type: type, required: /^(O|○|Y|YES|예|필수|TRUE|1)$/.test(req) });
  }
  if (hr < 0) throw new Error('"질문" 머리글이 있는 줄을 찾지 못했습니다. 내려받은 양식을 사용해 주세요.');
  return data;
}

if (typeof module !== 'undefined') {
  module.exports = { buildTemplateXlsx: buildTemplateXlsx, parseSurveyXlsx: parseSurveyXlsx, makeZip: makeZip, readZip: readZip };
}
