// AI 추천 연결: 요청 만들기 → 보내기 → 답 검사 → 실패하면 규칙 추천으로 대신하기
import { recommend, walkTotal, fromStay, sceneLabel, placeOf, roadKm } from './logic.js';

export const PICK_COUNT = 3;
export const REASON_MAX = 80;     // 이유 한 줄 최대 글자 수
export const TITLE_MAX = 30;      // 제목 최대 글자 수
export const TIP_MAX = 50;        // 꿀팁 최대 글자 수
export const STEP_MAX = 80;       // 코스 한 칸(출발·오름·근처) 최대 글자 수
export const NEARBY_KM = 25;      // 이 거리 안의 실내 장소를 '근처'로 본다
export const COURSE_STEPS = ['depart', 'oreum', 'nearby'];

// 연결됐다는 건 provider가 'proxy'이고 주소가 https:// (개발 중엔 http://localhost)일 때
export function isAiConnected(config = {}) {
  return config.provider === 'proxy' && /^(https:\/\/|http:\/\/localhost)/.test(config.endpoint || '');
}

// AI에게 보낼 요청. 취향 답 + 오름 후보만 담고, 다른 개인 정보는 담지 않는다.
// 근처 들를 곳: 실내 장소 중 가까운 3곳 (이름·종류만. 영업시간 같은 건 보내지 않는다)
export function nearbyOf(o, indoor = []) {
  const a = placeOf(o.location);
  if (!a) return [];
  return indoor.map(i => ({ i, p: placeOf(i.location) })).filter(x => x.p && roadKm(a, x.p) <= NEARBY_KM)
    .sort((x, y) => roadKm(a, x.p) - roadKm(a, y.p)).slice(0, 3).map(x => ({ name: x.i.name, kind: x.i.kind }));
}

export function buildRequest({ prefs, oreums, transport = '렌터카', weather = 'clear', system, indoor = [] }) {
  return {
    system,
    user: {
      prefs: { who: prefs.who, walk: prefs.walk, time: prefs.time, scene: prefs.scene, scene_label: sceneLabel(prefs.scene) },
      transport,
      weather,
      candidates: oreums.map(o => ({
        id: o.id, name: o.name, region: o.region, difficulty: o.difficulty,
        walk_minutes: walkTotal(o), trip_minutes: fromStay(o, transport).min * 2 + walkTotal(o),
        companions: o.companions, mood_tags: o.mood_tags, rain_ok: o.rain_ok, summary: o.summary,
        ...(o.notice ? { notice: o.notice } : {}),
        unverified: o.check_needed || [],        // 확인 필요 내용: 글에 쓰지 말라고 AI에게 알려 준다
        nearby: nearbyOf(o, indoor),
      })),
    },
  };
}

// AI가 보낸 글에서 JSON 꺼내기 (혹시 ```json 으로 감싸 와도 받아 준다)
export function parseAnswer(text) {
  const t = String(text ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(t);
}

const oneLine = (v, max) => typeof v === 'string' && v.trim() !== '' && !v.includes('\n') && v.trim().length <= max;
const sentences = v => v.trim().split(/(?<=[.!?])\s+/).filter(Boolean);

// 추천 한 곳이 약속한 모양인지 검사. 문제가 있으면 그 말을, 없으면 ''
export function checkItem(r, o) {
  if (!oneLine(r?.title, TITLE_MAX)) return `title이 한 줄(${TITLE_MAX}자 이하)이 아니에요: ${o.name}`;
  if (!oneLine(r.reason, REASON_MAX)) return `reason이 한 줄(${REASON_MAX}자 이하)이 아니에요: ${o.name}`;
  const ss = sentences(r.reason);
  if (ss.length !== 2 || !/[.!?]$/.test(r.reason.trim())) return `reason이 두 문장이 아니에요: ${o.name}`;
  if (!oneLine(r.tip, TIP_MAX)) return `tip이 한 줄(${TIP_MAX}자 이하)이 아니에요: ${o.name}`;
  for (const k of COURSE_STEPS) if (!oneLine(r.course?.[k], STEP_MAX)) return `course.${k}가 비었거나 한 줄(${STEP_MAX}자 이하)이 아니에요: ${o.name}`;
  return '';
}

// 답이 약속한 형식인지 검사. 맞으면 {ok:true, items}, 아니면 {ok:false, error}
//   weather가 'rain'이면 비 오는 날 가능(rain_ok)인 오름만 통과한다.
export function validateAnswer(answer, oreums, { weather = 'clear' } = {}) {
  const list = answer?.recommendations;
  if (!Array.isArray(list)) return { ok: false, error: 'recommendations가 없어요' };
  if (list.length !== PICK_COUNT) return { ok: false, error: `${PICK_COUNT}곳이 아니에요 (${list.length}곳)` };
  const seen = new Set(), items = [];
  for (const r of list) {
    const o = oreums.find(x => x.id === r?.id);
    if (!o) return { ok: false, error: `목록에 없는 id: ${r?.id}` };
    if (seen.has(o.id)) return { ok: false, error: `같은 오름이 두 번: ${o.name}` };
    if (weather === 'rain' && o.rain_ok !== true) return { ok: false, error: `비 오는 날 가능한 곳이 아니에요: ${o.name}` };
    const bad = checkItem(r, o);
    if (bad) return { ok: false, error: bad };
    seen.add(o.id);
    items.push({ id: o.id, o, title: r.title.trim(), reason: r.reason.trim(), tip: r.tip.trim(), course: Object.fromEntries(COURSE_STEPS.map(k => [k, r.course[k].trim()])), score: null, source: 'ai' });
  }
  return { ok: true, items };
}

// 규칙 추천을 화면용 모양으로
function ruleItems(oreums, prefs, transport) {
  return recommend(oreums, prefs, transport, PICK_COUNT).map(r => ({ id: r.o.id, o: r.o, title: null, reason: r.reason, tip: null, course: null, score: r.score, source: 'rules' }));
}

// 추천 받기. AI가 안 되면 언제나 규칙 추천을 돌려준다.
//   → { source: 'ai' | 'rules', items, note }   note: 규칙 추천으로 대신했을 때 이유(화면에 보여 줌)
export async function getRecommendations({ config, prefs, oreums, transport, weather, indoor = [], fetchImpl = globalThis.fetch, loadPrompt }) {
  const fallback = note => ({ source: 'rules', items: ruleItems(oreums, prefs, transport), note });
  if (!isAiConnected(config)) return fallback('AI는 아직 연결 안 함 — 규칙 추천을 보여 드려요.');
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), config.timeoutMs ?? 15000);
  try {
    const system = await loadPrompt(config.systemPromptPath);
    const res = await fetchImpl(config.endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
      body: JSON.stringify(buildRequest({ prefs, oreums, transport, weather, system, indoor })),
    });
    if (!res.ok) return fallback(`AI가 답하지 못했어요 (${res.status}) — 규칙 추천을 보여 드려요.`);
    const checked = validateAnswer(parseAnswer(await res.text()), oreums, { weather });
    if (!checked.ok) return fallback('AI 답을 읽지 못했어요 — 규칙 추천을 보여 드려요.');
    return { source: 'ai', items: checked.items, note: '' };
  } catch (e) {
    return fallback(e?.name === 'AbortError' ? 'AI 답이 늦어요 — 규칙 추천을 보여 드려요.' : 'AI에 연결하지 못했어요 — 규칙 추천을 보여 드려요.');
  } finally {
    clearTimeout(timer);
  }
}

