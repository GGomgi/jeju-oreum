# AI 연결 구조

> 지금 상태: **연결 안 함**. 앱은 AI를 부르지 않고 규칙 추천(점수표)만 보여 줍니다.
> AI를 붙일 자리, 보낼 것·받을 것의 형식, 실패했을 때의 대비까지 만들어 두었습니다.

## 한눈에 보는 그림

```
 ┌──────────────────────────── 브라우저 (index.html) ────────────────────────────┐
 │                                                                                │
 │  ① 취향 4문항 ──▶ 결과 화면 ── "AI에게 추천받기" 버튼                          │
 │   (누구와·체력·시간·풍경)           │                                          │
 │                                     ▼                                          │
 │                      js/ai.js  getRecommendations()                            │
 │                       │                                                        │
 │      config.js ──────▶│ 연결 안 함? ── 예 ──────────────────────┐              │
 │      (provider·주소)  │                                          │              │
 │                       │ 아니오                                   │              │
 │  prompts/             ▼                                          │              │
 │  system-prompt.md ─▶ ② 요청 만들기                               │              │
 │  (고정 지시)          { system, user:{취향 답, 오름 후보 23개} }  │              │
 │                       │                                          │              │
 └───────────────────────┼──────────────────────────────────────────┼──────────────┘
                         │ POST (https)                             │
                         ▼                                          │
        ┌──────────── 내 서버 (프록시) ────────────┐                 │
        │  API 키는 여기에만 둔다                  │  ← 아직 없음     │
        │  요청을 AI 서비스에 전달, 답을 돌려줌    │                 │
        └──────────────┬───────────────────────────┘                 │
                       ▼                                             │
                  AI 서비스                                          │
                       │ 답: { recommendations:[ {id, reason, course} ×3 ] }
                       ▼                                             │
 ┌─────────────── 브라우저 ──────────────────────────────────────────┼──────────────┐
 │  ③ 답 검사 (validateAnswer)                                        │              │
 │     3곳 · 목록에 있는 id · 중복 없음 · reason 한 줄 · course 있음  │              │
 │       │ 통과                    │ 하나라도 틀림 / 오류 / 늦음      │              │
 │       ▼                         ▼                                  ▼              │
 │   AI 추천 카드 ◀──────  규칙 추천으로 대신하기 ◀──────────────────┘              │
 │   (이유 + 코스 설명)    (js/logic.js recommend · docs/추천규칙.md)                 │
 └────────────────────────────────────────────────────────────────────────────────┘
```

## 파일별 역할

| 파일 | 하는 일 | 바꿀 때 |
|---|---|---|
| [config.js](../config.js) | **AI 연결 설정 한 곳.** `provider`(`none`/`proxy`), `endpoint`, `timeoutMs`, 고정 지시 파일 위치. 지금은 `provider: 'none'` | AI를 붙이거나 끌 때 여기만 |
| [prompts/system-prompt.md](../prompts/system-prompt.md) | AI에게 **매번 똑같이** 보내는 고정 지시: 역할(추천 도우미 귤이), 후보 안에서만 고르기, 말투, 답의 형식 | AI의 말투·규칙을 바꿀 때 여기만 |
| [js/ai.js](../js/ai.js) | 요청 만들기 `buildRequest`, 보내기, 답 읽기·검사 `validateAnswer`, 실패하면 규칙 추천으로 대신하기 `getRecommendations` | 형식이나 실패 처리를 바꿀 때 |
| [js/logic.js](../js/logic.js) | 규칙 추천(점수표) `recommend` — AI가 안 될 때 대신 쓰는 **예비 추천** | 점수 규칙을 바꿀 때 |
| [index.html](../index.html) | 결과 화면의 **AI 자리**(연결 안 함 / 버튼 / 생각 중 / 결과)와 카드 | 화면 모양을 바꿀 때 |
| [oreums.json](../oreums.json) | AI가 고를 수 있는 **후보 전체**. 여기에 없는 오름은 추천될 수 없음 | 오름을 더하거나 고칠 때 |
| [tests/ai.test.mjs](../tests/ai.test.mjs) | 형식 검사·실패 대비를 확인하는 시험 (가짜 서버로) | |
| docs/AI연결구조.md | 이 문서 | |

