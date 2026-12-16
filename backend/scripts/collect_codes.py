"""시도 · 시군구 이름표(data/ldong_codes.json)를 TourAPI ldongCode2로 받아 저장한다.

backend/ 에서 실행한다 (호출은 시도 목록 1번 + 시도마다 1번, 전국이면 20번 안팎).
  uv run python -m scripts.collect_codes

모양: {"41": {"name": "경기도", "sigungu": {"110": "수원시", "111": "수원시 장안구"}}}
끝까지 받았을 때만 파일을 쓴다 (중간에 멈추면 옛 파일을 그대로 둔다).
"""
import json
from pathlib import Path

from scripts.tourapi import ApiError, call, items_of

PATH = Path(__file__).parent.parent.parent / "data" / "ldong_codes.json"


def fetch(**params) -> list[dict]:
    return items_of(call("/ldongCode2", numOfRows=1000, pageNo=1, **params))


def collect():
    names = {}
    try:
        for sido in fetch():
            code = sido["code"]
            names[code] = {
                "name": sido["name"],
                "sigungu": {s["code"]: s["name"] for s in fetch(lDongRegnCd=code)},
            }
            print(f"{code} {sido['name']}: 시군구 {len(names[code]['sigungu'])}곳")
    except ApiError as e:
        print(f"멈췄습니다: {e} — 파일을 쓰지 않았습니다.")
        return
    PATH.write_text(json.dumps(names, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{PATH.name}: 시도 {len(names)}곳 저장")


if __name__ == "__main__":
    collect()
