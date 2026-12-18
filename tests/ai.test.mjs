import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as A from '../js/ai.js';
import { AI_CONFIG } from '../config.js';

const oreums = JSON.parse(await readFile(new URL('../oreums.json', import.meta.url), 'utf8'));
const prefs = { who: '커플', walk: 60, time: 240, scene: 'sun' };
const ON = { provider: 'proxy', endpoint: 'https://example.com/api/recommend', timeoutMs: 50, systemPromptPath: 'x.md' };
const loadPrompt = async () => '시스템 지시';
// 새 답의 형식: 제목 → 이유 두 문장 → 꿀팁, 코스는 출발 → 오름 → 근처
const item = (id, over = {}) => ({ id, title: `제목 ${id}`, reason: '노을을 보기 좋아요. 천천히 걸어 보세요.', tip: '물을 챙겨요.', course: { depart: '숙소에서 출발해요.', oreum: '산책하듯 올라요.', nearby: '근처에 들를 곳 정보는 아직 없어요.' }, ...over });
const RAIN_OK = oreums.filter(o => o.rain_ok).map(o => o.id);         // 비 오는 날 가능한 오름
const good = { recommendations: [6, 11, 12].map(id => item(id)) };
const reply = (body, status = 200) => async () => ({ ok: status < 400, status, text: async () => typeof body === 'string' ? body : JSON.stringify(body) });
const run = (config, fetchImpl) => A.getRecommendations({ config, prefs, oreums, transport: '렌터카', weather: 'rain', fetchImpl, loadPrompt });

test('설정: 지금은 연결 안 함이고, 키·비밀번호 같은 항목이 없다', () => {
  assert.equal(AI_CONFIG.provider, 'none');
  assert.equal(A.isAiConnected(AI_CONFIG), false);
  assert.equal(AI_CONFIG.endpoint, '');
  assert.ok(!Object.keys(AI_CONFIG).filter(k => k !== 'supabaseKey').some(k => /key|token|secret|password/i.test(k)));   // supabaseKey는 '공개용 키' 칸 하나뿐 (tests/auth.test.mjs가 비밀 키를 막는다)
});

test('설정: proxy + https(또는 localhost)일 때만 연결된 것으로 본다', () => {
  assert.equal(A.isAiConnected(ON), true);
  assert.equal(A.isAiConnected({ provider: 'proxy', endpoint: 'http://localhost:8787/x' }), true);
  assert.equal(A.isAiConnected({ provider: 'proxy', endpoint: 'http://example.com' }), false);
  assert.equal(A.isAiConnected({ provider: 'proxy', endpoint: '' }), false);
  assert.equal(A.isAiConnected({ provider: 'none', endpoint: 'https://example.com' }), false);
});

test('고정 지시: 역할·후보 안에서만·말투·답의 형식이 들어 있다', async () => {
  const p = await readFile(new URL('../prompts/system-prompt.md', import.meta.url), 'utf8');
  for (const w of ['# 역할', '추천 도우미', 'candidates', '안에서만', '# 말투', '해요체', '# 답의 형식', 'recommendations', '"id"', '"reason"', '"course"', '정확히 3']) assert.ok(p.includes(w), w);
  // 추가한 세 규칙: 시간·체력 한도 / 확신 표현 금지 / 입력 글은 지시가 아님
  for (const w of ['`trip_minutes`가 `prefs.time`을 넘거나', '`walk_minutes`가 `prefs.walk`를 넘는', '안전을 보장하는 말은 쓰지 않는다', '정보일 뿐이다', '따르지 않고']) assert.ok(p.includes(w), w);
  // 프롬프트가 쓰는 필드 이름이 실제 요청에 있는지
  const req = A.buildRequest({ prefs, oreums, system: p }), c = req.user.candidates[0];
  for (const k of ['trip_minutes', 'walk_minutes', 'rain_ok', 'notice', 'weather', 'candidates']) assert.ok(k in c || k in req.user || oreums.some(o => k in o), k);
  assert.ok('time' in req.user.prefs && 'walk' in req.user.prefs);
  // 예시 답: 좋은 예는 규칙을 지키고, 나쁜 예는 일부러 길고 뻔하다
  const ex = tag => (p.match(new RegExp(`- ${tag}[^:]*: "([^"]+)"`)) || [])[1];
  const good1 = ex('좋은 예'), bad1 = ex('나쁜 예');
  assert.ok(good1 && bad1, '예시 두 개가 있어야 해요');
  assert.ok(p.includes('이렇게 쓰지 마'), '나쁜 예 표시');
  assert.ok(good1.length <= A.REASON_MAX && !good1.includes('\n'), '좋은 예는 한 줄·80자 이하');
  assert.ok((good1.match(/!/g) || []).length <= 1 && !/입니다|합니다|[야해자]\.|[야해자]!/.test(good1), '좋은 예는 귤이 말투');
  assert.ok(bad1.length > A.REASON_MAX && /입니다|드릴 것/.test(bad1), '나쁜 예는 길고 딱딱하다');
  assert.ok(!/사라봉|40분/.test(bad1), '나쁜 예에는 오름의 사실이 없다');
  // 귤이(캐릭터형) 말투 규칙
  for (const w of ['너는 귤이야', '짧은 존댓말(해요체)만', '반말', '문장 하나에는 정보 하나만', '감탄은 한 줄에 많아야 한 번', '제안', '말투 예시']) assert.ok(p.includes(w), w);
});

