import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as A from '../js/auth.js';
import { hashPassword, verifyPassword, createAuth } from '../server/auth.mjs';
import { startServer, isBlocked, ROOT } from '../server/ai-test-server.mjs';

const run = promisify(execFile);
const N = 1024;                       // 시험에서는 해시를 빠르게 (실제 서버는 16384)
const PW = 'sample-pass-2024';        // 시험용 값 (실제 비밀번호가 아니다)

async function tmpDir() { return fs.mkdtemp(path.join(os.tmpdir(), 'authtest-')); }
async function withDir(fn) { const d = await tmpDir(); try { await fn(d); } finally { await fs.rm(d, { recursive: true, force: true }); } }

// ── 규칙 ────────────────────────────────────────────────────────
test('가입 규칙: 아이디는 영어 소문자·숫자·_ 4~20자, 비밀번호는 8~64자, 대문자는 소문자로 맞춘다', () => {
  assert.deepEqual(A.validateId(' Abc_12 '), { ok: true, id: 'abc_12' });
  for (const bad of ['abc', 'a'.repeat(21), '한글아이디', 'ab cd', 'ab-cd', 'a@b.com', '']) assert.equal(A.validateId(bad).ok, false, bad);
  assert.equal(A.validatePassword('1234567').ok, false);
  assert.equal(A.validatePassword('12345678').ok, true);
  assert.equal(A.validatePassword('a'.repeat(65)).ok, false);
  assert.equal(A.validatePassword('abcd_1234', 'ABCD_1234').ok, false);   // 아이디와 같은 비밀번호
  assert.match(A.validatePassword('short').error, /8자/);
});

test('기록 규칙: 정한 코스와 취향 두 가지만, 모양이 맞아야 하고 이상한 글은 거른다', () => {
  const fixed = { names: ['도두봉', '사라봉'], start: '15:00', end: '16:40', transport: '버스' };
  assert.deepEqual(A.validateRecord('fixed', { ...fixed, extra: '들어오면 안 되는 칸' }).data, fixed);   // 정해진 칸만 남긴다
  assert.equal(A.validateRecord('prefs', { summary: '연인과 · 적당히 · 반나절 · 일출·노을' }).ok, true);
  assert.equal(A.validateRecord('chat', { summary: 'x' }).ok, false);
  assert.equal(A.validateRecord('fixed', { ...fixed, names: [] }).ok, false);
  assert.equal(A.validateRecord('fixed', { ...fixed, names: ['a', 'b', 'c', 'd', 'e'] }).ok, true);
  assert.equal(A.validateRecord('fixed', { ...fixed, names: ['a', 'b', 'c', 'd', 'e', 'f'] }).ok, false);
  assert.equal(A.validateRecord('fixed', { ...fixed, start: '3시' }).ok, false);
  assert.equal(A.validateRecord('fixed', { ...fixed, transport: '비행기' }).ok, false);
  assert.equal(A.validateRecord('prefs', { summary: 'x'.repeat(81) }).ok, false);
  assert.equal(A.validateRecord('prefs', { summary: '줄\n바꿈' }).ok, false);
  assert.equal(A.validateRecord('prefs', null).ok, false);
});

