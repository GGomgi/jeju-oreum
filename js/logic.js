// "오늘, 제주" 화면에서 쓰는 계산만 모은 파일 (화면 코드는 index.html)
// node --test tests/ 로 테스트합니다.

// ───────── S1 첫 실행 ─────────
export const LANGS = [
  { code: 'ko', label: '한국어', ready: true },
  { code: 'en', label: 'English', ready: false },
  { code: 'zh', label: '中文', ready: false },
];
export const TRANSPORTS = ['렌터카', '택시', '버스'];
export const COMPANIONS = ['혼자', '연인', '친구', '가족'];

// 휴대폰 언어로 미리 고를 언어
export function defaultLang(navLang = '') {
  const l = String(navLang).toLowerCase();
  if (l.startsWith('en')) return 'en';
  if (l.startsWith('zh')) return 'zh';
  return 'ko';
}

// 여행 정보 확인: 빠진 것이 있으면 안내 문구 목록을 돌려준다
export function checkTrip({ start, end, transport, companion } = {}) {
  const errors = [];
  if (!start || !end) errors.push('여행 날짜를 골라 주세요.');
  else if (end < start) errors.push('돌아가는 날이 오는 날보다 빨라요.');
  if (!TRANSPORTS.includes(transport)) errors.push('무엇으로 다니는지 골라 주세요.');
  if (!COMPANIONS.includes(companion)) errors.push('누구랑 왔는지 골라 주세요.');
  return errors;
}

// 몇째 날인지 (오는 날 = 1일째)
export function tripDay(start, today) {
  const d = (Date.parse(today) - Date.parse(start)) / 86400000;
  return Number.isFinite(d) ? Math.floor(d) + 1 : null;
}

// 받침에 맞는 조사 고르기: josa('연인', '과', '와') → '연인과'
export function josa(word, withFinal, withoutFinal) {
  const ch = String(word).at(-1) || '';
  const code = ch.charCodeAt(0) - 0xAC00;
  const hasFinal = code >= 0 && code <= 11171 && code % 28 !== 0;
  return word + (hasFinal ? withFinal : withoutFinal);
}

// 준비 끝 화면의 한 줄 소개
export function tripSummary({ companion, transport }) {
  const how = josa(transport, '으로', '로');
  return companion === '혼자' ? `혼자 ${how} 다니는 여행이군요.` : `${josa(companion, '과', '와')} ${how} 다니는 여행이군요.`;
}

// ───────── S2 오늘 탭 ─────────
// 시연용 날씨 (실제 앱에서는 기상청 예보로 바뀜)
export const WEATHER = {
  rain: { kind: 'rain', icon: '🌧️', from: '09:00', until: '15:00', wind: '약해요' },
  clear: { kind: 'clear', icon: '☀️', wind: '약해요' },
};

