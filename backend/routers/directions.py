import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from config import settings
from deps import get_db
from models import Place
from schemas import RouteOut

router = APIRouter(prefix="/api/directions", tags=["directions"])

KAKAO_URL = "https://apis-navi.kakaomobility.com/v1/directions"

# 성공한 결과만 서버 메모리에 저장한다 (같은 두 장소를 거듭 부르면 카카오 무료 사용량을 쓴다)
_cache: dict[tuple[str, str], RouteOut] = {}


def point(place: Place) -> tuple[float, float]:
    """(경도, 위도). 좌표가 없거나 한국 밖이면 400."""
    try:
        lng, lat = float(place.mapx), float(place.mapy)
    except ValueError:
        lng = lat = 0.0
    if not (124 <= lng <= 132 and 33 <= lat <= 39):
        raise HTTPException(status_code=400, detail="좌표가 없는 장소입니다.")
    return lng, lat


def request_kakao(origin: tuple[float, float], destination: tuple[float, float]) -> dict:
    """카카오 길찾기를 부르고 응답 JSON을 그대로 돌려준다. 실패하면 502."""
    try:
        res = httpx.get(
            KAKAO_URL,
            params={
                "origin": f"{origin[0]},{origin[1]}",
                "destination": f"{destination[0]},{destination[1]}",
            },
            headers={"Authorization": f"KakaoAK {settings.KAKAO_REST_KEY}"},
            timeout=10,
        )
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="길찾기 서비스에 연결하지 못했습니다.")
    if res.status_code != 200:  # 429(사용량 초과) · 401 · 403 등
        raise HTTPException(status_code=502, detail="길찾기 서비스에 연결하지 못했습니다.")
    return res.json()


def build_route(data: dict) -> RouteOut:
    """카카오 응답에서 거리 · 시간 · 경로선을 뽑는다. 경도, 위도 순을 위도, 경도로 바꾼다."""
    try:
        route = data["routes"][0]
        if route["result_code"] != 0:
            raise KeyError
        path: list[list[float]] = []
        for section in route["sections"]:
            for road in section["roads"]:
                v = road["vertexes"]
                path += [[v[i + 1], v[i]] for i in range(0, len(v) - 1, 2)]
        return RouteOut(
            distance=int(route["summary"]["distance"]),
            duration=int(route["summary"]["duration"]),
            path=path,
        )
    except (KeyError, IndexError, TypeError):
        raise HTTPException(status_code=404, detail="경로를 찾을 수 없습니다.")


@router.get("", response_model=RouteOut)
def get_directions(origin: str, destination: str, db: Session = Depends(get_db)):
    if origin == destination:
        raise HTTPException(status_code=400, detail="출발지와 도착지가 같습니다.")
    start = db.get(Place, origin)
    end = db.get(Place, destination)
    if start is None or end is None:
        raise HTTPException(status_code=404, detail="장소를 찾을 수 없습니다.")
    start_point, end_point = point(start), point(end)
    if not settings.KAKAO_REST_KEY:
        raise HTTPException(status_code=503, detail="길찾기 키가 설정되어 있지 않습니다.")

    key = (origin, destination)
    if key not in _cache:
        _cache[key] = build_route(request_kakao(start_point, end_point))
    return _cache[key]
