// 가입·로그인 (앱 쪽): 규칙과 Supabase 요청 도우미.
// 비밀번호는 여기서 저장하지 않고 Supabase Auth로만 보낸다 (Supabase가 bcrypt 해시로만 저장). 가입자·기록은 Supabase DB에 있다.
// 화면 코드에는 공개용 키(config.js의 supabaseKey)만 쓴다. 남의 데이터를 못 보게 하는 건 DB 접근 규칙(supabase/schema.sql)이다.

export const ID_RE = /^[a-z0-9_]{4,20}$/;
export const PW_MIN = 8;
export const PW_MAX = 64;

export const normalizeId = id => String(id ?? '').trim().toLowerCase();

export function validateId(raw) {
  const id = normalizeId(raw);
  return ID_RE.test(id) ? { ok: true, id } : { ok: false, error: '아이디는 영어 소문자·숫자·_로 4~20자예요.' };
}

export function validatePassword(pw, id = '') {
  if (typeof pw !== 'string' || pw.length < PW_MIN) return { ok: false, error: `비밀번호는 ${PW_MIN}자 이상이에요.` };
  if (pw.length > PW_MAX) return { ok: false, error: `비밀번호는 ${PW_MAX}자까지예요.` };
  if (id && pw.toLowerCase() === normalizeId(id)) return { ok: false, error: '아이디와 같은 비밀번호는 쓸 수 없어요.' };
  return { ok: true };
}

// 주소와 공개용 키가 있어야 로그인을 쓴다. 비밀 키(secret·service_role)가 들어 있으면 쓰지 않는다.
export function looksSecret(key) {
  const k = String(key ?? '');
  if (/^sb_secret_/.test(k)) return true;
  const part = k.split('.')[1];
  if (!part) return false;
  try { return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch { return false; }
}
export function isAuthConnected(config = {}) {
  const key = String(config.supabaseKey ?? '');
  return /^(https:\/\/|http:\/\/localhost)/.test(config.supabaseUrl || '') && key.length > 20 && !looksSecret(key);
}

// ── 기록: 로그인한 사람만 남긴다. 정한 코스와 취향 답, 이 둘뿐이다.
export const RECORD_KINDS = ['fixed', 'prefs'];
export const RECORDS_MAX = 50;                       // 사람마다 최근 50개까지만 보관
const TRANSPORTS = ['렌터카', '택시', '버스'];
const isHHMM = s => typeof s === 'string' && /^\d{2}:\d{2}$/.test(s);
const isText = (s, max) => typeof s === 'string' && s.trim().length > 0 && s.length <= max && !/[\u0000-\u001f]/.test(s);

// 올바르면 { ok: true, data: 다듬은 데이터 }, 아니면 { ok: false, error }
export function validateRecord(kind, data) {
  if (!RECORD_KINDS.includes(kind)) return { ok: false, error: '기록 종류가 맞지 않아요.' };
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: '기록 모양이 맞지 않아요.' };
  if (kind === 'prefs') {
    if (!isText(data.summary, 80)) return { ok: false, error: '취향 기록은 80자 안의 글이에요.' };
    return { ok: true, data: { summary: data.summary.trim() } };
  }
  const { names, start, end, transport } = data;
  if (!Array.isArray(names) || names.length < 1 || names.length > 5 || !names.every(n => isText(n, 30))) return { ok: false, error: '코스 기록의 장소는 1~5곳이에요.' };
  if (!isHHMM(start) || !isHHMM(end)) return { ok: false, error: '코스 기록의 시각이 맞지 않아요.' };
  if (!TRANSPORTS.includes(transport)) return { ok: false, error: '코스 기록의 이동수단이 맞지 않아요.' };
  return { ok: true, data: { names: names.map(n => n.trim()), start, end, transport } };
}

// ── Supabase 요청 (fetchImpl·storage·now를 바꿔 끼울 수 있어 시험하기 쉽다)
// 성공: { ok: true, data } / 실패: { ok: false, reason: off|timeout|network|http, status?, error? }
export const EMAIL_DOMAIN = 'users.invalid';   // 아이디만 받으니, Supabase가 요구하는 이메일 자리는 '아이디@users.invalid' 로 채운다 (실제 이메일이 아니다)
export const SESSION_KEY = 'jeju_session';
const MSG = {
  badLogin: '아이디나 비밀번호가 맞지 않아요.',   // 아이디가 없는지 비밀번호가 틀렸는지 알려 주지 않는다
  exists: '이미 있는 아이디예요.',
  needLogin: '로그인이 필요해요.',
  confirmOn: '가입은 됐지만 바로 로그인되지 않아요. 관리자가 Supabase의 "이메일 확인(Confirm email)"을 꺼야 해요.',
  weak: '비밀번호가 너무 쉬워요. 다른 비밀번호로 해 주세요.',
  rate: '요청이 너무 많아요. 조금 뒤에 다시 해 주세요.',
};
const emailOf = id => `${normalizeId(id)}@${EMAIL_DOMAIN}`;
const idOfEmail = email => String(email ?? '').split('@')[0];
const nowSec = opts => Math.floor((opts.now ?? Date.now)() / 1000);

