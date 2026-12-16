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
