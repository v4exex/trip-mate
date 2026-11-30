# 일정 테스트 — spec/trips.md "테스트 항목"과 번호가 같다
# 테스트가 만든 일정은 끝날 때 지운다 (담은 장소는 일정과 함께 지워진다).

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from database import SessionLocal
from main import app

client = TestClient(app)

KEYS = {
    'contentid', 'contenttypeid', 'title', 'addr1', 'firstimage',
    'cpyrhtDivCd', 'mapx', 'mapy', 'modifiedtime', 'overview',
}


@pytest.fixture
def made():
    """테스트가 만든 일정 id를 모아 두었다가 끝나면 지운다."""
    ids = []
    yield ids
    for trip_id in ids:
        client.delete(f'/api/trips/{trip_id}')
    with SessionLocal() as db:  # API 삭제가 막혀도 남기지 않는다
        for trip_id in ids:
            db.execute(text('DELETE FROM trips WHERE id = :i'), {'i': trip_id})
        db.commit()


@pytest.fixture
def place_ids():
    with SessionLocal() as db:
        rows = db.execute(
            text('SELECT contentid FROM places ORDER BY contentid LIMIT 2')
        ).all()
    return rows[0][0], rows[1][0]


def body(title='경주 2박 3일', start='2026-12-01', end='2026-12-03'):
    return {'title': title, 'start_date': start, 'end_date': end}


def make(made, **kw):
    res = client.post('/api/trips', json=body(**kw))
    assert res.status_code == 201, res.text
    made.append(res.json()['id'])
    return res.json()


def view(trip_id):
    res = client.get(f'/api/trips/{trip_id}')
    assert res.status_code == 200
    return res.json()


def add(trip_id, contentid, day):
    return client.post(
        f'/api/trips/{trip_id}/places', json={'contentid': contentid, 'day': day}
    )


# 1. 만들면 201과 Trip
def test_만들면_201과_Trip(made):
    res = client.post('/api/trips', json=body())
    assert res.status_code == 201
    data = res.json()
    made.append(data['id'])
    assert set(data) == {'id', 'title', 'start_date', 'end_date'}
    assert isinstance(data['id'], int)
    assert data['title'] == '경주 2박 3일'
    assert data['start_date'] == '2026-12-01'
    assert data['end_date'] == '2026-12-03'


# 2. 목록에 있고 시작일 오름차순
def test_목록은_시작일_오름차순(made):
    late = make(made, title='늦은 일정', start='2031-03-01', end='2031-03-02')
    early = make(made, title='이른 일정', start='2031-01-01', end='2031-01-02')
    res = client.get('/api/trips')
    assert res.status_code == 200
    data = res.json()
    ids = [t['id'] for t in data]
    assert early['id'] in ids and late['id'] in ids
    assert ids.index(early['id']) < ids.index(late['id'])
    starts = [(t['start_date'], t['id']) for t in data]
    assert starts == sorted(starts)


# 3. 보기: day_count, items
def test_일정_보기는_day_count와_빈_items(made):
    trip = make(made)
    data = view(trip['id'])
    assert data['day_count'] == 3
    assert data['items'] == []
    assert data['title'] == trip['title']


# 4. 없는 일정은 404
def test_없는_일정은_404():
    res = client.get('/api/trips/0')
    assert res.status_code == 404
    assert res.json()['detail'] == '일정을 찾을 수 없습니다.'


# 5. 제목 앞뒤 공백은 지워 저장
def test_제목_앞뒤_공백은_지운다(made):
    trip = make(made, title='  공백 일정  ')
    assert trip['title'] == '공백 일정'
    assert view(trip['id'])['title'] == '공백 일정'


# 6. 제목 규칙
def test_제목_규칙(made):
    for bad in ('', '   '):
        res = client.post('/api/trips', json=body(title=bad))
        assert res.status_code == 400
        assert res.json()['detail'] == '제목을 입력하세요.'
    res = client.post('/api/trips', json=body(title='가' * 101))
    assert res.status_code == 400
    assert res.json()['detail'] == '제목은 100자 이하로 써 주세요.'
    make(made, title='가' * 100)


