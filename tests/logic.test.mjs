import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';

// ───────── S1 첫 실행 ─────────
test('S1: 휴대폰 언어로 언어를 미리 고른다', () => {
  assert.equal(L.defaultLang('ko-KR'), 'ko');
  assert.equal(L.defaultLang('en-US'), 'en');
  assert.equal(L.defaultLang('zh-CN'), 'zh');
  assert.equal(L.defaultLang(undefined), 'ko');
});

test('S1: 여행 정보가 다 있으면 통과한다', () => {
  assert.deepEqual(L.checkTrip({ start: '2026-12-16', end: '2026-12-19', transport: '렌터카', companion: '연인' }), []);
});

test('S1: 빠진 정보마다 안내 문구를 준다', () => {
  const e = L.checkTrip({ start: '2026-12-19', end: '2026-12-16' });
  assert.equal(e.length, 3);
  assert.match(e[0], /빨라요/);
});

test('S1: 몇째 날인지 계산한다', () => {
  assert.equal(L.tripDay('2026-12-16', '2026-12-17'), 2);
  assert.equal(L.tripDay('2026-12-16', '2026-12-16'), 1);
});

test('S1: 받침에 맞게 조사를 붙인다', () => {
  assert.equal(L.josa('연인', '과', '와'), '연인과');
  assert.equal(L.josa('친구', '과', '와'), '친구와');
  assert.equal(L.tripSummary({ companion: '혼자', transport: '버스' }), '혼자 버스로 다니는 여행이군요.');
  assert.equal(L.tripSummary({ companion: '가족', transport: '렌터카' }), '가족과 렌터카로 다니는 여행이군요.');
});

// ───────── S2 오늘 탭 ─────────
test('S2: 시간을 쉬운 말로 바꾼다', () => {
  assert.equal(L.hourLabel('15:00'), '오후 3시');
  assert.equal(L.hourLabel('09:30'), '오전 9시 30분');
  assert.equal(L.hourLabel('12:00'), '오후 12시');
});

test('S2: 날짜에 요일을 붙인다', () => {
  assert.equal(L.dateLabel('2026-12-17'), '12월 17일 (목)');
});

test('S2: 비 예보일 때만 플랜 B 배너를 띄운다', () => {
  assert.equal(L.todayBanner(L.WEATHER.clear), null);
  assert.equal(L.todayBanner(L.WEATHER.rain).title, '오후 3시까지 비');
});

test('S2: 날씨 카드 문구', () => {
  assert.equal(L.weatherLine(L.WEATHER.rain).main, '9시부터 3시까지 비 · 바람은 약해요');
  assert.match(L.weatherLine(L.WEATHER.clear).main, /맑아요/);
});

test('S2: 원래 일정이 비 시간과 겹치는지 본다', () => {
  assert.equal(L.clashesWithRain('10:00', L.WEATHER.rain), true);
  assert.equal(L.clashesWithRain('16:00', L.WEATHER.rain), false);
  assert.equal(L.clashesWithRain('10:00', L.WEATHER.clear), false);
});

test('S2: 달로 계절을 정한다', () => {
  assert.equal(L.seasonOf(12), '겨울');
  assert.equal(L.seasonOf(10), '가을');
});

test('S2: 계절에 맞는 오름을 먼저 고른다 (실제 oreums.json)', async () => {
  const { readFile } = await import('node:fs/promises');
  const oreums = JSON.parse(await readFile(new URL('../oreums.json', import.meta.url), 'utf8'));
  const picks = L.seasonalPicks(oreums, 12);
  const winter = o => o.best_seasons.some(x => x.startsWith('겨울'));
  const lastWinter = picks.map(winter).lastIndexOf(true);
  assert.ok(winter(picks[0]));
  assert.ok(picks.slice(0, lastWinter + 1).every(winter));            // 겨울 오름이 모두 앞쪽에
  assert.ok(picks.slice(0, lastWinter + 1).some(o => o.name === '성산일출봉'));
  assert.equal(L.walkTotal(oreums[0]), 60);                           // 편도 30분 → 왕복 60분
});

// ───────── S3 플랜 B 코스 ─────────
const loadOreums = async () => {
  const { readFile } = await import('node:fs/promises');
  return JSON.parse(await readFile(new URL('../oreums.json', import.meta.url), 'utf8'));
};

