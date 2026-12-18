// 가입·로그인·기록 (시험 서버용, 패키지 설치 없음 — Node 기본 기능만 사용)
//
//   가입자와 기록은 서버 폴더의 JSON 파일에 저장한다 (브라우저에는 저장하지 않는다)
//     .data/users.json    { users: [ { id, passwordHash, createdAt } ] }   ← 비밀번호 원문은 어디에도 없다
//     .data/records.json  { "<id>": [ { at, kind, data } ] }                ← 정한 코스·취향 기록 (사람마다 최근 50개)
//   두 파일이 든 .data/ 폴더는 .gitignore에 있어서 GitHub에 올라가지 않고, 시험 서버도 이 폴더를 밖으로 내보내지 않는다.
//
//   비밀번호: scrypt(소금 16바이트 + 느린 해시)로 해시해서 저장한다. 해시는 되돌릴 수 없고, 같은 비밀번호도 사람마다 값이 다르다.
//   로그인 상태: 서버가 무작위 번호표(세션)를 만들어 쿠키(HttpOnly, SameSite=Strict)로 준다. 번호표는 서버 메모리에만 있다.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { validateId, validatePassword, validateRecord, RECORDS_MAX } from '../js/auth.js';

// ── 비밀번호 해시 ────────────────────────────────────────────────
const KEYLEN = 64;
const scrypt = (pw, salt, N) => new Promise((ok, fail) =>
  crypto.scrypt(pw.normalize('NFC'), salt, KEYLEN, { N, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? fail(e) : ok(k))));

