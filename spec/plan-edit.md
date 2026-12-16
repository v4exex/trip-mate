# AI 플랜으로 저장된 일정 고치기 (도구)

오류 상태 코드는 `spec/placelist.md`의 공통 오류 표를 따르고, 일정 · 담기 · 빼기는 `spec/trips.md`, 대화 기억은 `spec/plan-memory.md`를 따른다. 로그인은 없다.

## 무엇을 하나

- AI 플랜(`/plan`)에서 **이미 저장된 일정**을 골라 말로 고친다. 예: "둘째 날 점심만 다른 곳으로 바꿔 줘", "첫날에 불국사 추가해 줘"
- AI가 일정을 다시 쓰지 않고 **도구**를 불러 요청한 곳만 DB에서 바꾼다. 도구 한 번은 항목 하나만 바꾸므로 요청하지 않은 곳은 바뀌지 않는다
- 일정에서 고치는 일(바꾸기 · 추가 · 빼기 · 옮기기)과 일정 조회 도구는 나중에 일정 안 채팅에서도 그대로 쓴다 (`ai/tools.py`에 한 번만 만든다)
- 일정이 없을 때 새로 만드는 흐름(`PlanOut`, `spec/plan-memory.md`)도 같은 LangChain 에이전트로 만든다(`response_format=ProviderStrategy(PlanOut)`, 도구는 `search_places`만). `trip_id`를 보낼 때만 이 고치기 모드가 된다
- 고치기는 **바로 DB에 반영된다** (저장 전 미리보기가 없다). 대신 무엇을 바꿨는지 화면에 보이고, 잘못 바뀌었으면 다시 말해 되돌린다

## 확인할 것

- 일정 상세(`/trips/<id>`)에 "AI로 고치기" 버튼이 있다. 누르면 `/plan?trip=<id>`로 간다
- 그 화면 위에 "『제목』 일정을 고치는 중" 안내와 일정 상세로 가는 링크가 보인다. 입력칸 안내는 "어떻게 고칠까요? (예: 둘째 날 점심만 바꿔 줘)"다
- 고쳐 달라고 보내면 진행 중에 "찾는 중…" 줄이 보이고, 끝나면 AI의 짧은 답과 **바뀐 내용 목록**(예: "국립경주박물관 → 불국사로 바꿨습니다")이 보인다
- 그 일정 상세를 열면 실제로 바뀌어 있고, 새로고침해도 그대로다. 요청하지 않은 일차 · 장소는 그대로다
- 여러 곳을 한 번에 말하면("첫날 식당 바꾸고 둘째날은 장소 하나 추가해줘") 바뀐 내용 목록에 여러 줄이 나온다
- 이어서 "방금 거 취소하고 원래대로" 같이 말할 수 있다 (대화 기억 `messages`는 `spec/plan-memory.md`와 같다. 고치기 모드에서 assistant 메시지는 AI의 글 답이다)
- 없는 일정(`/plan?trip=0`)이면 "일정을 찾을 수 없습니다."가 빨간 알림으로 보이고 보낼 수 없다
- "새 일정 만들기"를 누르면 고치기 모드를 벗어나 처음(`/plan`) 상태가 된다
- 도구가 실패해도(없는 장소, 같은 날 중복 등) 화면은 멈추지 않는다. AI가 서버의 한국어 오류를 보고 다시 시도하거나 안 된다고 답한다

## 주소와 응답

플랜 요청 — `POST /api/plan` (스트림 `text/event-stream`)
- 요청: `{ "messages": [...], "trip_id": 정수 또는 생략 }` (`messages` 규칙은 `spec/plan-memory.md`와 같다)
  - `trip_id`가 없으면 지금까지와 같다(새 플랜 `PlanOut`)
  - `trip_id`가 있으면 고치기 모드