test('S3: 모든 오름의 위치를 지도에서 찾는다', async () => {
  const oreums = await loadOreums();
  oreums.forEach(o => assert.ok(L.placeOf(o.location), o.name));
});

test('S3: 버스는 렌터카보다 오래 걸린다', () => {
  assert.equal(L.travelMin(45, '렌터카'), 60);
  assert.equal(L.travelMin(25, '버스'), 75);
});

test('S3: 시간표는 이동 + 걷는 시간을 차례로 더한다', async () => {
  const oreums = await loadOreums();
  const c = L.buildCourse([oreums.find(o => o.name === '아부오름')], { start: '15:00' });
  const s = c.stops[0];
  assert.equal(L.toMin(s.arrive), L.toMin('15:00') + s.move);
  assert.equal(L.toMin(c.end), L.toMin(s.arrive) + 20);
});

test('S3: 플랜 B 코스는 3개, 모두 해 지기 전에 끝나고 오름이 겹치지 않는다', async () => {
  const oreums = await loadOreums();
  const cs = L.planBCourses(oreums, { start: '15:00', transport: '렌터카' });
  assert.equal(cs.length, 3);
  cs.forEach(c => assert.ok(c.beforeSunset));
  const ids = cs.flatMap(c => c.stops.map(s => s.id));
  assert.equal(new Set(ids).size, ids.length);
});

test('S3: 버스로 다니면 해 지기 전에 못 끝나는 먼 코스가 빠진다', async () => {
  const oreums = await loadOreums();
  const car = L.planBCourses(oreums, { transport: '렌터카', max: 99 });
  const bus = L.planBCourses(oreums, { transport: '버스', max: 99 });
  assert.ok(bus.length <= car.length);
  bus.forEach(c => assert.ok(c.beforeSunset));
});

test('S3: 코스 태그 (제철·주의)', async () => {
  const oreums = await loadOreums();
  const c = L.buildCourse([oreums.find(o => o.name === '용눈이오름')]);
  const tags = L.courseTags(c, oreums, 12).map(t => t.t);
  assert.ok(tags.includes('주의할 점 있음'));
  const s = L.buildCourse([oreums.find(o => o.name === '성산일출봉')]);
  assert.ok(L.courseTags(s, oreums, 12).map(t => t.t).includes('지금 제철'));
});

test('S2: 배너에 코스 개수를 넣는다', () => {
  assert.match(L.todayBanner(L.WEATHER.rain, 3).text, /코스 3개/);
});

// ───────── S4 주변 지도 ─────────
test('S4: 숙소에서 걸리는 시간 — 버스가 더 오래', async () => {
  const oreums = await loadOreums();
  const o = oreums.find(x => x.name === '새별오름');
  assert.ok(L.fromStay(o, '버스').min > L.fromStay(o, '렌터카').min);
  assert.ok(L.fromStay(o).km > 0);
});

test('S4: 담기를 다시 누르면 빠진다', () => {
  assert.deepEqual(L.togglePick([1, 2], 3), [1, 2, 3]);
  assert.deepEqual(L.togglePick([1, 2, 3], 2), [1, 3]);
});

test('S4: 담은 오름을 가까운 차례로 잇는다', async () => {
  const oreums = await loadOreums();
  const pick = ['성산일출봉', '아부오름', '새별오름'].map(n => oreums.find(o => o.name === n));
  assert.deepEqual(L.orderByNearest(pick).map(o => o.name), ['새별오름', '아부오름', '성산일출봉']);
});

// ───────── S5 코스 상세 ─────────
test('S5: 한 곳을 빼면 시간표가 다시 짜인다', async () => {
  const oreums = await loadOreums();
  const c = L.planBCourses(oreums)[0];
  assert.equal(c.stops.length, 2);
  const r = L.removeStop(c, c.stops[0].id, oreums);
  assert.equal(r.stops.length, 1);
  assert.equal(r.start, c.start);
  assert.ok(L.toMin(r.end) < L.toMin(c.end) || r.stops[0].move > c.stops[1].move);
});

test('S5: 공유 글에 날짜·시간·장소가 들어간다', async () => {
  const oreums = await loadOreums();
  const c = L.buildCourse([oreums.find(o => o.name === '새별오름')], { start: '15:00' });
  const t = L.shareText(c, '2026-12-17');
  assert.match(t, /12월 17일 \(목\)/);
  assert.match(t, /15:00 숙소 출발/);
  assert.match(t, /새별오름/);
});