// ───────── 오름 도우미 (챗봇) ─────────
// 질문 하나와 지난 말 몇 개만 서버에 보낸다. 오름 정보(oreums.json)는 서버가 가진 것으로 답하므로 앱이 보내지 않는다.
export const CHAT_MAX = 200;          // 질문 최대 글자 수
export const CHAT_HISTORY = 6;        // 함께 보내는 지난 말 개수
export const CHAT_ANSWER_MAX = 300;   // 답 최대 글자 수
export const CHAT_GREETING = '안녕하세요, 오름 도우미예요. 궁금한 오름을 물어보세요.';

export function isChatConnected(config = {}) {
  return config.provider === 'proxy' && /^(https:\/\/|http:\/\/localhost)/.test(config.chatEndpoint || '');
}

export function buildChatRequest({ message, history = [] }) {
  return {
    message: String(message ?? '').trim().slice(0, CHAT_MAX),
    history: history.filter(m => (m.role === 'me' || m.role === 'bot') && typeof m.text === 'string' && m.text.trim())
      .slice(-CHAT_HISTORY).map(m => ({ role: m.role, text: m.text.trim().slice(0, CHAT_ANSWER_MAX) })),
  };
}

export function validateChatAnswer(answer) {
  const a = answer?.answer;
  if (typeof a !== 'string' || !a.trim()) return { ok: false, error: 'answer가 비어 있어요' };
  if (a.includes('\n')) return { ok: false, error: 'answer는 줄바꿈 없이 한 덩어리여야 해요' };
  if (a.trim().length > CHAT_ANSWER_MAX) return { ok: false, error: `answer는 ${CHAT_ANSWER_MAX}자 안이어야 해요` };
  return { ok: true, answer: a.trim() };
}

const HELPER_FAIL = {
  off: '지금은 오름 도우미가 연결되어 있지 않아요.',
  timeout: '답이 늦어요. 조금 뒤에 다시 물어봐 주세요.',
  format: '답을 읽지 못했어요. 다시 물어봐 주세요.',
  http: '지금은 답을 가져오지 못했어요. 조금 뒤에 다시 물어봐 주세요.',
  network: '지금은 답을 가져오지 못했어요. 조금 뒤에 다시 물어봐 주세요.',
};
export const helperFailText = reason => HELPER_FAIL[reason] || HELPER_FAIL.network;

// 성공하면 { ok: true, answer }, 아니면 { ok: false, reason }  (reason: off | http | format | timeout | network)
export async function askHelper({ config, message, history = [], fetchImpl = globalThis.fetch }) {
  if (!isChatConnected(config)) return { ok: false, reason: 'off' };
  const req = buildChatRequest({ message, history });
  if (!req.message) return { ok: false, reason: 'format' };
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), config.chatTimeoutMs ?? 30000);
  try {
    const res = await fetchImpl(config.chatEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal, body: JSON.stringify(req) });
    if (!res.ok) return { ok: false, reason: 'http', status: res.status };
    let checked; try { checked = validateChatAnswer(parseAnswer(await res.text())); } catch { return { ok: false, reason: 'format' }; }
    return checked.ok ? { ok: true, answer: checked.answer } : { ok: false, reason: 'format' };
  } catch (e) {
    return { ok: false, reason: e?.name === 'AbortError' ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}
