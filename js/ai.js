// AI 추천 연결: 요청 만들기 → 보내기 → 답 검사 → 실패하면 규칙 추천으로 대신하기
import { recommend, walkTotal, fromStay, sceneLabel } from './logic.js';

export const PICK_COUNT = 3;
export const REASON_MAX = 80;     // 이유 한 줄 최대 글자 수
export const COURSE_MAX = 200;    // 코스 설명 최대 글자 수

// 연결됐다는 건 provider가 'proxy'이고 주소가 https:// (개발 중엔 http://localhost)일 때
export function isAiConnected(config = {}) {
  return config.provider === 'proxy' && /^(https:\/\/|http:\/\/localhost)/.test(config.endpoint || '');
}

// AI에게 보낼 요청. 취향 답 + 오름 후보만 담고, 다른 개인 정보는 담지 않는다.
export function buildRequest({ prefs, oreums, transport = '렌터카', weather = 'clear', system }) {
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
      })),
    },
  };
}

// AI가 보낸 글에서 JSON 꺼내기 (혹시 ```json 으로 감싸 와도 받아 준다)
export function parseAnswer(text) {
  const t = String(text ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(t);
}

// 답이 약속한 형식인지 검사. 맞으면 {ok:true, items}, 아니면 {ok:false, error}
export function validateAnswer(answer, oreums) {
  const list = answer?.recommendations;
  if (!Array.isArray(list)) return { ok: false, error: 'recommendations가 없어요' };
  if (list.length !== PICK_COUNT) return { ok: false, error: `${PICK_COUNT}곳이 아니에요 (${list.length}곳)` };
  const seen = new Set(), items = [];
  for (const r of list) {
    const o = oreums.find(x => x.id === r?.id);
    if (!o) return { ok: false, error: `목록에 없는 id: ${r?.id}` };
    if (seen.has(o.id)) return { ok: false, error: `같은 오름이 두 번: ${o.name}` };
    seen.add(o.id);
    const reason = typeof r.reason === 'string' ? r.reason.trim() : '';
    const course = typeof r.course === 'string' ? r.course.trim() : '';
    if (!reason || reason.includes('\n') || reason.length > REASON_MAX) return { ok: false, error: `reason이 한 줄(${REASON_MAX}자 이하)이 아니에요: ${o.name}` };
    if (!course || course.length > COURSE_MAX) return { ok: false, error: `course가 비었거나 너무 길어요: ${o.name}` };
    items.push({ id: o.id, o, reason, course, score: null, source: 'ai' });
  }
  return { ok: true, items };
}

// 규칙 추천을 화면용 모양으로
function ruleItems(oreums, prefs, transport) {
  return recommend(oreums, prefs, transport, PICK_COUNT).map(r => ({ id: r.o.id, o: r.o, reason: r.reason, course: null, score: r.score, source: 'rules' }));
}

// 추천 받기. AI가 안 되면 언제나 규칙 추천을 돌려준다.
//   → { source: 'ai' | 'rules', items, note }   note: 규칙 추천으로 대신했을 때 이유(화면에 보여 줌)
export async function getRecommendations({ config, prefs, oreums, transport, weather, fetchImpl = globalThis.fetch, loadPrompt }) {
  const fallback = note => ({ source: 'rules', items: ruleItems(oreums, prefs, transport), note });
  if (!isAiConnected(config)) return fallback('AI는 아직 연결 안 함 — 규칙 추천을 보여 드려요.');
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), config.timeoutMs ?? 15000);
  try {
    const system = await loadPrompt(config.systemPromptPath);
    const res = await fetchImpl(config.endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
      body: JSON.stringify(buildRequest({ prefs, oreums, transport, weather, system })),
    });
    if (!res.ok) return fallback(`AI가 답하지 못했어요 (${res.status}) — 규칙 추천을 보여 드려요.`);
    const checked = validateAnswer(parseAnswer(await res.text()), oreums);
    if (!checked.ok) return fallback('AI 답을 읽지 못했어요 — 규칙 추천을 보여 드려요.');
    return { source: 'ai', items: checked.items, note: '' };
  } catch (e) {
    return fallback(e?.name === 'AbortError' ? 'AI 답이 늦어요 — 규칙 추천을 보여 드려요.' : 'AI에 연결하지 못했어요 — 규칙 추천을 보여 드려요.');
  } finally {
    clearTimeout(timer);
  }
}
