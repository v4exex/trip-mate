import json
from pathlib import Path

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from deps import get_db
from models import Place
from schemas import RegionList

router = APIRouter(prefix="/api/regions", tags=["regions"])

NAMES_JSON = Path(__file__).parent.parent.parent / "data" / "ldong_codes.json"


def load_names() -> dict:
    """data/ldong_codes.json(코드 → 이름). 파일이 없으면 빈 표다 — 이름 자리에 코드를 쓴다."""
    try:
        return json.loads(NAMES_JSON.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


@router.get("", response_model=RegionList)
def list_regions(db: Session = Depends(get_db)):
    """장소가 있는 시도 · 시군구만. 이름은 이름표에서 붙인다."""
    rows = db.execute(
        select(Place.lDongRegnCd, Place.lDongSignguCd, func.count())
        .group_by(Place.lDongRegnCd, Place.lDongSignguCd)
    ).all()

    tree: dict[str, dict] = {}
    for region, sigungu, count in rows:
        if not region:  # 지역 코드가 아직 없는 장소는 콤보에 넣지 않는다
            continue
        node = tree.setdefault(region, {"count": 0, "sigungu": {}})
        node["count"] += count
        if sigungu:  # 시군구 코드가 비어 있는 장소는 시도 개수에만 든다
            node["sigungu"][sigungu] = count

    names = load_names()
    items = []
    for code in sorted(tree):
        known = names.get(code, {})
        known_sigungu = known.get("sigungu", {})
        items.append({
            "code": code,
            "name": known.get("name", code),
            "count": tree[code]["count"],
            "sigungu": [
                {"code": s, "name": known_sigungu.get(s, s), "count": n}
                for s, n in sorted(tree[code]["sigungu"].items())
            ],
        })
    return {"items": items}
