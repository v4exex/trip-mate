"""AI가 부르는 도구. 장소 찾기와, 저장된 일정 하나(trip_id)를 고치는 도구들 (spec/plan-edit.md).

일정 채팅에서도 그대로 쓸 수 있게 라우터에서 떼어 둔다.
도구는 실패해도 예외를 던지지 않고 한국어 오류 글을 돌려준다(AI가 읽고 다시 시도한다).
"""
import json

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import func, select, or_
from sqlalchemy.exc import IntegrityError

from models import Place, TripPlace
from routers import trips
from schemas import TripMoveIn, TripPlaceIn


# ---- 장소 찾기 (새 플랜 · 고치기 둘 다 쓴다) ----

SEARCH_PLACES_TOOL = {
    'name': 'search_places',
    'description': '경주 장소 데이터에서 키워드가 이름이나 소개글에 들어간 곳을 최대 5개 찾는다. 장소마다 contentid, 이름, 주소, 좌표(mapx 경도, mapy 위도), 소개를 돌려준다',
    'input_schema': {
        'type': 'object',
        'properties': {
            'keyword': {'type': 'string', 'description': '찾을 단어하나. 예: 박물관'}
        },
        'required': ['keyword'],
    },
}


def search_places(db, keyword):
    condition = or_(
        Place.title.contains(keyword),
        Place.overview.contains(keyword),
    )

    places = db.scalars(select(Place).where(condition).limit(5))

    results = []
    for place in places:
        results.append({
            'contentid': place.contentid,
            'title': place.title,
            'addr1': place.addr1,
            'mapx': place.mapx,  # 경도 — 가까운 곳끼리 같은 날에 묶는 데 쓴다
            'mapy': place.mapy,  # 위도
            'overview': place.overview,
        })
    return results


# ---- 일정 고치기 도구 (AI가 주는 값 정의) ----

EDIT_TOOLS = [
    {
        'name': 'get_trip',
        'description': '지금 고치는 일정을 본다. 제목, 기간, 담은 장소 목록을 돌려준다. 장소마다 trip_place_id(담은 칸의 번호), day(일차), order(그 일차 안 몇 번째), contentid, title이 있다. 고치기 전에 먼저 본다',
        'input_schema': {'type': 'object', 'properties': {}},
    },
    SEARCH_PLACES_TOOL,
    {
        'name': 'change_place',
        'description': '일정에 담긴 장소 하나를 다른 장소로 바꾼다. 일차와 순서는 그대로다',
        'input_schema': {
            'type': 'object',
            'properties': {
                'trip_place_id': {'type': 'integer', 'description': 'get_trip이 준 바꿀 칸의 번호'},
                'new_contentid': {'type': 'string', 'description': 'search_places로 찾은 새 장소의 contentid'},
            },
            'required': ['trip_place_id', 'new_contentid'],
        },
    },
    {
        'name': 'add_place',
        'description': '장소를 day일차의 맨 끝에 담는다',
        'input_schema': {
            'type': 'object',
            'properties': {
                'contentid': {'type': 'string', 'description': 'search_places로 찾은 장소의 contentid'},
                'day': {'type': 'integer', 'description': '일차 (1부터)'},
            },
            'required': ['contentid', 'day'],
        },
    },
    {
        'name': 'remove_place',
        'description': '일정에 담긴 장소 하나를 뺀다',
        'input_schema': {
            'type': 'object',
            'properties': {
                'trip_place_id': {'type': 'integer', 'description': 'get_trip이 준 뺄 칸의 번호'},
            },
            'required': ['trip_place_id'],
        },
    },
    {
        'name': 'move_place',
        'description': '일정에 담긴 장소 하나를 day일차로 옮기고 before_trip_place_id 칸 앞에 놓는다. before_trip_place_id가 없으면 그 일차의 맨 끝이다. 같은 일차 안에서 순서만 바꿀 때도 쓴다',
        'input_schema': {
            'type': 'object',
            'properties': {
                'trip_place_id': {'type': 'integer', 'description': 'get_trip이 준 옮길 칸의 번호'},
                'day': {'type': 'integer', 'description': '옮길 일차 (같은 일차여도 된다)'},
                'before_trip_place_id': {'type': 'integer', 'description': '이 칸 앞에 놓는다. 없으면 맨 끝'},
            },
            'required': ['trip_place_id', 'day'],
        },
    },
]


# ---- 실행 ----

def find_item(db, trip_id, trip_place_id):
    item = db.scalar(
        select(TripPlace).where(TripPlace.id == trip_place_id, TripPlace.trip_id == trip_id)
    )
    if item is None:
        raise HTTPException(status_code=404, detail='담은 장소를 찾을 수 없습니다.')
    return item