# 7. 종료일 규칙
def test_종료일은_시작일보다_빠를_수_없다(made):
    res = client.post('/api/trips', json=body(start='2026-12-03', end='2026-12-01'))
    assert res.status_code == 400
    assert res.json()['detail'] == '종료일은 시작일보다 빠를 수 없습니다.'
    one_day = make(made, start='2026-12-01', end='2026-12-01')
    assert view(one_day['id'])['day_count'] == 1


# 8. 366일 규칙
def test_기간은_366일_이하(made):
    res = client.post('/api/trips', json=body(start='2027-01-01', end='2028-01-02'))
    assert res.status_code == 400  # 367일
    assert res.json()['detail'] == '일정은 366일 이하로 만들어 주세요.'
    trip = make(made, start='2027-01-01', end='2027-12-31')  # 365일
    assert view(trip['id'])['day_count'] == 365
    leap = make(made, start='2028-01-01', end='2028-12-31')  # 366일
    assert view(leap['id'])['day_count'] == 366


# 9. 필드 없음 · 날짜 형식 틀림은 422
def test_필드_없거나_형식_틀리면_422():
    assert client.post('/api/trips', json={'title': 'x'}).status_code == 422
    assert client.post('/api/trips', json=body(start='내일')).status_code == 422
    assert client.post('/api/trips', json=body(end='2026-13-40')).status_code == 422


# 10. 고치면 200, 다시 보면 바뀌어 있다
def test_고치면_바뀐다(made):
    trip = make(made)
    res = client.put(
        f"/api/trips/{trip['id']}",
        json=body(title='바꾼 제목', start='2026-12-10', end='2026-12-12'),
    )
    assert res.status_code == 200
    assert res.json() == {
        'id': trip['id'], 'title': '바꾼 제목',
        'start_date': '2026-12-10', 'end_date': '2026-12-12',
    }
    data = view(trip['id'])
    assert data['title'] == '바꾼 제목'
    assert data['start_date'] == '2026-12-10'


# 11. 없는 일정 고치기 404, 규칙 위반 400
def test_고치기_오류(made):
    assert client.put('/api/trips/0', json=body()).status_code == 404
    trip = make(made)
    res = client.put(
        f"/api/trips/{trip['id']}", json=body(start='2026-12-05', end='2026-12-01')
    )
    assert res.status_code == 400
    assert view(trip['id'])['start_date'] == '2026-12-01'


# 12. 기간을 줄일 때 밖에 담긴 장소가 있으면 400, 안쪽이면 줄여진다
def test_기간을_줄일_때_밖에_담긴_장소를_막는다(made, place_ids):
    a, _ = place_ids
    trip = make(made)  # 3일
    assert add(trip['id'], a, 3).status_code == 201
    res = client.put(f"/api/trips/{trip['id']}", json=body(end='2026-12-02'))
    assert res.status_code == 400
    assert res.json()['detail'] == '줄어든 날짜 밖에 담긴 장소가 있습니다. 먼저 빼 주세요.'
    assert view(trip['id'])['end_date'] == '2026-12-03'  # 그대로
    # 담은 장소가 줄어든 기간 안쪽(2일차)이면 줄여진다
    other = make(made)
    assert add(other['id'], a, 2).status_code == 201
    res = client.put(f"/api/trips/{other['id']}", json=body(end='2026-12-02'))
    assert res.status_code == 200
    assert view(other['id'])['day_count'] == 2


# 13. 지우면 204, 다시 보면 404, 담았던 항목도 사라진다
def test_지우면_항목도_사라진다(made, place_ids):
    a, _ = place_ids
    trip = make(made)
    item = add(trip['id'], a, 1).json()
    res = client.delete(f"/api/trips/{trip['id']}")
    assert res.status_code == 204
    assert client.get(f"/api/trips/{trip['id']}").status_code == 404
    with SessionLocal() as db:
        left = db.execute(
            text('SELECT count(*) FROM trip_places WHERE id = :i'), {'i': item['id']}
        ).scalar_one()
    assert left == 0


