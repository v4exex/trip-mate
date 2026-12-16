from datetime import date
from pydantic import BaseModel, ConfigDict, StringConstraints, model_validator
from typing import Annotated, Literal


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


class SigunguOut(BaseModel):
    code: str
    name: str  # 이름표에 없으면 코드 그대로
    count: int


class RegionOut(BaseModel):
    code: str
    name: str
    count: int  # 시군구 코드가 비어 있는 장소도 센다
    sigungu: list[SigunguOut]


class RegionList(BaseModel):
    items: list[RegionOut]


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

class TripChatIn(BaseModel):
    """일정 안 채팅에서 새로 보내는 말 하나. 이전 대화는 서버가 기억한다."""
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


MAX_PLAN_MESSAGES = 20  # 대화가 길면 매번 보내는 글(토큰 · 비용)이 커진다

class PlanIn(BaseModel):
    messages: list[ChatMessage]
    trip_id: int | None = None  # 있으면 그 일정을 도구로 고친다 (없으면 새 플랜)

    @model_validator(mode='after')
    def check_messages(self):
        # LLM을 부르기 전에 모양을 확인한다 (잘못된 요청에 비용이 들지 않게)
        messages = self.messages
        if not messages:
            raise ValueError('messages가 비어 있습니다.')
        if len(messages) > MAX_PLAN_MESSAGES:
            raise ValueError('messages가 너무 깁니다.')
        if messages[0].role != 'user' or messages[-1].role != 'user':
            raise ValueError('messages는 user로 시작하고 user로 끝나야 합니다.')
        if any(not m.content.strip() for m in messages):
            raise ValueError('content가 비어 있습니다.')
        return self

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