test('S3: 원래 일정에 있는 오름은 플랜 B에 다시 넣지 않는다', async () => {
  const oreums = await loadOreums();
  const cs = L.planBCourses(oreums, { exclude: [2] });   // 2 = 새별오름
  assert.equal(cs.length, 3);
  cs.forEach(c => c.stops.forEach(s => assert.notEqual(s.id, 2)));
});

// ───────── 비 오는 오전 채우기 ─────────
const loadIndoor = async () => {
  const { readFile } = await import('node:fs/promises');
  return JSON.parse(await readFile(new URL('../indoor.json', import.meta.url), 'utf8'));
};

test('오전: 실내 장소는 모두 지도 위치가 있고, 오름과 id가 겹치지 않는다', async () => {
  const [indoor, oreums] = [await loadIndoor(), await loadOreums()];
  indoor.forEach(p => { assert.ok(L.placeOf(p.location), p.name); assert.ok(p.visit_minutes > 0); });
  const ids = [...indoor, ...oreums].map(p => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(L.placeOf('서귀포시 성산읍 고성리').key, '고성리');   // 성산일출봉 자리와 헷갈리지 않게
});

test('오전: 실내 코스는 비 그치기(15시) 전에 끝나고 서로 겹치지 않는다', async () => {
  const cs = L.morningCourses(await loadIndoor(), { start: '10:00', until: '15:00' });
  assert.equal(cs.length, 3);
  cs.forEach(c => { assert.ok(L.toMin(c.end) <= L.toMin('15:00')); c.stops.forEach(s => assert.equal(s.kind, 'indoor')); });
  const ids = cs.flatMap(c => c.stops.map(s => s.id));
  assert.equal(new Set(ids).size, ids.length);
});

test('오전: 하루 코스 = 실내(15시 전) → 쉬는 시간 → 오름(15시 뒤), 해 지기 전 끝', async () => {
  const [indoor, oreums] = [await loadIndoor(), await loadOreums()];
  const days = L.dayPlans(indoor, oreums, { exclude: [2] });
  assert.equal(days.length, 3);
  days.forEach(d => {
    assert.ok(d.beforeSunset);
    d.stops.filter(s => s.kind === 'indoor').forEach(s => assert.ok(L.toMin(s.leave) <= L.toMin('15:00')));
    d.stops.filter(s => s.kind === 'oreum').forEach(s => { assert.ok(L.toMin(s.arrive) >= L.toMin('15:00')); assert.notEqual(s.id, 2); });
  });
  assert.ok(days.some(d => d.gap && d.gap.to === '15:00'));
});

test('오전: 하루 코스에서 한 곳을 빼도 오전·오후 시작 시각은 그대로', async () => {
  const [indoor, oreums] = [await loadIndoor(), await loadOreums()];
  const d = L.dayPlans(indoor, oreums)[0];
  const r = L.removeStop(d, d.stops[0].id, [...indoor, ...oreums]);
  assert.equal(r.stops.length, d.stops.length - 1);
  assert.equal(r.amStart, '10:00'); assert.equal(r.pmStart, '15:00');
});

// ───────── 오름 데이터 (oreums.json) ─────────
test('데이터: 오름이 20개 이상이고 id·이름이 겹치지 않는다', async () => {
  const oreums = await loadOreums();
  assert.ok(oreums.length >= 20, `지금 ${oreums.length}개`);
  assert.equal(new Set(oreums.map(o => o.id)).size, oreums.length);
  assert.equal(new Set(oreums.map(o => o.name)).size, oreums.length);
});

test('데이터: 오름마다 요청한 항목이 모두 들어 있다', async () => {
  const REGION = ['동', '서', '남', '북', '중산간'], LEVEL = ['쉬움', '보통', '어려움'], WITH = ['혼자', '커플', '가족', '친구'];
  for (const o of await loadOreums()) {
    const who = `${o.id} ${o.name}`;
    assert.ok(o.name && o.summary, `${who}: 이름·한 줄 소개`);
    assert.ok(REGION.includes(o.region), `${who}: 지역 ${o.region}`);
    assert.ok(Number.isInteger(o.walking_minutes) && o.walking_minutes > 0, `${who}: 오르는 시간`);
    assert.ok(LEVEL.includes(o.difficulty), `${who}: 난이도 ${o.difficulty}`);
    assert.ok(o.companions.length > 0 && o.companions.every(c => WITH.includes(c)), `${who}: 동행`);
    assert.ok(o.mood_tags.length > 0, `${who}: 분위기 태그`);
    assert.equal(typeof o.rain_ok, 'boolean', `${who}: 비 오는 날 가능 여부`);
    assert.ok(o.rain_note, `${who}: 비 오는 날 안내`);
    assert.ok(L.placeOf(o.location), `${who}: 지도 위치 (${o.location})`);
  }
});

test('데이터: 지도에서 위치가 겹치지 않는다', async () => {
  const seen = new Map();
  for (const o of await loadOreums()) {
    const p = L.placeOf(o.location), k = `${p.x},${p.y}`;
    assert.ok(!seen.has(k), `${o.name}과(와) ${seen.get(k)}의 핀이 같은 자리예요`);
    seen.set(k, o.name);
  }
});

test('데이터: 지역·난이도가 골고루 있다', async () => {
  const oreums = await loadOreums();
  for (const r of ['동', '서', '남', '북', '중산간']) assert.ok(oreums.some(o => o.region === r), r);
  for (const l of ['쉬움', '보통', '어려움']) assert.ok(oreums.some(o => o.difficulty === l), l);
  assert.ok(oreums.some(o => o.rain_ok) && oreums.some(o => !o.rain_ok));
});

test('데이터: 모든 오름에 확인 필요 표시가 있고, 이름이 비슷한 것끼리 겹치지 않는다', async () => {
  const oreums = await loadOreums();
  oreums.forEach(o => assert.ok(Array.isArray(o.check_needed) && o.check_needed.length >= 2, o.name));
  const base = n => n.replace(/(오름|봉|악|산)$/, '');
  assert.equal(new Set(oreums.map(o => base(o.name))).size, oreums.length);
});

// ───────── 취향 입력 · 맞춤 추천 ─────────
test('취향: 질문은 4개이고 질문마다 버튼 선택지가 있다', () => {
  assert.deepEqual(L.PREF_QUESTIONS.map(q => q.title), ['누구와 가나요?', '얼마나 걸을 수 있나요?', '시간은 얼마나 있나요?', '어떤 풍경을 보고 싶나요?']);
  L.PREF_QUESTIONS.forEach(q => assert.ok(q.options.length >= 3));
});

test('취향: 네 가지를 다 골라야 끝난다', () => {
  assert.equal(L.prefsDone({ who: '커플', walk: 60, time: 240 }), false);
  assert.equal(L.prefsDone({ who: '커플', walk: 60, time: 240, scene: 'sea' }), true);
});

const SAMPLE = { id: 99, name: '시험오름', location: '제주시 애월읍 봉성리', walking_minutes: 30, walking_type: '왕복', companions: ['커플', '친구'], mood_tags: ['노을', '억새'] };

test('점수: 규칙표의 숫자가 코드와 같다', () => {
  assert.deepEqual(L.SCORE, { who: 3, walk: 2, time: 2, scene: 3, sceneExtra: 1, walkOver: -2, timeOver: -3 });
});

test('점수: 동행·체력·시간·풍경이 맞을 때마다 더해진다', () => {
  const all = { who: '커플', walk: 60, time: 600, scene: 'sun' };
  assert.equal(L.scoreOreum(SAMPLE, all).score, 3 + 2 + 2 + 3);                // 노을만 → 풍경 3점
  assert.equal(L.scoreOreum(SAMPLE, { ...all, scene: 'flower' }).score, 3 + 2 + 2 + 3);
  assert.equal(L.scoreOreum({ ...SAMPLE, mood_tags: ['노을', '일출'] }, all).score, 3 + 2 + 2 + 3 + 1);   // 태그 2개 → +1
  assert.equal(L.scoreOreum(SAMPLE, { ...all, who: '가족' }).score, 2 + 2 + 3);    // 동행 틀림
  assert.equal(L.scoreOreum(SAMPLE, { ...all, walk: 10 }).score, 3 + 2 + 3 - 2);   // 체력 넘음 → 감점
  assert.equal(L.scoreOreum(SAMPLE, { ...all, time: 10 }).score, 3 + 2 + 3 - 3);   // 시간 넘음 → 감점
  assert.equal(L.scoreOreum(SAMPLE, { ...all, scene: 'forest' }).score, 3 + 2 + 2); // 풍경 틀림
});

test('이유: 고른 답에 맞춰 한 줄로 나온다', () => {
  const r = L.scoreOreum(SAMPLE, { who: '커플', walk: 60, time: 600, scene: 'sun' });
  assert.ok(!r.reason.includes('\n'));
  assert.match(r.reason, /연인과 가기 좋아요/);
  assert.match(r.reason, /걷기 30분 \(적당히\)/);
  assert.match(r.reason, /\(하루 종일 안\)/);
  assert.match(r.reason, /노을/);
  assert.doesNotMatch(r.reason, /달라요/);
  const miss = L.scoreOreum(SAMPLE, { who: '가족', walk: 60, time: 600, scene: 'sun' });
  assert.match(miss.reason, /동행은 조금 달라요/);
  assert.doesNotMatch(miss.reason, /가족과/);
});

test('추천: 점수 높은 순서로 3곳, 같은 점수면 짧게 다녀오는 곳 먼저', async () => {
  const oreums = await loadOreums();
  const r = L.recommend(oreums, { who: '커플', walk: 60, time: 240, scene: 'sun' });
  assert.equal(r.length, 3);
  for (let i = 1; i < r.length; i++) assert.ok(r[i - 1].score > r[i].score || (r[i - 1].score === r[i].score && r[i - 1].trip <= r[i].trip));
  const all = L.recommend(oreums, { who: '커플', walk: 60, time: 240, scene: 'sun' }, '렌터카', 99);
  assert.equal(all.length, oreums.length);
  assert.ok(r[0].score >= all[3].score);
});

test('추천: 어떤 답을 골라도 3곳이 나오고 이유가 비지 않는다', async () => {
  const oreums = await loadOreums();
  for (const q of L.PREF_QUESTIONS[0].options) for (const w of [30, 999]) for (const sc of ['sun', 'forest']) {
    const r = L.recommend(oreums, { who: q.value, walk: w, time: 120, scene: sc }, '버스');
    assert.equal(r.length, 3);
    r.forEach(x => assert.ok(x.reason.length > 5));
  }
});

test('점수: 성산일출봉 전망 태그는 일출 풍경으로 세지 않는다', () => {
  assert.deepEqual(L.sceneMatches({ mood_tags: ['성산일출봉 전망', '바다 전망'] }, 'sun'), []);
  assert.deepEqual(L.sceneMatches({ mood_tags: ['성산일출봉 전망', '일출'] }, 'sun'), ['일출']);
});

test('점수: 최고 점수는 11점이고, 규칙 문서의 숫자와 같다', async () => {
  assert.equal(L.MAX_SCORE, 11);
  const { readFile } = await import('node:fs/promises');
  const doc = await readFile(new URL('../docs/추천규칙.md', import.meta.url), 'utf8');
  for (const [k, row] of [['who', '| 동행 |'], ['walk', '| 체력 |'], ['time', '| 시간 |'], ['scene', '| 풍경 |'], ['sceneExtra', '| 풍경 보너스 |'], ['walkOver', '| 체력 초과 |'], ['timeOver', '| 시간 초과 |']]) {
    const line = doc.split('\n').find(l => l.startsWith(row));
    assert.ok(line, row);
    assert.match(line, new RegExp(`\\*\\*${L.SCORE[k] > 0 ? '\\+' : ''}${L.SCORE[k]}\\*\\*`), `${row} 점수`);
  }
});

test('점수: 오래도 좋아요는 40분 이상 걷는 곳에만 체력 점수를 준다', () => {
  const base = { who: '커플', time: 600, scene: 'forest' };            // 풍경은 일부러 틀리게
  assert.equal(L.scoreOreum(SAMPLE, { ...base, walk: 999 }).score, 3 + 2);                          // 30분: 체력 점수 없음, 감점도 없음
  assert.equal(L.scoreOreum({ ...SAMPLE, walking_minutes: 60 }, { ...base, walk: 999 }).score, 3 + 2 + 2);   // 60분: +2
});

test('점수: 시간을 넘는 곳은 풍경이 맞아도 시간 안의 곳보다 앞서지 않는다 (버스·2시간)', async () => {
  const oreums = await loadOreums();
  const r = L.recommend(oreums, { who: '혼자', walk: 30, time: 120, scene: 'flower' }, '버스');
  assert.ok(r[0].trip <= 120, `1위 총 ${r[0].trip}분`);
  const inTime = L.recommend(oreums, { who: '혼자', walk: 30, time: 120, scene: 'flower' }, '버스', 99).filter(x => x.trip <= 120);
  assert.ok(inTime.length > 0 && r[0].trip <= 120);
});

test('점수: 오래 걷는 사람에겐 짧은 오름이 1위로 나오지 않는다', async () => {
  const oreums = await loadOreums();
  for (const sc of ['forest', 'crater', 'sun']) {
    const r = L.recommend(oreums, { who: '혼자', walk: 999, time: 600, scene: sc });
    assert.ok(r[0].walk >= L.LONG_WALK_MIN, `${sc}: 1위 ${r[0].o.name} ${r[0].walk}분`);
  }
});

test('이유: 시간을 넘으면 알려 준다', () => {
  assert.match(L.scoreOreum(SAMPLE, { who: '커플', walk: 60, time: 10, scene: 'sun' }).reason, /시간이 더 걸려요/);
});

test('결과 복사 글: 제목 → 오름마다 이름·한 줄 이유·오르는 시간 → 서비스 이름과 주소', async () => {
  const os = await loadOreums();
  const byName = n => os.find(o => o.name === n);
  const rules = L.recommend(os, { who: '커플', walk: 60, time: 240, scene: 'sun' }, '렌터카').map(r => ({ o: r.o, title: null, reason: r.reason, score: r.score }));
  const lines = L.recommendShareText(rules, { name: '하은' }).split('\n');
  assert.equal(lines[0], '하은 님을 위한 오늘의 오름 3곳');
  assert.equal(lines[1], '');
  assert.equal(lines.at(-1), `${L.SERVICE.name} · ${L.SERVICE.url}`);
  assert.match(L.SERVICE.url, /^https:\/\/.+\/$/);
  // 오름 3곳 × (이름, 이유, 시간) 세 줄 + 빈 줄
  const body = lines.slice(2, -2).join('\n').split('\n\n');
  assert.equal(body.length, 3);
  body.forEach((b, i) => {
    const [name, why, time, ...rest] = b.split('\n');
    assert.equal(rest.length, 0);
    assert.equal(name, `${i + 1}. ${rules[i].o.name}`);
    assert.ok(why.length > 0 && !/점|걷기|총 \d/.test(why), why);                       // 점수·시간 조각은 이유에서 뺀다
    assert.equal(time, `오르는 시간: ${rules[i].o.walking_time}`);
  });
});

test('결과 복사 글: AI 추천은 한 줄 제목을 이유로 쓰고, 이름이 없으면 제목에서 빠진다', async () => {
  const os = await loadOreums();
  const o = os.find(x => x.name === '도두봉');
  const ai = [{ o, title: ' 공항 가까이서 바다 보는 오름 ', reason: '두 문장이에요. 길어요.', score: null }];
  assert.equal(L.shortReason(ai[0]), '공항 가까이서 바다 보는 오름');
  assert.equal(L.recommendShareText(ai).split('\n')[0], '오늘의 오름 1곳');
  assert.equal(L.shareTitle(3, '  가을\n하늘  '), '가을 하늘 님을 위한 오늘의 오름 3곳');
  assert.equal(L.shareTitle(3, 'ㄱ'.repeat(30)), 'ㄱ'.repeat(10) + ' 님을 위한 오늘의 오름 3곳');
  // 맞는 조각이 하나도 없으면 한 줄 소개로 대신한다
  assert.equal(L.shortReason({ o, title: null, reason: '걷기 30분 (적당히) · 총 90분 (반나절 안)' }), o.summary);
  // 데이터의 오르는 시간 글을 그대로 쓴다 (편도/왕복을 바꾸지 않는다)
  assert.match(L.recommendShareText(ai), new RegExp(`오르는 시간: ${o.walking_time}`));
});

test('오름 그림: image는 images/ 안의 실제 파일이고 이름 규칙(영어 소문자와 -)을 지키며, 없는 오름은 기본 그림을 쓴다', async () => {
  const fs = await import('node:fs');
  const list = JSON.parse(fs.readFileSync(new URL('../oreums.json', import.meta.url), 'utf8'));
  const withImg = list.filter(o => o.image);
  assert.equal(withImg.length, 20);
  const seen = new Set();
  for (const o of withImg) {
    assert.match(o.image, /^images\/[a-z-]+\.jpg$/, o.name);
    assert.ok(fs.existsSync(new URL('../' + o.image, import.meta.url)), `${o.name}: ${o.image} 파일이 없음`);
    assert.ok(!seen.has(o.image), `${o.image} 중복`); seen.add(o.image);
  }
  assert.deepEqual(list.filter(o => !o.image).map(o => o.name), ['노꼬메오름', '저지오름', '산굼부리']);
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('AI로 만든 이미지'));
  assert.ok(html.includes('DEFAULT_ART') && html.includes('#F7F5F0') && html.includes('#0F7C86'));
});

