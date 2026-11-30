from sqlalchemy import func, select

from database import SessionLocal
from models import Place


def test_seed_places_count():
    with SessionLocal() as db:
        count = db.scalar(select(func.count()).select_from(Place))
    assert count == 638
