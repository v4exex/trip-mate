# GET /api/directions 테스트 — spec/directions.md "테스트 항목"과 번호가 같다
# 카카오는 실제로 부르지 않는다 (request_kakao를 바꿔 끼운다). 쓰고 지울 데이터는 없다.

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from config import settings
from main import app
from routers import directions

client = TestClient(app)

BULGUKSA = '126166'  # 경주 불국사
CHEOMSEONGDAE = '126207'  # 경주 첨성대
ZERO_COORD = '2804867'  # 해파랑길 — mapx, mapy가 0, 0
SECRET = 'SECRET-KAKAO-KEY-FOR-TEST'


def kakao_ok(vertexes=None):
    """카카오 길찾기 성공 응답 모양 (vertexes는 경도, 위도, 경도, 위도 … 평평한 목록)."""
    return {
        'routes': [{
            'result_code': 0,
            'summary': {'distance': 13463, 'duration': 1197},
            'sections': [{'roads': [
                {'vertexes': vertexes or [129.33, 35.79, 129.30, 35.80]},
                {'vertexes': [129.25, 35.82, 129.2192, 35.8348]},
            ]}],
        }],
    }


@pytest.fixture(autouse=True)
def setup(monkeypatch):
    directions._cache.clear()
    monkeypatch.setattr(settings, 'KAKAO_REST_KEY', SECRET)
    yield
    directions._cache.clear()


def fake_kakao(monkeypatch, response=None, error=None):
    """카카오 호출을 바꿔 끼우고, 받은 (출발, 도착) 목록을 돌려준다."""
    calls = []

    def fake(origin, destination):
        calls.append((origin, destination))
        if error is not None:
            raise error
        return response if response is not None else kakao_ok()

    monkeypatch.setattr(directions, 'request_kakao', fake)
    return calls


def get(origin=BULGUKSA, destination=CHEOMSEONGDAE):
    return client.get('/api/directions', params={'origin': origin, 'destination': destination})


# 1. 성공
def test_성공하면_거리_시간_경로가_온다(monkeypatch):
    fake_kakao(monkeypatch)
    res = get()
    assert res.status_code == 200
    body = res.json()
    assert set(body) == {'distance', 'duration', 'path'}
    assert isinstance(body['distance'], int) and body['distance'] == 13463
    assert isinstance(body['duration'], int) and body['duration'] == 1197
    assert len(body['path']) == 4
    for lat, lng in body['path']:
        assert 33 <= lat <= 39 and 124 <= lng <= 132


# 2. 카카오에는 경도, 위도 순으로 넘기고 경로는 위도, 경도 순으로 돌려준다
def test_좌표_순서를_바꿔_준다(monkeypatch):
    calls = fake_kakao(monkeypatch, kakao_ok([129.33, 35.79, 129.30, 35.80]))
    body = get().json()
    assert body['path'][0] == [35.79, 129.33]  # [위도, 경도]
    assert body['path'][1] == [35.80, 129.30]
    (origin, destination), = calls
    for lng, lat in (origin, destination):  # (경도, 위도)
        assert 124 <= lng <= 132 and 33 <= lat <= 39


# 3. 같은 두 장소는 저장해 두고, 출발 · 도착을 바꾸면 따로 부른다
def test_같은_장소는_한_번만_부르고_방향이_다르면_따로_부른다(monkeypatch):
    calls = fake_kakao(monkeypatch)
    assert get().status_code == 200
    assert get().status_code == 200
    assert len(calls) == 1
    assert get(CHEOMSEONGDAE, BULGUKSA).status_code == 200
    assert len(calls) == 2


# 4. 없는 장소
def test_없는_장소는_404(monkeypatch):
    calls = fake_kakao(monkeypatch)
    for params in (('0', CHEOMSEONGDAE), (BULGUKSA, '0')):
        res = get(*params)
        assert res.status_code == 404
        assert res.json() == {'detail': '장소를 찾을 수 없습니다.'}
    assert calls == []


