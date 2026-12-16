# POST /api/ask — Claude를 부르지 않는다 (가짜 client로 바꿔 끼운다)

from types import SimpleNamespace

from fastapi.testclient import TestClient
from sqlalchemy import delete, select

from database import SessionLocal
from deps import get_client
from main import app
from models import Document, Place

client = TestClient(app)


class FakeClient:
    """messages.create가 받은 system 글을 적어 두고 정해진 답을 돌려준다."""

    def __init__(self):
        self.system = None
        self.messages = SimpleNamespace(create=self.create)

    def create(self, **kwargs):
        self.system = kwargs['system']
        return SimpleNamespace(content=[SimpleNamespace(type='text', text='답')])


def ask(contentid):
    fake = FakeClient()
    app.dependency_overrides[get_client] = lambda: fake
    try:
        res = client.post('/api/ask', json={'contentid': contentid, 'question': '쉬는 날이 언제예요?'})
    finally:
        app.dependency_overrides.pop(get_client, None)
    return res, fake


def place_without_document():
    with SessionLocal() as db:
        ids = set(db.scalars(select(Document.id)))
        for p in db.scalars(select(Place).where(Place.lDongRegnCd == '47')):
            if 'place-' + p.contentid not in ids:
                return p.contentid, p.overview
    raise AssertionError('문서가 없는 경주 장소가 없다')


def test_문서가_없는_장소는_소개글로_답한다():
    contentid, overview = place_without_document()
    res, fake = ask(contentid)
    assert res.status_code == 200
    assert res.json() == {'answer': '답'}
    assert overview in fake.system


def test_문서가_있으면_문서_글을_쓴다():
    with SessionLocal() as db:
        document = db.scalars(select(Document).where(Document.id.like('place-%'))).first()
        text, contentid = document.text, document.id.removeprefix('place-')
    res, fake = ask(contentid)
    assert res.status_code == 200
    assert text in fake.system


def test_없는_장소는_404():
    res, _ = ask('0000000')
    assert res.status_code == 404
    assert res.json()['detail'] == '장소가 없습니다.'