test('앱 쪽: 주소가 없으면 로그인을 안 쓴다, 실패는 쉬운 말로 알려 준다, 요청에는 쿠키를 함께 보낸다', async () => {
  assert.equal(A.isAuthConnected({ authEndpoint: '' }), false);
  assert.equal(A.isAuthConnected({}), false);
  assert.equal(A.isAuthConnected({ authEndpoint: 'http://evil.example/api' }), false);
  for (const ok of ['/api', 'http://localhost:8787/api', 'https://api.example.com']) assert.equal(A.isAuthConnected({ authEndpoint: ok }), true, ok);
  assert.deepEqual(await A.login({ authEndpoint: '' }, 'abcd', PW, { fetchImpl: () => { throw new Error('요청이 나가면 안 돼요'); } }), { ok: false, reason: 'off' });
  let seen;
  const fetchImpl = async (url, init) => { seen = { url, init }; return { ok: true, status: 200, json: async () => ({ id: 'abcd' }) }; };
  const r = await A.login({ authEndpoint: '/api/' }, 'abcd', PW, { fetchImpl });
  assert.equal(r.ok, true); assert.equal(seen.url, '/api/login'); assert.equal(seen.init.credentials, 'include');
  assert.deepEqual(JSON.parse(seen.init.body), { id: 'abcd', password: PW });
  const bad = await A.login({ authEndpoint: '/api' }, 'abcd', 'x', { fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ error: '아이디나 비밀번호가 맞지 않아요.' }) }) });
  assert.equal(A.authFailText(bad), '아이디나 비밀번호가 맞지 않아요.');
  const down = await A.me({ authEndpoint: '/api' }, { fetchImpl: async () => { throw new TypeError('fail'); } });
  assert.equal(down.reason, 'network'); assert.match(A.authFailText(down), /연결/);
  assert.equal(A.authFailText({ reason: 'off' }), '지금은 로그인을 쓸 수 없어요.');
});

// ── 비밀번호 해시 ─────────────────────────────────────────────────
test('비밀번호는 scrypt 해시로만 저장한다: 소금이 달라 같은 비밀번호도 값이 다르고, 원문은 어디에도 없다', async () => {
  const a = await hashPassword(PW, { N }), b = await hashPassword(PW, { N });
  assert.match(a, /^scrypt\$1024\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.notEqual(a, b);                       // 소금이 매번 다르다
  assert.ok(!a.includes(PW));
  assert.equal(await verifyPassword(PW, a), true);
  assert.equal(await verifyPassword(PW + 'x', a), false);
  assert.equal(await verifyPassword('', a), false);
  assert.equal(await verifyPassword(PW, 'plain-text-password'), false);       // 해시 모양이 아니면 거절
  assert.equal(await verifyPassword(PW, a.replace('scrypt', 'md5')), false);
  assert.equal(await verifyPassword('가나다라마바사아', await hashPassword('가나다라마바사아'.normalize('NFD'), { N })), true);   // 한글 조합 방식이 달라도 같은 비밀번호
});

// ── 저장소 ──────────────────────────────────────────────────────
test('가입: 아이디·해시·가입 시각만 JSON 파일에 남고(이름·전화번호·이메일 없음), 같은 아이디는 막는다', () => withDir(async dir => {
  const auth = createAuth({ dir, N });
  const r = await auth.signup('Test_User1', PW);
  assert.equal(r.ok, true); assert.equal(r.id, 'test_user1');
  const text = await fs.readFile(path.join(dir, 'users.json'), 'utf8');
  assert.ok(!text.includes(PW), '비밀번호 원문이 파일에 있으면 안 돼요');
  const db = JSON.parse(text);
  assert.deepEqual(Object.keys(db.users[0]).sort(), ['createdAt', 'id', 'passwordHash']);
  assert.match(db.users[0].passwordHash, /^scrypt\$/);
  assert.equal((await auth.signup('TEST_USER1', PW)).status, 409);          // 대소문자만 달라도 같은 아이디
  assert.equal((await auth.signup('abc', PW)).status, 400);
  assert.equal((await auth.signup('goodname', 'short')).status, 400);
  assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'users.json'), 'utf8')).users.length, 1);
}));

test('가입이 동시에 몰려도 파일이 깨지거나 사람이 빠지지 않는다', () => withDir(async dir => {
  const auth = createAuth({ dir, N });
  const rs = await Promise.all(Array.from({ length: 8 }, (_, i) => auth.signup(`user_${i}`, PW)));
  assert.ok(rs.every(r => r.ok));
  assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'users.json'), 'utf8')).users.length, 8);
}));