- 고치기 모드의 이벤트(한 줄 `data: {...}`):
  - `{ "keyword": 문자열 }` — `search_places`를 부를 때마다 (지금과 같다)
  - `{ "changed": 문자열 }` — 일정을 바꾸는 도구(`change_place` · `add_place` · `remove_place` · `move_place`)가 성공할 때마다 한 줄. 문장은 **도구가 돌려준 결과 글 그대로**다. 예: "국립경주박물관 → 불국사로 바꿨습니다" · "1일차에 불국사을(를) 담았습니다" · "불국사을(를) 1일차에서 2일차로 옮겼습니다"
  - `{ "reply": 문자열 }` — AI의 마지막 글 답. 마지막에 한 번
  - `{ "error": 문자열 }` — 실패 (지금과 같다)
- 고치기 모드에서는 `{ "plan": ... }` 이벤트를 주지 않는다
- 실패
  - `404` `trip_id`의 일정이 없음: "일정을 찾을 수 없습니다." (스트림을 시작하기 전에)
  - `422` `trip_id`가 정수가 아님 · `messages` 규칙 위반

## 도구

모두 `backend/ai/tools.py`에 LangChain `@tool`로 둔다. 함수의 타입힌트와 독스트링이 곧 도구 설명이다. 도구는 일정 하나(`trip_id`)에만 일한다. `trip_id`는 서버가 `ToolRuntime`의 `context`(`TripContext`)로 주고, AI가 보는 인자에는 없다.

| 도구 | AI가 주는 값 | 하는 일 |
|---|---|---|
| `get_trip` | 없음 | 현재 일정을 본다: `title` · `day_count` · `items`(`trip_place_id` · `day` · `contentid` · `title`). `items`는 일차 → 그 일차 안 순서대로이고 순서 번호 필드는 없다 |
| `search_places` | `keyword` | 뜻이 가까운 장소 5곳을 의미(벡터) 검색(`PGVectorStore`, `ai/store.py`)으로 찾아 `contentid` · 이름 · 주소 · 종류 · 소개를 준다 |
| `change_place` | `trip_place_id`, `new_contentid` | 그 항목의 장소를 다른 장소로 바꾼다. **일차와 순서는 그대로**. 결과: "A → B로 바꿨습니다" |
| `add_place` | `contentid`, `day` | 그 일차의 맨 끝에 담는다 (`POST /places`와 같은 규칙). 결과: "N일차에 A을(를) 담았습니다" |
| `remove_place` | `trip_place_id` | 그 항목을 뺀다 (`DELETE /places/{trip_place_id}`와 같은 규칙). 결과: "N일차에서 A을(를) 뺐습니다" |
| `move_place` | `trip_place_id`, `day`, `before_trip_place_id`(없으면 그 일차 맨 끝) | 그 항목을 `day`일차로 옮기고 `before_trip_place_id` 항목 앞에 놓는다. 같은 일차 안에서 순서만 바꿀 수도 있다 (`PATCH /places/{trip_place_id}`와 같은 규칙). 결과: "A을(를) N일차에서 M일차로 옮겼습니다" 또는 "N일차 안에서 A의 순서를 바꿨습니다" |

- `trip_place_id`는 `trip_places` 표의 `id`(기본키)다. 기존 API의 `items[].id` · 경로의 `{trip_place_id}`와 같은 값이다. 새 컬럼은 없다
- 바꿀 대상은 장소 이름이나 `contentid`가 아니라 `get_trip`이 준 `trip_place_id`로 지목한다. 같은 장소가 여러 날에 있어도 헷갈리지 않는다
- `add_place` · `remove_place` · `move_place`는 `routers/trips.py`의 같은 이름 함수를 그대로 부른다(규칙 · 오류 문구가 같다). `change_place`만 새로 만든다

### 도구가 막는 것 (LLM 출력은 믿지 않는다)

