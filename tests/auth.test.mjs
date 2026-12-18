import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as A from '../js/auth.js';
import { startServer, isBlocked, ROOT } from '../server/ai-test-server.mjs';

const run = promisify(execFile);
const PW = 'sample-pass-2024';                       // 시험용 값 (실제 비밀번호가 아니다)
const CFG = { supabaseUrl: 'https://example-project.supabase.co', supabaseKey: 'sb_publishable_TESTKEY0123456789' };   // 가짜 주소·가짜 공개 키

// 브라우저 저장소 흉내: 무엇을 썼는지 세어 본다
function fakeStorage() {
  const m = new Map(), log = { set: 0, remove: 0 };
  return { log, m, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { log.set++; m.set(k, String(v)); }, removeItem: k => { log.remove++; m.delete(k); } };
}
// Supabase 흉내: 들어온 요청을 모으고, 줄 답을 순서대로 돌려준다
function fakeFetch(...answers) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : undefined });
    const a = answers.shift() ?? { status: 200, body: {} };
    return { ok: a.status < 400, status: a.status, json: async () => { if (a.body === undefined) throw new Error('본문 없음'); return a.body; } };
  };
  fn.calls = calls; return fn;
}
const sessionBody = (id = 'abcd', extra = {}) => ({ access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600, user: { email: `${id}@users.invalid` }, ...extra });
const FIXED = { names: ['도두봉', '사라봉'], start: '15:00', end: '16:40', transport: '버스' };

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
  assert.deepEqual(A.validateRecord('fixed', { ...FIXED, extra: '들어오면 안 되는 칸' }).data, FIXED);   // 정해진 칸만 남긴다
  assert.equal(A.validateRecord('prefs', { summary: '연인과 · 적당히 · 반나절 · 일출·노을' }).ok, true);
  assert.equal(A.validateRecord('chat', { summary: 'x' }).ok, false);
  assert.equal(A.validateRecord('fixed', { ...FIXED, names: [] }).ok, false);
  assert.equal(A.validateRecord('fixed', { ...FIXED, names: ['a', 'b', 'c', 'd', 'e'] }).ok, true);
  assert.equal(A.validateRecord('fixed', { ...FIXED, names: ['a', 'b', 'c', 'd', 'e', 'f'] }).ok, false);
  assert.equal(A.validateRecord('fixed', { ...FIXED, start: '3시' }).ok, false);
  assert.equal(A.validateRecord('fixed', { ...FIXED, transport: '비행기' }).ok, false);
  assert.equal(A.validateRecord('prefs', { summary: 'x'.repeat(81) }).ok, false);
  assert.equal(A.validateRecord('prefs', { summary: '줄\n바꿈' }).ok, false);
  assert.equal(A.validateRecord('prefs', null).ok, false);
});

// ── 연결: 공개용 키만 ────────────────────────────────────────────
test('연결: 주소와 공개용 키가 있어야 로그인을 쓰고, 비밀 키가 들어 있으면 쓰지 않는다', () => {
  assert.equal(A.isAuthConnected({}), false);
  assert.equal(A.isAuthConnected({ supabaseUrl: '', supabaseKey: '' }), false);
  assert.equal(A.isAuthConnected({ supabaseUrl: CFG.supabaseUrl }), false);            // 키 없음
  assert.equal(A.isAuthConnected({ supabaseKey: CFG.supabaseKey }), false);            // 주소 없음
  assert.equal(A.isAuthConnected({ ...CFG, supabaseUrl: 'http://evil.example' }), false);
  assert.equal(A.isAuthConnected(CFG), true);
  assert.equal(A.isAuthConnected({ ...CFG, supabaseUrl: 'http://localhost:54321' }), true);
  const jwt = role => `h.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.s`;
  assert.equal(A.looksSecret('sb_secret_ABCDEFGHIJKLMNOPQRSTUV'), true);
  assert.equal(A.looksSecret(jwt('service_role')), true);
  assert.equal(A.looksSecret(jwt('anon')), false);
  assert.equal(A.looksSecret(CFG.supabaseKey), false);
  assert.equal(A.isAuthConnected({ ...CFG, supabaseKey: 'sb_secret_ABCDEFGHIJKLMNOPQRSTUV' }), false);
  assert.equal(A.isAuthConnected({ ...CFG, supabaseKey: jwt('service_role') + 'x'.repeat(20) }), false);
});