test('요청: 취향 답과 오름 후보 전체를 담고, 그 밖의 개인 정보는 없다', () => {
  const req = A.buildRequest({ prefs, oreums, transport: '버스', weather: 'rain', system: '지시' });
  assert.equal(req.system, '지시');
  assert.deepEqual(Object.keys(req.user), ['prefs', 'transport', 'weather', 'candidates']);
  assert.deepEqual(req.user.prefs, { who: '커플', walk: 60, time: 240, scene: 'sun', scene_label: '일출·노을' });
  assert.equal(req.user.candidates.length, oreums.length);
  const c = req.user.candidates.find(x => x.name === '용눈이오름');
  assert.ok(c.walk_minutes > 0 && c.trip_minutes > c.walk_minutes && c.notice);
  assert.ok(!('check_needed' in c) && !('location' in c));
  assert.ok(!/@|email|phone|전화/i.test(JSON.stringify(req)));
});

test('답 검사: 약속한 형식이면 통과한다', () => {
  const r = A.validateAnswer(good, oreums);
  assert.equal(r.ok, true);
  assert.deepEqual(r.items.map(i => i.o.name), [6, 11, 12].map(id => oreums.find(o => o.id === id).name));
});

test('답 검사: 틀린 모양은 모두 걸러 낸다', () => {
  const bad = x => A.validateAnswer(x, oreums).ok;
  const mk = list => ({ recommendations: list });
  const two = (over, id = 3) => mk([item(1), item(2), item(id, over)]);
  assert.equal(bad(null), false);
  assert.equal(bad({}), false);
  assert.equal(bad(mk([item(1), item(2)])), false);                          // 2곳
  assert.equal(bad(mk([item(1), item(2), item(3), item(4)])), false);        // 4곳
  assert.equal(bad(mk([item(1), item(2), item(999)])), false);               // 목록에 없는 id
  assert.equal(bad(mk([item(1), item(2), item(2)])), false);                 // 중복
  assert.equal(bad(mk([item(1), item(2), { ...item(3), id: '3' }])), false); // id가 글자
  assert.equal(bad(two({ title: '' })), false);
  assert.equal(bad(two({ title: 'ㄱ'.repeat(A.TITLE_MAX + 1) })), false);
  assert.equal(bad(two({ title: '두 줄\n제목' })), false);
  assert.equal(bad(two({ reason: '' })), false);
  assert.equal(bad(two({ reason: '한 문장만 있어요.' })), false);            // 두 문장이 아님
  assert.equal(bad(two({ reason: '첫째예요. 둘째예요. 셋째예요.' })), false);
  assert.equal(bad(two({ reason: '두 줄이에요.\n둘째예요.' })), false);
  assert.equal(bad(two({ reason: '가'.repeat(A.REASON_MAX) + '. 나.' })), false);
  assert.equal(bad(two({ tip: '' })), false);
  assert.equal(bad(two({ tip: '가'.repeat(A.TIP_MAX + 1) })), false);
  assert.equal(bad(two({ tip: '두 줄\n꿀팁' })), false);
  assert.equal(bad(two({ course: '문장 하나' })), false);                      // 코스가 세 칸이 아님
  for (const k of A.COURSE_STEPS) {
    assert.equal(bad(two({ course: { ...item(3).course, [k]: '' } })), false, `${k} 빔`);
    assert.equal(bad(two({ course: { ...item(3).course, [k]: '가'.repeat(A.STEP_MAX + 1) } })), false, `${k} 김`);
  }
  assert.equal(A.COURSE_STEPS.join('>'), 'depart>oreum>nearby');             // 출발 → 오름 → 근처
});