## AI에게 보내는 것 (요청)

`POST {endpoint}` · `Content-Type: application/json`

```json
{
  "system": "(prompts/system-prompt.md 전체 글)",
  "user": {
    "prefs": { "who": "커플", "walk": 60, "time": 240, "scene": "sun", "scene_label": "일출·노을" },
    "transport": "렌터카",
    "weather": "rain",
    "candidates": [
      { "id": 12, "name": "사라봉", "region": "북", "difficulty": "쉬움",
        "walk_minutes": 40, "trip_minutes": 70,
        "companions": ["혼자","커플","가족","친구"], "mood_tags": ["노을","바다 전망"],
        "rain_ok": true, "summary": "도심 가까이에서 …", "notice": "(있을 때만)",
        "unverified": ["해발 높이·소요 시간·계절(…)", "난이도·동행·분위기 태그·비 오는 날 판단은 …"],
        "nearby": [ { "name": "제주도립미술관", "kind": "미술관" } ] }
      /* … oreums.json의 오름 전부 */
    ]
  }
}
```

| 항목 | 뜻 |
|---|---|
| `prefs.walk` | 걸을 수 있는 분 (30 · 60 · 999=오래도 좋아요) |
| `prefs.time` | 가진 시간 분 (120 · 240 · 600) |
| `prefs.who` | `혼자` `커플` `가족` `친구` — 동행별로 이유의 첫 문장이 달라진다 |
| `prefs.scene` | `sun` `flower` `forest` `sea` `crater` |
| `weather` | `rain`이면 `rain_ok: true`인 오름만 추천 가능 |
| `walk_minutes` / `trip_minutes` | 걷는 시간 / 숙소에서 오가는 시간까지 합친 시간. **오름을 고르는 데만 쓰고 글에는 쓰지 않는다** |
| `unverified` | 아직 확인되지 않은 내용(oreums.json의 `check_needed`). 글에 쓰지 말라고 지시한다 |
| `nearby` | 근처(약 25km 이내) 실내 장소 최대 3곳의 이름·종류. 없으면 빈 목록 |

**보내지 않는 것:** 이름·이메일·전화번호·위치·여행 날짜 같은 개인 정보, 정확한 주소, 실내 장소의 영업시간.

## AI에게서 받는 것 (답)

JSON 하나만. 설명이나 ```코드 블록``` 없이. 추천마다 **제목 한 줄 → 이유 두 문장 → 꿀팁 한 줄**, 코스는 **출발 → 오름 → 근처 들를 곳** 순서.

```json
{
  "recommendations": [
    { "id": 12, "title": "도심 가까이서 노을 보는 오름",
      "reason": "노을을 보며 걷기 좋은 곳이에요! 바다를 보며 산책해 보세요.",
      "tip": "해 지기 전에 도착해 보세요.",
      "course": { "depart": "숙소에서 사라봉 쪽으로 출발해요.", "oreum": "산책하듯 올라 바다와 노을을 봐요.", "nearby": "근처에 들를 곳 정보는 아직 없어요." } },
    { "id": 11, "title": "…", "reason": "…", "tip": "…", "course": { "depart": "…", "oreum": "…", "nearby": "…" } },
    { "id": 6,  "title": "…", "reason": "…", "tip": "…", "course": { "depart": "…", "oreum": "…", "nearby": "…" } }
  ]
}
```

| 항목 | 지켜야 할 것 (앱이 검사) |
|---|---|
| `recommendations` | 정확히 **3개**, 어울리는 순서대로 |
| `id` | oreums.json에 있는 숫자 id, 중복 없음. `weather`가 `rain`이면 `rain_ok: true`인 오름만 |
| `title` | 한 줄, 30자 이하 |
| `reason` | **정확히 두 문장**(`.` `!` `?`로 끝남), 한 줄, 80자 이하 |
| `tip` | 한 줄, 50자 이하 |
| `course` | `depart` · `oreum` · `nearby` 세 칸, 칸마다 한 줄 80자 이하 |

