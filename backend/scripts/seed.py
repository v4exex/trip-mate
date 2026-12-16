"""장소 데이터를 DB에 넣는다. 지역을 주면 TourAPI에서 받아 파일로 먼저 저장한다.

backend/ 에서 실행한다.
  uv run python -m scripts.seed                 data/places*.json 전부 → DB (API 호출 없음)
  uv run python -m scripts.seed codes           시도 코드(법정동) 목록을 본다
  uv run python -m scripts.seed codes 47        그 시도의 시군구 코드를 본다
  uv run python -m scripts.seed gyeonggi 41     경기도를 받아 data/places_gyeonggi.json에 저장한 뒤 DB에 넣는다
  uv run python -m scripts.seed gyeongju 47 130 시군구까지 정해서 받는다 (경북 경주시)

받기는 이어받는다. 호출 한도에 걸리거나 끊기면 그때까지를 저장하고 멈춘다 → 다시 돌리면 이어서 받는다.
"""
import json
import sys
from pathlib import Path

from sqlalchemy import delete

from database import SessionLocal
from models import Place
from scripts.tourapi import ApiError, call, items_of

DATA = Path(__file__).parent.parent.parent / "data"

# 목록(areaBasedList2)이 주는 컬럼. 이름 · 값은 TourAPI가 준 그대로 둔다. overview는 detailCommon2에서 채운다
LIST_KEYS = [
    "contentid", "contenttypeid", "title", "addr1", "firstimage",
    "cpyrhtDivCd", "mapx", "mapy", "modifiedtime",
    "lDongRegnCd", "lDongSignguCd",  # 지역 구분 (법정동 시도 · 시군구 코드)
]
PAGE_SIZE = 1000
SAVE_EVERY = 50


def show_codes(region_code: str | None = None):
    """시도 코드(법정동)를 보여 준다. 시도 코드를 주면 그 아래 시군구 코드를 보여 준다."""
    params = {"lDongRegnCd": region_code} if region_code else {}
    for item in items_of(call("/ldongCode2", numOfRows=1000, pageNo=1, **params)):
        print(item)


def fetch_list(region_code: str, signgu_code: str | None = None) -> list[dict]:
    """areaBasedList2로 지역의 장소 목록을 전부 받는다 (overview는 아직 없다)."""
    params = {"lDongRegnCd": region_code}
    if signgu_code:
        params["lDongSignguCd"] = signgu_code
    listed, page = [], 1
    while True:
        body = call("/areaBasedList2", numOfRows=PAGE_SIZE, pageNo=page, arrange="A", **params)
        total = int(body["totalCount"])
        if page == 1:
            print(f"목록: 총 {total}곳")
        items = items_of(body)
        if items and "lDongRegnCd" not in items[0]:
            raise ApiError("목록 응답에 lDongRegnCd가 없습니다. 응답 필드 이름을 확인하세요.")
        listed += items
        if not items or len(listed) >= total:
            break
        page += 1
    if len(listed) != total:
        print(f"주의: 목록 {len(listed)}곳 / 총 {total}곳 — 개수가 다릅니다")
    return listed


def save(path: Path, rows: dict[str, dict]):
    path.write_text(json.dumps(list(rows.values()), ensure_ascii=False, indent=1), encoding="utf-8")


def collect(name: str, region_code: str, signgu_code: str | None = None) -> bool:
    """API → data/places_{name}.json. 끝까지 받았으면 True, 중간에 멈췄으면 False."""
    path = DATA / f"places_{name}.json"
    # 이미 받아 둔 소개글은 다른 장소 파일(예: places.json)의 것도 다시 쓴다. 이 파일이 가장 나중에 덮는다
    old = {}
    for other in sorted(DATA.glob("places*.json")):
        if other != path:
            old |= {r["contentid"]: r for r in json.loads(other.read_text(encoding="utf-8"))}
    if path.exists():
        old |= {r["contentid"]: r for r in json.loads(path.read_text(encoding="utf-8"))}

    try:
        listed = fetch_list(region_code, signgu_code)
    except ApiError as e:
        print(f"목록을 받지 못했습니다: {e}")
        return False

    rows = {}
    for item in listed:
        row = {k: item.get(k, "") for k in LIST_KEYS}
        before = old.get(row["contentid"])
        # 이미 받은 소개글은 modifiedtime이 같으면 다시 받지 않는다
        if before and "overview" in before and before["modifiedtime"] == row["modifiedtime"]:
            row["overview"] = before["overview"]
        rows[row["contentid"]] = row

    todo = [r for r in rows.values() if "overview" not in r]
    print(f"소개글: {len(rows) - len(todo)}곳은 이미 있고 {len(todo)}곳을 받습니다")
    done = False
    try:
        for n, row in enumerate(todo, 1):
            items = items_of(call("/detailCommon2", contentId=row["contentid"]))
            row["overview"] = items[0].get("overview", "") if items else ""
            if n % SAVE_EVERY == 0:
                save(path, rows)
                print(f"  {n}/{len(todo)}")
        done = True
    except ApiError as e:
        print(f"소개글을 받다가 멈췄습니다: {e}")
    finally:
        save(path, rows)  # 끊겨도 지금까지 받은 것은 남긴다
    got = sum("overview" in r for r in rows.values())
    print(f"{path.name}: {got}/{len(rows)}곳 저장")
    return done


def load_rows() -> list[dict]:
    """data/places*.json 전부. contentid가 겹치면 하나만. 소개글을 아직 못 받은 곳은 뺀다."""
    rows = {}
    for path in sorted(DATA.glob("places*.json")):
        for row in json.loads(path.read_text(encoding="utf-8")):
            if "overview" in row:
                rows[row["contentid"]] = row
    return list(rows.values())


def seed():
    rows = load_rows()
    vectors = {}  # 벡터 파일(place_vectors*.json)이 여러 개일 수 있다
    for path in sorted(DATA.glob("place_vectors*.json")):
        vectors |= {v["contentid"]: v["embedding"] for v in json.loads(path.read_text(encoding="utf-8"))}
    with SessionLocal() as db:
        db.execute(delete(Place))  # 다시 돌려도 같은 곳이 유지된다
        # embedding은 장소 파일에 없고 place_vectors*.json에서 contentid로 찾아 붙인다
        db.add_all(Place(**row, embedding=vectors.get(row["contentid"])) for row in rows)
        db.commit()
    missing = sum(1 for row in rows if row["contentid"] not in vectors)
    print(f"{len(rows)}곳을 넣었습니다. (embedding 없는 곳: {missing})")


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["codes"] and len(args) <= 2:
        show_codes(*args[1:])
    elif len(args) in (2, 3):
        if collect(*args):
            seed()
        else:
            print("DB에는 넣지 않았습니다. 다시 돌리면 이어서 받습니다.")
    elif not args:
        seed()
    else:
        print(__doc__)
