from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from deps import get_db
from models import Favorite, Place 
from schemas import PlaceDetail, PlaceOut, PlacePage

router = APIRouter(prefix="/api/places", tags=["places"])

PAGE_SIZE = 20

@router.get("", response_model=PlacePage)
def list_places(
    title: str = "",
    contenttypeid: str = "",
    region: str = "",
    sigungu: str = "",
    page: int = 1,
    db: Session = Depends(get_db),
):
    if page < 1:
        raise HTTPException(status_code=400, detail="쪽 번호는 1 이상이어야 합니다.")

    region_code, sigungu_code = region.strip(), sigungu.strip()
    if sigungu_code and not region_code:  # 시군구 코드는 시도 안에서만 유일하다
        raise HTTPException(status_code=400, detail="시군구를 고르려면 시도도 골라야 합니다.")

    stmt = select(Place)
    word = title.strip()
    if word:
        # 제목에 검색어가 들어 있으면(부분 일치) 맞는 것으로 본다. 대소문자는 구분하지 않는다
        # LIKE의 % · _ 는 검색어 글자 그대로 찾도록 막는다
        escaped = word.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        stmt = stmt.where(Place.title.icontains(escaped, autoescape=False, escape="\\"))
    type_code = contenttypeid.strip()
    if type_code:
        # 종류는 코드가 정확히 같은 것만 (부분 일치 아님)
        stmt = stmt.where(Place.contenttypeid == type_code)

    if region_code:
        stmt = stmt.where(Place.lDongRegnCd == region_code)
    if sigungu_code:
        stmt = stmt.where(Place.lDongSignguCd == sigungu_code)

    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    items = db.scalars(
        stmt.order_by(Place.contentid).offset((page - 1) * PAGE_SIZE).limit(PAGE_SIZE)
    ).all()
    return {"total": total, "page": page, "page_size": PAGE_SIZE, "items": items}


@router.get("/{contentid}", response_model=PlaceDetail)
def get_place(contentid: str, db: Session = Depends(get_db)):
    place = db.get(Place, contentid)
    if place is None:
        raise HTTPException(status_code=404, detail="장소를 찾을 수 없습니다.")
    favorited = db.get(Favorite, contentid) is not None
    fields = {name: getattr(place, name) for name in PlaceOut.model_fields}
    return PlaceDetail(**fields, favorited=favorited)


