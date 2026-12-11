# AI 플랜 일정 고치기 도구 테스트 — spec/plan-edit.md "테스트 항목"과 번호가 같다
# LLM을 부르지 않는다. 도구 함수(tools.run_tool)를 직접 부른다.
# 테스트가 만든 일정은 끝날 때 지운다 (담은 장소는 일정과 함께 지워진다).

import json

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from database import SessionLocal
from main import app
from tools import run_tool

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
            text('SELECT contentid FROM places ORDER BY contentid LIMIT 6')
        ).all()
    return [r[0] for r in rows]


def make_trip(made, days=3):
    res = client.post('/api/trips', json={
        'title': '도구 테스트', 'start_date': '2030-01-01', 'end_date': f'2030-01-{days:02d}',
    })
    assert res.status_code == 201
    made.append(res.json()['id'])
    return res.json()['id']


def put(trip_id, contentid, day):
    res = client.post(f'/api/trips/{trip_id}/places', json={'contentid': contentid, 'day': day})
    assert res.status_code == 201
    return res.json()['id']


def call(trip_id, name, **args):
    with SessionLocal() as db:
        return run_tool(db, trip_id, name, args)


def items(trip_id):
    """[(trip_place_id, day, contentid)] 일차 → 순서대로"""
    data = client.get(f'/api/trips/{trip_id}').json()
    return [(i['id'], i['day'], i['place']['contentid']) for i in data['items']]


def test_1_get_trip은_items를_일차_순서대로_준다(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)
    b = put(trip_id, pids[1], 1)
    c = put(trip_id, pids[2], 2)

    result, changed, is_error = call(trip_id, 'get_trip')
    assert not is_error and changed is None
    data = json.loads(result)
    assert data['day_count'] == 3
    got = [(i['trip_place_id'], i['day'], i['order'], i['contentid']) for i in data['items']]
    assert got == [(a, 1, 1, pids[0]), (b, 1, 2, pids[1]), (c, 2, 1, pids[2])]
    assert all(i['title'] for i in data['items'])


def test_2_change_place는_장소만_바꾸고_일차_순서는_그대로(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)
    b = put(trip_id, pids[1], 1)
    c = put(trip_id, pids[2], 2)

    result, changed, is_error = call(trip_id, 'change_place', trip_place_id=a, new_contentid=pids[3])
    assert not is_error
    assert changed and '1일차 1번째' in changed and '바꿨습니다' in changed
    assert items(trip_id) == [(a, 1, pids[3]), (b, 1, pids[1]), (c, 2, pids[2])]


def test_3_change_place_없는_항목_다른_일정의_항목은_오류(made, pids):
    trip_id = make_trip(made)
    other = make_trip(made)
    mine = put(trip_id, pids[0], 1)
    theirs = put(other, pids[1], 1)

    for bad in (0, theirs):
        result, changed, is_error = call(trip_id, 'change_place', trip_place_id=bad, new_contentid=pids[2])
        assert is_error and changed is None
        assert '담은 장소를 찾을 수 없습니다.' in result
    assert items(trip_id) == [(mine, 1, pids[0])]
    assert items(other) == [(theirs, 1, pids[1])]


def test_4_change_place_없는_새_장소는_오류(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)

    result, changed, is_error = call(trip_id, 'change_place', trip_place_id=a, new_contentid='없는장소')
    assert is_error and '장소를 찾을 수 없습니다.' in result
    assert items(trip_id) == [(a, 1, pids[0])]


def test_5_change_place_같은_날_중복은_오류(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)
    b = put(trip_id, pids[1], 1)

    result, changed, is_error = call(trip_id, 'change_place', trip_place_id=a, new_contentid=pids[1])
    assert is_error and '이미 그 날에 담긴 장소입니다.' in result
    assert items(trip_id) == [(a, 1, pids[0]), (b, 1, pids[1])]


def test_6_change_place_같은_장소로_바꾸면_바뀐_것_없이_성공(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)

    result, changed, is_error = call(trip_id, 'change_place', trip_place_id=a, new_contentid=pids[0])
    assert not is_error and changed is None
    assert items(trip_id) == [(a, 1, pids[0])]


