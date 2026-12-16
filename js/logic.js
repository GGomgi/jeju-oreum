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
  return { title: `${hourLabel(weather.until)}까지 비`, text: count ? `비 그친 뒤 다녀올 오름 코스 ${count}개를 준비했어요.` : '비 그친 뒤 다녀올 오름 코스를 준비했어요.' };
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
export function buildCourse(stops, { start = '15:00', transport = '렌터카', from = STAY } = {}) {
  let t = toMin(start), here = from, travel = 0;
  const items = stops.map(o => {
    const pos = placeOf(o.location);
    const move = travelMin(roadKm(here, pos), transport);
    travel += move; t += move;
    const arrive = t; t += walkTotal(o);
    here = pos;
    return { id: o.id, name: o.name, move, arrive: toHHMM(arrive), leave: toHHMM(t), walk: walkTotal(o), notice: o.notice };
  });
  return { stops: items, start, end: toHHMM(t), travel, transport, beforeSunset: t <= toMin(SUNSET) };
}

export function courseTags(course, oreums, month) {
  const season = seasonOf(month);
  const os = course.stops.map(s => oreums.find(o => o.id === s.id));
  const tags = [];
  if (course.beforeSunset) tags.push({ t: '해 지기 전 끝', k: '' });
  if (course.stops.every(s => s.walk <= 40)) tags.push({ t: '짧은 산책', k: '' });
  if (os.some(o => (o.best_seasons || []).some(x => x.startsWith(season)))) tags.push({ t: '지금 제철', k: 'hot' });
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
export function removeStop(course, id, oreums) {
  const stops = course.stops.filter(s => s.id !== id).map(s => oreums.find(o => o.id === s.id));
  return buildCourse(stops, { start: course.start, transport: course.transport });
}

// 함께 가는 사람에게 보낼 글
export function shareText(course, dateIso) {
  const lines = course.stops.map(s => `${s.arrive} ${s.name} (${s.walk}분 걷기)`);
  return [`[오늘, 제주] ${dateLabel(dateIso)} 일정`, `${course.start} 숙소 출발`, ...lines, `${course.end} 끝`].join('\n');
}
