import datetime

from sqlalchemy import Date, DateTime, ForeignKey, UniqueConstraint, func, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from database import Base

from pgvector.sqlalchemy import VECTOR


class Place(Base):
    """places.json의 컬럼 그대로. 값도 TourAPI가 준 문자열 그대로 둔다."""

    __tablename__ = "places"

    contentid: Mapped[str] = mapped_column(primary_key=True)
    contenttypeid: Mapped[str]
    title: Mapped[str]
    addr1: Mapped[str]
    firstimage: Mapped[str]  # 비어 있을 수 있다
    cpyrhtDivCd: Mapped[str]
    mapx: Mapped[str]
    mapy: Mapped[str]
    modifiedtime: Mapped[str]
    overview: Mapped[str]
    # 지역 구분: 법정동 시도 · 시군구 코드. 목록(areaBasedList2)이 주는 그대로
    lDongRegnCd: Mapped[str] = mapped_column(server_default="")
    lDongSignguCd: Mapped[str] = mapped_column(server_default="")
    embedding: Mapped[list[float] | None] = mapped_column(VECTOR(1024))


# 아래 표들의 contentid는 places와 외래키로 묶지 않는다.
# seed.py가 places를 지우고 다시 넣기 때문이다. 있는 장소인지는 API가 확인한다.


class Favorite(Base):
    __tablename__ = "favorites"

    contentid: Mapped[str] = mapped_column(primary_key=True)
    created_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class Trip(Base):
    __tablename__ = "trips"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str]
    start_date: Mapped[datetime.date] = mapped_column(Date)
    end_date: Mapped[datetime.date] = mapped_column(Date)


class TripPlace(Base):
    __tablename__ = "trip_places"
    __table_args__ = (UniqueConstraint("trip_id", "contentid", "day"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    trip_id: Mapped[int] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"))
    contentid: Mapped[str]
    day: Mapped[int]  # 1부터. 시작일이 1일차
    position: Mapped[int]  # 같은 일차 안의 순서. 작을수록 앞 (1부터)


class Document(Base):
    """검색할때 근거로 쓸 글"""
    
    __tablename__ = "document"

    id: Mapped[str] = mapped_column(String(50), primary_key=True)
    source: Mapped[str] = mapped_column(String(20))
    title: Mapped[str] = mapped_column(String(100))
    text: Mapped[str] = mapped_column(Text)