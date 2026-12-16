"""장소 파일의 장소마다 임베딩을 만들어 data/place_vectors_{이름}.json에 저장한다.

backend/ 에서 실행한다.
  uv run python -m scripts.embed_places gyeonggi

- 벡터로 만드는 글: title + '\\n' + overview  (경주 place_vectors.json과 같은 방식), 모델 voyage-4-lite (1024차원)
- 이미 벡터가 있는 장소(data/place_vectors*.json 어디든)는 건너뛴다. 소개글을 받은 곳만 만든다
- 한도(분당 요청 수)에 걸리면 잠깐 쉬고 다시 시도한다. 그래도 안 되면 그때까지를 저장하고 멈춘다 → 다시 돌리면 이어서 만든다
- seed.py가 data/place_vectors*.json 을 전부 읽어 places.embedding에 넣는다
"""
import json
import sys
import time
from pathlib import Path

import voyageai
import voyageai.error

from config import settings

DATA = Path(__file__).parent.parent.parent / "data"
MODEL = "voyage-4-lite"  # places.embedding(1024차원) · ai/store.py와 같은 모델
BATCH = 128  # 한 번에 보내는 글 수. 많이 묶을수록 요청 횟수(분당 한도)가 준다
SAVE_EVERY = 4  # 묶음 몇 번마다 파일에 저장할지
RETRY_WAIT = 25  # 한도에 걸리면 쉬는 초 (무료 한도는 분당 3회)
RETRIES = 5


def embed_texts(client, texts: list[str]) -> list[list[float]]:
    for attempt in range(RETRIES):
        try:
            result = client.embed(texts, model=MODEL, input_type="document")
            return [[round(x, 6) for x in vector] for vector in result.embeddings]
        except voyageai.error.RateLimitError:
            if attempt == RETRIES - 1:
                raise
            print(f"  한도에 걸려 {RETRY_WAIT}초 쉽니다")
            time.sleep(RETRY_WAIT)


def existing_ids() -> set[str]:
    ids = set()
    for path in DATA.glob("place_vectors*.json"):
        ids |= {v["contentid"] for v in json.loads(path.read_text(encoding="utf-8"))}
    return ids


def save(path: Path, vectors: list[dict]):
    path.write_text(json.dumps(vectors, ensure_ascii=False), encoding="utf-8")


def embed_region(name: str, client=None):
    places = json.loads((DATA / f"places_{name}.json").read_text(encoding="utf-8"))
    path = DATA / f"place_vectors_{name}.json"
    vectors = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []

    have = existing_ids()
    todo = [p for p in places if "overview" in p and p["contentid"] not in have]
    print(f"벡터: {len(have)}곳은 이미 있고 {len(todo)}곳을 만듭니다")
    if not todo:
        return
    client = client or voyageai.Client(api_key=settings.VOYAGE_API_KEY)

    try:
        for n, start in enumerate(range(0, len(todo), BATCH), 1):
            batch = todo[start:start + BATCH]
            embeddings = embed_texts(client, [p["title"] + "\n" + p["overview"] for p in batch])
            vectors += [{"contentid": p["contentid"], "embedding": e} for p, e in zip(batch, embeddings)]
            if n % SAVE_EVERY == 0:
                save(path, vectors)
                print(f"  {min(start + BATCH, len(todo))}/{len(todo)}")
    except Exception as e:  # 한도 · 네트워크 · 키 오류 — 어떤 이유로든 지금까지는 저장한다
        print(f"벡터를 만들다가 멈췄습니다: {type(e).__name__}: {e}")
    finally:
        save(path, vectors)
    print(f"{path.name}: {len(vectors)}곳 저장")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
    else:
        embed_region(sys.argv[1])