test('저장소 파일에는 비밀 키가 없다: config.js의 키는 비어 있거나 공개용이고, 올라가는 파일 어디에도 secret 키 모양이 없다', async () => {
  const { AI_CONFIG } = await import('../config.js');
  assert.equal(A.looksSecret(AI_CONFIG.supabaseKey), false);
  assert.ok(!AI_CONFIG.supabaseKey || A.isAuthConnected(AI_CONFIG), '키가 들어 있다면 쓸 수 있는 공개용이어야 해요');
  const files = (await run('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT })).stdout.split('\n').filter(f => /\.(js|mjs|html|json|md|sql|txt)$/.test(f));
  for (const f of files) {
    if (f === 'tests/auth.test.mjs') continue;   // 이 파일은 '모양'을 시험하려고 가짜 문자열을 가진다
    const text = await fs.readFile(path.join(ROOT, f), 'utf8').catch(() => '');
    assert.ok(!/sb_secret_[A-Za-z0-9_-]{10,}/.test(text), `${f}에 secret 키 모양이 있어요`);
    for (const m of text.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.([A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g)) {
      assert.ok(!A.looksSecret(`h.${m[1]}.s`), `${f}에 service_role 키 모양이 있어요`);
    }
  }
});

// ── 가입·로그인 요청 ─────────────────────────────────────────────
test('가입: 아이디를 가짜 이메일로 바꿔 보내고, 공개 키는 apikey 칸에만 넣으며, 로그인 표만 저장소에 둔다 (비밀번호는 두지 않는다)', async () => {
  const storage = fakeStorage(), fetchImpl = fakeFetch({ status: 200, body: sessionBody('abcd') });
  const r = await A.signup(CFG, 'AbCd', PW, { fetchImpl, storage });
  assert.deepEqual(r.data, { id: 'abcd' });
  const c = fetchImpl.calls[0];
  assert.equal(c.url, 'https://example-project.supabase.co/auth/v1/signup');
  assert.deepEqual(c.body, { email: 'abcd@users.invalid', password: PW });
  assert.equal(c.init.headers.apikey, CFG.supabaseKey);
  assert.equal(c.init.headers.Authorization, undefined);            // 공개 키는 Authorization에 쓰지 않는다
  const saved = storage.getItem(A.SESSION_KEY);
  assert.ok(saved.includes('access-1'));
  assert.ok(![...storage.m.values()].some(v => v.includes(PW)), '비밀번호가 저장소에 남았어요');
});

test('로그인: 틀린 비밀번호와 없는 아이디는 같은 말로 알리고 표를 만들지 않으며, 가입은 중복·약한 비밀번호·이메일 확인 켜짐을 쉬운 말로 알린다', async () => {
  const storage = fakeStorage();
  const wrong = await A.login(CFG, 'abcd', 'x', { storage, fetchImpl: fakeFetch({ status: 400, body: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' } }) });
  const unknown = await A.login(CFG, 'nobody', 'x', { storage, fetchImpl: fakeFetch({ status: 400, body: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' } }) });
  assert.equal(A.authFailText(wrong), '아이디나 비밀번호가 맞지 않아요.');
  assert.equal(A.authFailText(unknown), A.authFailText(wrong));
  assert.equal(storage.m.size, 0);
  const dup = await A.signup(CFG, 'abcd', PW, { storage, fetchImpl: fakeFetch({ status: 422, body: { error_code: 'user_already_exists' } }) });
  assert.equal(A.authFailText(dup), '이미 있는 아이디예요.');
  const weak = await A.signup(CFG, 'abcd', PW, { storage, fetchImpl: fakeFetch({ status: 422, body: { error_code: 'weak_password' } }) });
  assert.match(A.authFailText(weak), /쉬워요/);
  const limited = await A.login(CFG, 'abcd', 'x', { storage, fetchImpl: fakeFetch({ status: 429, body: { error_code: 'over_request_rate_limit' } }) });
  assert.match(A.authFailText(limited), /조금 뒤에/);
  const confirmOn = await A.signup(CFG, 'abcd', PW, { storage, fetchImpl: fakeFetch({ status: 200, body: { user: { email: 'abcd@users.invalid' } } }) });   // 이메일 확인이 켜져 있으면 표 없이 온다
  assert.equal(confirmOn.ok, false); assert.match(A.authFailText(confirmOn), /이메일 확인/);
  assert.equal(storage.m.size, 0);
  const down = await A.login(CFG, 'abcd', 'x', { storage, fetchImpl: async () => { throw new TypeError('fail'); } });
  assert.equal(down.reason, 'network'); assert.match(A.authFailText(down), /연결/);
  assert.equal(A.authFailText({ reason: 'off' }), '지금은 로그인을 쓸 수 없어요.');
});

test('로그인 없이 쓰기: 주소가 없으면 요청이 나가지 않고, 로그인한 적 없으면 저장소에 아무것도 쓰지 않고 기록 요청도 보내지 않는다', async () => {
  const never = () => { throw new Error('요청이 나가면 안 돼요'); };
  assert.deepEqual(await A.login({}, 'abcd', PW, { fetchImpl: never }), { ok: false, reason: 'off' });
  const storage = fakeStorage();
  const me = await A.me(CFG, { fetchImpl: never, storage });
  assert.equal(me.status, 401);
  assert.equal((await A.saveRecord(CFG, 'fixed', FIXED, { fetchImpl: never, storage })).status, 401);
  assert.equal((await A.listRecords(CFG, { fetchImpl: never, storage })).status, 401);
  assert.deepEqual(storage.log, { set: 0, remove: 0 });
  assert.equal(storage.m.size, 0);
});

// ── 기록 ────────────────────────────────────────────────────────
async function loggedIn() {   // 로그인된 상태의 저장소를 만든다
  const storage = fakeStorage();
  await A.login(CFG, 'abcd', PW, { storage, fetchImpl: fakeFetch({ status: 200, body: sessionBody('abcd') }) });
  return storage;
}

test('기록 저장: 로그인한 표로 보내고, 정해진 칸만 담고, 모양이 틀리면 요청을 보내지 않는다', async () => {
  const storage = await loggedIn(), fetchImpl = fakeFetch({ status: 201, body: undefined });
  const r = await A.saveRecord(CFG, 'fixed', { ...FIXED, extra: '버려져야 해요' }, { fetchImpl, storage });
  assert.equal(r.ok, true);
  const c = fetchImpl.calls[0];
  assert.equal(c.url, 'https://example-project.supabase.co/rest/v1/records');
  assert.equal(c.init.method, 'POST');
  assert.equal(c.init.headers.Authorization, 'Bearer access-1');
  assert.equal(c.init.headers.apikey, CFG.supabaseKey);
  assert.deepEqual(c.body, { kind: 'fixed', data: FIXED });          // user_id는 보내지 않는다 (DB가 로그인한 사람으로 채운다)
  const bad = await A.saveRecord(CFG, 'chat', { summary: 'x' }, { fetchImpl: () => { throw new Error('나가면 안 돼요'); }, storage });
  assert.equal(bad.ok, false); assert.equal(bad.status, 400);
});

test('기록 목록: 최근 것이 먼저, 앱이 쓰는 모양(at·kind·data)으로 바꿔 준다', async () => {
  const storage = await loggedIn();
  const fetchImpl = fakeFetch({ status: 200, body: [{ kind: 'prefs', data: { summary: 'a' }, created_at: '2026-12-18T10:00:00Z' }, { kind: 'fixed', data: FIXED, created_at: '2026-12-17T09:00:00Z' }] });
  const r = await A.listRecords(CFG, { fetchImpl, storage });
  assert.deepEqual(r.data.records.map(x => [x.kind, x.at]), [['prefs', '2026-12-18T10:00:00Z'], ['fixed', '2026-12-17T09:00:00Z']]);
  const u = fetchImpl.calls[0].url;
  assert.match(u, /order=created_at\.desc/); assert.match(u, /limit=50/);
  assert.ok(!/user_id/.test(u), '남의 것을 거르는 일은 화면이 아니라 DB 규칙이 한다');
});

test('로그인 표: 곧 끝나면 새로 받고, 새로 받지 못하면 로그아웃된 것으로 보며, 서버가 401이라 하면 표를 지운다', async () => {
  const storage = await loggedIn();
  const late = () => Date.now() + 3600 * 1000;                       // 한 시간 뒤: 표가 끝난 때
  const refreshed = fakeFetch({ status: 200, body: sessionBody('abcd', { access_token: 'access-2', refresh_token: 'refresh-2' }) }, { status: 200, body: { email: 'abcd@users.invalid' } });
  const me = await A.me(CFG, { fetchImpl: refreshed, storage, now: late });
  assert.deepEqual(me.data, { id: 'abcd' });
  assert.match(refreshed.calls[0].url, /grant_type=refresh_token/);
  assert.deepEqual(refreshed.calls[0].body, { refresh_token: 'refresh-1' });
  assert.equal(refreshed.calls[1].init.headers.Authorization, 'Bearer access-2');
  assert.ok(storage.getItem(A.SESSION_KEY).includes('access-2'));

  const refused = fakeFetch({ status: 400, body: { error_code: 'refresh_token_not_found' } });
  const gone = await A.me(CFG, { fetchImpl: refused, storage, now: () => Date.now() + 2 * 3600 * 1000 });
  assert.equal(gone.status, 401); assert.equal(storage.m.size, 0);

  const s2 = await loggedIn();
  const r401 = await A.listRecords(CFG, { fetchImpl: fakeFetch({ status: 401, body: { code: 'PGRST301', message: 'JWT expired' } }), storage: s2 });
  assert.equal(r401.status, 401); assert.equal(s2.m.size, 0);
});

test('로그아웃: 서버가 답하지 않아도 이 브라우저의 로그인 표는 바로 지워지고, 이 기기에서만 로그아웃한다', async () => {
  const storage = await loggedIn();
  const f = fakeFetch({ status: 204, body: undefined });
  assert.equal((await A.logout(CFG, { fetchImpl: f, storage })).ok, true);
  assert.equal(storage.m.size, 0);
  assert.match(f.calls[0].url, /\/auth\/v1\/logout\?scope=local$/);
  const s2 = await loggedIn();
  assert.equal((await A.logout(CFG, { fetchImpl: async () => { throw new TypeError('fail'); }, storage: s2 })).ok, true);
  assert.equal(s2.m.size, 0);
});

// ── DB 표와 접근 규칙 (supabase/schema.sql) ──────────────────────
test('접근 규칙(schema.sql): 두 표 모두 RLS를 켜고, 로그인 안 한 사람에겐 권한이 없으며, 내 것만 보고·넣고·지운다 (고치기는 없다)', async () => {
  const sql = await fs.readFile(path.join(ROOT, 'supabase', 'schema.sql'), 'utf8');
  const code = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  for (const t of ['profiles', 'records']) {
    assert.match(code, new RegExp(`alter table public\\.${t}\\s+enable row level security`), `${t} RLS`);
    assert.match(code, new RegExp(`revoke all on public\\.${t}\\s+from anon, authenticated`), `${t} 권한 회수`);
  }
  assert.ok(!/grant [^;]*\bto anon\b/i.test(code), 'anon에게 준 권한이 있어요');
  assert.ok(!/\bto public\b|using \(true\)|with check \(true\)/i.test(code), '모두에게 열린 규칙이 있어요');
  const policies = [...code.matchAll(/create policy (\w+) on public\.(\w+)\s+for (\w+) to (\w+)\s+(using|with check) \(([^;]+)\);/g)];
  assert.deepEqual(policies.map(p => `${p[2]}:${p[3]}`).sort(), ['profiles:select', 'records:delete', 'records:insert', 'records:select']);
  for (const p of policies) {
    assert.equal(p[4], 'authenticated');
    assert.match(p[6], /(select auth\.uid\(\))/, `${p[1]}은 로그인한 사람의 번호와 맞춰 봐야 해요`);
  }
  assert.ok(!/for update/i.test(code), '고치기 규칙은 없어야 해요');
  assert.match(code, /grant select\s+on public\.profiles to authenticated/);
  assert.match(code, /grant select, insert, delete on public\.records\s+to authenticated/);
});

test('DB 한도(schema.sql): 종류 두 가지, 2000자, 아이디 규칙, 사람당 50개, 비밀번호·이메일 칸은 없다', async () => {
  const sql = await fs.readFile(path.join(ROOT, 'supabase', 'schema.sql'), 'utf8');
  const code = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  assert.match(code, /kind\s+text not null check \(kind in \('fixed', 'prefs'\)\)/);
  assert.match(code, /length\(data::text\) <= 2000/);
  assert.match(code, /username\s+text not null unique check \(username ~ '\^\[a-z0-9_\]\{4,20\}\$'\)/);
  assert.match(code, /offset 50/);
  assert.match(code, /create trigger on_auth_user_created after insert on auth\.users/);
  assert.match(code, /create trigger records_trim after insert on public\.records/);
  assert.match(code, /user_id\s+uuid not null default auth\.uid\(\)/);       // 주인은 로그인한 사람으로 DB가 채운다
  assert.ok(!/\b(password|email|phone|name)\b\s+text/i.test(code.replace(/split_part\(new\.email[^)]*\)/, '').replace(/new\.email/g, '')), '비밀번호·이메일·이름·전화번호 칸이 있어요');
  assert.match(code, /revoke all on function public\.handle_new_user\(\) from public, anon, authenticated/);
  assert.match(code, /revoke all on function public\.trim_records\(\) from public, anon, authenticated/);
});

// ── 시험 서버와 .gitignore ───────────────────────────────────────
async function withServer(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'authtest-'));
  const server = await startServer({ port: 0, dir });
  try { await fn(`http://127.0.0.1:${server.address().port}`); } finally { await new Promise(r => server.close(r)); await fs.rm(dir, { recursive: true, force: true }); }
}

test('시험 서버: 로그인은 하지 않고(Supabase가 한다), 점 폴더와 server 폴더는 내보내지 않으며, /config.js에는 Supabase 칸이 있고 서버 주소 칸은 없다', async () => {
  for (const f of ['.data/users.json', '.data', '.env', 'server/ai-test-server.mjs']) assert.equal(isBlocked(f), true, f);
  assert.equal(isBlocked('js/auth.js'), false);
  assert.equal(isBlocked('supabase/schema.sql'), false);       // 표 만드는 SQL은 비밀이 없다
  await withServer(async base => {
    const cfg = await (await fetch(`${base}/config.js`)).text();
    assert.match(cfg, /supabaseUrl:/); assert.match(cfg, /supabaseKey:/); assert.ok(!/authEndpoint/.test(cfg));
    for (const route of ['/api/signup', '/api/me', '/api/records']) assert.equal((await fetch(base + route)).status, 404, route);   // 옛 로그인 주소는 없다
    assert.equal((await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 405);   // 이 서버는 더 이상 로그인을 받지 않는다 (GET·HEAD만 받는다)
    assert.equal((await fetch(`${base}/server/ai-test-server.mjs`)).status, 404);
  });
});

test('.gitignore: .data/ 는 GitHub에 올라가지 않는다 (앱이 쓰는 js/auth.js와 표 SQL은 올라간다)', async () => {
  const ignored = async f => { try { await run('git', ['check-ignore', '-q', f], { cwd: ROOT }); return true; } catch (e) { if (e.code === 1) return false; throw e; } };
  for (const f of ['.data/users.json', '.data/test-account.json']) assert.equal(await ignored(f), true, f);
  for (const f of ['js/auth.js', 'config.js', 'supabase/schema.sql']) assert.equal(await ignored(f), false, f);
  const tracked = (await run('git', ['ls-files', '.data'], { cwd: ROOT })).stdout.trim();
  assert.equal(tracked, '', '.data 안의 파일이 git에 올라가 있어요');
});