도구가 실패하면 예외를 던지지 않고 **"오류: …"로 시작하는 한국어 글을 도구 결과로** AI에게 돌려준다(`safe` 데코레이터가 `HTTPException`의 `detail`을 글로 바꾼다). AI가 읽고 다시 시도하거나 사용자에게 알린다. 아무것도 바뀌지 않는다.

- `change_place`
  - 그 일정에 없는 `trip_place_id`(다른 일정의 항목 포함): "담은 장소를 찾을 수 없습니다."
  - `places`에 없는 `new_contentid`: "장소를 찾을 수 없습니다."
  - 그 일차에 같은 장소가 이미 있음: "이미 그 날에 담긴 장소입니다."
  - 같은 장소로 바꾸라고 하면 오류: "이미 그 장소입니다." 아무것도 바뀌지 않는다 (오류 글이므로 `changed` 줄도 없다)
- `add_place` · `remove_place` · `move_place`: `spec/trips.md` · `spec/trip-order.md`의 오류와 같다 (범위 밖 일차 `400`, 같은 날 중복 `409`, 없는 장소 · 항목 `404`, 놓을 위치가 올바르지 않음 `400`)
- 모르는 도구 이름이나 빠진 값은 LangChain이 처리한다(우리가 만든 문구가 아니다)
- 한 요청에서 단계(모델 호출 + 도구 실행) 최대 25번(`recursion_limit`). 넘으면 거기서 멈추고 `reply`로 "도구를 너무 많이 불러서 여기서 멈췄습니다…"를 알린다

## 서버가 하는 일

- 고치기 모드 시스템 프롬프트: 오늘 날짜 · 일정 id, "먼저 `get_trip`으로 현재 일정을 본다", "사용자가 말한 부분만 도구로 바꾸고 나머지는 건드리지 않는다", "새 장소는 `search_places`로 찾은 `contentid`만 쓴다", "끝나면 무엇을 바꿨는지 짧게 한국어로 알려 준다"
- LangChain 에이전트(`create_agent`, `ChatAnthropic`)에 도구와 프롬프트를 준다. 구조화 출력(`PlanOut`)은 쓰지 않는다. 요청마다 에이전트를 만들어 오늘 날짜가 새로 들어간다
- 도구 반복은 에이전트가 한다. `stream_mode='updates'`로 모델 호출 · 도구 실행이 끝날 때마다 메시지를 받아 `keyword` · `changed` · `reply`를 내보낸다. 비용(`won()`)은 AI 메시지의 `usage_metadata`로 더해 출력한다
- 모델 호출이 `anthropic.APIError`로 실패하면 `error` 이벤트: "AI 요청에 실패했습니다. 잠시 뒤 다시 시도해 주세요."
- 도구 하나가 성공하면 바로 커밋한다. 중간에 멈추면 거기까지는 반영되어 있다 (그래서 `changed` 줄로 어디까지 되었는지 보인다)

## 데이터

- 새 표 · 새 컬럼 · 마이그레이션 없다 (`trip_places.contentid`만 바뀐다)

## 화면 경로

- `/plan?trip=<id>` — 고치기 모드. `/plan` — 새 플랜 만들기 (지금과 같다)
- 일정 상세 `/trips/:id`에 "AI로 고치기" 버튼을 더한다

## 파일

- 서버: `ai/tools.py`(도구) · `ai/store.py`(`search_places`의 벡터 검색) · `schemas.py`(`PlanIn.trip_id`) · `routers/plan.py`(`run_agent` 공통 실행, `edit_events`, `new_plan_events`, 분기)
- 프론트: `src/api.js`(`planStream`에 `tripId` · `onChange`) · `src/routes/Plan.jsx` · `src/routes/TripDetail.jsx`(버튼)
- 테스트: `tests/test_plan_tools.py`

## 테스트 항목

`tests/test_plan_tools.py`. LLM을 부르지 않는다. 도구 함수(`runtime`에 `TripContext`를 넣어 부른다)와 `422`/`404` 검증만 테스트한다. 테스트가 만든 일정은 끝날 때 지운다.