def title_of(db, contentid):
    place = db.get(Place, contentid)
    return place.title if place else contentid


def order_of(db, item):
    """그 일차 안에서 몇 번째인지 (1부터)"""
    before = db.scalar(
        select(func.count()).select_from(TripPlace).where(
            TripPlace.trip_id == item.trip_id,
            TripPlace.day == item.day,
            TripPlace.position < item.position,
        )
    )
    return before + 1


def do_get_trip(db, trip_id):
    detail = trips.build_detail(db, trips.get_trip_or_404(db, trip_id))
    seen = {}  # 일차 → 지금까지 센 개수
    items = []
    for it in detail.items:
        seen[it.day] = seen.get(it.day, 0) + 1
        items.append({
            'trip_place_id': it.id,
            'day': it.day,
            'order': seen[it.day],
            'contentid': it.place.contentid,
            'title': it.place.title,
        })
    return {
        'title': detail.title,
        'start_date': str(detail.start_date),
        'end_date': str(detail.end_date),
        'day_count': detail.day_count,
        'items': items,
    }


def do_change_place(db, trip_id, args):
    trips.get_trip_or_404(db, trip_id)
    item = find_item(db, trip_id, args['trip_place_id'])
    new_contentid = args['new_contentid']

    new_place = db.get(Place, new_contentid)
    if new_place is None:
        raise HTTPException(status_code=404, detail='장소를 찾을 수 없습니다.')
    if item.contentid == new_contentid:
        return '이미 그 장소입니다. 바꾸지 않았습니다.', None

    exists = db.scalar(
        select(TripPlace.id).where(
            TripPlace.trip_id == trip_id,
            TripPlace.contentid == new_contentid,
            TripPlace.day == item.day,
        )
    )
    if exists is not None:
        raise HTTPException(status_code=409, detail='이미 그 날에 담긴 장소입니다.')

    old_title = title_of(db, item.contentid)
    order = order_of(db, item)
    day = item.day
    item.contentid = new_contentid
    try:
        db.commit()
    except IntegrityError:  # 거의 동시에 같은 장소가 그 일차에 들어간 경우
        db.rollback()
        raise HTTPException(status_code=409, detail='이미 그 날에 담긴 장소입니다.')

    changed = f'{day}일차 {order}번째: {old_title} → {new_place.title}로 바꿨습니다'
    return changed, changed


def do_add_place(db, trip_id, args):
    out = trips.add_place(trip_id, TripPlaceIn(contentid=args['contentid'], day=args['day']), db)
    changed = f'{out.day}일차에 {out.place.title}을(를) 담았습니다'
    return changed, changed


def do_remove_place(db, trip_id, args):
    trips.get_trip_or_404(db, trip_id)
    item = find_item(db, trip_id, args['trip_place_id'])
    title, day = title_of(db, item.contentid), item.day
    trips.remove_place(trip_id, args['trip_place_id'], db)
    changed = f'{day}일차에서 {title}을(를) 뺐습니다'
    return changed, changed


def do_move_place(db, trip_id, args):
    trips.get_trip_or_404(db, trip_id)
    item = find_item(db, trip_id, args['trip_place_id'])
    title, old_day = title_of(db, item.contentid), item.day
    body = TripMoveIn(day=args['day'], before_id=args.get('before_trip_place_id'))
    trips.move_place(trip_id, args['trip_place_id'], body, db)
    if body.day == old_day:
        changed = f'{old_day}일차 안에서 {title}의 순서를 바꿨습니다'
    else:
        changed = f'{title}을(를) {old_day}일차에서 {body.day}일차로 옮겼습니다'
    return changed, changed


ACTIONS = {
    'change_place': do_change_place,
    'add_place': do_add_place,
    'remove_place': do_remove_place,
    'move_place': do_move_place,
}


def run_tool(db, trip_id, name, args):
    """도구 하나를 실행한다. → (AI에게 돌려줄 글, 화면에 보일 바뀐 내용 또는 None, 오류인지)"""
    try:
        if name == 'get_trip':
            return json.dumps(do_get_trip(db, trip_id), ensure_ascii=False), None, False
        if name == 'search_places':
            found = search_places(db, args['keyword'])
            return json.dumps(found, ensure_ascii=False), None, False
        if name in ACTIONS:
            result, changed = ACTIONS[name](db, trip_id, args)
            return result, changed, False
        return f'{name}은(는) 쓸 수 없는 도구입니다.', None, True
    except HTTPException as e:
        db.rollback()
        return f'오류: {e.detail}', None, True
    except (KeyError, TypeError, ValueError, ValidationError):
        db.rollback()
        return '도구에 준 값이 올바르지 않습니다. 값을 확인하고 다시 시도하세요.', None, True
