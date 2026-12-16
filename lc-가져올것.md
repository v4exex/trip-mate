# trip-mate-lc에서 가져올 것

**목적**: `trip-mate-lc`를 한꺼번에 복사하지 않고, 기능을 하나씩 가져오면서 공부한다. 가져올 때마다 `-lc`의 방식(LangChain)과 `trip-mate`의 방식(SDK 직접 호출)을 비교하고, 읽고 설명할 수 있을 때 커밋한다. 그래서 각 기능은 작게 나눠서 진행하고, 끝날 때 "`-lc`는 이렇게, 지금은 이렇게, 차이는 이것"을 짧게 정리한다.

`trip-mate-lc`의 AI 기능 중 `trip-mate`에 적용할 만한 것을 정리한다. AI 쪽은 `trip-mate`가 이미 `anthropic` · `voyageai` SDK를 직접 호출하므로 LangChain을 들이지 않고 같은 방식으로 옮긴다.

별개로, 데이터 쪽 방향이 하나 더 있다: `data/places.json` 파일에서 시드하는 대신 **TourAPI를 직접 호출해 가져오게 바꾼다**(맨 아래 "TourAPI 동기화" 참고).

## 현재 차이

| | trip-mate (지금) | trip-mate-lc |
|---|---|---|
| 호출 방식 | `anthropic` SDK 직접 (`client.messages.*`) | LangChain (`create_agent`, `ChatAnthropic`) |
| 대화 기억 | 없음. 프론트가 매번 `messages` 전체를 보냄 | `PostgresSaver`, `thread_id = trip_id` |
| 채팅 도구 | 없음 (`plan.py`에만 `search_places` 루프) | 5개 (아래 참고) |
| 장소 검색 | `PGVectorStore` 의미 검색 (`search_places` 도구) | `PGVectorStore` 의미 검색 |
| 이용정보 검색 | 장소 1개 고정 (`ask.py`) | `documents` 벡터 검색 + citations |
| 일정 조작 | 채팅에선 불가 | `save_plan` · `change_place` · `get_trip` |

## 화면(메뉴) 정리

지금 메뉴: 장소 · 일정 · 채팅 · AI플랜 · 찜 (유사도검색 메뉴 · 화면 · `/api/places/similar`는 지웠다). 강의 따라가며 섞여서 정리가 필요하다. `-lc`는 장소 · 일정 · 찜 3개뿐이고, 채팅은 일정 상세 화면 안의 `TripChat` 컴포넌트다.

**정한 것**
- **AI플랜은 유지한다 ("만들기").** 일정이 없어도 요청 한 번으로 일정을 만들고 저장하며, 저장 전에 미리 볼 수 있다. `-lc`에는 없는 `trip-mate`만의 장점이다
- **채팅은 일정 화면 안으로 옮긴다 ("다듬기 · 질문").** 일정별 대화 기억(DB) + 도구. AI플랜에서 저장하면 그 일정 화면에서 채팅으로 이어진다
- **대화 기억 두 가지를 둔다.** 일정 채팅은 서버(DB, `chat_messages`)가 기억하고, AI플랜은 프론트 `messages` 배열로 새로고침 전까지만 기억한다(저장 안 함). 기억 방식 비교가 공부 포인트다
- **일정 수정은 도구로 한다. 일정 채팅과 AI플랜이 같은 도구를 쓴다.** `get_trip` · `change_place` · 장소 추가 · 장소 삭제. 도구 한 번은 행 하나만 바꾸므로 요청하지 않은 곳은 바뀌지 않는다(여러 곳이면 도구를 여러 번 부름). 도구 루프도 공통 함수로 둔다
  - AI플랜 새로 만들기: 지금처럼 `PlanOut` + 저장 버튼
  - AI플랜 기존 일정 수정: `PlanIn`에 `trip_id`를 선택 입력으로 받고 같은 도구를 쓴다
  - 하지 않는 것: 일정 전체를 delete + insert로 갈아끼우기, "바뀐 날만 교체", 변경 명령 스키마. AI가 일정을 다시 쓰면 요청하지 않은 곳이 바뀔 수 있어서 도구 방식으로 대신한다
  - 순서: 일정 채팅의 도구를 먼저 만들고, 그다음 AI플랜 수정에 재사용한다
  - 도구 검증: 새 `contentid`가 실제로 있는지, 대상이 있는지(`None`), 같은 날 같은 장소 중복(유니크 제약)을 한국어 에러로 돌려준다. 바꿀 대상은 `day`(또는 `position`)까지 받아 애매하지 않게 한다

