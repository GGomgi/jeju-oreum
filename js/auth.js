// 가입·로그인 (앱 쪽): 규칙과 서버 요청 도우미.
// 비밀번호는 여기서 저장하지 않고 서버로만 보낸다. 가입자 정보와 기록은 서버의 JSON 파일에 있다 (브라우저에는 저장하지 않는다).
// 서버 쪽(server/auth.mjs)도 같은 규칙을 쓰려고 이 파일을 불러간다.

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

export function isAuthConnected(config = {}) {
  return /^(\/|https:\/\/|http:\/\/localhost)/.test(config.authEndpoint || '');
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

// ── 서버 요청 (fetchImpl을 바꿔 끼울 수 있어 시험하기 쉽다)
// 성공: { ok: true, data } / 실패: { ok: false, reason: off|timeout|network|http, status?, error? }
async function call(config, route, { method = 'GET', body, fetchImpl = globalThis.fetch } = {}) {
  if (!isAuthConnected(config)) return { ok: false, reason: 'off' };
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), config.authTimeoutMs ?? 10000);
  try {
    const res = await fetchImpl(config.authEndpoint.replace(/\/$/, '') + route, {
      method, credentials: 'include', signal: ctl.signal,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null; try { data = await res.json(); } catch { /* 본문이 없을 수 있다 */ }
    return res.ok ? { ok: true, status: res.status, data } : { ok: false, reason: 'http', status: res.status, error: data?.error, retryAfter: data?.retryAfter };
  } catch (e) {
    return { ok: false, reason: e?.name === 'AbortError' ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

export const signup = (config, id, password, opts) => call(config, '/signup', { method: 'POST', body: { id, password }, ...opts });
export const login = (config, id, password, opts) => call(config, '/login', { method: 'POST', body: { id, password }, ...opts });
export const logout = (config, opts) => call(config, '/logout', { method: 'POST', body: {}, ...opts });
export const me = (config, opts) => call(config, '/me', opts);
export const saveRecord = (config, kind, data, opts) => call(config, '/records', { method: 'POST', body: { kind, data }, ...opts });
export const listRecords = (config, opts) => call(config, '/records', opts);

const FAIL = {
  off: '지금은 로그인을 쓸 수 없어요.',
  timeout: '답이 늦어요. 조금 뒤에 다시 해 주세요.',
  network: '서버에 연결하지 못했어요. 연결을 확인해 주세요.',
};
export function authFailText(r) {
  if (r?.reason === 'http') return r.error || '문제가 생겼어요. 다시 해 주세요.';
  return FAIL[r?.reason] || FAIL.network;
}