test('결과 화면: 다시 추천 받기는 3곳씩 겹치지 않게 넘기고 처음으로 돌아온다', async () => {
  const fs = await import('node:fs');
  const list = JSON.parse(fs.readFileSync(new URL('../oreums.json', import.meta.url), 'utf8'));
  const prefs = { who: '혼자', walk: 60, time: 240, scene: 'sea' };
  const pages = [0, 1, 2].map(i => L.recommendPage(list, prefs, '렌터카', i).items.map(r => r.o.id));
  assert.ok(pages.every(p => p.length === 3));
  assert.equal(new Set(pages.flat()).size, 9);
  assert.deepEqual(L.recommendPage(list, prefs, '렌터카', 3).items.map(r => r.o.id), pages[0]);
  assert.equal(L.recommendPage(list, prefs, '렌터카', 0).pages, 3);
});

test('결과 화면: 동행·걷는 시간·총 시간이 모두 맞는 오름이 없으면 empty이고, 바꿀 조건을 알려 준다', async () => {
  const fs = await import('node:fs');
  const list = JSON.parse(fs.readFileSync(new URL('../oreums.json', import.meta.url), 'utf8'));
  const none = { who: '혼자', walk: 999, time: 120, scene: 'sun' };
  const r = L.recommendPage(list, none, '버스');
  assert.equal(r.empty, true);
  assert.equal(r.fits, 0);
  assert.equal(r.items.length, 3);   // 빈 화면 뒤에 '가까운 곳'을 보여 줄 수 있다
  const hints = L.relaxHints(list, none, '버스');
  assert.ok(hints.length >= 1 && hints.length <= 2);
  for (const h of hints) {
    assert.ok(h.count > 0);
    assert.equal(L.recommendPage(list, { ...none, [h.key]: h.value }, '버스').empty, false);   // 힌트대로 바꾸면 정말 나온다
  }
  assert.match(L.emptyReason(none), /혼자/);
  assert.equal(L.recommendPage(list, { who: '커플', walk: 60, time: 240, scene: 'sun' }, '렌터카').empty, false);
});