1. `get_trip`은 `items`에 `trip_place_id` · `day` · `contentid` · `title`을 일차 → 순서대로 준다 (순서 번호 필드는 없다)
2. `change_place`를 하면 "바꿨습니다" 글을 돌려주고, 그 항목의 `contentid`만 바뀌며 `day` · 순서는 그대로다. 일정을 다시 봐도 같다
3. `change_place`: 없는 `trip_place_id` · 다른 일정의 항목이면 오류 글을 돌려주고, 그 항목은 그대로다
4. `change_place`: 없는 `new_contentid`면 오류 글, 아무것도 바뀌지 않는다
5. `change_place`: 그 일차에 같은 장소가 이미 있으면 "이미 그 날에 담긴 장소입니다.", 아무것도 바뀌지 않는다
6. `change_place`: 같은 장소로 바꾸면 "이미 그 장소입니다." 오류 글이고, 아무것도 바뀌지 않는다
7. `add_place`로 담으면 그 일차의 맨 끝에 들어가고, 범위 밖 일차 · 중복 · 없는 장소는 오류 글이다
8. `remove_place`로 빼면 `items`에서 사라지고, 다른 일정의 항목이면 오류 글이다
9. 모델에게 보이는 도구는 `get_trip` · `search_places` · `change_place` · `add_place` · `remove_place` · `move_place`이고, 그 인자에 `trip_id`와 `runtime`이 없다
10. `POST /api/plan`에 없는 `trip_id`를 보내면 `404`다 (LLM을 부르지 않는다)
11. `trip_id`가 정수가 아니면 `422`
12. `move_place`로 같은 일차 안에서 `before_trip_place_id` 앞으로 옮기면 순서만 바뀐다. 다른 일차의 순서는 그대로다
13. `move_place`로 다른 일차로 옮기면 `day`가 바뀌고 `before_trip_place_id`가 없으면 맨 끝에 놓인다
14. `move_place`: 그 일차에 같은 장소가 있으면 오류 글, 없는 항목 · 범위 밖 일차 · 올바르지 않은 놓을 위치도 오류 글이고 아무것도 바뀌지 않는다

## 브라우저에서 확인

1. 일정 하나(2일 이상, 일차마다 장소 2곳 이상)를 만들고 상세에서 "AI로 고치기"를 누른다
2. "둘째 날 첫 장소만 다른 곳으로 바꿔 줘"라고 보낸다 → 바뀐 내용 목록에 한 줄이 나온다. 일정 상세에서 그 항목만 바뀌었고 나머지는 그대로인지 확인한다
3. "첫날에 불국사 추가해 줘" → 첫날 맨 끝에 담긴다
4. "첫날 식당 바꾸고 둘째 날에 하나 추가해 줘" → 목록에 여러 줄
5. "방금 둘째 날 바꾼 거 취소해 줘" → 되돌아간다
6. 같은 날 이미 있는 장소로 바꿔 달라고 해 본다 → AI가 안 된다고 답하고 일정은 그대로다
7. `/plan?trip=0` → 빨간 알림 "일정을 찾을 수 없습니다."
8. "새 일정 만들기"를 누르면 고치기 모드가 풀린다

## 알려진 한계

- AI가 엉뚱한 항목을 지목할 수는 있다. 도구는 시킨 대로 정확히 실행하므로 틀린 지목은 그대로 반영된다. `changed` 줄과 일정 상세로 확인하고, 틀렸으면 되돌려 달라고 말한다
- 되돌리기 기능(undo)은 없다. 다시 도구로 고치는 것이 되돌리기다
- 도구 호출 중간에 실패하면 거기까지는 반영된 상태다 (한 번에 되돌리지 않는다)

## 아직 하지 않은 것

- 일정 안 채팅에서 같은 도구 쓰기 (`ai/tools.py`를 그대로 쓴다)