// 로그인한 사람의 '로그인 표'만 브라우저 저장소에 둔다 (비밀번호는 두지 않는다). 로그인 없이 쓰면 아무것도 쓰지 않는다.
let memSession = null;   // 저장소를 못 쓰는 브라우저에서만, 이번 방문 동안 쓴다
const store = opts => { try { return opts.storage ?? globalThis.localStorage ?? null; } catch { return null; } };
function readSession(opts) {
  const st = store(opts);
  if (!st) return memSession;
  try { return JSON.parse(st.getItem(SESSION_KEY) || 'null'); } catch { return null; }
}
function writeSession(opts, s) {
  const st = store(opts);
  if (!st) { memSession = s; return; }
  try { s ? st.setItem(SESSION_KEY, JSON.stringify(s)) : st.removeItem(SESSION_KEY); } catch { memSession = s; }
}
const toSession = (d, opts) => ({
  access_token: d.access_token, refresh_token: d.refresh_token,
  expires_at: d.expires_at ?? nowSec(opts) + (d.expires_in ?? 3600), id: idOfEmail(d.user?.email),
});

function errorText(data, status) {
  const code = data?.error_code || data?.code;
  if (code === 'invalid_credentials') return MSG.badLogin;
  if (code === 'user_already_exists' || code === 'email_exists') return MSG.exists;
  if (code === 'weak_password') return MSG.weak;
  if (status === 429 || /rate_limit/.test(code || '')) return MSG.rate;
  if (code === 'signup_disabled') return '지금은 가입을 받지 않아요.';
  return undefined;   // 그 밖의 오류는 authFailText가 쉬운 말로 바꾼다
}

async function request(config, path, { method = 'GET', body, token, headers = {}, fetchImpl = globalThis.fetch } = {}) {
  if (!isAuthConnected(config)) return { ok: false, reason: 'off' };
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), config.authTimeoutMs ?? 10000);
  try {
    const res = await fetchImpl(config.supabaseUrl.replace(/\/$/, '') + path, {
      method, signal: ctl.signal,
      // 공개용 키는 apikey 칸에만 넣는다. Authorization은 로그인한 사람의 표가 있을 때만 쓴다.
      headers: { apikey: config.supabaseKey, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null; try { data = await res.json(); } catch { /* 본문이 없을 수 있다 */ }
    return res.ok ? { ok: true, status: res.status, data } : { ok: false, reason: 'http', status: res.status, error: errorText(data, res.status) };
  } catch (e) {
    return { ok: false, reason: e?.name === 'AbortError' ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

// 로그인이 필요한 요청: 표가 없으면 401, 곧 끝나면 새로 받고, 서버가 401이라 하면 표를 지운다
async function withSession(config, opts, fn) {
  if (!isAuthConnected(config)) return { ok: false, reason: 'off' };
  const need = { ok: false, reason: 'http', status: 401, error: MSG.needLogin };
  let cur = readSession(opts);
  if (!cur?.access_token) return need;
  if (cur.expires_at - nowSec(opts) <= 60) {
    const r = await request(config, '/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: cur.refresh_token }, ...opts });
    if (!r.ok) { if (r.reason !== 'http') return r; writeSession(opts, null); return need; }
    cur = toSession(r.data, opts); writeSession(opts, cur);
  }
  const r = await fn(cur.access_token);
  if (!r.ok && r.status === 401) writeSession(opts, null);
  return r;
}

function finishLogin(r, id, opts) {
  if (!r.ok) return r;
  if (!r.data?.access_token) return { ok: false, reason: 'http', status: 400, error: MSG.confirmOn };
  const s = toSession(r.data, opts); writeSession(opts, s);
  return { ok: true, status: r.status, data: { id: s.id || normalizeId(id) } };
}

export async function signup(config, id, password, opts = {}) {
  return finishLogin(await request(config, '/auth/v1/signup', { method: 'POST', body: { email: emailOf(id), password }, ...opts }), id, opts);
}
export async function login(config, id, password, opts = {}) {
  return finishLogin(await request(config, '/auth/v1/token?grant_type=password', { method: 'POST', body: { email: emailOf(id), password }, ...opts }), id, opts);
}
export async function logout(config, opts = {}) {
  const s = readSession(opts); writeSession(opts, null);   // 서버 응답과 상관없이 이 브라우저에서는 바로 로그아웃
  if (s?.access_token) await request(config, '/auth/v1/logout?scope=local', { method: 'POST', body: {}, token: s.access_token, ...opts });
  return { ok: true };
}
export const me = (config, opts = {}) => withSession(config, opts, async token => {
  const r = await request(config, '/auth/v1/user', { token, ...opts });
  return r.ok ? { ok: true, status: 200, data: { id: idOfEmail(r.data?.email) } } : r;
});
export async function saveRecord(config, kind, data, opts = {}) {
  const v = validateRecord(kind, data);
  if (!v.ok) return { ok: false, reason: 'http', status: 400, error: v.error };
  return withSession(config, opts, token => request(config, '/rest/v1/records', { method: 'POST', body: { kind, data: v.data }, token, headers: { Prefer: 'return=minimal' }, ...opts }));
}
// 내 기록만 온다 (남의 것은 DB 접근 규칙이 막는다). 최근 것이 먼저.
export const listRecords = (config, opts = {}) => withSession(config, opts, async token => {
  const r = await request(config, `/rest/v1/records?select=kind,data,created_at&order=created_at.desc&limit=${RECORDS_MAX}`, { token, ...opts });
  return r.ok ? { ...r, data: { records: (r.data ?? []).map(x => ({ at: x.created_at, kind: x.kind, data: x.data })) } } : r;
});

const FAIL = {
  off: '지금은 로그인을 쓸 수 없어요.',
  timeout: '답이 늦어요. 조금 뒤에 다시 해 주세요.',
  network: '서버에 연결하지 못했어요. 연결을 확인해 주세요.',
};
export function authFailText(r) {
  if (r?.reason === 'http') return r.error || '문제가 생겼어요. 다시 해 주세요.';
  return FAIL[r?.reason] || FAIL.network;
}