내용(말투, 동행별로 먼저 말할 것, 확인 필요 정보를 말하지 않기)은 앱이 검사할 수 없어서 [prompts/system-prompt.md](../prompts/system-prompt.md)의 규칙으로 지시한다.

## 안 될 때는 (언제나 규칙 추천 3곳을 대신 보여 줌)

| 상황 | 화면에 나오는 말 |
|---|---|
| `provider: 'none'` (지금) | 🤖 AI 추천 `연결 안 함` — 지금은 규칙 추천을 보여 드려요 |
| 서버 오류(500 등) | AI가 답하지 못했어요 (500) — 규칙 추천을 보여 드려요 |
| 인터넷 끊김·서버 꺼짐 | AI에 연결하지 못했어요 — 규칙 추천을 보여 드려요 |
| 15초 안에 답 없음 | AI 답이 늦어요 — 규칙 추천을 보여 드려요 |
| 답이 JSON이 아니거나 형식이 틀림(2곳, 없는 id, 중복 등) | AI 답을 읽지 못했어요 — 규칙 추천을 보여 드려요 |
| 고정 지시 파일을 못 읽음 | AI에 연결하지 못했어요 — 규칙 추천을 보여 드려요 |

## 나중에 AI를 붙이려면

1. **내 서버(프록시)를 만든다.** 위 요청을 받아 AI 서비스에 전달하고, 답을 그대로 돌려주는 작은 서버입니다. AI 서비스의 **API 키는 이 서버에만** 둡니다.
2. [config.js](../config.js)에서 `provider: 'proxy'`, `endpoint: '서버 주소(https://…)'`로 바꾼다.
3. 결과 화면에 "AI에게 추천받기" 버튼이 켜진다. 끝.

## 내 컴퓨터에서 시험하기 (하위 에이전트가 AI 역할)

실제 AI 서비스(키)가 없어도 전체 흐름을 눌러 볼 수 있습니다.

```
 브라우저 ──POST──▶ server/ai-test-server.mjs (http://localhost:8787)
 (화면의 AI 추천)          │ 요청을 .ai-test/inbox/<id>.json 에 저장
                           ▼
              하위 에이전트 (server/ai-test-tool.mjs wait 로 기다림)
              prompts/system-prompt.md 를 지시로 받아 읽고 직접 3곳을 골라
                           │ 답을 .ai-test/outbox/<id>.json 에 저장
                           ▼
 브라우저 ◀──── 서버가 답 파일을 그대로 돌려줌 ──── 화면이 검사 후 카드로 표시
```

| 파일 | 역할 |
|---|---|
| [server/ai-test-server.mjs](../server/ai-test-server.mjs) | 시험 서버. 앱 파일을 보여 주고, **이 주소에서만** `config.js`를 시험용(`proxy`, `localhost:8787`)으로 바꿔 보낸다. 저장소의 `config.js`와 GitHub Pages는 그대로 '연결 안 함'. 키는 쓰지 않고, 내 컴퓨터(127.0.0.1)에서만 열린다. |
| [server/ai-test-tool.mjs](../server/ai-test-tool.mjs) | 에이전트용 도구: `wait`(요청 기다리기) · `check <id>`(답 형식 검사) · `stop`(멈추기) |
| `.ai-test/` | 요청·답이 잠깐 쌓이는 폴더. `.gitignore`로 GitHub에 올라가지 않는다. |

- 켜기: `node server/ai-test-server.mjs` 후 http://localhost:8787 을 연다. 그리고 AI 역할을 할 에이전트를 띄운다.
- 화면: 결과 화면의 "AI에게 추천받기"를 누르면 **추천을 고르는 중…** 이 보이고, 답이 오면 AI 카드(이유 + 코스 설명)로 바뀐다.
- 끄기: `node server/ai-test-tool.mjs stop` (에이전트 멈춤), 서버는 Ctrl+C.
- 주의: 시험용 AI는 진짜 AI가 아니라 에이전트라서, 말투·내용의 품질은 실제 AI와 다를 수 있다.

