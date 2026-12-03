from datetime import date
from pydantic import BaseModel, ConfigDict
from typing import Literal


class PlaceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    contentid: str
    contenttypeid: str
    title: str
    addr1: str
    firstimage: str
    cpyrhtDivCd: str
    mapx: str
    mapy: str
    modifiedtime: str
    overview: str


class PlacePage(BaseModel):
    total: int  # 거른 결과 전체 개수
    page: int
    page_size: int
    items: list[PlaceOut]


class PlaceDetail(PlaceOut):
    favorited: bool  # 찜 여부는 서버가 계산한다


class RouteOut(BaseModel):
    distance: int  # 미터
    duration: int  # 초
    path: list[list[float]]  # [위도, 경도] 점 목록


class FavoriteOut(BaseModel):
    contentid: str


class TripIn(BaseModel):
    title: str
    start_date: date
    end_date: date


class TripOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    start_date: date
    end_date: date


class TripItemOut(BaseModel):
    id: int
    day: int
    place: PlaceOut


class TripDetail(TripOut):
    day_count: int
    items: list[TripItemOut]


class TripPlaceIn(BaseModel):
    contentid: str
    day: int


class TripMoveIn(BaseModel):
    day: int  # 옮길 일차 (같은 일차여도 된다)
    before_id: int | None  # 이 항목 바로 앞에 놓는다. None이면 그 일차의 맨 끝


class TripOrderIn(BaseModel):
    item_ids: list[int]  # 그 일차에서 앞에 놓을 항목들(순서대로). 나머지는 기존 순서로 그 뒤에 온다


class AskIn(BaseModel):
    contentid: str
    question: str


class AskOut(BaseModel):
    answer: str


class ChatMessage(BaseModel):
    role: Literal['user', 'assistant']
    content: str

class ChatIn(BaseModel):
    messages: list[ChatMessage]

class PlanIn(BaseModel):
    request: str

class PlanStop(BaseModel):
    time: str
    title: str
    reason: str
    contentid: str

class PlanDay(BaseModel):
    day: int
    stops: list[PlanStop]

class PlanOut(BaseModel):
    title: str
    days: list[PlanDay]

class PlanSaveIn(BaseModel):
    start_date: date
    plan: PlanOut