test('로그인: 맞으면 번호표를 주고, 틀리면 아이디가 없는지 비밀번호가 틀렸는지 알려 주지 않는다', () => withDir(async dir => {
  const auth = createAuth({ dir, N });
  await auth.signup('hana_kim', PW);
  const ok = await auth.login('HANA_KIM', PW);
  assert.equal(ok.ok, true); assert.match(ok.token, /^[0-9a-f]{64}$/);
  assert.equal(auth.sessionOf(ok.token), 'hana_kim');
  const wrongPw = await auth.login('hana_kim', 'another-pass-9'), noUser = await auth.login('nobody_x', PW), badId = await auth.login('x', PW);
  for (const r of [wrongPw, noUser, badId]) { assert.equal(r.ok, false); assert.equal(r.status, 401); }
  assert.equal(wrongPw.error, noUser.error); assert.equal(noUser.error, badId.error);
  assert.equal(auth.sessionOf('가짜번호표'), null);
  auth.endSession(ok.token); assert.equal(auth.sessionOf(ok.token), null);
}));

test('로그인 5번 실패하면 1분 동안 막고, 지나면 다시 된다. 번호표도 7일 뒤 만료된다', () => withDir(async dir => {
  let t = 1_000_000;
  const auth = createAuth({ dir, N, now: () => t });
  await auth.signup('lock_test', PW);
  for (let i = 0; i < 4; i++) assert.equal((await auth.login('lock_test', 'bad-pass-xyz', 'ip1')).status, 401);
  assert.equal((await auth.login('lock_test', 'bad-pass-xyz', 'ip1')).status, 401);    // 5번째 실패
  const locked = await auth.login('lock_test', PW, 'ip1');                              // 맞는 비밀번호여도 잠금
  assert.equal(locked.status, 429); assert.ok(locked.retryAfter > 0 && locked.retryAfter <= 60);
  assert.equal((await auth.login('lock_test', PW, 'ip2')).ok, true);                    // 다른 주소는 영향 없음
  t += 61_000;
  const back = await auth.login('lock_test', PW, 'ip1');
  assert.equal(back.ok, true);
  t += 7 * 24 * 3600 * 1000 + 1;
  assert.equal(auth.sessionOf(back.token), null);
}));

test('기록: 로그인한 사람마다 따로 쌓이고, 최근 것이 먼저이며, 50개를 넘으면 오래된 것부터 지운다', () => withDir(async dir => {
  const auth = createAuth({ dir, N });
  const rec = (i) => ({ names: ['도두봉'], start: '15:00', end: '15:40', transport: '렌터카', _: i });
  assert.equal((await auth.addRecord('hana_kim', 'prefs', { summary: '혼자 · 가볍게' })).ok, true);
  assert.equal((await auth.addRecord('hana_kim', 'fixed', rec(0))).ok, true);
  assert.equal((await auth.addRecord('jun_lee', 'prefs', { summary: '가족과' })).ok, true);
  const mine = await auth.listRecords('hana_kim');
  assert.deepEqual(mine.map(r => r.kind), ['fixed', 'prefs']);
  assert.equal((await auth.listRecords('jun_lee')).length, 1);
  assert.deepEqual(await auth.listRecords('nobody'), []);
  assert.equal((await auth.addRecord('hana_kim', 'chat', { summary: 'x' })).status, 400);
  for (let i = 0; i < 60; i++) await auth.addRecord('many_rec', 'prefs', { summary: `기록 ${i}` });
  const many = await auth.listRecords('many_rec');
  assert.equal(many.length, 50); assert.equal(many[0].data.summary, '기록 59'); assert.equal(many.at(-1).data.summary, '기록 10');
  assert.deepEqual(Object.keys(JSON.parse(await fs.readFile(path.join(dir, 'records.json'), 'utf8'))).sort(), ['hana_kim', 'jun_lee', 'many_rec']);
}));

