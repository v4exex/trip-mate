"""AI가 부르는 도구. 저장된 일정 하나(trip_id)를 고친다 (spec/plan-edit.md).

LangChain @tool: 함수 모양(타입힌트)과 독스트링이 곧 도구 설명이다.
trip_id는 모델이 아니라 서버가 runtime.context로 준다 (ToolRuntime).
도구는 실패해도 예외를 던지지 않고 '오류: …' 글을 돌려준다(AI가 읽고 다시 시도한다).
"""
import functools
from dataclasses import dataclass

from fastapi import HTTPException
from langchain.tools import ToolRuntime, tool
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from database import SessionLocal
from models import Place, TripPlace
from routers import trips
from schemas import TripMoveIn, TripPlaceIn
from store import place_store


@dataclass
class TripContext:
    trip_id: int


# ---- 장소 찾기: SDK로 만드는 새 플랜(routers/plan.py)이 쓴다 ----

SEARCH_PLACES_TOOL = {
    'name': 'search_places',
    'description': '경주 장소 638곳에서 검색어와 뜻이 가까운 곳 5개를 찾는다(의미 검색). 장소마다 contentid, 이름, 주소, 좌표(mapx 경도, mapy 위도), 종류(contenttypeid), 소개를 돌려준다',
    'input_schema': {
        'type': 'object',
        'properties': {
            'keyword': {'type': 'string', 'description': '찾고 싶은 곳을 말로 쓴 검색어. 예: 박물관, 조용한 한옥 카페'}
        },
        'required': ['keyword'],
    },
}


def search_places(keyword):
    """뜻이 가까운 장소 5개 (벡터 검색). 소개글은 page_content, 나머지는 metadata에 있다"""
    results = []
    for place in place_store.similarity_search(keyword, k=5):
        results.append({
            'contentid': place.id,
            'title': place.metadata['title'],
            'addr1': place.metadata['addr1'],
            'mapx': place.metadata['mapx'],  # 경도 — 가까운 곳끼리 같은 날에 묶는 데 쓴다
            'mapy': place.metadata['mapy'],  # 위도
            'contenttypeid': place.metadata['contenttypeid'],
            'overview': place.page_content,
        })
    return results


# ---- 일정 고치기 도구 (LangChain) ----

def safe(fn):
    """trips.py 함수들이 던지는 HTTPException(한국어 detail)을 AI가 읽을 오류 글로 바꾼다"""
    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except HTTPException as e:
            return f'오류: {e.detail}'
    return wrapper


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


@tool('search_places')
def search_places_tool(keyword: str):
    """경주 장소 638곳에서 검색어와 뜻이 가까운 곳 5개를 찾는다(의미 검색). 검색어는 찾고 싶은 곳을 말로 쓴다(예: 박물관, 조용한 한옥 카페). 장소마다 contentid, 이름, 주소, 종류, 소개를 돌려준다"""
    return search_places(keyword)


@tool
@safe
def get_trip(runtime: ToolRuntime[TripContext]):
    """지금 고치는 일정을 본다. 제목, 일수, 담은 장소(trip_place_id, day, contentid, title)를 일차 → 순서대로 돌려준다. 고치기 전에 먼저 본다"""
    with SessionLocal() as db:
        detail = trips.build_detail(db, trips.get_trip_or_404(db, runtime.context.trip_id))
    items = [
        {'trip_place_id': i.id, 'day': i.day, 'contentid': i.place.contentid, 'title': i.place.title}
        for i in detail.items
    ]
    return {'title': detail.title, 'day_count': detail.day_count, 'items': items}


@tool
@safe
def change_place(trip_place_id: int, new_contentid: str, runtime: ToolRuntime[TripContext]):
    """일정에 담긴 장소 하나를 다른 장소로 바꾼다. 일차와 순서는 그대로다. trip_place_id는 get_trip이 준 칸 번호, new_contentid는 search_places로 찾은 장소"""
    trip_id = runtime.context.trip_id
    with SessionLocal() as db:
        item = find_item(db, trip_id, trip_place_id)
        new_place = db.get(Place, new_contentid)
        if new_place is None:
            raise HTTPException(status_code=404, detail='장소를 찾을 수 없습니다.')
        if item.contentid == new_contentid:
            raise HTTPException(status_code=400, detail='이미 그 장소입니다.')
        same_day = db.scalar(
            select(TripPlace.id).where(
                TripPlace.trip_id == trip_id,
                TripPlace.contentid == new_contentid,
                TripPlace.day == item.day,
            )
        )
        if same_day is not None:
            raise HTTPException(status_code=409, detail='이미 그 날에 담긴 장소입니다.')

        old_title, new_title = title_of(db, item.contentid), new_place.title
        item.contentid = new_contentid
        try:
            db.commit()
        except IntegrityError:  # 거의 동시에 같은 장소가 그 일차에 들어간 경우
            db.rollback()
            raise HTTPException(status_code=409, detail='이미 그 날에 담긴 장소입니다.')
    return f'{old_title} → {new_title}로 바꿨습니다'


@tool
@safe
def add_place(contentid: str, day: int, runtime: ToolRuntime[TripContext]):
    """장소를 day일차(1부터)의 맨 끝에 담는다. contentid는 search_places로 찾은 장소"""
    with SessionLocal() as db:
        out = trips.add_place(runtime.context.trip_id, TripPlaceIn(contentid=contentid, day=day), db)
        title = out.place.title
    return f'{day}일차에 {title}을(를) 담았습니다'


@tool
@safe
def remove_place(trip_place_id: int, runtime: ToolRuntime[TripContext]):
    """일정에 담긴 장소 하나를 뺀다. trip_place_id는 get_trip이 준 칸 번호"""
    trip_id = runtime.context.trip_id
    with SessionLocal() as db:
        item = find_item(db, trip_id, trip_place_id)
        title, day = title_of(db, item.contentid), item.day
        trips.remove_place(trip_id, trip_place_id, db)
    return f'{day}일차에서 {title}을(를) 뺐습니다'


@tool
@safe
def move_place(trip_place_id: int, day: int, runtime: ToolRuntime[TripContext], before_trip_place_id: int | None = None):
    """일정에 담긴 장소 하나를 day일차로 옮기고 before_trip_place_id 칸 앞에 놓는다. before_trip_place_id가 없으면 그 일차의 맨 끝이다. 같은 일차 안에서 순서만 바꿀 때도 쓴다"""
    trip_id = runtime.context.trip_id
    with SessionLocal() as db:
        item = find_item(db, trip_id, trip_place_id)
        title, old_day = title_of(db, item.contentid), item.day
        trips.move_place(trip_id, trip_place_id, TripMoveIn(day=day, before_id=before_trip_place_id), db)
    if day == old_day:
        return f'{old_day}일차 안에서 {title}의 순서를 바꿨습니다'
    return f'{title}을(를) {old_day}일차에서 {day}일차로 옮겼습니다'


EDIT_TOOLS = [get_trip, search_places_tool, change_place, add_place, remove_place, move_place]

# 일정을 실제로 바꾸는 도구 (성공하면 화면의 "바뀐 내용"에 한 줄로 보인다)
CHANGING_TOOLS = {'change_place', 'add_place', 'remove_place', 'move_place'}
