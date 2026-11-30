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


# ---- 순서 바꾸기 (spec/trip-order.md) — 23번부터 ----

@pytest.fixture
def four():
    """장소 4곳의 contentid."""
    with SessionLocal() as db:
        rows = db.execute(
            text('SELECT contentid FROM places ORDER BY contentid LIMIT 4')
        ).all()
    return [r[0] for r in rows]


def fill(made, ids_by_day, **kw):
    """{일차: [contentid …]}대로 담은 일정을 만들고 (일정, {contentid-일차: 항목 id})를 돌려준다."""
    trip = make(made, **kw)
    item = {}
    for day, ids in ids_by_day.items():
        for cid in ids:
            res = add(trip['id'], cid, day)
            assert res.status_code == 201, res.text
            item[(cid, day)] = res.json()['id']
    return trip, item


def order(trip_id):
    """일정 보기의 items를 [(일차, contentid)]로."""
    return [(it['day'], it['place']['contentid']) for it in view(trip_id)['items']]


def move(trip_id, item_id, day, before_id):
    return client.patch(
        f'/api/trips/{trip_id}/places/{item_id}', json={'day': day, 'before_id': before_id}
    )


# 23. 새로 담으면 그 일차의 맨 끝
def test_새로_담으면_그_일차의_맨_끝(made, four):
    a, b, c, d = four
    trip, _ = fill(made, {1: [a, b, c], 2: [d]})
    assert order(trip['id']) == [(1, a), (1, b), (1, c), (2, d)]
    assert add(trip['id'], d, 1).status_code == 201  # 다른 일차에 담아도 그 일차의 끝
    assert order(trip['id']) == [(1, a), (1, b), (1, c), (1, d), (2, d)]


# 24. 같은 일차에서 before_id 앞으로
def test_같은_일차에서_앞으로_옮긴다(made, four):
    a, b, c, d = four
    trip, item = fill(made, {1: [a, b, c], 2: [d]})
    res = move(trip['id'], item[(c, 1)], 1, item[(a, 1)])  # c를 a 앞으로
    assert res.status_code == 200
    assert order(trip['id']) == [(1, c), (1, a), (1, b), (2, d)]
    res = move(trip['id'], item[(a, 1)], 1, item[(b, 1)])  # a는 이미 b 바로 앞 — 그대로
    assert res.status_code == 200
    assert order(trip['id']) == [(1, c), (1, a), (1, b), (2, d)]
    res = move(trip['id'], item[(a, 1)], 1, item[(c, 1)])  # a를 c 앞으로
    assert order(trip['id']) == [(1, a), (1, c), (1, b), (2, d)]


# 25. before_id가 null이면 맨 끝
def test_before_id가_null이면_맨_끝(made, four):
    a, b, c, d = four
    trip, item = fill(made, {1: [a, b, c]})
    res = move(trip['id'], item[(a, 1)], 1, None)
    assert res.status_code == 200
    assert order(trip['id']) == [(1, b), (1, c), (1, a)]
    res = move(trip['id'], item[(a, 1)], 1, None)  # 이미 끝이어도 200, 그대로
    assert res.status_code == 200
    assert order(trip['id']) == [(1, b), (1, c), (1, a)]


# 26. 다른 일차로 옮기기
def test_다른_일차로_옮긴다(made, four):
    a, b, c, d = four
    trip, item = fill(made, {1: [a, b, c], 2: [d, a]})
    res = move(trip['id'], item[(b, 1)], 2, item[(a, 2)])  # 1일차 b를 2일차 a 앞으로
    assert res.status_code == 200
    assert order(trip['id']) == [(1, a), (1, c), (2, d), (2, b), (2, a)]
    res = move(trip['id'], item[(c, 1)], 2, None)  # 맨 끝으로
    assert order(trip['id']) == [(1, a), (2, d), (2, b), (2, a), (2, c)]
    day = {it['id']: it['day'] for it in res.json()['items']}
    assert day[item[(c, 1)]] == 2  # 항목 번호는 그대로, 일차만 바뀐다
    res = move(trip['id'], item[(a, 1)], 3, None)  # 장소가 없는 3일차로
    assert order(trip['id']) == [(2, d), (2, b), (2, a), (2, c), (3, a)]


