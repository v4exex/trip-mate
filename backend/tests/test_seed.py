from sqlalchemy import func, select

from database import SessionLocal
from models import Place


def test_seed_places_count():
    """경주(경북 47 · 경주시 130) 638곳이 들어 있다. 다른 지역은 늘어날 수 있어 세지 않는다."""
    with SessionLocal() as db:
        count = db.scalar(
            select(func.count()).select_from(Place).where(
                Place.lDongRegnCd == "47", Place.lDongSignguCd == "130"
            )
        )
    assert count == 638