# 5. 출발지와 도착지가 같음
def test_출발지와_도착지가_같으면_400(monkeypatch):
    calls = fake_kakao(monkeypatch)
    res = get(BULGUKSA, BULGUKSA)
    assert res.status_code == 400
    assert res.json() == {'detail': '출발지와 도착지가 같습니다.'}
    assert calls == []


# 6. 좌표가 0, 0인 장소
def test_좌표가_없는_장소는_400(monkeypatch):
    calls = fake_kakao(monkeypatch)
    for params in ((ZERO_COORD, BULGUKSA), (BULGUKSA, ZERO_COORD)):
        res = get(*params)
        assert res.status_code == 400
        assert res.json() == {'detail': '좌표가 없는 장소입니다.'}
    assert calls == []


# 7. 서버에 키가 없음
def test_키가_없으면_503이고_카카오를_부르지_않는다(monkeypatch):
    calls = fake_kakao(monkeypatch)
    monkeypatch.setattr(settings, 'KAKAO_REST_KEY', '')
    res = get()
    assert res.status_code == 503
    assert res.json() == {'detail': '길찾기 키가 설정되어 있지 않습니다.'}
    assert calls == []


# 8. 카카오가 경로 없음으로 답함
def test_경로가_없으면_404(monkeypatch):
    no_route = {'routes': [{'result_code': 104, 'result_msg': '출발지와 도착지가 너무 가깝습니다'}]}
    fake_kakao(monkeypatch, no_route)
    res = get()
    assert res.status_code == 404
    assert res.json() == {'detail': '경로를 찾을 수 없습니다.'}


# 9. 카카오 호출 실패 — 저장하지 않는다
def test_카카오가_실패하면_502이고_저장하지_않는다(monkeypatch):
    error = HTTPException(status_code=502, detail='길찾기 서비스에 연결하지 못했습니다.')
    calls = fake_kakao(monkeypatch, error=error)
    res = get()
    assert res.status_code == 502
    assert res.json() == {'detail': '길찾기 서비스에 연결하지 못했습니다.'}
    assert get().status_code == 502
    assert len(calls) == 2  # 실패는 저장되지 않아 다시 부른다


# 10. 필수 파라미터가 없음
def test_파라미터가_없으면_422():
    assert client.get('/api/directions').status_code == 422
    assert client.get('/api/directions', params={'origin': BULGUKSA}).status_code == 422
    assert client.get('/api/directions', params={'destination': BULGUKSA}).status_code == 422


# 11. 다른 메서드
def test_POST는_405():
    assert client.post('/api/directions').status_code == 405


# 12. 키 값은 응답에 없다
def test_응답에_키가_없다(monkeypatch):
    fake_kakao(monkeypatch)
    assert SECRET not in get().text
    monkeypatch.setattr(settings, 'KAKAO_REST_KEY', '')
    assert SECRET not in get().text


HOME = '129.2247,35.8562'  # 장소가 아닌 점 (경도,위도)


# 13. 좌표로 주면 그대로 카카오에 넘긴다. 장소 id와 섞어도 된다
def test_좌표를_주면_그_좌표로_부른다(monkeypatch):
    calls = fake_kakao(monkeypatch)
    res = get(BULGUKSA, HOME)
    assert res.status_code == 200
    assert calls[0][1] == (129.2247, 35.8562)
    assert get(HOME, '129.3,35.8').status_code == 200
    assert calls[1] == ((129.2247, 35.8562), (129.3, 35.8))


# 14. 좌표 모양이 틀리거나 한국 밖
def test_잘못된_좌표는_400(monkeypatch):
    calls = fake_kakao(monkeypatch)
    for bad in ('abc,def', '1,2,3', '0,0', 'nan,nan', '35.8562,129.2247'):
        res = get(BULGUKSA, bad)
        assert res.status_code == 400, bad
        assert res.json() == {'detail': '좌표가 올바르지 않습니다.'}
    assert calls == []


# 15. 같은 좌표 구간은 저장해 둔다
def test_같은_좌표_구간은_한_번만_부른다(monkeypatch):
    calls = fake_kakao(monkeypatch)
    assert get(BULGUKSA, HOME).status_code == 200
    assert get(BULGUKSA, HOME).status_code == 200
    assert len(calls) == 1
