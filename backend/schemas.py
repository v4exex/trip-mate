from datetime import date

from pydantic import BaseModel, ConfigDict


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