# 14. 없는 일정을 지우면 404
def test_없는_일정_삭제는_404():
    assert client.delete('/api/trips/0').status_code == 404


# 15. 담으면 201, items에 {id, day, place}
def test_담으면_201이고_items에_보인다(made, place_ids):
    a, _ = place_ids
    trip = make(made)
    res = add(trip['id'], a, 2)
    assert res.status_code == 201
    data = res.json()
    assert set(data) == {'id', 'day', 'place'}
    assert data['day'] == 2
    assert set(data['place']) == KEYS
    assert data['place']['contentid'] == a
    items = view(trip['id'])['items']
    assert len(items) == 1
    assert items[0] == data


# 16. items는 day 오름차순, 같은 날은 담은 순서
def test_items_정렬(made, place_ids):
    a, b = place_ids
    trip = make(made)
    third = add(trip['id'], a, 3).json()
    first_b = add(trip['id'], b, 1).json()
    first_a = add(trip['id'], a, 1).json()
    items = view(trip['id'])['items']
    assert [i['id'] for i in items] == [first_b['id'], first_a['id'], third['id']]


# 17. 같은 날 같은 장소는 409, 다른 날은 201
def test_같은_날_중복은_409(made, place_ids):
    a, _ = place_ids
    trip = make(made)
    assert add(trip['id'], a, 1).status_code == 201
    res = add(trip['id'], a, 1)
    assert res.status_code == 409
    assert res.json()['detail'] == '이미 그 날에 담긴 장소입니다.'
    assert add(trip['id'], a, 2).status_code == 201
    assert len(view(trip['id'])['items']) == 2


# 18. 일차 범위
def test_일차_범위(made, place_ids):
    a, _ = place_ids
    trip = make(made)  # 3일
    for bad in (0, -1, 4):
        res = add(trip['id'], a, bad)
        assert res.status_code == 400
        assert res.json()['detail'] == '일차는 1부터 3까지입니다.'
    assert add(trip['id'], a, 1).status_code == 201
    assert add(trip['id'], a, 3).status_code == 201


# 19. 없는 장소 · 없는 일정
def test_없는_장소_없는_일정에_담기(made, place_ids):
    a, _ = place_ids
    trip = make(made)
    res = add(trip['id'], '0', 1)
    assert res.status_code == 404
    assert res.json()['detail'] == '장소를 찾을 수 없습니다.'
    assert add(0, a, 1).status_code == 404


# 20. 빼면 204, items에서 사라지고 장소 상세는 그대로
def test_빼면_items에서_사라진다(made, place_ids):
    a, _ = place_ids
    trip = make(made)
    item = add(trip['id'], a, 1).json()
    res = client.delete(f"/api/trips/{trip['id']}/places/{item['id']}")
    assert res.status_code == 204
    assert view(trip['id'])['items'] == []
    assert client.get(f'/api/places/{a}').status_code == 200


# 21. 다른 일정의 항목 번호로 빼면 404, 항목은 남는다
def test_다른_일정의_항목은_뺄_수_없다(made, place_ids):
    a, _ = place_ids
    mine = make(made)
    other = make(made)
    item = add(other['id'], a, 1).json()
    res = client.delete(f"/api/trips/{mine['id']}/places/{item['id']}")
    assert res.status_code == 404
    assert len(view(other['id'])['items']) == 1


# 22. 없는 항목을 빼면 404
def test_없는_항목_빼기는_404(made):
    trip = make(made)
    res = client.delete(f"/api/trips/{trip['id']}/places/0")
    assert res.status_code == 404
    assert res.json()['detail'] == '담은 장소를 찾을 수 없습니다.'
