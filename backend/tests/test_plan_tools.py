# AI 플랜 일정 고치기 도구 테스트 — spec/plan-edit.md "테스트 항목"과 번호가 같다
# LLM을 부르지 않는다. 도구 함수(tool.func)를 직접 부른다. trip_id는 runtime.context로 준다.
# 테스트가 만든 일정은 끝날 때 지운다 (담은 장소는 일정과 함께 지워진다).

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text

from database import SessionLocal
from models import Place
from main import app
from ai.tools import (
    EDIT_TOOLS, TripContext,
    add_place, change_place, get_trip, move_place, remove_place,
)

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


def call(trip_id, tool, **args):
    """서버가 주는 trip_id를 runtime.context로 넣어 도구 함수를 부른다"""
    return tool.func(**args, runtime=SimpleNamespace(context=TripContext(trip_id=trip_id)))


def items(trip_id):
    """[(trip_place_id, day, contentid)] 일차 → 순서대로"""
    data = client.get(f'/api/trips/{trip_id}').json()
    return [(i['id'], i['day'], i['place']['contentid']) for i in data['items']]


def test_1_get_trip은_items를_일차_순서대로_준다(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)
    b = put(trip_id, pids[1], 1)
    c = put(trip_id, pids[2], 2)

    data = call(trip_id, get_trip)
    assert data['day_count'] == 3
    got = [(i['trip_place_id'], i['day'], i['contentid']) for i in data['items']]
    assert got == [(a, 1, pids[0]), (b, 1, pids[1]), (c, 2, pids[2])]
    assert all(i['title'] for i in data['items'])


def test_2_change_place는_장소만_바꾸고_일차_순서는_그대로(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)
    b = put(trip_id, pids[1], 1)
    c = put(trip_id, pids[2], 2)

    result = call(trip_id, change_place, trip_place_id=a, new_contentid=pids[3])
    assert '바꿨습니다' in result and not result.startswith('오류')
    assert items(trip_id) == [(a, 1, pids[3]), (b, 1, pids[1]), (c, 2, pids[2])]


def test_3_change_place_없는_항목_다른_일정의_항목은_오류(made, pids):
    trip_id = make_trip(made)
    other = make_trip(made)
    mine = put(trip_id, pids[0], 1)
    theirs = put(other, pids[1], 1)

    for bad in (0, theirs):
        result = call(trip_id, change_place, trip_place_id=bad, new_contentid=pids[2])
        assert result.startswith('오류') and '담은 장소를 찾을 수 없습니다.' in result
    assert items(trip_id) == [(mine, 1, pids[0])]
    assert items(other) == [(theirs, 1, pids[1])]


def test_4_change_place_없는_새_장소는_오류(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)

    result = call(trip_id, change_place, trip_place_id=a, new_contentid='없는장소')
    assert result.startswith('오류') and '장소를 찾을 수 없습니다.' in result
    assert items(trip_id) == [(a, 1, pids[0])]


def test_5_change_place_같은_날_중복은_오류(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)
    b = put(trip_id, pids[1], 1)

    result = call(trip_id, change_place, trip_place_id=a, new_contentid=pids[1])
    assert result.startswith('오류') and '이미 그 날에 담긴 장소입니다.' in result
    assert items(trip_id) == [(a, 1, pids[0]), (b, 1, pids[1])]


def test_6_change_place_같은_장소로_바꾸면_오류로_알린다(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)

    result = call(trip_id, change_place, trip_place_id=a, new_contentid=pids[0])
    assert result.startswith('오류') and '이미 그 장소입니다.' in result
    assert items(trip_id) == [(a, 1, pids[0])]


def test_7_add_place는_그_일차_맨_끝에_담고_오류는_글로_돌려준다(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)

    result = call(trip_id, add_place, contentid=pids[1], day=1)
    assert '담았습니다' in result and not result.startswith('오류')
    assert [(d, c) for _, d, c in items(trip_id)] == [(1, pids[0]), (1, pids[1])]

    for args, message in (
        ({'contentid': pids[1], 'day': 1}, '이미 그 날에 담긴 장소입니다.'),
        ({'contentid': pids[2], 'day': 4}, '일차는 1부터 3까지입니다.'),
        ({'contentid': '없는장소', 'day': 1}, '장소를 찾을 수 없습니다.'),
    ):
        result = call(trip_id, add_place, **args)
        assert result.startswith('오류') and message in result
    assert len(items(trip_id)) == 2
    assert items(trip_id)[0][0] == a


