# trip-mate

경주 여행 도우미 웹앱이다. 이번 주는 기능을 Claude에게 맡기고, 나는 결과를 읽고 설명할 수 있을 때 커밋한다. 이 기능들을 만든 뒤 여기에 LLM을 붙인다.

## 스택 · 폴더 — insta와 같은 모양

- 서버 `backend/` — FastAPI · SQLAlchemy · Alembic · PostgreSQL(`psycopg`) · pytest. 패키지는 `uv`
  - 파일은 `backend/` 바로 아래에 둔다: `main.py` · `config.py` · `database.py` · `models.py` · `schemas.py` · `deps.py` · `routers/` · `tests/`. LLM 코드는 `ai/`(`tools.py` · `store.py`), 한 번 돌리는 스크립트는 `scripts/`(`seed.py` · `collect_intro.py`)에 둔다. `app/` 같은 폴더를 만들지 않는다
  - 설정은 `config.py`의 `Settings`(pydantic-settings)가 `backend/.env`에서 읽는다. `DB_URL`은 내가 만들어 둔다
  - 실행은 `uv run fastapi dev`(그래서 `fastapi[standard]`)
  - 서버 주소는 모두 `/api/`로 시작한다
  - CORS로 프론트 주소 `http://localhost:5173`을 허용한다
- 프론트 `frontend/` — React(Vite) · react-router · Bootstrap 5 · bootstrap-icons
  - 프론트 파일은 `src/routes/`에 둔다
  - 서버 요청은 `src/api.js`의 `api(path, options)` 한 곳에서 한다 — insta와 같은 모양: `http://localhost:8000`을 앞에 붙여 `fetch`하고, 실패하면 `detail`을 오류로 던진다
- 로그인은 없다

## 데이터

- `data/places.json` — 경주 TourAPI 스냅숏 638곳. 시드는 이 파일에서 넣는다. 이 파일은 고치지 않는다
- 컬럼 이름 · 값은 TourAPI가 준 그대로 쓴다: `contentid` · `contenttypeid` · `title` · `addr1` · `firstimage` · `cpyrhtDivCd` · `mapx` · `mapy` · `modifiedtime` · `overview`. 없는 컬럼을 만들지 않는다
- `contenttypeid` — 12 관광지 · 14 문화시설 · 15 축제 · 25 여행코스 · 28 레포츠 · 32 숙박 · 38 쇼핑 · 39 음식점
- 사진(`firstimage`)은 비어 있을 수 있다. 사진을 프론트에 보이면 `cpyrhtDivCd`(사진 저작권 유형)에 맞게 출처 "한국관광공사"를 함께 보인다

## 확인하는 법

- 주소, 응답형태, 프론트 경로는 '/spec'의 파일을 따른다. 기능개발을 시작할때마다 파일이 하나씩 추가됨.
- 서버를 고치면 `backend/`에서 `uv run pytest -q` — 모두 통과해야 끝이다
- 테스트 하나만: `uv run pytest -q tests/test_seed.py`
- 테스트는 실제 DB(시드한 638곳)에 기댄다 — insta와 같다. 테스트가 새로 만든 데이터는 그 테스트가 끝날 때 지운다. `uv run python -m scripts.seed`는 내가 돌린다 (`backend/`에서 실행)
- 프론트에는 테스트가 없다. 프론트를 바꾸면 브라우저에서 무엇을 보면 되는지 알려 준다

## 하지 말 것

- 위 스택 밖의 새 패키지가 필요하면(`uv add` · `npm install`) 먼저 묻는다
- 이 폴더(`trip-mate/`) 밖의 파일은 읽지도 고치지도 않는다
- 서버 · 프론트를 띄워 확인했으면 끝내기 전에 끈다. 다른 프로그램까지 끄는 명령(`pkill` 등)은 쓰지 않는다
- 프론트에 보이는 글과 서버 에러 메시지(`detail`)는 한국어로 쓴다

## 나와 일하는 법

- 작게 나눠서 바꾼다. 끝나면 바꾼 파일과 이유를 짧게 적는다
- 같은 것을 두 번 고쳐도 안 되면 멈추고 무엇이 막혔는지 말한다
- 커밋은 내가 한다
- 내게 답변이나 질문할때 한글로 해줘