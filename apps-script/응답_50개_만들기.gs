/**
 * 제주 여행 불편 설문 - 시험용 응답 50개 자동 제출
 * 구글폼 편집 화면 ⋮ 메뉴 > Apps Script 에서 붙여 넣고 submitTestResponses 를 실행한다.
 * 보기 글자는 폼에서 직접 읽고, 여행자 유형마다 고를 "보기 번호"만 정해 둔다.
 * 같은 결과가 나오도록 난수 씨앗을 고정했다 (SEED 를 바꾸면 다른 응답이 나온다).
 */
var SEED = 20261215;

// 보기 번호(0부터): Q1 연령 0:10대이하 1:20대 2:30대 3:40대 4:50대 5:60대이상
// Q2 동행 0:혼자 1:친구 2:연인·부부 3:아이 가족 4:부모님 동반
// Q3 교통 0:렌터카 1:택시 2:버스 3:자전거·킥보드 4:투어버스
// Q4 이동 불편 0:버스배차 1:택시 2:주차 3:길찾기 4:이동시간 5:없음
// Q5 계획 0:정보과다 1:동선 2:날씨 3:예약 4:혼잡
// Q6 식당 0:광고후기 1:영업시간 2:대기 3:현지맛집 4:가격 5:없음
// Q7 정보 수단(복수) 0:포털지도 1:SNS 2:여행앱 3:블로그 4:안내소·지인
// Q8 겪은 상황(복수) 0:날씨 1:혼잡 2:언어 3:신호 4:편의시설 5:해당없음
// Q9 필요 기능 0:날씨·혼잡 일정 1:교통·주차 2:식당 대기 3:편의시설 4:통합예약 5:오프라인지도
// 각 칸의 배열 = 뽑힐 후보 (같은 번호를 여러 번 넣으면 더 자주 뽑힌다)
var PERSONAS = [
  {
    name: '20대 커플', count: 10,
    age: [1, 1, 1, 1, 2], who: [2], move: [0, 0, 1, 1, 1, 2],
    q4: [2, 2, 3, 4, 0], q5: [0, 0, 3, 4, 1], q6: [0, 0, 2, 2, 3], q7: [1, 1, 0, 3, 2], q7n: [2, 3],
    q8: [1, 0, 4, 3], q8n: [1, 2], q9: [2, 2, 0, 4, 0],
    memo: [
      '인스타에서 본 카페에 갔는데 웨이팅이 1시간이었어요. 대기 시간을 미리 알았다면 동선을 바꿨을 거예요.',
      '렌터카 반납 시간에 쫓겨서 마지막 날을 제대로 못 즐겼어요. 공항까지 남은 시간을 알려 주는 기능이 있으면 좋겠어요.',
      '후기가 다 광고 같아서 맛집 고르기가 제일 힘들었어요. 진짜 방문 인증 후기만 모아 보면 좋겠어요.',
      '', '', '일몰 명소마다 사람이 너무 많았어요. 실시간 혼잡도를 보고 덜 붐비는 곳으로 가고 싶어요.'
    ]
  },
  {
    name: '아이 동반 가족', count: 10,
    age: [2, 2, 3, 3, 3], who: [3], move: [0],
    q4: [2, 2, 2, 4, 3], q5: [1, 1, 2, 3, 4], q6: [2, 2, 1, 4, 3], q7: [0, 0, 3, 3, 2, 1], q7n: [2, 3],
    q8: [4, 4, 1, 0, 0], q8n: [1, 2], q9: [3, 3, 1, 0, 2],
    memo: [
      '아이가 화장실이 급할 때 근처 화장실을 찾느라 고생했어요. 지도에 깨끗한 화장실과 수유실 위치가 있으면 좋겠어요.',
      '비가 와서 실내 체험관을 찾았는데 어디가 아이와 가기 좋은지 알기 어려웠어요.',
      '관광지 주차장이 꽉 차서 한참 돌았어요. 주차 가능 대수를 미리 보면 좋겠어요.',
      '유모차로 다니기 좋은 길인지 미리 알 수 있으면 좋겠어요.', '', '식당에 아기 의자가 있는지 알 수 없어서 불편했어요.'
    ]
  },
  {
    name: '혼자 여행', count: 9,
    age: [1, 1, 2, 2, 3, 4], who: [0], move: [2, 2, 2, 3, 1, 4],
    q4: [0, 0, 0, 1, 4], q5: [1, 1, 0, 2], q6: [3, 3, 1, 0, 4], q7: [0, 0, 2, 3, 1], q7n: [1, 2, 3],
    q8: [3, 0, 1, 4, 5], q8n: [1, 2], q9: [1, 1, 5, 5, 0],
    memo: [
      '버스가 한 시간에 한 대라 정류장에서 오래 기다렸어요. 실시간 도착 정보가 정확했으면 좋겠어요.',
      '오름 근처에서 데이터가 잘 안 터져서 길을 잃을 뻔했어요. 오프라인 지도가 꼭 필요해요.',
      '혼자 먹기 좋은 식당을 찾기 어려웠어요. 1인 메뉴가 있는 곳을 표시해 주면 좋겠어요.',
      '버스 노선이 복잡해서 환승을 잘못 했어요.', '', ''
    ]
  },
  {
    name: '외국인 여행자', count: 8,
    age: [1, 1, 2, 2, 3], who: [0, 1, 1, 2, 2], move: [2, 1, 1, 4, 4, 0],
    q4: [3, 3, 1, 0, 4], q5: [0, 1, 3, 3], q6: [1, 3, 4, 0], q7: [1, 1, 2, 2, 4, 0], q7n: [1, 2],
    q8: [2, 2, 2, 3, 0], q8n: [1, 2], q9: [1, 4, 5, 3, 0],
    memo: [
      'Bus signs and menus were mostly in Korean only, so it was hard to know where to get off.',
      'International cards did not work in some taxi and booking apps. One app for booking in English would help a lot.',
      '지도 앱이 한국어로만 나와서 길 찾기가 어려웠어요. 영어 안내가 있으면 좋겠어요.',
      'I could not tell if a restaurant was open on holidays. Opening hours in English would be great.',
      '택시 기사님과 말이 통하지 않아 목적지를 보여 주느라 힘들었어요.'
    ]
  },
  {
    name: '친구 여행', count: 7,
    age: [1, 1, 1, 2, 0], who: [1], move: [0, 0, 0, 1, 3],
    q4: [2, 1, 4, 3], q5: [0, 0, 4, 3, 1], q6: [0, 2, 2, 4], q7: [1, 1, 3, 0], q7n: [2, 3],
    q8: [1, 0, 3, 4], q8n: [1, 2, 3], q9: [0, 0, 2, 4, 1],
    memo: [
      '친구들과 일정을 맞추느라 단톡방에서 링크만 계속 주고받았어요. 같이 편집하는 일정표가 있으면 좋겠어요.',
      '갑자기 바람이 세져서 배가 결항됐는데, 대체 일정을 바로 찾기 어려웠어요.',
      '', '렌터카 비용을 나누는 것도 번거로웠어요.'
    ]
  },
  {
    name: '부모님 동반 가족', count: 6,
    age: [3, 3, 4, 4, 5], who: [4], move: [0, 0, 0, 4],
    q4: [4, 4, 2, 3], q5: [1, 1, 2, 3], q6: [1, 1, 2, 4], q7: [0, 0, 3, 4], q7n: [1, 2],
    q8: [4, 4, 0, 1], q8n: [1, 2], q9: [3, 3, 0, 4],
    memo: [
      '부모님이 오래 걷기 힘드셔서 경사가 완만한 코스를 찾고 싶었는데 정보가 없었어요.',
      '쉬어 갈 벤치나 쉼터가 어디 있는지 몰라서 불편했어요.',
      '', '어르신 할인이나 휠체어 대여가 되는 관광지를 한눈에 보고 싶어요.'
    ]
  }
];