def test_8_remove_place는_빼고_다른_일정의_항목은_오류(made, pids):
    trip_id = make_trip(made)
    other = make_trip(made)
    a = put(trip_id, pids[0], 1)
    b = put(trip_id, pids[1], 1)
    theirs = put(other, pids[2], 1)

    result = call(trip_id, remove_place, trip_place_id=a)
    assert '뺐습니다' in result and not result.startswith('오류')
    assert items(trip_id) == [(b, 1, pids[1])]

    result = call(trip_id, remove_place, trip_place_id=theirs)
    assert result.startswith('오류') and '담은 장소를 찾을 수 없습니다.' in result
    assert items(other) == [(theirs, 1, pids[2])]


def test_9_모델에게_보이는_인자에_trip_id와_runtime이_없다():
    names = {t.name for t in EDIT_TOOLS}
    assert names == {'get_trip', 'search_places', 'change_place', 'add_place', 'remove_place', 'move_place'}
    for t in EDIT_TOOLS:
        assert 'runtime' not in t.args and 'trip_id' not in t.args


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

    result = call(trip_id, move_place, trip_place_id=c, day=1, before_trip_place_id=a)
    assert '순서를 바꿨습니다' in result
    assert items(trip_id) == [(c, 1, pids[2]), (a, 1, pids[0]), (b, 1, pids[1]), (d, 2, pids[3])]


def test_13_move_place_다른_일차로_옮기면_맨_끝에_놓인다(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)
    b = put(trip_id, pids[1], 1)
    c = put(trip_id, pids[2], 2)

    result = call(trip_id, move_place, trip_place_id=a, day=2)
    assert '1일차에서 2일차로' in result
    assert items(trip_id) == [(b, 1, pids[1]), (c, 2, pids[2]), (a, 2, pids[0])]


def test_14_move_place_오류는_글로_돌려주고_아무것도_바뀌지_않는다(made, pids):
    trip_id = make_trip(made)
    a = put(trip_id, pids[0], 1)
    put(trip_id, pids[1], 2)
    put(trip_id, pids[0], 3)  # 3일차에도 같은 장소
    before = items(trip_id)

    cases = (
        ({'trip_place_id': a, 'day': 3}, '이미 그 날에 담긴 장소입니다.'),
        ({'trip_place_id': 0, 'day': 1}, '담은 장소를 찾을 수 없습니다.'),
        ({'trip_place_id': a, 'day': 4}, '일차는 1부터 3까지입니다.'),
        ({'trip_place_id': a, 'day': 2, 'before_trip_place_id': a}, '놓을 위치가 올바르지 않습니다.'),
    )
    for args, message in cases:
        result = call(trip_id, move_place, **args)
        assert result.startswith('오류') and message in result
    assert items(trip_id) == before


# ---- optimize_day (하루 동선 정렬 도구) — 실제 DB의 경주 장소, LLM을 부르지 않는다 ----

def gyeongju_ids(n):
    with SessionLocal() as db:
        rows = db.scalars(
            select(Place).where(Place.lDongRegnCd == '47', Place.mapx != '', Place.mapy != '').order_by(Place.contentid).limit(n)
        ).all()
    return [p.contentid for p in rows]


def optimize(ids, end=''):
    from ai.tools import optimize_day_tool
    return optimize_day_tool.invoke({'contentids': ids, 'end_contentid': end})


def test_optimize_day는_같은_장소를_돌려주고_합계_거리를_준다():
    ids = gyeongju_ids(5)
    result = optimize(ids)
    assert sorted(i['contentid'] for i in result['order']) == sorted(ids)
    assert all(i['title'] for i in result['order'])
    assert result['exact'] is True and result['distance_km'] >= 0


def test_optimize_day는_끝_장소를_맨_마지막에_둔다():
    ids = gyeongju_ids(5)
    result = optimize(ids, end=ids[0])
    assert result['order'][-1]['contentid'] == ids[0]


def test_optimize_day_오류는_글로_돌려준다():
    ids = gyeongju_ids(3)
    assert optimize(ids[:1]).startswith('오류: 장소가 2개 이상')
    assert optimize(ids + [ids[0]]).startswith('오류: 같은 장소')
    assert optimize(ids, end='없는id').startswith('오류: end_contentid')
    assert optimize(ids + ['없는id']).startswith('오류: 찾을 수 없는')
    assert optimize([f'x{i}' for i in range(13)]).startswith('오류: 하루에 12곳')