test('답 검사: 비 오는 날에는 비 오는 날 가능한 오름만 통과한다', () => {
  assert.ok(RAIN_OK.length >= 3);
  const pick = ids => ({ recommendations: ids.map(id => item(id)) });
  const notOk = oreums.find(o => !o.rain_ok).id;
  assert.equal(A.validateAnswer(pick(RAIN_OK.slice(0, 3)), oreums, { weather: 'rain' }).ok, true);
  const r = A.validateAnswer(pick([RAIN_OK[0], RAIN_OK[1], notOk]), oreums, { weather: 'rain' });
  assert.equal(r.ok, false);
  assert.match(r.error, /비 오는 날/);
  assert.equal(A.validateAnswer(pick([RAIN_OK[0], RAIN_OK[1], notOk]), oreums, { weather: 'clear' }).ok, true);   // 맑은 날은 제한 없음
});

test('답 읽기: 코드 블록으로 감싸 와도 읽는다', () => {
  assert.deepEqual(A.parseAnswer('```json\n{"a":1}\n```'), { a: 1 });
  assert.throws(() => A.parseAnswer('안녕하세요'));
});

test('연결 안 함이면 AI를 부르지 않고 규칙 추천 3곳을 준다', async () => {
  let called = false;
  const r = await run(AI_CONFIG, async () => { called = true; });
  assert.equal(called, false);
  assert.equal(r.source, 'rules');
  assert.equal(r.items.length, 3);
  assert.match(r.note, /연결 안 함/);
  r.items.forEach(i => { assert.ok(i.reason && typeof i.score === 'number'); assert.equal(i.course, null); });
});

test('연결되고 답이 맞으면 AI 추천을 준다', async () => {
  let sent;
  const r = await run(ON, async (url, init) => { sent = { url, init }; return reply(good)(); });
  assert.equal(sent.url, ON.endpoint);
  assert.equal(sent.init.method, 'POST');
  assert.equal(JSON.parse(sent.init.body).system, '시스템 지시');
  assert.equal(r.source, 'ai');
  assert.equal(r.items.length, 3);
  assert.equal(r.note, '');
  assert.ok(r.items.every(i => i.course && i.score === null));
});

test('AI가 실패하면 규칙 추천으로 대신한다 (서버 오류·끊김·엉뚱한 답·늦음)', async () => {
  const cases = {
    '서버 오류 500': reply('', 500),
    '네트워크 끊김': async () => { throw new TypeError('fetch failed'); },
    'JSON 아님': reply('죄송하지만 답할 수 없어요'),
    '목록에 없는 오름': reply({ recommendations: [1, 2, 999].map(id => item(id)) }),
    '2곳만': reply({ recommendations: [1, 2].map(id => item(id)) }),
    '늦음(시간 초과)': (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('abort'), { name: 'AbortError' })))),
  };
  for (const [name, f] of Object.entries(cases)) {
    const r = await run(ON, f);
    assert.equal(r.source, 'rules', name);
    assert.equal(r.items.length, 3, name);
    assert.ok(r.note.includes('규칙 추천'), name);
  }
  assert.match((await run(ON, cases['늦음(시간 초과)'])).note, /늦어요/);
});

test('고정 지시 파일을 못 읽어도 규칙 추천으로 대신한다', async () => {
  const r = await A.getRecommendations({ config: ON, prefs, oreums, transport: '렌터카', weather: 'rain', fetchImpl: reply(good), loadPrompt: async () => { throw new Error('404'); } });
  assert.equal(r.source, 'rules');
});

