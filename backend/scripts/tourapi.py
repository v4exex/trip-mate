"""한국관광공사 국문 관광정보 서비스(KorService2) 호출 한 곳."""
import time
from urllib.parse import unquote

import httpx

from config import settings

BASE = "https://apis.data.go.kr/B551011/KorService2"


class ApiError(Exception):
    """호출 한도 초과 · 키 오류 · 잘못된 파라미터 등. 메시지에 원인을 담는다."""


def call(path: str, **params) -> dict:
    """응답의 body(딕셔너리)를 돌려준다. 실패하면 ApiError."""
    params["serviceKey"] = unquote(settings.DATA_GO_KR_KEY)
    params["MobileOS"] = "ETC"
    params["MobileApp"] = "trip-mate"
    params["_type"] = "json"

    # 응답이 느린 때가 있어 시간 초과면 잠깐 쉬고 3번까지 다시 시도한다
    for attempt in range(3):
        try:
            res = httpx.get(BASE + path, params=params, timeout=30)
            break
        except httpx.TransportError:
            if attempt == 2:
                raise
            time.sleep(1)

    # 호출 한도 초과 · 키 오류는 JSON이 아니라 XML이나 오류 글로 올 수 있다
    try:
        data = res.json()
        header = data["response"]["header"]
    except (ValueError, KeyError, TypeError):
        raise ApiError(f"응답을 읽지 못했습니다 (HTTP {res.status_code}): {res.text[:200]}")
    if header["resultCode"] != "0000":
        raise ApiError(f"{header['resultCode']} {header.get('resultMsg', '')}")
    return data["response"]["body"]


def items_of(body: dict) -> list[dict]:
    """결과가 없으면 items가 빈 문자열("")로 온다."""
    items = body.get("items")
    if not items:
        return []
    item = items["item"]
    return item if isinstance(item, list) else [item]
