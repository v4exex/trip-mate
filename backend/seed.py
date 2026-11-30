import json
from pathlib import Path

from sqlalchemy import delete

from database import SessionLocal
from models import Place

PLACES_JSON = Path(__file__).parent.parent / "data" / "places.json"


def seed():
    rows = json.loads(PLACES_JSON.read_text(encoding="utf-8"))
    with SessionLocal() as db:
        db.execute(delete(Place))  # 다시 돌려도 638곳이 유지된다
        db.add_all(Place(**row) for row in rows)
        db.commit()
    print(f"{len(rows)}곳을 넣었습니다.")


if __name__ == "__main__":
    seed()
