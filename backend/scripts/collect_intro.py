import json
import time
from pathlib import Path

import httpx

from urllib.parse import unquote

from config import settings

from database import SessionLocal
from models import Document


BASE = 'https://apis.data.go.kr/B551011/KorService2'
PLACES_JSON = Path(__file__).parent.parent.parent / "data" / "places.json"
RESTAURANT = "39"  # contenttypeid 39 = 음식점


LABELS = {
    "firstmenu": "대표 메뉴",
    "treatmenu": "메뉴",
    "opentimefood": "영업시간",
    "restdatefood": "쉬는 날",
    "parkingfood": "주차",
}

def call(path, **params):
    params['serviceKey'] = unquote(settings.DATA_GO_KR_KEY)
    params['MobileOS'] = 'ETC'
    params['MobileApp'] = 'trip-mate'
    params['_type'] = 'json'

    # 응답이 느린 때가 있어 시간 초과면 잠깐 쉬고 3번까지 다시 시도한다
    for attempt in range(3):
        try:
            res = httpx.get(BASE + path, params=params, timeout=30)
            res.raise_for_status()
            break
        except httpx.TransportError:
            if attempt == 2:
                raise
            time.sleep(1)
    items = res.json()['response']['body']['items']
    # 결과가 없으면 items가 빈 문자열("")로 온다
    if not items:
        return {}
    return items['item'][0]

def clean_text(text):
    return text.replace("<br>", "\n").strip()

def to_document(place, intro):
    """place: places.json의 한 곳(dict), intro: detailIntro2 응답"""
    lines = [place["title"], place["overview"]]
    for key, label in LABELS.items():
        value = clean_text(intro.get(key, ""))
        if value:
            lines.append(label + ": " + value)
    return {"id": "place-" + place["contentid"], "source": "tourapi", "title": place["title"], "text": "\n".join(lines)}

def collect():
    places = json.loads(PLACES_JSON.read_text(encoding="utf-8"))
    restaurants = [p for p in places if p["contenttypeid"] == RESTAURANT]

    saved, failed = 0, []
    with SessionLocal() as db:
        for place in restaurants:
            try:
                intro = call('/detailIntro2', contentId=place["contentid"], contentTypeId=RESTAURANT)
            except Exception as e:
                failed.append(place["contentid"])
                print(f"실패 {place['contentid']} {place['title']}: {e}")
                continue

            # 이미 있으면 덮어쓰므로 다시 돌려도 중복되지 않는다
            db.merge(Document(**to_document(place, intro)))
            db.commit()
            saved += 1
            time.sleep(0.1)

    print(f"음식점 {len(restaurants)}곳 중 {saved}곳을 저장했습니다. 실패 {len(failed)}곳 {failed}")

if __name__ == '__main__':
    collect()