# 27. 응답은 GET과 같은 모양
def test_응답은_일정_보기와_같다(made, four):
    a, b, c, d = four
    trip, item = fill(made, {1: [a, b], 2: [c]})
    res = move(trip['id'], item[(b, 1)], 2, item[(c, 2)])
    assert res.status_code == 200
    data = res.json()
    assert set(data) == {'id', 'title', 'start_date', 'end_date', 'day_count', 'items'}
    assert data == view(trip['id'])
    assert set(data['items'][0]) == {'id', 'day', 'place'}


# 28. 가려는 일차에 같은 장소가 있으면 409
def test_같은_장소가_있는_일차로는_옮길_수_없다(made, four):
    a, b, c, d = four
    trip, item = fill(made, {1: [a, b], 2: [a, c]})
    before = order(trip['id'])
    res = move(trip['id'], item[(a, 1)], 2, None)
    assert res.status_code == 409
    assert res.json()['detail'] == '이미 그 날에 담긴 장소입니다.'
    assert order(trip['id']) == before
    # 같은 일차 안에서 자리만 바꾸는 것은 막히지 않는다
    assert move(trip['id'], item[(a, 2)], 2, None).status_code == 200


# 29. day 범위
def test_옮길_일차_범위(made, four):
    a, b, c, d = four
    trip, item = fill(made, {1: [a, b]})  # 3일 일정
    before = order(trip['id'])
    for bad in (0, -1, 4):
        res = move(trip['id'], item[(a, 1)], bad, None)
        assert res.status_code == 400
        assert res.json()['detail'] == '일차는 1부터 3까지입니다.'
    assert order(trip['id']) == before
    assert move(trip['id'], item[(a, 1)], 3, None).status_code == 200
    assert move(trip['id'], item[(a, 1)], 1, None).status_code == 200


# 30. before_id가 올바르지 않음
def test_놓을_위치가_올바르지_않으면_400(made, four):
    a, b, c, d = four
    trip, item = fill(made, {1: [a, b], 2: [c]})
    before = order(trip['id'])
    wrong = (
        item[(a, 1)],  # 항목 자신
        item[(c, 2)],  # 다른 일차의 항목 (1일차로 옮기는데 기준이 2일차 항목)
        0,  # 없는 항목
    )
    for before_id in wrong:
        res = move(trip['id'], item[(a, 1)], 1, before_id)
        assert res.status_code == 400
        assert res.json()['detail'] == '놓을 위치가 올바르지 않습니다.'
    assert order(trip['id']) == before


# 31. 없는 항목 · 남의 항목 · 없는 일정은 404
def test_없는_항목_남의_일정은_404(made, four):
    a, b, c, d = four
    mine, my_item = fill(made, {1: [a]})
    other, other_item = fill(made, {1: [b]})
    res = move(mine['id'], other_item[(b, 1)], 1, None)
    assert res.status_code == 404
    assert res.json()['detail'] == '담은 장소를 찾을 수 없습니다.'
    assert order(other['id']) == [(1, b)]
    assert move(mine['id'], 0, 1, None).status_code == 404
    res = move(0, my_item[(a, 1)], 1, None)
    assert res.status_code == 404
    assert res.json()['detail'] == '일정을 찾을 수 없습니다.'
    assert order(mine['id']) == [(1, a)]


