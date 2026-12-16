"""장소 상세(detailIntro2)를 받아 파일에 저장하고, 그 파일로 document 표를 채운다.

backend/ 에서 실행한다. 지역 파일 이름(data/places_{이름}.json)을 준다.
  uv run python -m scripts.collect_intro gyeonggi

① API → data/intro_{이름}.jsonl  (응답 원본을 한 줄씩. 이미 받은 곳은 건너뛴다)
② 그 파일 → document 표  (id가 같으면 덮어쓴다)
호출 한도에 걸리면 그때까지를 저장하고 ②까지 하고 끝낸다. 다시 돌리면 이어서 받는다.
"""
import json
import sys
from pathlib import Path

from database import SessionLocal
from models import Document
from scripts.tourapi import ApiError, call, items_of

DATA = Path(__file__).parent.parent.parent / "data"
SKIP_KEYS = {"contentid", "contenttypeid"}  # 상세 응답에 같이 오는 식별자는 글에 넣지 않는다


def clean_text(text: str) -> str:
    return text.replace("<br>", "\n").replace("<br />", "\n").strip()


def to_document(place: dict, intro: dict) -> dict:
    """place: 장소 파일의 한 곳, intro: detailIntro2 응답 원본. 값이 있는 필드는 이름: 값으로 모두 넣는다."""
    lines = [place["title"], place["overview"]]
    for key, value in intro.items():
        if key in SKIP_KEYS or not isinstance(value, str):
            continue
        value = clean_text(value)
        if value:
            lines.append(f"{key}: {value}")
    return {
        "id": "place-" + place["contentid"],
        "source": "tourapi",
        "title": place["title"][:100],  # document.title은 100자까지
        "text": "\n".join(lines),
    }


def collect(name: str) -> dict[str, dict]:
    """① API → data/intro_{name}.jsonl. 파일에 있는 전부를 {contentid: 응답 원본}으로 돌려준다."""
    places = json.loads((DATA / f"places_{name}.json").read_text(encoding="utf-8"))
    places = [p for p in places if "overview" in p]  # 소개글을 받은 곳만 (document 글에 소개글이 들어간다)

    path = DATA / f"intro_{name}.jsonl"
    saved: dict[str, dict] = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            row = json.loads(line)
            saved[row["contentid"]] = row["intro"]

    todo = [p for p in places if p["contentid"] not in saved]
    print(f"상세: {len(saved)}곳은 이미 있고 {len(todo)}곳을 받습니다")
    try:
        with path.open("a", encoding="utf-8") as f:
            for n, place in enumerate(todo, 1):
                items = items_of(call(
                    "/detailIntro2", contentId=place["contentid"], contentTypeId=place["contenttypeid"],
                ))
                intro = items[0] if items else {}  # 상세가 없는 곳은 빈 값으로 남겨 다시 받지 않는다
                f.write(json.dumps({"contentid": place["contentid"], "intro": intro}, ensure_ascii=False) + "\n")
                f.flush()  # 한 곳마다 저장해서 끊겨도 잃지 않는다
                saved[place["contentid"]] = intro
                if n % 100 == 0:
                    print(f"  {n}/{len(todo)}")
    except ApiError as e:
        print(f"상세를 받다가 멈췄습니다: {e}")
    return saved


def save_documents(name: str, saved: dict[str, dict]):
    """② 받아 둔 상세 → document 표."""
    places = json.loads((DATA / f"places_{name}.json").read_text(encoding="utf-8"))
    count = 0
    with SessionLocal() as db:
        for place in places:
            if "overview" in place and place["contentid"] in saved:
                db.merge(Document(**to_document(place, saved[place["contentid"]])))
                count += 1
        db.commit()
    print(f"document 표에 {count}곳을 넣었습니다.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
    else:
        save_documents(sys.argv[1], collect(sys.argv[1]))
