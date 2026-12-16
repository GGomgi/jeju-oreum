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
export function todayBanner(weather) {
  if (!weather || weather.kind !== 'rain') return null;
  return { title: `${hourLabel(weather.until)}까지 비`, text: '비 그친 뒤 다녀올 오름 코스를 준비했어요.' };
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
