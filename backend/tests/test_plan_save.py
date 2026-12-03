# AI 플랜 저장 테스트 — spec/plan-save.md "테스트 항목"과 번호가 같다
# 테스트가 만든 일정은 끝날 때 지운다 (담은 장소는 일정과 함께 지워진다).

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from database import SessionLocal
from main import app

client = TestClient(app)


@pytest.fixture
def made():
    ids = []
    yield ids
    with SessionLocal() as db:
        for trip_id in ids:
            db.execute(text('DELETE FROM trips WHERE id = :i'), {'i': trip_id})
        db.commit()


@pytest.fixture
def pids():
    with SessionLocal() as db:
        rows = db.execute(
            text('SELECT contentid FROM places ORDER BY contentid LIMIT 3')
        ).all()
    return [r[0] for r in rows]


def stop(contentid):
    return {'time': '09:00', 'title': '아무거나', 'reason': '이유', 'contentid': contentid}


def plan(days, title='경주 역사 여행'):
    return {
        'title': title,
        'days': [{'day': d, 'stops': [stop(c) for c in cs]} for d, cs in days],
    }


def save(made, days, title='경주 역사 여행', start='2026-12-01'):
    res = client.post(
        '/api/plan/save', json={'start_date': start, 'plan': plan(days, title)}
    )
    if res.status_code == 201:
        made.append(res.json()['id'])
    return res


def items(trip_id):
    res = client.get(f'/api/trips/{trip_id}')
    assert res.status_code == 200
    return [(it['day'], it['place']['contentid']) for it in res.json()['items']]


def trip_count():
    with SessionLocal() as db:
        return db.scalar(text('SELECT count(*) FROM trips'))


# 1
def test_save_returns_trip(made, pids):
    res = save(made, [(1, [pids[0]]), (2, [pids[1]]), (3, [pids[2]])])
    assert res.status_code == 201
    trip = res.json()
    assert set(trip) == {'id', 'title', 'start_date', 'end_date'}
    assert trip['title'] == '경주 역사 여행'
    assert trip['start_date'] == '2026-12-01'
    assert trip['end_date'] == '2026-12-03'


# 2
def test_items_follow_plan_order(made, pids):
    a, b, c = pids
    res = save(made, [(2, [a]), (1, [c, a, b])])
    assert res.status_code == 201
    assert items(res.json()['id']) == [(1, c), (1, a), (1, b), (2, a)]


# 3
def test_unknown_place_skipped(made, pids):
    res = save(made, [(1, ['없는장소', pids[0]])])
    assert res.status_code == 201
    assert items(res.json()['id']) == [(1, pids[0])]


# 4
def test_duplicate_same_day_once(made, pids):
    a = pids[0]
    res = save(made, [(1, [a, a]), (2, [a])])
    assert res.status_code == 201
    assert items(res.json()['id']) == [(1, a), (2, a)]


# 5
def test_bad_day_skipped(made, pids):
    res = save(made, [(0, [pids[0]]), (-1, [pids[1]]), (1, [pids[2]])])
    assert res.status_code == 201
    assert items(res.json()['id']) == [(1, pids[2])]
    assert res.json()['end_date'] == '2026-12-01'


# 6
def test_nothing_to_save(made):
    before = trip_count()
    res = save(made, [(1, ['없는장소'])])
    assert res.status_code == 400
    assert res.json()['detail'] == '저장할 장소가 없습니다.'
    assert trip_count() == before


# 7
def test_title_rules(made, pids):
    res = save(made, [(1, [pids[0]])], title='   ')
    assert res.json()['title'] == 'AI 여행 플랜'
    res = save(made, [(1, [pids[0]])], title='가' * 120)
    assert res.json()['title'] == '가' * 100


# 8
def test_bad_start_date(made, pids):
    res = client.post('/api/plan/save', json={'plan': plan([(1, [pids[0]])])})
    assert res.status_code == 422
    res = client.post(
        '/api/plan/save', json={'start_date': '12월 1일', 'plan': plan([(1, [pids[0]])])}
    )
    assert res.status_code == 422