**정할 것**
- ~~유사도검색 메뉴/화면(`Search.jsx`)~~: 지웠다 (서버 `/api/places/similar`도). 필요하면 나중에 다시 넣는다
- 독립 `/chat`(일정 없는 일반 질문): 일정 채팅을 만든 뒤 필요한지 보고 정한다
- AI플랜 프론트 `messages`에 이전 플랜(`PlanOut` JSON)을 assistant 메시지로 넣는 방식, 대화가 길어질 때 초기화 버튼
- AI플랜 저장 후 그 일정 화면으로 이동할지
- `AskPlace`(장소 상세의 질문 상자, `/api/ask`): 일정 채팅이 `search_documents`로 이용정보를 답하게 되면 겹칠 수 있다

## 가져올 것 (우선순위순)

### 1. 대화 기억 — 서버가 기억한다
- `chat_messages` 테이블: `id`, `trip_id`, `role`, `content`, `created_at` (+ Alembic 마이그레이션)
- `POST /api/trips/{id}/chat`: 최근 N개를 읽어 `messages`로 보내고, 답이 끝나면 user · assistant를 저장
- `GET /api/trips/{id}/chat`: 기록 조회 (새로고침해도 이어짐)
- 텍스트만 저장한다(도구 호출 블록은 저장하지 않음). 길어지면 오래된 것부터 자른다
- 프론트 `Chat.jsx`: 처음에 기록을 불러오고, 전체 `messages` 대신 새 질문만 보낸다

### 2. 채팅에 도구 붙이기
- `plan.py`의 `for turn in range(10)` 도구 루프를 공통 함수로 뺀다 (`create_agent`가 하던 일)
- 도구 실행 함수에 `trip_id`를 인자로 넘긴다 (`ToolRuntime[TripContext]` 대체)
- 채팅 · 플랜이 같은 루프를 쓴다. `won()` 비용 계산과 잘림 에러 처리는 유지

### 3. `search_places`를 의미 검색으로
- 지금 `contains(keyword)`라 "조용한 한옥 카페" 같은 문장에 약하다
- (끝) `search_places` 도구가 `PGVectorStore`로 의미 검색한다. `/api/places/similar`는 지웠다

### 4. `search_documents` + 출처(citations)
- `documents`(쉬는 날 · 영업시간 · 주차)를 벡터 검색
- 결과를 `search_result` 블록 + `citations: enabled`로 돌려주고, 답 끝에 `sources` SSE 이벤트를 보낸다
- 구현 전에 SDK 문서로 블록 형식을 확인한다

### 5. 일정 조작 도구 (일정 채팅 · AI플랜 공용)
- `get_trip()`, `change_place(day, old, new)`, 장소 추가, 장소 삭제 (`-lc`의 `save_plan`은 전체 교체라 가져오지 않는다)
- 새로 만들지 말고 `trips` 라우터 로직을 호출한다
- 위 "화면(메뉴) 정리"의 도구 검증 규칙을 따른다

### 6. 사소한 것
- 시스템 프롬프트에 오늘 날짜를 넣는다 ("내일", "이번 주말" 해석)

## 그대로 가져오면 안 되는 것 (`-lc`의 문제)

- `search_places`의 `place.metadata['overview']` — `metadata_columns`에 없어 KeyError 가능성 (읽기만 했고 실행은 안 함)
- `save_plan` — LLM이 준 contentid를 검증 없이 저장. `trip-mate`의 `plan/save`처럼 모르는 id · 중복을 거른다
- `change_place` — `trip_place`가 `None`일 때 처리 없음, 새 contentid 존재 확인 없음
- `thread_id` — POST는 int, GET은 str로 써서 불일치
- 프롬프트 오타 `save_plane`
- import 시점의 DB 연결 · `checkpointer.setup()` · Windows 이벤트 루프 정책 해킹 (직접 호출에선 불필요)
- 디버그 `print`

## `trip-mate`에서 유지할 것

- `won()` 비용 계산, `PlanOut` 구조화 출력, 잘림 `ValidationError` 처리
- `plan/save`의 LLM 출력 검증
- 한국어 `detail` 에러 메시지

## 의존성