def test_7_add_place는_그_일차_맨_끝에_담고_오류는_글로_돌려준다(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)

    result, changed, is_error = call(trip_id, 'add_place', contentid=pids[1], day=1)
    assert not is_error and changed and '1일차' in changed
    assert [(d, c) for _, d, c in items(trip_id)] == [(1, pids[0]), (1, pids[1])]

    for args, message in (
        ({'contentid': pids[1], 'day': 1}, '이미 그 날에 담긴 장소입니다.'),
        ({'contentid': pids[2], 'day': 4}, '일차는 1부터 3까지입니다.'),
        ({'contentid': '없는장소', 'day': 1}, '장소를 찾을 수 없습니다.'),
    ):
        result, changed, is_error = call(trip_id, 'add_place', **args)
        assert is_error and changed is None and message in result
    assert len(items(trip_id)) == 2
    assert items(trip_id)[0][0] == a


def test_8_remove_place는_빼고_다른_일정의_항목은_오류(made, pids):
    trip_id = make_trip(made)
    other = make_trip(made)
    a = put(trip_id, pids[0], 1)
    b = put(trip_id, pids[1], 1)
    theirs = put(other, pids[2], 1)

    result, changed, is_error = call(trip_id, 'remove_place', trip_place_id=a)
    assert not is_error and changed and '뺐습니다' in changed
    assert items(trip_id) == [(b, 1, pids[1])]

    result, changed, is_error = call(trip_id, 'remove_place', trip_place_id=theirs)
    assert is_error and '담은 장소를 찾을 수 없습니다.' in result
    assert items(other) == [(theirs, 1, pids[2])]


def test_9_모르는_도구나_빠진_값은_오류_글을_돌려준다(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)

    result, changed, is_error = call(trip_id, 'fly_to_moon')
    assert is_error and changed is None and '쓸 수 없는 도구' in result

    result, changed, is_error = call(trip_id, 'change_place', trip_place_id=a)  # new_contentid 없음
    assert is_error and '올바르지 않습니다' in result
    assert items(trip_id) == [(a, 1, pids[0])]

    result, changed, is_error = call(trip_id, 'add_place', contentid=pids[0], day='x')  # 정수가 아님
    assert is_error


def test_10_없는_trip_id는_404이고_LLM을_부르지_않는다():
    res = client.post('/api/plan', json={
        'messages': [{'role': 'user', 'content': '바꿔 줘'}], 'trip_id': 0,
    })
    assert res.status_code == 404
    assert res.json()['detail'] == '일정을 찾을 수 없습니다.'


def test_11_trip_id가_정수가_아니면_422():
    res = client.post('/api/plan', json={
        'messages': [{'role': 'user', 'content': '바꿔 줘'}], 'trip_id': 'x',
    })
    assert res.status_code == 422


def test_12_move_place_같은_일차_안에서_앞으로_옮기면_순서만_바뀐다(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)
    b = put(trip_id, pids[1], 1)
    c = put(trip_id, pids[2], 1)
    d = put(trip_id, pids[3], 2)

    result, changed, is_error = call(trip_id, 'move_place', trip_place_id=c, day=1, before_trip_place_id=a)
    assert not is_error and changed and '순서를 바꿨습니다' in changed
    assert items(trip_id) == [(c, 1, pids[2]), (a, 1, pids[0]), (b, 1, pids[1]), (d, 2, pids[3])]


def test_13_move_place_다른_일차로_옮기면_맨_끝에_놓인다(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)
    b = put(trip_id, pids[1], 1)
    c = put(trip_id, pids[2], 2)

    result, changed, is_error = call(trip_id, 'move_place', trip_place_id=a, day=2)
    assert not is_error and changed and '1일차에서 2일차로' in changed
    assert items(trip_id) == [(b, 1, pids[1]), (c, 2, pids[2]), (a, 2, pids[0])]


def test_14_move_place_오류는_글로_돌려주고_아무것도_바뀌지_않는다(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)
    b = put(trip_id, pids[1], 2)
    put(trip_id, pids[0], 3)  # 3일차에도 같은 장소
    before = items(trip_id)

    cases = (
        ({'trip_place_id': a, 'day': 3}, '이미 그 날에 담긴 장소입니다.'),
        ({'trip_place_id': 0, 'day': 1}, '담은 장소를 찾을 수 없습니다.'),
        ({'trip_place_id': a, 'day': 4}, '일차는 1부터 3까지입니다.'),
        ({'trip_place_id': a, 'day': 2, 'before_trip_place_id': a}, '놓을 위치가 올바르지 않습니다.'),
    )
    for args, message in cases:
        result, changed, is_error = call(trip_id, 'move_place', **args)
        assert is_error and changed is None and message in result
    assert items(trip_id) == before