// ── HTTP ────────────────────────────────────────────────────────
async function withServer(fn) {
  const dir = await tmpDir(), dataDir = await tmpDir();
  const server = await startServer({ port: 0, dir, dataDir, authOptions: { N } });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (route, { method = 'POST', body, cookie, headers = {} } = {}) => fetch(base + route, {
    method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  try { await fn({ base, call, dataDir, server }); } finally { await new Promise(r => server.close(r)); await fs.rm(dir, { recursive: true, force: true }); await fs.rm(dataDir, { recursive: true, force: true }); }
}
const cookieFrom = res => (res.headers.get('set-cookie') || '').split(';')[0];

test('시험 서버: 가입하면 HttpOnly·SameSite=Strict 쿠키를 주고, 그 쿠키로만 내 정보를 볼 수 있다', () => withServer(async ({ call, dataDir }) => {
  assert.equal((await call('/api/me', { method: 'GET' })).status, 401);
  const r = await call('/api/signup', { body: { id: 'Test_Http1', password: PW, name: '홍길동', phone: '010-0000-0000', email: 'a@b.c' } });
  assert.equal(r.status, 201); assert.deepEqual(await r.json(), { id: 'test_http1' });
  const setCookie = r.headers.get('set-cookie');
  assert.match(setCookie, /^jeju_sid=[0-9a-f]{64};/); assert.match(setCookie, /HttpOnly/); assert.match(setCookie, /SameSite=Strict/); assert.match(setCookie, /Path=\//);
  const cookie = cookieFrom(r);
  const me = await call('/api/me', { method: 'GET', cookie });
  assert.deepEqual(await me.json(), { id: 'test_http1' });
  // 이름·전화번호·이메일은 받지도, 저장하지도 않는다
  const text = await fs.readFile(path.join(dataDir, 'users.json'), 'utf8');
  for (const leaked of ['홍길동', '010-0000', 'a@b.c', PW]) assert.ok(!text.includes(leaked), `${leaked} 가 파일에 있어요`);
  assert.deepEqual(Object.keys(JSON.parse(text).users[0]).sort(), ['createdAt', 'id', 'passwordHash']);
  assert.equal((await call('/api/signup', { body: { id: 'test_http1', password: PW } })).status, 409);
}));

test('시험 서버: 로그인 실패는 같은 말로 알리고 쿠키를 주지 않으며, 로그아웃하면 번호표가 사라진다', () => withServer(async ({ call }) => {
  await call('/api/signup', { body: { id: 'login_http', password: PW } });
  const wrong = await call('/api/login', { body: { id: 'login_http', password: 'wrong-pass-123' } });
  const nobody = await call('/api/login', { body: { id: 'no_such_user', password: PW } });
  assert.equal(wrong.status, 401); assert.equal(nobody.status, 401);
  assert.equal((await wrong.json()).error, (await nobody.json()).error);
  assert.equal(wrong.headers.get('set-cookie'), null);
  const ok = await call('/api/login', { body: { id: 'LOGIN_HTTP', password: PW } });
  assert.equal(ok.status, 200);
  const cookie = cookieFrom(ok);
  assert.equal((await call('/api/me', { method: 'GET', cookie })).status, 200);
  const out = await call('/api/logout', { body: {}, cookie });
  assert.equal(out.status, 200); assert.match(out.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await call('/api/me', { method: 'GET', cookie })).status, 401);          // 옛 번호표는 더 이상 안 된다
}));

test('시험 서버: 다른 사이트에서 온 요청·JSON이 아닌 요청·너무 큰 요청·이상한 방법은 거절한다', () => withServer(async ({ call, base }) => {
  const body = { id: 'cors_test', password: PW };
  assert.equal((await call('/api/signup', { body, headers: { Origin: 'http://evil.example' } })).status, 403);
  assert.equal((await call('/api/signup', { body: 'id=a&password=b', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })).status, 415);
  assert.equal((await call('/api/signup', { body: { ...body, pad: 'x'.repeat(3000) } })).status, 413);
  assert.equal((await call('/api/signup', { body: '{깨진 JSON' })).status, 400);
  assert.equal((await call('/api/signup', { body: '[1,2]' })).status, 400);
  assert.equal((await call('/api/login', { method: 'GET' })).status, 405);
  assert.equal((await call('/api/me', { body: {} })).status, 405);
  // 같은 출처(내 컴퓨터 주소)에서 온 요청은 된다
  assert.equal((await call('/api/signup', { body, headers: { Origin: base } })).status, 201);
}));

test('시험 서버: 기록은 로그인한 사람만 남기고 볼 수 있다 (로그인 없이 쓰면 서버에 아무것도 남지 않는다)', () => withServer(async ({ call, dataDir }) => {
  const fixed = { names: ['도두봉', '사라봉'], start: '15:00', end: '16:40', transport: '렌터카' };
  assert.equal((await call('/api/records', { body: { kind: 'fixed', data: fixed } })).status, 401);
  assert.equal((await call('/api/records', { method: 'GET' })).status, 401);
  await assert.rejects(fs.access(path.join(dataDir, 'records.json')));                    // 거절된 요청은 아무 파일도 만들지 않는다
  const cookie = cookieFrom(await call('/api/signup', { body: { id: 'rec_http1', password: PW } }));
  assert.equal((await call('/api/records', { body: { kind: 'fixed', data: fixed }, cookie })).status, 201);
  assert.equal((await call('/api/records', { body: { kind: 'prefs', data: { summary: '연인과 · 적당히' } }, cookie })).status, 201);
  assert.equal((await call('/api/records', { body: { kind: 'chat', data: {} }, cookie })).status, 400);
  const list = (await (await call('/api/records', { method: 'GET', cookie })).json()).records;
  assert.deepEqual(list.map(r => r.kind), ['prefs', 'fixed']);
  assert.ok(list.every(r => !r.at.includes('undefined')));
  // 다른 사람의 기록은 보이지 않는다
  const other = cookieFrom(await call('/api/signup', { body: { id: 'rec_http2', password: PW } }));
  assert.deepEqual((await (await call('/api/records', { method: 'GET', cookie: other })).json()).records, []);
}));

test('시험 서버: .data 폴더는 밖으로 내보내지 않고, /config.js는 로그인 주소를 알려 주며, 저장소의 config.js는 로그인을 안 쓴다', async () => {
  for (const f of ['.data/users.json', '.data/records.json', '.data']) assert.equal(isBlocked(f), true, f);
  assert.equal(isBlocked('js/auth.js'), false);
  assert.match(await fs.readFile(path.join(ROOT, 'config.js'), 'utf8'), /authEndpoint: ''/);
  await withServer(async ({ base }) => {
    assert.match(await (await fetch(`${base}/config.js`)).text(), /authEndpoint: '\/api'/);
    assert.equal((await fetch(`${base}/.data/users.json`)).status, 404);
    assert.equal((await fetch(`${base}/server/auth.mjs`)).status, 404);
  });
});

test('.gitignore: 가입자·기록이 든 .data/ 는 GitHub에 올라가지 않는다 (앱이 쓰는 js/auth.js는 올라간다)', async () => {
  const ignored = async f => { try { await run('git', ['check-ignore', '-q', f], { cwd: ROOT }); return true; } catch (e) { if (e.code === 1) return false; throw e; } };
  for (const f of ['.data/users.json', '.data/records.json', '.data/test-account.json']) assert.equal(await ignored(f), true, f);
  for (const f of ['js/auth.js', 'server/auth.mjs', 'config.js']) assert.equal(await ignored(f), false, f);
  const tracked = (await run('git', ['ls-files', '.data'], { cwd: ROOT })).stdout.trim();
  assert.equal(tracked, '', '.data 안의 파일이 git에 올라가 있어요');
});
