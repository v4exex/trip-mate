from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from deps import get_db
from models import Favorite, Place
from schemas import FavoriteOut, PlaceOut

router = APIRouter(prefix="/api/favorites", tags=["favorites"])


@router.get("", response_model=list[PlaceOut])
def list_favorites(db: Session = Depends(get_db)):
    # 가장 나중에 찜한 것부터
    stmt = (
        select(Place)
        .join(Favorite, Favorite.contentid == Place.contentid)
        .order_by(Favorite.created_at.desc(), Place.contentid.desc())
    )
    return db.scalars(stmt).all()


@router.post("/{contentid}", response_model=FavoriteOut, status_code=201)
def add_favorite(contentid: str, db: Session = Depends(get_db)):
    if db.get(Place, contentid) is None:
        raise HTTPException(status_code=404, detail="장소를 찾을 수 없습니다.")
    if db.get(Favorite, contentid) is not None:
        raise HTTPException(status_code=409, detail="이미 찜한 장소입니다.")
    db.add(Favorite(contentid=contentid))
    try:
        db.commit()
    except IntegrityError:  # 거의 동시에 두 번 눌러 먼저 들어간 경우
        db.rollback()
        raise HTTPException(status_code=409, detail="이미 찜한 장소입니다.")
    return {"contentid": contentid}


@router.delete("/{contentid}", status_code=204)
def remove_favorite(contentid: str, db: Session = Depends(get_db)):
    favorite = db.get(Favorite, contentid)
    if favorite is None:
        raise HTTPException(status_code=404, detail="찜한 장소가 아닙니다.")
    db.delete(favorite)
    db.commit()
    return Response(status_code=204)
