import json
from pathlib import Path

from sqlalchemy import delete

from database import SessionLocal
from models import Place

PLACES_JSON = Path(__file__).parent.parent.parent / "data" / "places.json"
VECTORS_JSON = Path(__file__).parent.parent.parent / "data" / "place_vectors.json"


def seed():
    rows = json.loads(PLACES_JSON.read_text(encoding="utf-8"))
    vectors = {
        v["contentid"]: v["embedding"]
        for v in json.loads(VECTORS_JSON.read_text(encoding="utf-8"))
    }
    with SessionLocal() as db:
        db.execute(delete(Place))  # 다시 돌려도 638곳이 유지된다
        # embedding은 places.json에 없고 place_vectors.json에서 contentid로 찾아 붙인다
        db.add_all(Place(**row, embedding=vectors.get(row["contentid"])) for row in rows)
        db.commit()
    missing = sum(1 for row in rows if row["contentid"] not in vectors)
    print(f"{len(rows)}곳을 넣었습니다. (embedding 없는 곳: {missing})")


if __name__ == "__main__":
    seed()
