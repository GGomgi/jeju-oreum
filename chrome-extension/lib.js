// 설문지.md 를 읽어 구글폼 편집 화면에 질문을 채워 넣는 함수 모음

/**
 * docs/설문지.md 형식의 마크다운을 해석한다.
 *  # 제목            -> 폼 제목
 *  제목 아래 첫 문단   -> 폼 설명
 *  **Q1. 질문**       -> 질문 제목
 *  - ① 보기           -> 객관식/체크박스 보기 (보기가 없으면 장문형 주관식)
 *  제목에 "복수 선택"이 있으면 체크박스, 없으면 객관식(하나 선택)
 */
function parseSurveyMd(md) {
  var lines = md.replace(/\r/g, '').split('\n');
  var data = { title: '', description: '', questions: [] };
  var cur = null;
  lines.forEach(function (raw) {
    var line = raw.trim();
    if (!line) return;
    var m;
    if ((m = line.match(/^#\s+(.+)$/)) && !data.title) { data.title = m[1].trim(); return; }
    if (/^#{2,}\s/.test(line)) { cur = null; return; }
    if ((m = line.match(/^\*\*Q\d+\.\s*(.+?)\*\*$/))) {
      cur = { title: m[1].trim(), options: [] };
      data.questions.push(cur);
      return;
    }
    if (cur && (m = line.match(/^-\s+(.+)$/))) {
      cur.options.push(m[1].replace(/^[①-⑳]\s*/, '').replace(/^\(?\d+[.)]\s+/, '').trim());
      return;
    }
    if (!cur && data.title && !data.description && !/^[(-]/.test(line)) { data.description = line; }
  });
  data.questions.forEach(function (q) {
    if (!q.options.length) { q.type = 'text'; q.required = false; }
    else { q.type = /복수\s*선택/.test(q.title) ? 'check' : 'radio'; q.required = true; }
  });
  return data;
}

/**
 * 구글폼 편집 화면(docs.google.com/forms/d/.../edit)에서 실행된다.
 * 현재 폼의 제목·설명을 바꾸고, 질문을 순서대로 추가한다.
 * (chrome.scripting.executeScript 로 주입되므로 이 함수는 바깥 변수를 쓰지 않는다)
 */
async function fillForm(data) {
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var vis = function (e) { return !!(e && (e.offsetParent || e.getClientRects().length)); };
  var qs = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)).filter(vis); };
  var press = function (el) {
    ['mousedown', 'mouseup', 'click'].forEach(function (t) {
      el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
    });
  };
  var editables = function () { return qs('[role=textbox][contenteditable=true]'); };
  // 마우스 이벤트로 먼저 "클릭"해 줘야 구글폼이 입력을 저장한다 (포커스만 주면 글자가 사라짐)
  async function typeEditable(el, text) {
    press(el); el.focus(); await sleep(300);
    document.execCommand('selectAll'); document.execCommand('insertText', false, text);
    el.dispatchEvent(new Event('input', { bubbles: true })); await sleep(300);
  }
  // 이미 있는 보기 칸: 클릭 → 입력 → 포커스 해제해야 저장된다
  async function typeExisting(inp, text) {
    press(inp); inp.focus(); inp.select(); document.execCommand('insertText', false, text); await sleep(300);
    inp.blur(); inp.dispatchEvent(new Event('change', { bubbles: true })); await sleep(300);
  }
  // "옵션 추가" 칸은 클릭하지 않는다 (클릭하면 빈 보기가 하나 더 생김)
  async function typeInput(inp, text) {
    inp.focus(); inp.select(); document.execCommand('insertText', false, text); await sleep(300);
  }
  var typeName = { radio: '객관식 질문', check: '체크박스', text: '장문형', short: '단답형' };
  var done = 0, problems = [];

  // 폼 제목 · 설명
  var head = editables();
  if (data.title && head[0]) await typeEditable(head[0], data.title);
  // 제목을 쓰면 화면이 다시 그려져 설명 칸이 바뀌므로 다시 찾는다
  head = editables();
  if (data.description && head[1]) await typeEditable(head[1], data.description);
  // 다른 칸을 눌러 설명 칸의 포커스를 풀어야 저장된다
  if (head[0]) { press(head[0]); await sleep(400); }

  // 빈 기본 질문이 있으면 첫 질문에 재사용한다
  var last = editables();
  var lastText = last.length > 2 ? last[last.length - 1].textContent.trim() : null;
  var reuse = lastText !== null && (lastText === '' || lastText === '제목 없는 질문' || lastText === '질문');

  for (var i = 0; i < data.questions.length; i++) {
    var q = data.questions[i];
    try {
      if (!(i === 0 && reuse)) {
        var add = qs('[aria-label="질문 추가"]')[0];
        if (!add) throw new Error('"질문 추가" 버튼을 찾지 못했습니다');
        press(add); await sleep(700);
      }
      var all = editables();
      await typeEditable(all[all.length - 1], q.title);

      // 질문 유형: 제목에 "(1개 선택)" 등이 있으면 구글이 잠시 뒤 마음대로 바꾸므로
      // 제목을 쓴 뒤와 보기를 다 쓴 뒤, 두 번 맞춘다
      var box = qs('[role=listbox][aria-label="질문 유형"]')[0];
      if (!box) throw new Error('질문 유형 선택칸을 찾지 못했습니다');
      var ensureType = async function () {
        var s = box.querySelector('[role=option][aria-selected=true]');
        if (s && s.innerText.trim() === typeName[q.type]) return;
        press(s || box); await sleep(400);
        var target = Array.prototype.slice.call(box.querySelectorAll('[role=option]')).filter(vis)
          .filter(function (o) { return o.innerText.trim() === typeName[q.type]; })[0];
        if (!target) throw new Error('질문 유형 "' + typeName[q.type] + '"을 찾지 못했습니다');
        press(target); await sleep(400);
      };
      await sleep(700);
      await ensureType();

      // 보기는 지금 열린 질문 카드 안에서만 찾는다 (다른 질문의 보기 칸도 화면에 있다)
      var card = box;
      while (card && !card.querySelector('input[aria-label="옵션 값"]')) card = card.parentElement;
      if (q.type === 'radio' || q.type === 'check') {
        if (!card) throw new Error('보기 입력칸을 찾지 못했습니다');
        await typeExisting(card.querySelector('input[aria-label="옵션 값"]'), q.options[0]);
        for (var k = 1; k < q.options.length; k++) {
          var addBox = card.querySelector('input[aria-label="옵션 추가"]');
          if (!addBox) throw new Error('"옵션 추가" 칸을 찾지 못했습니다');
          await typeInput(addBox, q.options[k]);
        }
        var got = card.querySelectorAll('input[aria-label="옵션 값"]').length;
        if (got !== q.options.length) throw new Error('보기 개수가 다릅니다 (' + got + '/' + q.options.length + ')');
      }
      await ensureType();

      var req = qs('[role=checkbox][aria-label="필수"]')[0];
      if (req && (req.getAttribute('aria-checked') === 'true') !== q.required) { press(req); await sleep(300); }
      done++;
    } catch (e) {
      problems.push('Q' + (i + 1) + ': ' + e.message);
    }
  }
  return { done: done, total: data.questions.length, problems: problems };
}

if (typeof module !== 'undefined') { module.exports = { parseSurveyMd: parseSurveyMd }; }