# 32. 필드가 없거나 형식이 틀리면 422
def test_옮기기_필드가_틀리면_422(made, four):
    a, b, c, d = four
    trip, item = fill(made, {1: [a, b]})
    url = f"/api/trips/{trip['id']}/places/{item[(a, 1)]}"
    assert client.patch(url, json={}).status_code == 422
    assert client.patch(url, json={'day': 1}).status_code == 422
    assert client.patch(url, json={'before_id': None}).status_code == 422
    assert client.patch(url, json={'day': 'x', 'before_id': None}).status_code == 422
    assert client.patch(url, json={'day': 1, 'before_id': 'x'}).status_code == 422
    assert order(trip['id']) == [(1, a), (1, b)]


# 33. 그 일차의 순서를 통째로 바꾼다
def test_일차_순서를_통째로_바꾼다(made, four):
    a, b, c, d = four
    trip, item = fill(made, {1: [a, b, c], 2: [d]})
    ids = [item[(c, 1)], item[(a, 1)], item[(b, 1)]]
    res = client.put(f"/api/trips/{trip['id']}/days/1/order", json={'item_ids': ids})
    assert res.status_code == 200
    assert order(trip['id']) == [(1, c), (1, a), (1, b), (2, d)]  # 2일차는 그대로
    assert res.json() == view(trip['id'])
    assert set(res.json()) == {'id', 'title', 'start_date', 'end_date', 'day_count', 'items'}


# 34. 일부만 보내면 보낸 것이 앞, 나머지는 기존 순서로 뒤에
def test_일부만_보내면_나머지는_뒤에_기존_순서로(made, four):
    a, b, c, d = four
    trip, item = fill(made, {1: [a, b, c, d]})
    url = f"/api/trips/{trip['id']}/days/1/order"
    res = client.put(url, json={'item_ids': [item[(c, 1)], item[(a, 1)]]})
    assert res.status_code == 200
    assert order(trip['id']) == [(1, c), (1, a), (1, b), (1, d)]
    assert client.put(url, json={'item_ids': []}).status_code == 200  # 빈 목록은 그대로
    assert order(trip['id']) == [(1, c), (1, a), (1, b), (1, d)]


# 35. 그 일차의 항목이 아니거나 중복이면 400
def test_순서에_엉뚱한_항목이_있으면_400(made, four):
    a, b, c, d = four
    trip, item = fill(made, {1: [a, b], 2: [c]})
    other, other_item = fill(made, {1: [d]})
    before = order(trip['id'])
    url = f"/api/trips/{trip['id']}/days/1/order"
    for ids in (
        [item[(a, 1)], item[(c, 2)]],  # 2일차 항목
        [item[(a, 1)], other_item[(d, 1)]],  # 다른 일정의 항목
        [item[(a, 1)], 0],  # 없는 항목
        [item[(a, 1)], item[(a, 1)]],  # 중복
    ):
        res = client.put(url, json={'item_ids': ids})
        assert res.status_code == 400
        assert res.json()['detail'] == '순서에 담긴 장소가 그 날의 장소와 다릅니다.'
    assert order(trip['id']) == before
    assert order(other['id']) == [(1, d)]


# 36. 일차 범위 · 없는 일정 · 필드
def test_일차_순서_바꾸기_오류(made, four):
    a, b, c, d = four
    trip, item = fill(made, {1: [a, b]})  # 3일 일정
    for bad in (0, -1, 4):
        res = client.put(f"/api/trips/{trip['id']}/days/{bad}/order", json={'item_ids': []})
        assert res.status_code == 400
        assert res.json()['detail'] == '일차는 1부터 3까지입니다.'
    res = client.put('/api/trips/0/days/1/order', json={'item_ids': []})
    assert res.status_code == 404
    assert res.json()['detail'] == '일정을 찾을 수 없습니다.'
    url = f"/api/trips/{trip['id']}/days/1/order"
    assert client.put(url, json={}).status_code == 422
    assert client.put(url, json={'item_ids': 'x'}).status_code == 422
    assert client.put(url, json={'item_ids': ['x']}).status_code == 422
    assert order(trip['id']) == [(1, a), (1, b)]