// "scrypt$N$r$p$소금$해시" 한 줄로 저장한다. (소금은 매번 새로 뽑는다)
export async function hashPassword(pw, { N = 16384 } = {}) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, N);
  return ['scrypt', N, 8, 1, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(pw, stored) {
  const [alg, N, r, p, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt' || r !== '8' || p !== '1' || !salt || !hash || !Number.isInteger(Number(N))) return false;
  const want = Buffer.from(hash, 'base64');
  const key = await scrypt(pw, Buffer.from(salt, 'base64'), Number(N));
  return key.length === want.length && crypto.timingSafeEqual(key, want);
}

// ── 저장소 + 로그인 상태 ──────────────────────────────────────────
export const COOKIE = 'jeju_sid';
const MSG = {
  badLogin: '아이디나 비밀번호가 맞지 않아요.',
  exists: '이미 있는 아이디예요.',
  locked: '로그인에 여러 번 실패했어요. 잠시 뒤에 다시 해 주세요.',
  needLogin: '로그인이 필요해요.',
};

export function createAuth({ dir, now = () => Date.now(), N = 16384, sessionMs = 7 * 24 * 3600 * 1000, maxFails = 5, lockMs = 60 * 1000 } = {}) {
  const usersFile = path.join(dir, 'users.json'), recordsFile = path.join(dir, 'records.json');
  const sessions = new Map();   // 번호표 → { id, exp }   (서버 메모리에만 있다)
  const fails = new Map();      // "주소|아이디" → { n, until }
  let chain = Promise.resolve();   // 파일을 고치는 일은 한 번에 하나씩
  const queue = fn => (chain = chain.then(fn, fn));

  const readJson = async (file, fallback) => { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; } };
  const writeJson = async (file, data) => {
    await fs.mkdir(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
    await fs.rename(tmp, file);   // 쓰다 끊겨도 반쪽짜리 파일이 남지 않게
  };
  let dummyHash;   // 없는 아이디로 로그인해도 같은 시간이 걸리게 하는 가짜 해시

  const startSession = id => { const token = crypto.randomBytes(32).toString('hex'); sessions.set(token, { id, exp: now() + sessionMs }); return token; };
  const sessionOf = token => {
    const s = token && sessions.get(token);
    if (!s) return null;
    if (s.exp <= now()) { sessions.delete(token); return null; }
    return s.id;
  };

  return {
    sessionMs,
    sessionOf,
    endSession: token => sessions.delete(token),

    async signup(rawId, password) {
      const i = validateId(rawId); if (!i.ok) return { ok: false, status: 400, error: i.error };
      const p = validatePassword(password, i.id); if (!p.ok) return { ok: false, status: 400, error: p.error };
      const passwordHash = await hashPassword(password, { N });
      return queue(async () => {
        const db = await readJson(usersFile, { users: [] });
        if (db.users.some(u => u.id === i.id)) return { ok: false, status: 409, error: MSG.exists };
        db.users.push({ id: i.id, passwordHash, createdAt: new Date(now()).toISOString() });
        await writeJson(usersFile, db);
        return { ok: true, id: i.id, token: startSession(i.id) };
      });
    },

    async login(rawId, password, from = '') {
      const i = validateId(rawId);
      const id = i.ok ? i.id : String(rawId ?? '').slice(0, 20).toLowerCase();
      const key = `${from}|${id}`, f = fails.get(key);
      if (f && f.until > now()) return { ok: false, status: 429, error: MSG.locked, retryAfter: Math.ceil((f.until - now()) / 1000) };
      const db = await readJson(usersFile, { users: [] });
      const user = i.ok ? db.users.find(u => u.id === id) : null;
      dummyHash ||= await hashPassword('dummy-password', { N });
      const good = typeof password === 'string' && password.length <= 200 && await verifyPassword(password, user ? user.passwordHash : dummyHash);
      if (!user || !good) {
        const n = (f?.n ?? 0) + 1;
        fails.set(key, n >= maxFails ? { n: 0, until: now() + lockMs } : { n, until: 0 });
        return { ok: false, status: 401, error: MSG.badLogin };   // 아이디가 없는지 비밀번호가 틀렸는지 알려 주지 않는다
      }
      fails.delete(key);
      return { ok: true, id, token: startSession(id) };
    },

    async addRecord(id, kind, data) {
      const v = validateRecord(kind, data); if (!v.ok) return { ok: false, status: 400, error: v.error };
      return queue(async () => {
        const all = await readJson(recordsFile, {});
        const list = Array.isArray(all[id]) ? all[id] : [];
        list.push({ at: new Date(now()).toISOString(), kind, data: v.data });
        all[id] = list.slice(-RECORDS_MAX);
        await writeJson(recordsFile, all);
        return { ok: true };
      });
    },

    async listRecords(id) {
      const all = await readJson(recordsFile, {});
      return (Array.isArray(all[id]) ? all[id] : []).slice().reverse();   // 최근 것이 먼저
    },
  };
}

// ── HTTP: /api/signup /api/login /api/logout /api/me /api/records ───
const json = (res, code, body, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(JSON.stringify(body)); return true; };
const cookieOf = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(a => a.length === 2));
const setCookie = (token, maxAgeSec) => `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSec}`;   // http://localhost 에서 쓰는 시험 서버라 Secure는 붙이지 않는다

async function readBody(req, max = 2000) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > max) return { tooBig: true }; chunks.push(c); }
  try { return { body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') }; } catch { return { bad: true }; }
}

const ROUTES = { '/api/signup': ['POST'], '/api/login': ['POST'], '/api/logout': ['POST'], '/api/me': ['GET'], '/api/records': ['GET', 'POST'] };

// 이 서버가 맡는 주소면 true (응답까지 끝냄), 아니면 false
export async function handleAuth(auth, req, res, url) {
  const route = url.pathname, methods = ROUTES[route];
  if (!methods) return false;
  if (!methods.includes(req.method)) return json(res, 405, { error: '이 주소는 그 방법으로 쓸 수 없어요.' });
  const post = req.method === 'POST';

  if (post) {   // 다른 사이트가 몰래 보내는 요청 막기: 출처 확인 + JSON만 받기
    const origin = req.headers.origin, port = req.socket.localPort;
    if (origin && origin !== `http://localhost:${port}` && origin !== `http://127.0.0.1:${port}`) return json(res, 403, { error: '허락되지 않은 출처예요.' });
    if (!/^application\/json/i.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'JSON으로 보내 주세요.' });
  }
  const token = cookieOf(req)[COOKIE], who = auth.sessionOf(token);

  if (route === '/api/me') return who ? json(res, 200, { id: who }) : json(res, 401, { error: MSG.needLogin });
  if (route === '/api/records' && !post) return who ? json(res, 200, { records: await auth.listRecords(who) }) : json(res, 401, { error: MSG.needLogin });

  const { body, tooBig, bad } = await readBody(req);
  if (tooBig) return json(res, 413, { error: '요청이 너무 커요.' });
  if (bad || !body || typeof body !== 'object' || Array.isArray(body)) return json(res, 400, { error: 'JSON이 아니에요.' });

  if (route === '/api/logout') {
    auth.endSession(token);
    return json(res, 200, { ok: true }, { 'Set-Cookie': setCookie('', 0) });
  }
  if (route === '/api/records') {
    if (!who) return json(res, 401, { error: MSG.needLogin });
    const r = await auth.addRecord(who, body.kind, body.data);
    return r.ok ? json(res, 201, { ok: true }) : json(res, r.status, { error: r.error });
  }
  // 가입·로그인: 아이디와 비밀번호만 받는다 (이름·전화번호·이메일 칸은 없다)
  const r = route === '/api/signup' ? await auth.signup(body.id, body.password) : await auth.login(body.id, body.password, req.socket.remoteAddress || '');
  if (!r.ok) return json(res, r.status, { error: r.error, ...(r.retryAfter ? { retryAfter: r.retryAfter } : {}) }, r.retryAfter ? { 'Retry-After': String(r.retryAfter) } : {});
  return json(res, route === '/api/signup' ? 201 : 200, { id: r.id }, { 'Set-Cookie': setCookie(r.token, Math.floor(auth.sessionMs / 1000)) });
}
