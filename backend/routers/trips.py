from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from deps import get_db
from models import Place, Trip, TripPlace
from schemas import (
    PlaceOut,
    TripDetail,
    TripIn,
    TripItemOut,
    TripMoveIn,
    TripOrderIn,
    TripOut,
    TripPlaceIn,
)

router = APIRouter(prefix="/api/trips", tags=["trips"])

MAX_DAYS = 366


def day_count(trip: Trip) -> int:
    return (trip.end_date - trip.start_date).days + 1


def get_trip_or_404(db: Session, trip_id: int) -> Trip:
    trip = db.get(Trip, trip_id)
    if trip is None:
        raise HTTPException(status_code=404, detail="일정을 찾을 수 없습니다.")
    return trip


def check_body(body: TripIn) -> str:
    """규칙에 어긋나면 400. 통과하면 공백을 지운 제목을 돌려준다."""
    title = body.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="제목을 입력하세요.")
    if len(title) > 100:
        raise HTTPException(status_code=400, detail="제목은 100자 이하로 써 주세요.")
    if body.end_date < body.start_date:
        raise HTTPException(
            status_code=400, detail="종료일은 시작일보다 빠를 수 없습니다."
        )
    if (body.end_date - body.start_date).days + 1 > MAX_DAYS:
        raise HTTPException(
            status_code=400, detail=f"일정은 {MAX_DAYS}일 이하로 만들어 주세요."
        )
    return title


@router.get("", response_model=list[TripOut])
def list_trips(db: Session = Depends(get_db)):
    return db.scalars(select(Trip).order_by(Trip.start_date, Trip.id)).all()


@router.post("", response_model=TripOut, status_code=201)
def create_trip(body: TripIn, db: Session = Depends(get_db)):
    title = check_body(body)
    trip = Trip(title=title, start_date=body.start_date, end_date=body.end_date)
    db.add(trip)
    db.commit()
    return trip


def build_detail(db: Session, trip: Trip) -> TripDetail:
    """일정과 담은 장소(일차 → 그 일차 안의 순서 → 담은 순서)."""
    rows = db.execute(
        select(TripPlace, Place)
        .join(Place, Place.contentid == TripPlace.contentid)  # 사라진 장소는 건너뛴다
        .where(TripPlace.trip_id == trip.id)
        .order_by(TripPlace.day, TripPlace.position, TripPlace.id)
    ).all()
    items = [
        TripItemOut(id=tp.id, day=tp.day, place=PlaceOut.model_validate(place))
        for tp, place in rows
    ]
    return TripDetail(
        id=trip.id,
        title=trip.title,
        start_date=trip.start_date,
        end_date=trip.end_date,
        day_count=day_count(trip),
        items=items,
    )


@router.get("/{trip_id}", response_model=TripDetail)
def get_trip(trip_id: int, db: Session = Depends(get_db)):
    return build_detail(db, get_trip_or_404(db, trip_id))


@router.put("/{trip_id}", response_model=TripOut)
def update_trip(trip_id: int, body: TripIn, db: Session = Depends(get_db)):
    trip = get_trip_or_404(db, trip_id)
    title = check_body(body)
    new_days = (body.end_date - body.start_date).days + 1
    last_day = db.scalar(
        select(func.max(TripPlace.day)).where(TripPlace.trip_id == trip_id)
    )
    if last_day is not None and last_day > new_days:
        raise HTTPException(
            status_code=400,
            detail="줄어든 날짜 밖에 담긴 장소가 있습니다. 먼저 빼 주세요.",
        )
    trip.title = title
    trip.start_date = body.start_date
    trip.end_date = body.end_date
    db.commit()
    return trip


@router.delete("/{trip_id}", status_code=204)
def delete_trip(trip_id: int, db: Session = Depends(get_db)):
    get_trip_or_404(db, trip_id)
    # 담은 장소는 DB의 ON DELETE CASCADE로 함께 지워진다
    db.execute(delete(Trip).where(Trip.id == trip_id))
    db.commit()
    return Response(status_code=204)


@router.post("/{trip_id}/places", response_model=TripItemOut, status_code=201)
def add_place(trip_id: int, body: TripPlaceIn, db: Session = Depends(get_db)):
    trip = get_trip_or_404(db, trip_id)
    place = db.get(Place, body.contentid)
    if place is None:
        raise HTTPException(status_code=404, detail="장소를 찾을 수 없습니다.")
    days = day_count(trip)
    if body.day < 1 or body.day > days:
        raise HTTPException(status_code=400, detail=f"일차는 1부터 {days}까지입니다.")
    duplicate = "이미 그 날에 담긴 장소입니다."
    exists = db.scalar(
        select(TripPlace.id).where(
            TripPlace.trip_id == trip_id,
            TripPlace.contentid == body.contentid,
            TripPlace.day == body.day,
        )
    )
    if exists is not None:
        raise HTTPException(status_code=409, detail=duplicate)
    last = db.scalar(
        select(func.max(TripPlace.position)).where(
            TripPlace.trip_id == trip_id, TripPlace.day == body.day
        )
    )
    # 그 일차의 맨 끝에 넣는다
    item = TripPlace(
        trip_id=trip_id, contentid=body.contentid, day=body.day, position=(last or 0) + 1
    )
    db.add(item)
    try:
        db.commit()
    except IntegrityError:  # 거의 동시에 두 번 눌러 먼저 들어간 경우
        db.rollback()
        raise HTTPException(status_code=409, detail=duplicate)
    return TripItemOut(id=item.id, day=item.day, place=PlaceOut.model_validate(place))


