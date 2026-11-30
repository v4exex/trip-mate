from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from deps import get_db
from models import Place
from schemas import PlaceOut

router = APIRouter(prefix="/api/places", tags=["places"])


@router.get("", response_model=list[PlaceOut])
def list_places(db: Session = Depends(get_db)):
    return db.scalars(select(Place).order_by(Place.contentid)).all()
