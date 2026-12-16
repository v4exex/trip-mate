# GET /api/places 테스트 — spec/placelist.md "테스트 항목"과 번호가 같다

import math

from fastapi.testclient import TestClient
from sqlalchemy import select

from database import SessionLocal
from main import app
from models import Place

client = TestClient(app)

KEYS = {
    'contentid', 'contenttypeid', 'title', 'addr1', 'firstimage',
    'cpyrhtDivCd', 'mapx', 'mapy', 'modifiedtime', 'overview',
}
TYPE_IDS = {'12', '14', '15', '25', '28', '32', '38', '39'}
PAGE_SIZE = 20


def fetch(**params):
    """한 쪽을 가져온다 (200이어야 한다). 따로 주지 않으면 경주(시도 47)만 본다 — DB에 다른 지역이 늘어도 638곳 기준이 유지된다."""
    res = client.get('/api/places', params={'region': '47', **params})
    assert res.status_code == 200
    return res.json()


def fetch_all(**params):
    """1쪽부터 마지막 쪽까지 이어 붙인 items."""
    first = fetch(**params)
    items = list(first['items'])
    for page in range(2, math.ceil(first['total'] / PAGE_SIZE) + 1):
        items += fetch(**params, page=page)['items']
    return items


def get_places():
    return fetch_all()


# 1. 200
def test_목록은_200():
    assert client.get('/api/places').status_code == 200


# 2. JSON 객체: total · page · page_size · items
def test_목록은_객체이고_total_638():
    data = client.get('/api/places', params={'region': '47'}).json()
    assert isinstance(data, dict)
    assert set(data) == {'total', 'page', 'page_size', 'items'}
    assert data['total'] == 638
    assert data['page'] == 1
    assert data['page_size'] == 20


# 3. 키는 정확히 10개
def test_항목_키는_정확히_10개():
    bad = [p['contentid'] for p in get_places() if set(p) != KEYS]
    assert bad == []


# 4. 모든 값은 문자열
def test_모든_값은_문자열():
    bad = [p['contentid'] for p in get_places()
           if not all(isinstance(v, str) for v in p.values())]
    assert bad == []


# 5. contentid 중복 없음, 문자열 오름차순
def test_contentid는_중복_없고_문자열_오름차순():
    ids = [p['contentid'] for p in get_places()]
    assert len(set(ids)) == len(ids)
    assert ids == sorted(ids)


# 6. contenttypeid는 허용된 8개 중 하나
def test_contenttypeid는_허용된_코드():
    bad = [p['contentid'] for p in get_places()
           if p['contenttypeid'] not in TYPE_IDS]
    assert bad == []


# 7. 사진 없는 장소도 firstimage 키가 있고 ""
def test_사진_없는_장소는_firstimage가_빈_문자열():
    no_image = [p for p in get_places() if p['firstimage'] == '']
    assert len(no_image) > 0
    assert all('firstimage' in p for p in no_image)


# 8. 응답은 DB 값과 같다 (첫 · 마지막 항목)
def test_응답은_DB_값과_같다():
    data = get_places()
    with SessionLocal() as db:
        rows = db.scalars(
            select(Place).where(Place.lDongRegnCd == '47').order_by(Place.contentid)
        ).all()
    for got, row in ((data[0], rows[0]), (data[-1], rows[-1])):
        assert got == {k: getattr(row, k) for k in KEYS}


# 9. 쿼리스트링은 무시된다
def test_쿼리스트링은_무시():
    res = client.get('/api/places?foo=1&region=47')
    assert res.status_code == 200
    assert res.json() == fetch()


# 10. POST는 405
def test_POST는_405():
    assert client.post('/api/places').status_code == 405


# ---- 제목 검색 (11~17) ----

def search(title):
    return fetch_all(title=title)


def expected(title):
    word = title.strip().casefold()
    return [p for p in get_places() if word in p['title'].casefold()]


# 11. 제목의 일부로 검색하면 모든 결과의 title에 검색어가 들어 있다
def test_제목_일부로_검색():
    data = search('불국사')
    assert len(data) >= 1
    assert all('불국사' in p['title'] for p in data)


# 12. 검색 결과 = 전체에서 title에 검색어가 든 것 (누락 · 여분 없음, 정렬 유지)
def test_검색_결과는_누락_여분_없다():
    data = search('불국사')
    assert data == expected('불국사')
    ids = [p['contentid'] for p in data]
    assert ids == sorted(ids)


# 13. 영문 대소문자는 구분하지 않는다
def test_대소문자_구분_없다():
    lower = search('words')
    assert len(lower) >= 1
    assert search('WORDS') == lower
    assert search('Words') == lower
    assert lower == expected('words')


# 14. 검색어 앞뒤 공백은 무시된다
def test_앞뒤_공백_무시():
    assert search(' 불국사 ') == search('불국사')


# 15. 빈 값 · 공백만 있는 값은 전체를 돌려준다
def test_빈_검색어는_전체():
    assert len(search('')) == 638
    assert len(search('   ')) == 638