test('랜딩페이지: 앱으로 가는 링크·그림 파일·alt가 있고, 숫자와 한계 안내가 실제와 맞다', async () => {
  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('../landing.html', import.meta.url), 'utf8');
  const oreums = JSON.parse(fs.readFileSync(new URL('../oreums.json', import.meta.url), 'utf8'));
  const indoor = JSON.parse(fs.readFileSync(new URL('../indoor.json', import.meta.url), 'utf8'));
  assert.match(html, /<html lang="ko">/);
  assert.match(html, /<title>[^<]*오늘, 제주/);
  assert.ok((html.match(/href="index\.html"/g) || []).length >= 2, '앱 열어 보기 링크');
  const imgs = [...html.matchAll(/<img [^>]*src="([^"]+)"[^>]*>/g)];
  assert.ok(imgs.length >= 4);
  for (const [tag, src] of imgs) {
    assert.ok(fs.existsSync(new URL('../' + src, import.meta.url)), `${src} 파일이 있어야 한다`);
    assert.match(tag, /alt="[^"]{5,}"/, `${src}에 alt`);
  }
  assert.equal((html.match(/AI로 만든 이미지/g) || []).length, imgs.length, '그림마다 AI로 만든 이미지 표시');
  // 화면에 적은 숫자가 실제 데이터와 같다
  assert.ok(html.includes(`오름 ${oreums.length}곳`) && html.includes(`실내 장소 ${indoor.length}곳`));
  // 없는 기능을 있다고 쓰지 않는다: 한계를 알리는 문장이 들어 있다
  for (const t of ['실제 일기예보와는 아직 연결되지 않았어요', 'English와 中文은 준비 중', '확인 필요', '동작만 흉내']) assert.ok(html.includes(t), t);
  // 주황은 '지금 봐야 할 것'에만: 큰 버튼은 청록
  assert.ok(!/\.btn\.main\s*\{[^}]*--orange/.test(html));
});