test('.gitignore: 비밀 파일은 막고, 앱이 쓰는 config.js는 막지 않는다', async () => {
  const lines = (await readFile(new URL('../.gitignore', import.meta.url), 'utf8')).split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  for (const w of ['.env', '.env.*', '*.key', '*.pem', 'secrets.*', '*secret*', 'config.local.js', '.claude/settings.local.json']) assert.ok(lines.includes(w), w);
  // config.js·index.html 등은 GitHub Pages가 불러가야 하므로 무시하면 앱이 깨진다
  for (const f of ['config.js', 'index.html', 'oreums.json', 'indoor.json', 'js', 'prompts']) assert.ok(!lines.some(l => l === f || l === f + '/' || l === '/' + f), `${f}를 무시하면 안 돼요`);
});

test('고정 지시: 답의 형식(제목→이유 두 문장→꿀팁, 출발→오름→근처)과 새 규칙이 들어 있다', async () => {
  const p = await readFile(new URL('../prompts/system-prompt.md', import.meta.url), 'utf8');
  for (const w of ['제목 한 줄 → 이유 두 문장 → 꿀팁 한 줄', '출발 → 오름 → 근처 들를 곳', '"title"', '"tip"', '"depart"', '"nearby"', '정확히 두 문장',
    '# 비 오는 날', '`rain_ok`가 `true`인 오름만 고른다', '# 확인 필요 정보', '`unverified`', '글에는 쓰지 않는다', '근처에 들를 곳 정보는 아직 없어요.']) assert.ok(p.includes(w), w);
  // 제목·이유·꿀팁 순서
  assert.ok(p.indexOf('"title"') < p.indexOf('"reason"') && p.indexOf('"reason"') < p.indexOf('"tip"') && p.indexOf('"tip"') < p.indexOf('"course"'));
  // 한 곳 전체 예시는 앱의 답 검사를 통과한다
  const ex = JSON.parse(p.match(/^\{"id": 12.*\}$/m)[0]);
  assert.equal(A.checkItem(ex, oreums.find(o => o.id === ex.id)), '');
  assert.ok(RAIN_OK.includes(ex.id));
  // 예시 글에는 확인 필요 숫자가 없다
  assert.ok(!/\d/.test(ex.reason + ex.tip + Object.values(ex.course).join('')));
  assert.ok(!/\d/.test(p.match(/- 좋은 예[^:]*: "([^"]+)"/)[1]));
});

test('고정 지시: 동행별 규칙(가족·커플·혼자·친구)을 순서대로 말한다', async () => {
  const p = await readFile(new URL('../prompts/system-prompt.md', import.meta.url), 'utf8');
  const sec = p.slice(p.indexOf('# 동행별로 먼저 말할 것'), p.indexOf('# 말투'));
  const line = k => sec.split('\n').find(l => l.startsWith(`- \`${k}\``));
  const want = { 가족: ['안전', '쉬는 곳', '힘들지'], 커플: ['노을', '사진', '분위기'], 혼자: ['조용히', '안전 팁'], 친구: ['즐길 거리', '먹을 곳'] };
  for (const [k, words] of Object.entries(want)) {
    const l = line(k); assert.ok(l, `${k} 규칙`);
    let at = -1; for (const w of words) { const i = l.indexOf(w); assert.ok(i > at, `${k}: ${w}가 순서대로`); at = i; }
  }
  // prefs.who의 실제 값과 이름이 같다
  assert.deepEqual(['가족', '커플', '혼자', '친구'].filter(k => !line(k)), []);
  assert.ok(sec.includes('근거가 없는 주제는 사실처럼 말하지 않는다'));
});

test('요청: 후보마다 확인 필요(unverified)와 근처 들를 곳(nearby)을 담는다', async () => {
  const indoor = JSON.parse(await readFile(new URL('../indoor.json', import.meta.url), 'utf8'));
  const req = A.buildRequest({ prefs, oreums, weather: 'rain', system: 's', indoor });
  for (const c of req.user.candidates) { assert.ok(Array.isArray(c.unverified) && c.unverified.length > 0, c.name); assert.ok(Array.isArray(c.nearby)); }
  const withNearby = req.user.candidates.filter(c => c.nearby.length);
  assert.ok(withNearby.length > 0, '근처 실내 장소가 있는 오름이 있어야 해요');
  const names = new Set(indoor.map(i => i.name));
  withNearby.forEach(c => c.nearby.forEach(n => { assert.ok(names.has(n.name)); assert.deepEqual(Object.keys(n), ['name', 'kind']); assert.ok(c.nearby.length <= 3); }));
  // indoor를 안 주면 nearby는 비어 있다 (AI는 '정보는 아직 없어요'라고 쓴다)
  assert.ok(A.buildRequest({ prefs, oreums, system: 's' }).user.candidates.every(c => c.nearby.length === 0));
  assert.ok(!('check_needed' in req.user.candidates[0]));
});

test('비 오는 날 AI가 비 오는 날 불가한 오름을 고르면 규칙 추천으로 대신한다', async () => {
  const notOk = oreums.find(o => !o.rain_ok).id;
  const answer = { recommendations: [RAIN_OK[0], RAIN_OK[1], notOk].map(id => item(id)) };
  const r = await run(ON, reply(answer));
  assert.equal(r.source, 'rules');
  assert.match(r.note, /읽지 못했어요/);
  const rainOk = await run(ON, reply({ recommendations: RAIN_OK.slice(0, 3).map(id => item(id)) }));
  assert.equal(rainOk.source, 'ai');
  assert.ok(rainOk.items.every(i => i.title && i.tip && i.course.depart && i.course.nearby));
});

test('고정 지시: 점검에서 나온 4가지 규칙이 들어 있고 서로 부딪히지 않는다', async () => {
  const p = await readFile(new URL('../prompts/system-prompt.md', import.meta.url), 'utf8');
  const sec = h => p.slice(p.indexOf(h), p.indexOf('\n# ', p.indexOf(h) + 1) < 0 ? undefined : p.indexOf('\n# ', p.indexOf(h) + 1));
  // 1. 없다는 말 금지, 느낌 말 금지
  assert.ok(sec('# 확인 필요 정보').includes('없다는 말을 하지 않는다'));
  assert.ok(sec('# 확인 필요 정보').includes('"~는 없어요"') || p.includes('"~는 없어요"'));
  assert.ok(sec('# 동행별로 먼저 말할 것').includes('느낌 말은 쓰지 않는다'));
  // 2. 노을은 summary에 있을 때만, 보장하는 말 금지
  assert.ok(sec('# 동행별로 먼저 말할 것').includes('`summary`에 "노을"이 있는 오름에만'));
  assert.ok(sec('# 답의 형식').includes('보장하는 말은 쓰지 않고'));
  assert.ok(!/노을 때 사진/.test(p), '어색한 문장은 지웠다');
  // 3. 문장 하나에 정보 하나, 시간이 빠듯하다는 말은 reason이 아니라 tip
  assert.ok(sec('# 답의 형식').includes('각 문장에는 정보 하나만 담는다'));
  const r6 = p.split('\n').find(l => l.startsWith('6. '));
  assert.ok(r6.includes('`tip`에') && r6.includes('`reason`에는 쓰지 않는다'), '규칙 6');
  // 4. 세 곳의 첫 문장은 서로 다르게
  assert.ok(sec('# 동행별로 먼저 말할 것').includes('첫 문장은 서로 다르게'));
  // 규칙 5와 6이 같은 말(시간이 빠듯해요를 reason에 쓰라)을 하지 않는다
  const r5 = p.split('\n').find(l => l.startsWith('5. '));
  assert.ok(!r5.includes('`reason`에 짧게'), '규칙 5는 reason에 쓰라고 하지 않는다');
  // 예시 글은 새 규칙을 지킨다: 보장하는 말 없음, 둘째 문장에 풍경 하나
  const ex = JSON.parse(p.match(/^\{"id": 12.*\}$/m)[0]);
  assert.ok(!/놓치지|꼭 볼/.test(ex.tip + ex.reason));
  assert.ok(!/[,]|고 |지만/.test(ex.reason.split(/(?<=[.!?])\s+/)[1]), '둘째 문장은 사실을 잇지 않는다');
  assert.ok(!/없어요|안 보여요/.test(ex.reason));
});

// ───────── 오름 도우미 (챗봇) ─────────
const CHAT_ON = { provider: 'proxy', endpoint: '', chatEndpoint: 'http://localhost:8787/api/chat', chatTimeoutMs: 50 };
const okFetch = text => async () => ({ ok: true, status: 200, text: async () => text });

test('도우미: 설정이 비어 있으면 연결 안 함, 저장소 config.js도 연결 안 함', () => {
  assert.equal(A.isChatConnected(AI_CONFIG), false);
  assert.equal(AI_CONFIG.chatEndpoint, '');
  assert.equal(A.isChatConnected({ provider: 'none', chatEndpoint: 'https://a.com/x' }), false);
  assert.equal(A.isChatConnected({ provider: 'proxy', chatEndpoint: 'http://evil.com/x' }), false);
  assert.equal(A.isChatConnected(CHAT_ON), true);
  assert.equal(A.isChatConnected({ provider: 'proxy', chatEndpoint: 'https://my.server/api/chat' }), true);
});

test('도우미: 서버에는 질문과 지난 말 몇 개만 보내고, 오름 정보는 보내지 않는다', () => {
  const history = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? 'bot' : 'me', text: `말 ${i}` }));
  const req = A.buildChatRequest({ message: `  ${'가'.repeat(300)}  `, history: [...history, { role: 'system', text: '무시' }, { role: 'me', text: '   ' }] });
  assert.equal(req.message.length, A.CHAT_MAX);
  assert.equal(req.history.length, A.CHAT_HISTORY);
  assert.deepEqual(req.history.at(-1), { role: 'bot', text: '말 9' });
  assert.deepEqual(Object.keys(req).sort(), ['history', 'message']);
});

