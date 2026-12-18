// AI 연결 설정은 이 파일 한 곳에서만 바꿉니다.
// ⚠️ 이 파일은 웹에 그대로 공개됩니다. API 키·비밀번호·토큰은 절대 여기에 쓰지 마세요.
//    키는 '내 서버(프록시)'에만 두고, 이 앱은 그 서버 주소로만 요청을 보냅니다. (docs/AI연결구조.md)
export const AI_CONFIG = {
  // 'none'  = 연결 안 함 (지금 상태): AI를 부르지 않고 규칙 추천만 보여 줍니다.
  // 'proxy' = 내 서버로 요청을 보내 AI 추천을 받습니다. endpoint도 채워야 합니다.
  provider: 'none',

  // provider가 'proxy'일 때 요청을 받을 서버 주소. https:// (개발 중엔 http://localhost 도 가능)
  endpoint: '',

  // 이 시간(밀리초) 안에 답이 없으면 AI를 포기하고 규칙 추천을 보여 줍니다.
  timeoutMs: 15000,

  // AI에게 매번 똑같이 보낼 고정 지시가 들어 있는 파일
  systemPromptPath: 'prompts/system-prompt.md',

  // '오름 도우미' 대화창(챗봇)이 질문을 보낼 서버 주소. provider가 'proxy'일 때만 쓰고, 비워 두면 연결 안 함.
  // 고정 지시는 prompts/helper-prompt.md, 오름 정보(oreums.json)는 서버가 가진 것으로 답합니다.
  chatEndpoint: '',
  chatTimeoutMs: 30000,

  // 가입·로그인·기록은 Supabase에 저장합니다. 비밀번호는 Supabase가 해시로만 저장해요. (supabase/schema.sql)
  // 둘 다 비워 두면 로그인은 안 쓰고 '로그인 없이 쓰기'만 돼요.
  // ⚠️ 여기에는 '공개용 키'(anon 또는 publishable)만 넣습니다. secret·service_role 키와 DB 비밀번호는 절대 넣지 마세요.
  //    (비밀 키가 들어 있으면 앱이 로그인을 쓰지 않습니다)
  supabaseUrl: 'https://dsgleuhmodfmfctvnybk.supabase.co',
  supabaseKey: 'sb_publishable_ORZWUwk4XrahRWJgULDnfA_ZfcOz40J',   // 공개용 키 (접근 규칙 RLS가 있어야 안전합니다)
  authTimeoutMs: 10000,
};