// '15:00' → '오후 3시', '09:30' → '오전 9시 30분'
export function hourLabel(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  const ampm = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${ampm} ${h12}시${m ? ` ${m}분` : ''}`;
}

// '2026-12-17' → '12월 17일 (목)'
export function dateLabel(iso) {
  const d = new Date(iso + 'T00:00:00');
  return `${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]})`;
}

export function seasonOf(month) {
  if ([12, 1, 2].includes(month)) return '겨울';
  if ([3, 4, 5].includes(month)) return '봄';
  if ([6, 7, 8].includes(month)) return '여름';
  return '가을';
}

// 비 예보일 때만 플랜 B 배너를 띄운다
export function todayBanner(weather, count) {
  if (!weather || weather.kind !== 'rain') return null;
  return { title: `${hourLabel(weather.until)}까지 비`, text: count ? `비 오는 동안은 실내, 그친 뒤엔 오름. 하루 코스 ${count}개를 준비했어요.` : '비 그친 뒤 다녀올 오름 코스를 준비했어요.' };
}

export function weatherLine(weather) {
  if (weather.kind === 'rain') {
    const from = Number(weather.from.split(':')[0]), until = Number(weather.until.split(':')[0]);
    return { main: `${from}시부터 ${until % 12 || 12}시까지 비 · 바람은 ${weather.wind}`, after: `${until % 12 || 12}시 이후엔 오름도 괜찮아요.` };
  }
  return { main: `하루 종일 맑아요 · 바람은 ${weather.wind}`, after: '오름 오르기 좋은 날이에요.' };
}

// 원래 일정이 비 시간과 겹치는지
export function clashesWithRain(time, weather) {
  return weather?.kind === 'rain' && time >= weather.from && time < weather.until;
}

// 계절에 맞는 오름을 먼저, 같은 계절이면 짧게 걷는 순서로
export function seasonalPicks(oreums, month) {
  const season = seasonOf(month);
  const fits = o => (o.best_seasons || []).some(s => s.startsWith(season));
  return [...oreums].sort((a, b) => (fits(b) - fits(a)) || (walkTotal(a) - walkTotal(b)));
}

// 다녀오는 데 걷는 시간 (편도면 두 배)
export function walkTotal(o) {
  return o.walking_type === '편도' ? o.walking_minutes * 2 : o.walking_minutes;
}

// ───────── S3 플랜 B 코스 ─────────
// 지도(360×230 개략도) 위 위치. oreums.json의 location(읍·면·리)으로 찾는다.
export const PLACES = [
  // 오름 17곳 추가분. 같은 마을에 오름이 둘 이상이면 (괄호 이름)으로 따로 찾는다
  { key: '지미봉', x: 296, y: 88 },
  { key: '높은오름', x: 240, y: 114 },
  { key: '대록산', x: 272, y: 132 },
  { key: '선흘리', x: 236, y: 76 },
  { key: '성읍리', x: 292, y: 128 },
  { key: '시흥리', x: 316, y: 100 },
  { key: '금악리', x: 78, y: 112 },
  { key: '도두동', x: 140, y: 56 },
  { key: '상모리', x: 76, y: 166 },
  { key: '광평리', x: 122, y: 150 },
  { key: '해안동', x: 156, y: 100 },
  { key: '수망리', x: 238, y: 152 },
  { key: '함덕리', x: 224, y: 58 },
  { key: '유수암리', x: 108, y: 98 },
  { key: '저지리', x: 62, y: 134 },
  { key: '교래리', x: 208, y: 92 },
  // 실내 장소 (indoor.json) — '고성리'는 '성산읍'보다 먼저 찾아야 해서 앞에 둔다
  { key: '노형동', x: 138, y: 78 },
  { key: '연동', x: 158, y: 92 },
  { key: '이도1동', x: 182, y: 60 },
  { key: '건입동', x: 200, y: 50 },
  { key: '상천리', x: 102, y: 160 },
  { key: '고성리', x: 322, y: 122 },
  // 오름 (oreums.json)
  { key: '애월읍', x: 95, y: 105 },
  { key: '세화리', x: 275, y: 84 },
  { key: '종달리', x: 289, y: 96 },
  { key: '송당리', x: 254, y: 100 },
  { key: '성산읍', x: 330, y: 112 },
  { key: '가시리', x: 262, y: 142 },
];
export const STAY = { name: '숙소 (제주시)', x: 165, y: 60 };
export const SUNSET = '17:25';           // 12월 중순 제주 해 지는 시각 (대략)
const KM_PER_UNIT = 0.235, ROAD = 1.3;

export function placeOf(location = '') {
  return PLACES.find(p => location.includes(p.key)) || null;
}

export function roadKm(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y) * KM_PER_UNIT * ROAD;
}

// 이동 시간(분): 렌터카·택시 시속 45km, 버스 시속 25km + 기다림 15분
export function travelMin(km, transport) {
  if (transport === '버스') return Math.round(km / 25 * 60) + 15;
  return Math.round(km / 45 * 60);
}

export const toMin = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
export const toHHMM = min => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

// 오름 목록으로 하루 코스 시간표 만들기
// 실내는 머무는 시간(visit_minutes), 오름은 걷는 시간
export const isIndoor = o => o?.visit_minutes != null;
export const stayMin = o => isIndoor(o) ? o.visit_minutes : walkTotal(o);

// 하루 시간표: am(비 오는 동안 갈 실내) → 비 그칠 때까지 쉬기 → pm(비 그친 뒤 갈 오름)
export function buildDay(am, pm, { amStart = '10:00', pmStart = '15:00', transport = '렌터카', from = STAY } = {}) {
  let t = toMin(am.length ? amStart : pmStart), here = from, travel = 0, gap = null;
  const leg = o => {
    const pos = placeOf(o.location);
    const move = travelMin(roadKm(here, pos), transport);
    travel += move; t += move;
    const arrive = t; t += stayMin(o); here = pos;
    return { id: o.id, name: o.name, kind: isIndoor(o) ? 'indoor' : 'oreum', move, arrive: toHHMM(arrive), leave: toHHMM(t), walk: stayMin(o), notice: o.notice };
  };
  const stops = am.map(leg);
  if (am.length && pm.length && t < toMin(pmStart)) { gap = { from: toHHMM(t), to: pmStart, min: toMin(pmStart) - t }; t = toMin(pmStart); }
  stops.push(...pm.map(leg));
  return { stops, start: am.length ? amStart : pmStart, end: toHHMM(t), travel, transport, amStart, pmStart, gap, beforeSunset: t <= toMin(SUNSET) };
}

// 오름 목록으로 하루 코스 시간표 만들기
export function buildCourse(stops, { start = '15:00', transport = '렌터카', from = STAY } = {}) {
  return buildDay([], stops, { pmStart: start, transport, from });
}

export function courseTags(course, oreums, month) {
  const season = seasonOf(month);
  const os = course.stops.map(s => oreums.find(o => o.id === s.id));
  const tags = [];
  if (course.stops.some(s => s.kind === 'indoor')) tags.push({ t: '비 올 땐 실내', k: '' });
  if (course.beforeSunset) tags.push({ t: '해 지기 전 끝', k: '' });
  const walks = course.stops.filter(s => s.kind !== 'indoor');
  if (walks.length && walks.every(s => s.walk <= 40)) tags.push({ t: '짧은 산책', k: '' });
  if (os.some(o => (o?.best_seasons || []).some(x => x.startsWith(season)))) tags.push({ t: '지금 제철', k: 'hot' });
  if (course.stops.some(s => s.notice)) tags.push({ t: '주의할 점 있음', k: 'warn' });
  return tags;
}

// 플랜 B 코스: 오름 1~2곳, 해 지기 전에 끝나는 것만, 서로 겹치지 않게 최대 3개
// exclude: 원래 일정에 이미 있는 오름 id (같은 곳을 두 번 권하지 않게)
export function planBCourses(oreums, { start = '15:00', transport = '렌터카', month = 12, max = 3, exclude = [] } = {}) {
  oreums = oreums.filter(o => !exclude.includes(o.id));
  const sets = [];
  oreums.forEach((a, i) => {
    sets.push([a]);
    oreums.slice(i + 1).forEach(b => sets.push([a, b]));
  });
  const season = seasonOf(month);
  const scored = sets
    .map(stops => {
      // 두 곳이면 숙소에서 가까운 곳부터
      const ordered = stops.length === 2 && roadKm(STAY, placeOf(stops[1].location)) < roadKm(STAY, placeOf(stops[0].location)) ? [stops[1], stops[0]] : stops;
      return buildCourse(ordered, { start, transport });
    })
    .filter(c => c.beforeSunset)
    .map(c => {
      const seasonal = c.stops.some(s => (oreums.find(o => o.id === s.id).best_seasons || []).some(x => x.startsWith(season)));
      return { c, score: c.travel - (c.stops.length === 2 ? 25 : 0) - (seasonal ? 15 : 0) };
    })
    .sort((x, y) => x.score - y.score);
  const used = new Set(), out = [];
  for (const { c } of scored) {
    if (c.stops.some(s => used.has(s.id))) continue;
    c.stops.forEach(s => used.add(s.id));
    out.push(c);
    if (out.length === max) break;
  }
  return out;
}

// ───────── S4 주변 지도 ─────────
// 숙소에서 얼마나 걸리는지
export function fromStay(o, transport = '렌터카') {
  const km = roadKm(STAY, placeOf(o.location));
  return { km: Math.round(km), min: travelMin(km, transport) };
}

// 담기/빼기
export function togglePick(ids, id) {
  return ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id];
}

// 담은 오름을 숙소에서 가까운 차례로 잇기 (가장 가까운 곳부터)
export function orderByNearest(oreums) {
  const left = [...oreums], out = [];
  let here = STAY;
  while (left.length) {
    left.sort((a, b) => roadKm(here, placeOf(a.location)) - roadKm(here, placeOf(b.location)));
    const next = left.shift();
    out.push(next); here = placeOf(next.location);
  }
  return out;
}

// ───────── S5 코스 상세 ─────────
// 한 곳을 빼고 시간표를 다시 짠다
export function removeStop(course, id, places) {
  const left = course.stops.filter(s => s.id !== id).map(s => places.find(o => o.id === s.id));
  return buildDay(left.filter(isIndoor), left.filter(o => !isIndoor(o)), { amStart: course.amStart, pmStart: course.pmStart, transport: course.transport });
}

// 함께 가는 사람에게 보낼 글
// ── 추천 결과 복사 글 (친구에게 보내기용) ──
export const SERVICE = { name: '오늘, 제주', url: 'https://ggomgi.github.io/jeju-oreum/' };

// 한 줄 이유: AI 추천은 한 줄 제목, 규칙 추천은 이유에서 걷기·총 시간 조각을 빼고 앞의 두 조각만
export function shortReason(item) {
  if (item.title && item.title.trim()) return item.title.trim();
  const parts = String(item.reason || '').split(' · ')
    .filter(x => !/^(걷기|총) /.test(x) && !/달라요|더 걸려요/.test(x))
    .map(x => x.replace(/\s*\([^)]*\)/g, '').trim()).filter(Boolean);
  return parts.slice(0, 2).join(', ') || item.o.summary;
}

// 받는 분 이름(선택)을 넣은 첫 줄 제목. 이름이 없으면 "오늘의 오름 N곳"
export function shareTitle(count, name = '') {
  const n = String(name).replace(/\s+/g, ' ').trim().slice(0, 10);
  return n ? `${n} 님을 위한 오늘의 오름 ${count}곳` : `오늘의 오름 ${count}곳`;
}

// 카톡에 붙여 넣는 글: 제목 → (이름, 한 줄 이유, 오르는 시간) × N → 서비스 이름과 주소
export function recommendShareText(items, { name = '' } = {}) {
  const blocks = items.map((it, i) => [`${i + 1}. ${it.o.name}`, shortReason(it), `오르는 시간: ${it.o.walking_time}`].join('\n'));
  return [shareTitle(items.length, name), '', blocks.join('\n\n'), '', `${SERVICE.name} · ${SERVICE.url}`].join('\n');
}

export function shareText(course, dateIso) {
  const lines = course.stops.map(s => `${s.arrive} ${s.name} (${s.walk}분 ${s.kind === 'indoor' ? '둘러보기' : '걷기'})`);
  return [`[오늘, 제주] ${dateLabel(dateIso)} 일정`, `${course.start} 숙소 출발`, ...lines, `${course.end} 끝`].join('\n');
}

// ───────── 비 오는 오전 채우기 ─────────
// 비 오는 동안 갈 실내 코스: 1~2곳, 비 그치기 전에 끝나는 것만, 겹치지 않게
export function morningCourses(places, { start = '10:00', until = '15:00', transport = '렌터카', max = 3 } = {}) {
  const sets = [];
  places.forEach((a, i) => { sets.push([a]); places.slice(i + 1).forEach(b => sets.push(orderByNearest([a, b]))); });
  const ok = sets.map(st => buildDay(st, [], { amStart: start, pmStart: until, transport }))
    .filter(c => toMin(c.end) <= toMin(until))
    .sort((x, y) => (y.stops.length - x.stops.length) || (x.travel - y.travel));
  const used = new Set(), out = [];
  for (const c of ok) {
    if (c.stops.some(s => used.has(s.id))) continue;
    c.stops.forEach(s => used.add(s.id)); out.push(c);
    if (out.length === max) break;
  }
  return out;
}

// 비 오는 날 하루 코스: 오전 실내 + 비 그친 뒤 오름 (해 지기 전에 끝나는 것만)
export function dayPlans(places, oreums, { amStart = '10:00', pmStart = '15:00', transport = '렌터카', month = 12, exclude = [], max = 3 } = {}) {
  const ams = morningCourses(places, { start: amStart, until: pmStart, transport, max });
  const pms = planBCourses(oreums, { start: pmStart, transport, month, exclude, max: 99 });
  const used = new Set();
  return ams.map(am => {
    const amStops = am.stops.map(s => places.find(p => p.id === s.id));
    const pick = pms
      .filter(pm => !pm.stops.some(s => used.has(s.id)))
      .map(pm => buildDay(amStops, pm.stops.map(s => oreums.find(o => o.id === s.id)), { amStart, pmStart, transport }))
      .filter(d => d.beforeSunset)
      .sort((a, b) => a.travel - b.travel)[0];
    if (!pick) return am;                       // 오름까지 가기 어려우면 실내만
    pick.stops.forEach(s => used.add(s.id));
    return pick;
  });
}

// ───────── 취향 입력 · 맞춤 추천 ─────────
// 질문 4개. 고른 값(value)이 추천 계산에 그대로 쓰인다.
export const PREF_QUESTIONS = [
  { key: 'who', title: '누구와 가나요?', say: '같이 가는 사람에 맞춰 골라 드릴게요.',
    options: [{ value: '혼자', label: '혼자' }, { value: '커플', label: '연인과' }, { value: '가족', label: '가족과' }, { value: '친구', label: '친구와' }] },
  { key: 'walk', title: '얼마나 걸을 수 있나요?', say: '오르는 시간으로 거를게요.',
    options: [{ value: 30, label: '가볍게', hint: '30분 안쪽' }, { value: 60, label: '적당히', hint: '1시간 안쪽' }, { value: 999, label: '오래도 좋아요', hint: '1시간 넘어도 괜찮아요' }] },
  { key: 'time', title: '시간은 얼마나 있나요?', say: '숙소에서 오가는 시간까지 더해 볼게요.',
    options: [{ value: 120, label: '2시간', hint: '짧게 다녀와요' }, { value: 240, label: '반나절', hint: '4시간쯤' }, { value: 600, label: '하루 종일', hint: '여유 있어요' }] },
  { key: 'scene', title: '어떤 풍경을 보고 싶나요?', say: '마음에 드는 풍경 하나만 골라 주세요.',
    options: [{ value: 'sun', label: '일출·노을' }, { value: 'flower', label: '억새·유채' }, { value: 'forest', label: '숲길' }, { value: 'sea', label: '바다 전망' }, { value: 'crater', label: '분화구' }] },
];

const SCENE_WORDS = { sun: ['일출', '노을'], flower: ['억새', '유채'], forest: ['숲길', '삼나무', '습지'], sea: ['바다'], crater: ['분화구'] };

export function sceneLabel(value) {
  return PREF_QUESTIONS[3].options.find(o => o.value === value)?.label ?? '';
}

// 오름이 고른 풍경과 맞는 분위기 태그 (없으면 [])
export function sceneMatches(o, scene) {
  const words = SCENE_WORDS[scene] || [];
  // '성산일출봉 전망'은 이름 속 '일출'일 뿐 일출 풍경이 아니라서 뺀다
  return (o.mood_tags || []).filter(t => !t.includes('성산일출봉') && words.some(w => t.includes(w)));
}

export function prefsDone(prefs = {}) {
  return PREF_QUESTIONS.every(q => prefs[q.key] !== undefined && prefs[q.key] !== null);
}

// 점수 규칙 (docs/추천규칙.md의 표와 같은 숫자)
export const SCORE = { who: 3, walk: 2, time: 2, scene: 3, sceneExtra: 1, walkOver: -2, timeOver: -3 };
export const MAX_SCORE = SCORE.who + SCORE.walk + SCORE.time + SCORE.scene + SCORE.sceneExtra;   // 11
export const LONG_WALK_MIN = 40;   // '오래도 좋아요'를 고르면 이 시간 이상 걷는 곳이 맞는 곳

const optionLabel = (key, value) => PREF_QUESTIONS.find(q => q.key === key).options.find(o => o.value === value)?.label ?? '';
const WHO_PHRASE = { 혼자: '혼자 가기 좋아요', 커플: '연인과 가기 좋아요', 가족: '가족과 가기 좋아요', 친구: '친구와 가기 좋아요' };

// 오름 하나의 점수와 '왜 추천했는지' 한 줄
export function scoreOreum(o, prefs, transport = '렌터카') {
  const walk = walkTotal(o), trip = fromStay(o, transport).min * 2 + walk;
  const scene = sceneMatches(o, prefs.scene);
  const longWalker = prefs.walk >= 999;
  const walkOver = !longWalker && walk > prefs.walk, timeOver = trip > prefs.time;
  const hit = { who: o.companions.includes(prefs.who), walk: longWalker ? walk >= LONG_WALK_MIN : !walkOver, time: !timeOver, scene: scene.length > 0 };
  const score = (hit.who ? SCORE.who : 0) + (hit.walk ? SCORE.walk : 0) + (hit.time ? SCORE.time : 0)
    + (hit.scene ? SCORE.scene + (scene.length >= 2 ? SCORE.sceneExtra : 0) : 0)
    + (walkOver ? SCORE.walkOver : 0) + (timeOver ? SCORE.timeOver : 0);
  const parts = [];
  if (hit.who) parts.push(WHO_PHRASE[prefs.who]);
  if (hit.walk) parts.push(`걷기 ${walk}분 (${optionLabel('walk', prefs.walk)})`);
  if (hit.time) parts.push(`총 ${trip}분 (${optionLabel('time', prefs.time)} 안)`);
  if (hit.scene) parts.push(`${sceneLabel(prefs.scene)} 풍경 (${scene.join('·')})`);
  const missed = [!hit.who && '동행은 조금 달라요', !hit.walk && (walkOver ? '걷는 시간이 더 길어요' : '걷는 시간이 조금 짧아요'),
    !hit.time && '시간이 더 걸려요', !hit.scene && '풍경은 조금 달라요'].filter(Boolean);
  let reason = parts.join(' · ');
  if (!parts.length) reason = '조건에 딱 맞지는 않지만, 가까운 곳 중에서 골랐어요';
  else if (missed.length) reason += ` · ${missed.join(' · ')}`;
  return { o, score, reason, hit, walk, trip, scene };
}

// 점수가 높은 순서로 n곳 (같은 점수면 다녀오는 시간이 짧은 곳 먼저)
const rankAll = (oreums, prefs, transport) => oreums.map(o => scoreOreum(o, prefs, transport))
  .sort((a, b) => b.score - a.score || a.trip - b.trip || a.o.id - b.o.id);

export function recommend(oreums, prefs, transport = '렌터카', n = 3) {
  return rankAll(oreums, prefs, transport).slice(0, n);
}

// ───────── 결과 화면: 다시 추천 받기 · 맞는 곳이 없을 때 ─────────
// '조건에 맞는 오름' = 동행, 걷는 시간, 총 시간이 모두 맞는 곳 (풍경은 맞으면 더 좋은 점수)
export const RECO_PAGES = 3;   // 다시 추천 받기를 누르면 1~3위 → 4~6위 → 7~9위 → 처음으로
const isFit = r => r.hit.who && r.hit.walk && r.hit.time;

export function recommendPage(oreums, prefs, transport = '렌터카', page = 0, n = 3) {
  const ranked = rankAll(oreums, prefs, transport);
  const pages = Math.max(1, Math.min(RECO_PAGES, Math.ceil(ranked.length / n)));
  const p = ((page % pages) + pages) % pages;
  const fits = ranked.filter(isFit).length;
  return { items: ranked.slice(p * n, p * n + n), fits, page: p, pages, empty: fits === 0 };
}

const FIELD_NAME = { walk: '걷는 시간', time: '시간', who: '동행' };

// 맞는 오름이 없을 때: 조건 하나를 바꾸면 몇 곳이 맞는지 (많이 맞는 순서, 많아야 2개)
export function relaxHints(oreums, prefs, transport = '렌터카') {
  const hints = [];
  for (const key of ['walk', 'time', 'who']) {
    const q = PREF_QUESTIONS.find(x => x.key === key);
    const best = q.options.filter(op => op.value !== prefs[key])
      .map(op => ({ key, value: op.value, label: op.label, count: rankAll(oreums, { ...prefs, [key]: op.value }, transport).filter(isFit).length }))
      .filter(h => h.count > 0).sort((a, b) => b.count - a.count)[0];
    if (best) hints.push({ ...best, text: `${FIELD_NAME[key]}을 '${best.label}'로 바꾸면 ${best.count}곳이 맞아요` });
  }
  return hints.sort((a, b) => b.count - a.count).slice(0, 2);
}

export function emptyReason(prefs) {
  return `${optionLabel('who', prefs.who)} · ${optionLabel('walk', prefs.walk)} · ${optionLabel('time', prefs.time)} — 이 세 가지가 모두 맞는 오름이 아직 없어요.`;
}