function submitTestResponses() {
  var form = FormApp.getActiveForm();
  var items = form.getItems().filter(function (it) {
    var t = it.getType();
    return t === FormApp.ItemType.MULTIPLE_CHOICE || t === FormApp.ItemType.CHECKBOX || t === FormApp.ItemType.PARAGRAPH_TEXT;
  });
  if (items.length !== 10) throw new Error('질문이 10개여야 합니다. 지금: ' + items.length + '개');
  var expect = ['MULTIPLE_CHOICE', 'MULTIPLE_CHOICE', 'MULTIPLE_CHOICE', 'MULTIPLE_CHOICE', 'MULTIPLE_CHOICE',
    'MULTIPLE_CHOICE', 'CHECKBOX', 'CHECKBOX', 'MULTIPLE_CHOICE', 'PARAGRAPH_TEXT'];
  items.forEach(function (it, i) {
    if (String(it.getType()) !== expect[i]) throw new Error('Q' + (i + 1) + ' 유형이 다릅니다: ' + it.getType());
  });
  var mc = items.map(function (it) {
    var t = it.getType();
    if (t === FormApp.ItemType.MULTIPLE_CHOICE) return it.asMultipleChoiceItem();
    if (t === FormApp.ItemType.CHECKBOX) return it.asCheckboxItem();
    return it.asParagraphTextItem();
  });
  var choices = mc.map(function (it, i) {
    return i === 9 ? [] : it.getChoices().map(function (c) { return c.getValue(); });
  });

  var seed = SEED;
  function rand() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }
  function pick(arr) { return arr[Math.floor(rand() * arr.length)]; }
  function pickMany(pool, n) {
    var out = [];
    var tries = 0;
    while (out.length < n && tries++ < 50) { var v = pick(pool); if (out.indexOf(v) < 0) out.push(v); }
    return out.sort(function (a, b) { return a - b; });
  }
  function val(q, idx) {
    if (idx >= choices[q].length) throw new Error('Q' + (q + 1) + ' 에 ' + (idx + 1) + '번 보기가 없습니다');
    return choices[q][idx];
  }

  var list = [];
  PERSONAS.forEach(function (p) { for (var k = 0; k < p.count; k++) list.push(p); });
  // 여행자 유형이 섞이도록 순서를 섞는다
  for (var s = list.length - 1; s > 0; s--) { var j = Math.floor(rand() * (s + 1)); var tmp = list[s]; list[s] = list[j]; list[j] = tmp; }

  var tally = {};
  list.forEach(function (p, n) {
    var r = form.createResponse();
    r.withItemResponse(mc[0].createResponse(val(0, pick(p.age))));
    r.withItemResponse(mc[1].createResponse(val(1, pick(p.who))));
    r.withItemResponse(mc[2].createResponse(val(2, pick(p.move))));
    r.withItemResponse(mc[3].createResponse(val(3, pick(p.q4))));
    r.withItemResponse(mc[4].createResponse(val(4, pick(p.q5))));
    r.withItemResponse(mc[5].createResponse(val(5, pick(p.q6))));
    r.withItemResponse(mc[6].createResponse(pickMany(p.q7, pick(p.q7n)).map(function (i) { return val(6, i); })));
    var q8 = pickMany(p.q8, pick(p.q8n));
    if (q8.indexOf(5) >= 0) q8 = [5]; // "해당 없음"은 혼자만 고른다
    r.withItemResponse(mc[7].createResponse(q8.map(function (i) { return val(7, i); })));
    r.withItemResponse(mc[8].createResponse(val(8, pick(p.q9))));
    var memo = pick(p.memo);
    if (memo) r.withItemResponse(mc[9].createResponse(memo));
    r.submit();
    tally[p.name] = (tally[p.name] || 0) + 1;
  });

  Logger.log('제출 완료: ' + list.length + '개');
  Object.keys(tally).forEach(function (k) { Logger.log(' - ' + k + ': ' + tally[k] + '명'); });
  Logger.log('지금 폼의 전체 응답 수: ' + form.getResponses().length);
}