## 꼭 지킬 것

- **.gitignore가 비밀 파일을 막아 준다.** `.env`, `*.key`, `*.pem`, `secrets.*`, `config.local.js`, `.claude/settings.local.json` 같은 파일은 GitHub에 올라가지 않습니다. 단, `config.js` 자체는 **일부러 막지 않습니다**: 앱이 불러가야 해서 막으면 웹에서 앱이 깨집니다. 그래서 `config.js`에는 키가 없어야 합니다. 키는 서버 쪽 `.env` 파일에만 둡니다.
- `.gitignore`는 **아직 올라가지 않은 파일**만 막습니다. 이미 올라간 키는 파일을 지워도 기록에 남으므로, 키가 올라갔다면 그 키를 폐기하고 새로 받아야 합니다.
- **config.js에 API 키를 쓰지 않는다.** GitHub Pages로 올리면 이 파일은 누구나 볼 수 있습니다. (테스트가 `key`·`token`·`secret`·`password` 이름의 설정이 없는지 확인합니다.)
- AI 답은 **그대로 믿지 않는다.** 앱이 형식과 id를 검사하고, 틀리면 버립니다. 다만 `reason`·`course`의 **내용이 사실인지**는 검사할 수 없어서, 고정 지시에 "목록에 있는 값만 쓰기"를 넣어 두었습니다. 실제로 붙이면 샘플 답을 눈으로 확인해 주세요.
- 오름 숫자 중 `확인 필요` 표시가 붙은 값은 AI도 그대로 읽습니다. 공식 자료와 대조한 뒤에 붙이는 편이 좋습니다.

## 오름 도우미 (챗봇 대화창)

추천 3곳을 고르는 AI와는 별개로, 오름에 대한 질문에 **답만** 하는 대화창이에요. 화면 오른쪽 아래의 둥근 귤이 아이콘을 누르면 열려요.

```
 앱 (index.html)                         시험 서버 (server/ai-test-server.mjs)             하위 에이전트
 ┌──────────────┐  질문 + 지난 말 6개    ┌──────────────────────────────┐  inbox 파일   ┌──────────────┐
 │ 대화창       │ ─────────────────────▶ │ POST /api/chat               │ ────────────▶ │ AI 역할      │
 │ 생각하는 중… │      (오름 정보는      │ + 서버가 가진 oreums.json    │               │ (챗봇)       │
 │              │       보내지 않음)     │ + prompts/helper-prompt.md   │ ◀──────────── │ data 안에서만│
 └──────────────┘ ◀───────────────────── └──────────────────────────────┘  outbox 답    └──────────────┘
                   {"answer": "…"}
```

| 파일 | 역할 |
|---|---|
| [prompts/helper-prompt.md](../prompts/helper-prompt.md) | 챗봇 고정 지시: `data` 안에서만 답하기, 없으면 "저장된 정보에는 없어요.", 되묻지 않기, 코스 안 짜기, 답 형식 |
| [config.js](../config.js) | `chatEndpoint`(비어 있으면 연결 안 함)와 `chatTimeoutMs` |
| [js/ai.js](../js/ai.js) | `askHelper`: 질문 보내기, 답 검사, 실패 이유 알려 주기 |
| [server/ai-test-server.mjs](../server/ai-test-server.mjs) | `/api/chat`: 질문에 서버의 oreums.json과 고정 지시를 붙여 inbox에 쌓기 |

- 연결 안 함이면 입력창이 꺼지고 "지금은 오름 도우미가 연결되어 있지 않아요."가 보여요.
- 서버가 답하지 못하면(시간 초과·오류·엉뚱한 형식) 이유를 말풍선으로 알려 줘요. 지어낸 답을 대신 보여 주지는 않아요.
- 오름의 값(시간·난이도 등)을 말하면 끝에 "※ 확인 중인 정보예요."가 붙어요. 데이터가 아직 공식 자료와 맞춰 보지 않은 값이기 때문이에요.