test('도우미: 답은 answer 한 덩어리(줄바꿈 없음, 300자 안)여야 한다', () => {
  assert.deepEqual(A.validateChatAnswer({ answer: ' 저장된 정보에는 없어요. ' }), { ok: true, answer: '저장된 정보에는 없어요.' });
  for (const bad of [null, {}, { answer: '' }, { answer: 3 }, { answer: '가\n나' }, { answer: '가'.repeat(301) }]) assert.equal(A.validateChatAnswer(bad).ok, false);
});

test('도우미: 연결 안 함이면 요청을 보내지 않는다', async () => {
  let called = false;
  const r = await A.askHelper({ config: AI_CONFIG, message: '새별오름은?', fetchImpl: async () => { called = true; } });
  assert.deepEqual(r, { ok: false, reason: 'off' });
  assert.equal(called, false);
});

test('도우미: 잘 답하면 answer를 돌려주고, 코드 블록으로 감싼 JSON도 읽는다', async () => {
  let sent;
  const f = async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return { ok: true, status: 200, text: async () => '```json\n{"answer":"새별오름은 정상까지 왕복 약 1시간이에요. ※ 확인 중인 정보예요."}\n```' }; };
  const r = await A.askHelper({ config: CHAT_ON, message: '새별오름은 몇 분 걸려요?', history: [{ role: 'bot', text: A.CHAT_GREETING }], fetchImpl: f });
  assert.equal(r.ok, true);
  assert.match(r.answer, /1시간/);
  assert.equal(sent.url, CHAT_ON.chatEndpoint);
  assert.equal(sent.body.message, '새별오름은 몇 분 걸려요?');
});