- AI 기능에 새 패키지 필요 없음 (`anthropic`, `voyageai`로 충분)
- `pyproject.toml`의 `langchain-postgres`, `langchain-voyageai`는 쓰이지 않을 가능성이 큼 → 나중에 정리 여부 결정
- TourAPI 호출은 `scripts/collect_intro.py`가 이미 쓰는 `httpx`로 한다. `pyproject.toml`에 직접 적혀 있지 않으므로(`fastapi[standard]`가 끌고 옴) 명시할지 확인

## 진행 상황 · 남은 정리 (LangChain 전환)

- 일정 고치기 모드(`/api/plan`에 `trip_id`)는 LangChain(`create_agent` + `@tool`)으로 옮겼다
- **`search_places`를 의미 검색(`PGVectorStore`)으로 바꿨다** (위 "가져올 것" 3번 끝). `backend/ai/store.py`(새 파일, `-lc`의 `ai/store.py`와 같은 방식 + 좌표 · 종류 메타데이터). 새 플랜(SDK)도 같은 `search_places(keyword)`를 쓴다. 기존 SQL `cosine_distance`와 결과 순서가 같음을 확인했다
- **결정: `PGVectorStore`를 유지한다** (코드는 줄지 않았지만 `-lc`와 같은 방식으로 맞추고, 이후 필터 · 혼합 검색 · `search_documents`에 이어 쓴다)
- **Voyage 무료 한도: 분당 3회(RPM).** 검색 한 번이 임베딩 1회라서 AI가 연달아 검색하면 한도에 걸릴 수 있다. 결제 수단을 등록하면 풀린다(Voyage 대시보드). 한도에 걸리면 지금은 오류가 그대로 올라온다 → 처리(재시도 · 한국어 오류 글)를 정해야 한다
- `-lc`의 `place.metadata['overview']`는 쓰지 않고 소개글은 `page_content`로 읽는다 (`-lc`의 버그 회피)
- **새 플랜 만들기도 LangChain으로 옮겼다.** `create_agent(response_format=ProviderStrategy(PlanOut), tools=[search_places_tool])`. 잘린 응답은 `StructuredOutputValidationError`로 올라와 한국어 오류로 알린다(`ToolStrategy`의 자동 재시도는 긴 JSON이 또 잘려 비용만 들어서 쓰지 않음). 모델은 `max_tokens=8000`인 `plan_model`을 따로 둔다. 일정 고치기와 같은 `run_agent`(스트림 읽기 · 비용 · 키워드)를 쓴다
- 지운 것: `run_tools`, `TOOLS`, `SEARCH_PLACES_TOOL`, `plan()`의 `client` 인자, SDK 반복문, SDK용 `search_places(keyword)` 함수(`@tool` 안으로 합침)
- `spec/plan-edit.md`도 지금 구조에 맞게 고쳤다
- 대화 기억(체크포인터, `langgraph-checkpoint-postgres`)은 일정 채팅을 만들 때 설치를 따로 묻는다

## 추후 할 것 — 이용정보 검색 (`search_documents`)

**지금은 하지 않는다.** 데이터(`detailIntro2` 상세)가 쌓인 뒤에 한다. 지금 AI채팅(상단 질문 갈래 · 일정 안 채팅)은 도구가 `search_places`(장소 소개 `overview`)뿐이라 쉬는 날 · 영업시간 · 주차 같은 이용정보에는 답하지 못한다. `document` 표(`id · source · title · text`)는 `routers/ask.py`(장소 상세의 질문 상자)만 읽는다.

`-lc`는 이미 한다: `search_documents`(`documents` 벡터 검색 20개 → `VoyageAIRerank` `rerank-2.5-lite`로 5개 → `search_result` + `citations`) · `search_documents_by_name`(제목에 이름이 든 글) · 시스템 프롬프트에 "이용정보는 `search_documents`로 찾는다", 답 끝에 `sources` 이벤트. 글은 `scripts/load_documents.py`가 `data/clean/intro.json` + `data/document_vectors.json`에서 넣는다.

할 일:
1. `document`에 `embedding` 컬럼 추가 (Alembic). `places.embedding`은 그대로 둔다 — `places`는 "장소 찾기", `document`는 "답변 근거 찾기"다
2. `document` 글의 벡터 만들기 (`scripts/embed_places.py`와 같은 방식, 글 전체 `text`를 벡터로)
3. `ai/store.py`에 `document`용 `PGVectorStore` + `VoyageAIRerank`, `ai/tools.py`에 `search_documents`(필요하면 `search_documents_by_name`)
4. 두 에이전트(`answer_events`의 질문 갈래 · `build_edit_agent`)의 도구 목록과 프롬프트에 추가. 출처(citations · `sources`)를 보일지 정한다
5. 데이터: 경주 상세는 음식점 214곳뿐이고 관광지 등은 없다 → `collect_intro gyeongju`(638회)와 경기도 상세(`collect_intro gyeonggi`)를 이어받아 채운다. `detailIntro2`는 하루 한도가 있어 며칠에 나눈다
6. 검색 품질 확인: `-lc`의 `eval/`(질문 + 정답 글 id → 몇 위에 나오는지)를 참고
7. `ask.py`는 글이 없으면 소개글로 답하게 이미 고쳤다. 검색 도구가 생기면 장소 상세 질문 상자와 겹치는지 다시 본다