# 16. 맞는 장소가 없으면 200과 []
def test_결과_없으면_빈_배열():
    assert search('zzzz없는제목zzzz') == []


# 17. 검색 결과 항목도 키 10개 · 문자열 값
def test_검색_결과도_키와_값_규칙을_지킨다():
    data = search('불국사')
    assert len(data) >= 1
    assert all(set(p) == KEYS for p in data)
    assert all(isinstance(v, str) for p in data for v in p.values())


# ---- 종류 검색 (18~24) ----

CODES = ['12', '14', '15', '25', '28', '32', '38', '39']


def search_type(code, **extra):
    return fetch_all(contenttypeid=code, **extra)


def expected_type(code):
    return [p for p in get_places() if p['contenttypeid'] == code]


# 18. 한 코드로 검색하면 모든 결과가 그 코드다
def test_종류_코드로_검색():
    data = search_type('12')
    assert len(data) >= 1
    assert all(p['contenttypeid'] == '12' for p in data)


# 19. 8개 코드 각각 누락 · 여분 없이 고른 것과 같다
def test_종류_결과는_누락_여분_없다():
    for code in CODES:
        data = search_type(code)
        assert len(data) >= 1
        assert data == expected_type(code)


# 20. 8개 코드의 개수를 모두 더하면 638
def test_종류별_개수의_합은_638():
    assert sum(len(search_type(c)) for c in CODES) == 638


# 21. 빈 값 · 공백만 있는 값은 거르지 않는다
def test_빈_종류는_전체():
    assert len(search_type('')) == 638
    assert len(search_type('   ')) == 638


# 22. 앞뒤 공백은 무시된다
def test_종류_앞뒤_공백_무시():
    assert search_type(' 12 ') == search_type('12')


# 23. 표에 없는 코드 · 코드의 일부는 []
def test_없는_종류는_빈_배열():
    assert search_type('99') == []
    assert search_type('1') == []


# 24. title과 contenttypeid를 함께 주면 둘 다 맞는 것만
def test_제목과_종류를_함께_검색():
    data = search_type('12', title='불국사')
    assert len(data) >= 1
    assert data == [p for p in expected('불국사') if p['contenttypeid'] == '12']


# ---- 쪽 나누기 (25~34) ----

# 25. 기본은 1쪽, 20개
def test_기본은_1쪽_20개():
    data = fetch()
    assert data['page'] == 1
    assert len(data['items']) == 20


# 26. 2쪽은 1쪽과 겹치지 않고 그 뒤에 이어진다
def test_2쪽은_1쪽_뒤에_이어진다():
    first, second = fetch(page=1), fetch(page=2)
    assert second['page'] == 2
    first_ids = [p['contentid'] for p in first['items']]
    second_ids = [p['contentid'] for p in second['items']]
    assert set(first_ids).isdisjoint(second_ids)
    assert second_ids[0] > first_ids[-1]


# 27. 마지막 쪽(32쪽)은 18개
def test_마지막_쪽은_18개():
    assert len(fetch(page=32)['items']) == 18


# 28. 모든 쪽을 이어 붙이면 638개, 중복 없음, 정렬 유지
def test_모든_쪽을_이어_붙이면_638개():
    ids = [p['contentid'] for p in fetch_all()]
    assert len(ids) == 638
    assert len(set(ids)) == 638
    assert ids == sorted(ids)


# 29. 한 쪽은 20개를 넘지 않고 total은 쪽과 상관없이 같다
def test_쪽마다_20개_이하이고_total은_같다():
    for page in range(1, 33):
        data = fetch(page=page)
        assert len(data['items']) <= 20
        assert data['total'] == 638


# 30. 결과보다 큰 쪽은 200과 빈 items
def test_범위_밖_쪽은_빈_items():
    for page in (33, 1000):
        data = fetch(page=page)
        assert data['items'] == []
        assert data['total'] == 638


# 31. page가 1보다 작으면 400과 한국어 detail
def test_page가_1보다_작으면_400():
    for page in (0, -1):
        res = client.get('/api/places', params={'page': page})
        assert res.status_code == 400
        assert res.json()['detail'] == '쪽 번호는 1 이상이어야 합니다.'


# 32. page가 정수가 아니면 422
def test_page가_정수가_아니면_422():
    assert client.get('/api/places', params={'page': 'abc'}).status_code == 422


# 33. 검색과 함께 쓰면 쪽은 거른 결과 기준
def test_검색_결과도_쪽으로_나뉜다():
    assert fetch(contenttypeid='39')['total'] == 214
    assert len(fetch(contenttypeid='39', page=1)['items']) == 20
    assert len(fetch(contenttypeid='39', page=11)['items']) == 14
    assert fetch(contenttypeid='39', page=12)['items'] == []


# 34. 거른 결과가 20개 이하면 items 개수가 total과 같다
def test_결과가_20개_이하면_items가_total과_같다():
    data = fetch(title='불국사')
    assert 1 <= data['total'] <= 20
    assert len(data['items']) == data['total']
