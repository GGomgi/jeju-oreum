import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as A from '../js/ai.js';
import { AI_CONFIG } from '../config.js';

const oreums = JSON.parse(await readFile(new URL('../oreums.json', import.meta.url), 'utf8'));
const prefs = { who: '커플', walk: 60, time: 240, scene: 'sun' };
const ON = { provider: 'proxy', endpoint: 'https://example.com/api/recommend', timeoutMs: 50, systemPromptPath: 'x.md' };
const loadPrompt = async () => '시스템 지시';
const good = { recommendations: [4, 10, 11].map(id => ({ id, reason: `이유 ${id}`, course: `코스 ${id}. 천천히 다녀와요.` })) };
const reply = (body, status = 200) => async () => ({ ok: status < 400, status, text: async () => typeof body === 'string' ? body : JSON.stringify(body) });
const run = (config, fetchImpl) => A.getRecommendations({ config, prefs, oreums, transport: '렌터카', weather: 'rain', fetchImpl, loadPrompt });

test('설정: 지금은 연결 안 함이고, 키·비밀번호 같은 항목이 없다', () => {
  assert.equal(AI_CONFIG.provider, 'none');
  assert.equal(A.isAiConnected(AI_CONFIG), false);
  assert.equal(AI_CONFIG.endpoint, '');
  assert.ok(!Object.keys(AI_CONFIG).some(k => /key|token|secret|password/i.test(k)));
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
  assert.deepEqual(r.items.map(i => i.o.name), [oreums.find(o => o.id === 4).name, oreums.find(o => o.id === 10).name, oreums.find(o => o.id === 11).name]);
});

test('답 검사: 틀린 모양은 모두 걸러 낸다', () => {
  const bad = x => A.validateAnswer(x, oreums).ok;
  const mk = list => ({ recommendations: list });
  const one = id => ({ id, reason: '이유', course: '코스' });
  assert.equal(bad(null), false);
  assert.equal(bad({}), false);
  assert.equal(bad(mk([one(1), one(2)])), false);                       // 2곳
  assert.equal(bad(mk([one(1), one(2), one(3), one(4)])), false);       // 4곳
  assert.equal(bad(mk([one(1), one(2), one(999)])), false);             // 목록에 없는 id
  assert.equal(bad(mk([one(1), one(2), one(2)])), false);               // 중복
  assert.equal(bad(mk([one(1), one(2), { ...one(3), reason: '' }])), false);
  assert.equal(bad(mk([one(1), one(2), { ...one(3), reason: '두 줄\n입니다' }])), false);
  assert.equal(bad(mk([one(1), one(2), { ...one(3), reason: 'ㄱ'.repeat(A.REASON_MAX + 1) }])), false);
  assert.equal(bad(mk([one(1), one(2), { ...one(3), course: '' }])), false);
  assert.equal(bad(mk([one(1), one(2), { ...one(3), course: 'ㄱ'.repeat(A.COURSE_MAX + 1) }])), false);
  assert.equal(bad(mk([one(1), one(2), { id: '3', reason: '이유', course: '코스' }])), false);   // id가 글자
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
    '목록에 없는 오름': reply({ recommendations: [1, 2, 999].map(id => ({ id, reason: 'a', course: 'b' })) }),
    '2곳만': reply({ recommendations: [1, 2].map(id => ({ id, reason: 'a', course: 'b' })) }),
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