@router.delete("/{trip_id}/places/{trip_place_id}", status_code=204)
def remove_place(trip_id: int, trip_place_id: int, db: Session = Depends(get_db)):
    get_trip_or_404(db, trip_id)
    item = db.scalar(
        select(TripPlace).where(TripPlace.id == trip_place_id, TripPlace.trip_id == trip_id)
    )
    if item is None:
        raise HTTPException(status_code=404, detail="담은 장소를 찾을 수 없습니다.")
    db.delete(item)
    db.commit()
    return Response(status_code=204)


@router.patch("/{trip_id}/places/{trip_place_id}", response_model=TripDetail)
def move_place(
    trip_id: int, trip_place_id: int, body: TripMoveIn, db: Session = Depends(get_db)
):
    """담은 장소를 body.day로 옮기고 before_id 항목 앞에(없으면 맨 끝에) 놓는다."""
    trip = get_trip_or_404(db, trip_id)
    item = db.scalar(
        select(TripPlace).where(TripPlace.id == trip_place_id, TripPlace.trip_id == trip_id)
    )
    if item is None:
        raise HTTPException(status_code=404, detail="담은 장소를 찾을 수 없습니다.")
    days = day_count(trip)
    if body.day < 1 or body.day > days:
        raise HTTPException(status_code=400, detail=f"일차는 1부터 {days}까지입니다.")

    def day_items(day: int) -> list[TripPlace]:
        return list(
            db.scalars(
                select(TripPlace)
                .where(TripPlace.trip_id == trip_id, TripPlace.day == day)
                .order_by(TripPlace.position, TripPlace.id)
            )
        )

    old_day = item.day
    target = [it for it in day_items(body.day) if it.id != item.id]
    if body.before_id is None:
        index = len(target)
    else:
        ids = [it.id for it in target]
        if body.before_id == item.id or body.before_id not in ids:
            raise HTTPException(status_code=400, detail="놓을 위치가 올바르지 않습니다.")
        index = ids.index(body.before_id)
    if body.day != old_day and any(it.contentid == item.contentid for it in target):
        raise HTTPException(status_code=409, detail="이미 그 날에 담긴 장소입니다.")

    target.insert(index, item)
    # 한 번에 반영한다. 다른 일차로 옮길 때는 위에서 같은 장소가 없음을 확인했으므로 (trip_id, contentid, day) 규칙과 부딪치지 않는다
    item.day = body.day
    for number, it in enumerate(target, start=1):
        it.position = number
    if body.day != old_day:  # 떠난 일차도 1부터 다시 매긴다
        # (세션이 자동으로 내보내지 않아 DB에는 옮긴 항목이 아직 떠난 일차에 있다. 빼고 센다)
        left = [it for it in day_items(old_day) if it.id != item.id]
        for number, it in enumerate(left, start=1):
            it.position = number
    try:
        db.commit()
    except IntegrityError:  # 거의 동시에 같은 장소가 그 일차에 들어간 경우
        db.rollback()
        raise HTTPException(status_code=409, detail="이미 그 날에 담긴 장소입니다.")
    return build_detail(db, trip)


@router.put("/{trip_id}/days/{day}/order", response_model=TripDetail)
def reorder_day(
    trip_id: int, day: int, body: TripOrderIn, db: Session = Depends(get_db)
):
    """그 일차의 순서를 item_ids대로 바꾼다. 보내지 않은 항목은 기존 순서로 그 뒤에 온다."""
    trip = get_trip_or_404(db, trip_id)
    days = day_count(trip)
    if day < 1 or day > days:
        raise HTTPException(status_code=400, detail=f"일차는 1부터 {days}까지입니다.")
    items = list(
        db.scalars(
            select(TripPlace)
            .where(TripPlace.trip_id == trip_id, TripPlace.day == day)
            .order_by(TripPlace.position, TripPlace.id)
        )
    )
    by_id = {it.id: it for it in items}
    ids = body.item_ids
    if len(ids) != len(set(ids)) or any(i not in by_id for i in ids):
        raise HTTPException(
            status_code=400, detail="순서에 담긴 장소가 그 날의 장소와 다릅니다."
        )
    first = [by_id[i] for i in ids]
    rest = [it for it in items if it.id not in set(ids)]
    for number, it in enumerate(first + rest, start=1):
        it.position = number
    db.commit()
    return build_detail(db, trip)
