# 장소 상세와 찜 테스트 — spec/favorites.md "테스트 항목"과 번호가 같다
# 테스트가 만든 찜은 끝날 때 지운다. 이미 찜해 둔 장소는 건드리지 않도록
# 찜이 없는 장소를 골라 쓴다.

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
def ids():
    """찜하지 않은 장소 두 곳의 contentid. 끝나면 그 장소의 찜을 지운다."""
    with SessionLocal() as db:
        rows = db.execute(text(
            'SELECT contentid FROM places '
            'WHERE contentid NOT IN (SELECT contentid FROM favorites) '
            'ORDER BY contentid DESC LIMIT 2'
        )).all()
    a, b = rows[0][0], rows[1][0]
    yield a, b
    with SessionLocal() as db:
        db.execute(
            text('DELETE FROM favorites WHERE contentid IN (:a, :b)'),
            {'a': a, 'b': b},
        )
        db.commit()


def detail(contentid):
    res = client.get(f'/api/places/{contentid}')
    assert res.status_code == 200
    return res.json()


def favorites():
    res = client.get('/api/favorites')
    assert res.status_code == 200
    return res.json()


# 1. 장소 상세 200: 10개 필드 + favorited, 값은 places와 같다
def test_장소_상세는_필드와_favorited(ids):
    a, _ = ids
    data = detail(a)
    assert set(data) == KEYS | {'favorited'}
    assert isinstance(data['favorited'], bool)
    with SessionLocal() as db:
        row = db.execute(
            text('SELECT * FROM places WHERE contentid = :c'), {'c': a}
        ).mappings().one()
    assert {k: data[k] for k in KEYS} == {k: row[k] for k in KEYS}


# 2. 없는 장소 상세는 404와 한국어 detail
def test_없는_장소_상세는_404():
    res = client.get('/api/places/0')
    assert res.status_code == 404
    assert res.json()['detail'] == '장소를 찾을 수 없습니다.'


# 3. 찜하면 201, 상세의 favorited가 참
def test_찜하면_201이고_favorited_참(ids):
    a, _ = ids
    res = client.post(f'/api/favorites/{a}')
    assert res.status_code == 201
    assert res.json() == {'contentid': a}
    assert detail(a)['favorited'] is True


# 4. 또 찜하면 409, 목록에는 한 번만
def test_또_찜하면_409(ids):
    a, _ = ids
    assert client.post(f'/api/favorites/{a}').status_code == 201
    res = client.post(f'/api/favorites/{a}')
    assert res.status_code == 409
    assert res.json()['detail'] == '이미 찜한 장소입니다.'
    assert [p['contentid'] for p in favorites()].count(a) == 1


# 5. 없는 장소를 찜하면 404
def test_없는_장소를_찜하면_404():
    res = client.post('/api/favorites/0')
    assert res.status_code == 404
    assert res.json()['detail'] == '장소를 찾을 수 없습니다.'


# 6. 취소하면 204, favorited 거짓
def test_취소하면_204이고_favorited_거짓(ids):
    a, _ = ids
    client.post(f'/api/favorites/{a}')
    res = client.delete(f'/api/favorites/{a}')
    assert res.status_code == 204
    assert res.content == b''
    assert detail(a)['favorited'] is False


# 7. 찜하지 않은 장소를 취소하면 404
def test_찜하지_않은_장소_취소는_404(ids):
    a, _ = ids
    res = client.delete(f'/api/favorites/{a}')
    assert res.status_code == 404
    assert res.json()['detail'] == '찜한 장소가 아닙니다.'


# 8. 목록: 찜한 장소가 있고, 나중에 찜한 것이 앞, 취소하면 빠진다
def test_찜_목록은_최근순이고_취소하면_빠진다(ids):
    a, b = ids
    client.post(f'/api/favorites/{a}')
    client.post(f'/api/favorites/{b}')
    listed = [p['contentid'] for p in favorites()]
    assert a in listed and b in listed
    assert listed.index(b) < listed.index(a)
    assert all(set(p) == KEYS for p in favorites())
    client.delete(f'/api/favorites/{b}')
    assert b not in [p['contentid'] for p in favorites()]


# 9. 찜한 적 없는 장소의 favorited는 거짓
def test_찜한_적_없으면_favorited_거짓(ids):
    a, b = ids
    assert detail(a)['favorited'] is False
    assert detail(b)['favorited'] is False


# 10. /api/favorites/{contentid}에 GET은 405
def test_찜_주소에_GET은_405(ids):
    a, _ = ids
    assert client.get(f'/api/favorites/{a}').status_code == 405
