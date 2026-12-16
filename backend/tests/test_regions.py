# GET /api/regions 테스트 — spec/region-filter.md "지역 목록"
# 경주(시도 47 · 시군구 130) 638곳에 기댄다. 다른 지역은 있든 없든 상관없다.

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from database import SessionLocal
from main import app
from models import Place
from routers import regions

client = TestClient(app)


def get_items():
    res = client.get('/api/regions')
    assert res.status_code == 200
    return res.json()['items']


def test_이름표가_없으면_이름_자리에_코드(monkeypatch):
    monkeypatch.setattr(regions, 'load_names', lambda: {})
    gyeongbuk = next(r for r in get_items() if r['code'] == '47')
    assert gyeongbuk['name'] == '47'
    assert gyeongbuk['sigungu'][0]['name'] == gyeongbuk['sigungu'][0]['code']


def test_이름표가_있으면_이름을_붙인다(monkeypatch):
    names = {'47': {'name': '경상북도', 'sigungu': {'130': '경주시'}}}
    monkeypatch.setattr(regions, 'load_names', lambda: names)
    gyeongbuk = next(r for r in get_items() if r['code'] == '47')
    assert gyeongbuk['name'] == '경상북도'
    gyeongju = next(s for s in gyeongbuk['sigungu'] if s['code'] == '130')
    assert gyeongju['name'] == '경주시'


def test_경주_638곳():
    gyeongbuk = next(r for r in get_items() if r['code'] == '47')
    gyeongju = next(s for s in gyeongbuk['sigungu'] if s['code'] == '130')
    assert gyeongju['count'] == 638
    assert gyeongbuk['count'] >= 638


def test_코드_오름차순이고_빈_코드는_없다():
    items = get_items()
    codes = [r['code'] for r in items]
    assert codes == sorted(codes)
    assert '' not in codes
    for r in items:
        sg = [s['code'] for s in r['sigungu']]
        assert sg == sorted(sg)
        assert '' not in sg


def test_시도_개수의_합은_지역_코드가_있는_장소_수():
    with SessionLocal() as db:
        total = db.scalar(select(func.count()).select_from(Place).where(Place.lDongRegnCd != ''))
    assert sum(r['count'] for r in get_items()) == total


def test_시군구_개수의_합은_시도_개수_이하():
    for r in get_items():
        assert sum(s['count'] for s in r['sigungu']) <= r['count']


def test_POST는_405():
    assert client.post('/api/regions').status_code == 405