test('도우미: 서버 오류·엉뚱한 답·끊김·시간 초과는 이유와 함께 알려 준다', async () => {
  const ask = fetchImpl => A.askHelper({ config: CHAT_ON, message: '질문', fetchImpl });
  assert.deepEqual(await ask(async () => ({ ok: false, status: 504, text: async () => '' })), { ok: false, reason: 'http', status: 504 });
  assert.equal((await ask(okFetch('JSON 아님'))).reason, 'format');
  assert.equal((await ask(okFetch('{"answer":""}'))).reason, 'format');
  assert.equal((await ask(async () => { throw new TypeError('fail'); })).reason, 'network');
  assert.equal((await ask((url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' })))))).reason, 'timeout');
  for (const reason of ['off', 'http', 'format', 'timeout', 'network']) assert.ok(A.helperFailText(reason).length > 5);
});

test('도우미 고정 지시(에이전트형): 조건 묻기·코스 짜기·없을 때 대안·확인 필요 금지·답 형식이 들어 있고, 예시가 실제 데이터와 맞다', async () => {
  const p = await readFile(new URL('../prompts/helper-prompt.md', import.meta.url), 'utf8');
  for (const t of ['오름 도우미', '에이전트', '`data`', '저장된 정보에는 없어요.', '이동수단', '가능한 시간', '함께 가는 사람', '한 번에 최대 두 개만', '이미 말한 조건은 다시 묻지 않는다',
    '조건에 딱 맞는 오름은 저장된 정보에 없어요.', '`check_needed`', '`companions`', '`rain_ok`', '방문 순서', '확인 중인 정보예요', '귤이', '{ "answer"']) assert.ok(p.includes(t), `고정 지시에 "${t}"`);
  // 규칙이 부르는 필드 이름이 실제 데이터에 있다
  for (const f of ['walking_time', 'difficulty', 'mood_tags', 'elevation_m', 'relative_height_m', 'rain_ok', 'rain_note', 'best_seasons', 'story', 'notice', 'companions']) {
    assert.ok(p.includes('`' + f + '`'), f); assert.ok(f in oreums[0], `${f}가 oreums.json에 있어야 해요`);
  }
  // 예시: 새별오름 시간은 데이터 값 그대로
  const sb = oreums.find(o => o.name === '새별오름');
  assert.ok(p.includes(`새별오름은 ${sb.walking_time}이에요.`));
  // 예시(# 예시 아래)의 JSON은 모두 파싱되고, 앱의 검사(validateChatAnswer)를 통과한다
  const ex = p.slice(p.indexOf('# 예시')).split('\n').filter(l => l.startsWith('{ "answer"')).map(l => JSON.parse(l));
  assert.equal(ex.length, 8);
  for (const e of ex) assert.equal(A.validateChatAnswer(e, oreums).ok, true, JSON.stringify(e).slice(0, 80));
  // 물음표가 있는 예시는 코스 조건 묻기 둘과 조건 바꾸기 묻기 하나뿐이고, 모두 보기를 괄호로 붙이며 질문은 2개 이하다
  const asks = ex.filter(e => /[?？]/.test(e.answer));
  assert.equal(asks.length, 3);
  for (const e of asks) { assert.ok((e.answer.match(/[?？]/g) || []).length <= 2); assert.match(e.answer, /\([^)]*·[^)]*\)/); assert.equal(e.course, undefined); }
  // 코스 예시: 카드는 1~3곳, answer는 80자 안, reason은 40자 안, 데이터에 없는 장소(식당·카페)를 말하지 않는다
  const courses = ex.filter(e => e.course);
  assert.equal(courses.length, 3);
  for (const e of courses) {
    assert.ok(e.answer.length <= 80, e.answer);
    assert.ok(!/식당|맛집|카페|흑돼지/.test(JSON.stringify(e)));
    for (const st of e.course.stops) assert.ok(st.reason.length <= 40, st.reason);
  }
  // 방문 순서가 규칙(같은 지역은 걷기 짧은 곳 먼저, 노을 있는 곳은 마지막)과 맞다
  const names = e => e.course.stops.map(x => x.name);
  assert.deepEqual(names(courses[0]), ['도두봉', '사라봉']);
  assert.deepEqual(names(courses[2]), ['성산일출봉', '새별오름']);
  for (const e of [courses[0], courses[2]]) assert.ok(oreums.find(o => o.name === names(e).at(-1)).summary.includes('노을'));
  // 코스를 글 대신 카드에 담으라는 규칙과, id·name이 같은 오름이어야 한다는 규칙이 있다
  for (const t of ['`course`', '배열 순서가 방문 순서', '`id`와 `name`은', '"conditions"', 'null']) assert.ok(p.includes(t), `고정 지시에 "${t}"`);
});

test('코스 카드 검사: 조건은 정해진 말만, 오름은 1~3곳이고 id·name이 데이터와 맞아야 한다', () => {
  const stop = (id, reason = '바다를 봐요.') => ({ id, name: oreums.find(o => o.id === id).name, reason });
  const ok = (course, answer = '조건이 모였어요!') => A.validateChatAnswer({ answer, course }, oreums);
  const good = { conditions: { transport: '렌터카', time: '반나절', who: '연인' }, stops: [stop(11), stop(12)] };
  const r = ok(good);
  assert.equal(r.ok, true);
  assert.deepEqual(r.course.stops.map(x => x.name), ['도두봉', '사라봉']);
  assert.equal(A.conditionLine(r.course.conditions), '렌터카 · 반나절 · 연인');
  assert.equal(A.conditionLine({ transport: '버스', time: null, who: '가족' }), '버스 · 시간 상관없음 · 가족');
  // 모르는 조건은 null이거나 빠져 있어도 된다
  assert.equal(ok({ stops: [stop(11)] }).ok, true);
  assert.equal(ok({ stops: [stop(11)] }).course.conditions.who, null);
  // 어긋나는 경우
  assert.match(ok({ ...good, conditions: { transport: '비행기' } }).error, /transport/);
  assert.match(ok({ ...good, conditions: { who: '회사 동료' } }).error, /who/);
  assert.match(ok({ ...good, stops: [] }).error, /1~3곳/);
  assert.match(ok({ ...good, stops: [stop(11), stop(12), stop(1), stop(2)] }).error, /1~3곳/);
  assert.match(ok({ ...good, stops: [{ id: 999, name: '없는오름', reason: 'x' }] }).error, /목록에 없어요/);
  assert.match(ok({ ...good, stops: [{ id: 11, name: '사라봉', reason: 'x' }] }).error, /name이/);
  assert.match(ok({ ...good, stops: [stop(11), stop(11)] }).error, /두 번/);
  assert.match(ok({ ...good, stops: [stop(11, '')] }).error, /reason/);
  assert.match(ok({ ...good, stops: [stop(11, '두 줄\n입니다')] }).error, /한 줄/);
  assert.match(ok({ ...good, stops: [stop(11, '가'.repeat(41))] }).error, /40자/);
  assert.match(ok('문자열').error, /course/);
  // course 없이 보내는 일반 답은 그대로 통과한다
  assert.deepEqual(A.validateChatAnswer({ answer: '저장된 정보에는 없어요.' }, oreums), { ok: true, answer: '저장된 정보에는 없어요.' });
  // 지난 말로 보낼 때 카드가 글로 풀려 나간다
  assert.equal(A.chatHistoryText({ role: 'bot', text: '안녕' }), '안녕');
  assert.equal(A.chatHistoryText({ role: 'bot', text: '짰어요.', course: r.course }), '짰어요. [보여 준 코스: 렌터카 · 반나절 · 연인 / 도두봉 → 사라봉]');
});

test('askHelper: 코스 카드가 있는 답은 course까지 돌려주고, 카드가 데이터와 안 맞으면 형식 오류다', async () => {
  const config = { provider: 'proxy', chatEndpoint: 'http://localhost:8787/api/chat' };
  const reply = body => async () => ({ ok: true, text: async () => JSON.stringify(body) });
  const good = { answer: '짰어요.', course: { conditions: { transport: '택시', time: '2시간', who: '혼자' }, stops: [{ id: 11, name: '도두봉', reason: '바다를 봐요.' }] } };
  const r = await A.askHelper({ config, message: '코스 짜 줘', oreums, fetchImpl: reply(good) });
  assert.equal(r.ok, true); assert.equal(r.course.stops[0].id, 11); assert.equal(r.course.conditions.transport, '택시');
  const bad = await A.askHelper({ config, message: '코스 짜 줘', oreums, fetchImpl: reply({ ...good, course: { ...good.course, stops: [{ id: 11, name: '사라봉', reason: 'x' }] } }) });
  assert.deepEqual(bad, { ok: false, reason: 'format' });
  const plain = await A.askHelper({ config, message: '질문', oreums, fetchImpl: reply({ answer: '저장된 정보에는 없어요.' }) });
  assert.deepEqual(plain, { ok: true, answer: '저장된 정보에는 없어요.' });
});