## 추후 할 것 — TourAPI 동기화 (places.json → API)

**지금은 하지 않는다.** `places.json`(638곳 스냅숏)을 그대로 쓰고 AI 기능을 먼저 한다. 나중에 경주 말고 다른 지역으로 확대할 때 한다(최신 정보 반영이 목적이 아니라 지역 확대가 목적).

확대할 때 같이 정할 것:
- 지역코드(`areaCode` · `sigunguCode`)를 스크립트 인자로 받아 지역별로 돌린다
- 장소가 어느 지역인지 구분할 방법 (TourAPI에 없는 컬럼을 만들지 말라는 규칙과 부딪히므로 먼저 상의)
- 테스트가 638곳에 기대고 있어서, 확대하면 테스트 기준을 어떻게 할지
- 지역이 늘면 호출 수가 지역 수만큼 늘어나므로 아래 "호출이 많은 문제" 방식이 필요해진다

### 현재
- `scripts/seed.py`: `places.json` + `place_vectors.json` → `places`
- `scripts/collect_intro.py`: 이미 TourAPI(`detailIntro2`)를 부르지만 장소 목록은 `places.json`에서 읽는다

### 호출이 많은 문제를 이렇게 푼다
1. **요청 때마다 부르지 않는다.** 동기화 스크립트(예: `sync_places.py`)를 내가 직접 돌리고, 결과는 DB에 둔다. 서비스는 DB만 읽는다 (속도 · 호출 한도 · 벡터 검색 때문)
2. **목록은 페이지로 한 번에 많이.** `areaBasedList2`에 `numOfRows`를 크게 주고 `contenttypeid`별로 돈다. 638곳이면 수 번~십수 번 호출. 지역/시군구 코드는 구현 때 문서로 확인
3. **상세(`overview`)는 처음 한 번만 전부, 그다음부턴 바뀐 것만.** `detailCommon2`는 장소당 1번이라 처음엔 638번. 이후엔 목록의 `modifiedtime`이 DB와 다른 장소 · 새 장소만 상세를 부른다 → 평소엔 목록 몇 번 + 바뀐 몇 건
4. **중간에 멈춰도 이어진다.** 장소마다 upsert하고 커밋한다. 이미 `overview`가 있고 `modifiedtime`이 같으면 건너뛴다
5. **실패는 모아서 재시도.** `scripts/collect_intro.py`처럼 재시도 3번 + `time.sleep(0.1)` + 실패한 `contentid` 목록 출력. 다시 돌리면 실패한 것만 채워진다
6. **임베딩은 필요한 것만, 묶어서.** 새로 생기거나 `overview`가 바뀐 장소만 Voyage에 리스트로 한 번에 보낸다(여러 개씩 묶음)
7. **음식점 `documents`도 같은 방식.** `places`(DB)를 읽고 `modifiedtime`이 바뀐 곳만 `detailIntro2`를 다시 부른다
8. **호출 한도 확인.** 공공데이터포털 키에 일일 한도가 있을 수 있으니, 처음 전체 수집(약 700번+)이 한도 안인지 먼저 확인한다

### 지킬 것
- 컬럼 이름 · 값은 TourAPI가 준 그대로 (없는 컬럼 만들지 않음)
- `places.json`은 고치지 않는다. 처음엔 동기화 결과의 개수 · `contentid`를 `places.json`과 비교하는 용도로 쓴다
- 테스트가 실제 DB(638곳)에 기대므로, 결과가 638곳과 다르면 테스트가 깨질 수 있다 → 비교 후에 `scripts/seed.py`를 남길지 결정

## 제안 순서

1. `chat_messages` + 서버 기억
2. 도구 루프 공통화 → `search_places` 벡터 검색
3. `search_documents` + citations
4. 일정 조작 도구
5. (추후) TourAPI 동기화 — 지역 확대할 때
