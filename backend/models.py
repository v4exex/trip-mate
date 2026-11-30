from sqlalchemy.orm import Mapped, mapped_column

from database import Base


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
