# AI 플랜 대화 기억 테스트 — spec/plan-memory.md "테스트 항목"과 번호가 같다
# LLM을 부르기 전에 막히는 422만 확인한다 (만드는 데이터 없음).

from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def user(text='1박 2일 역사 여행'):
    return {'role': 'user', 'content': text}


def assistant(text='{"title": "t", "days": []}'):
    return {'role': 'assistant', 'content': text}


def post(body):
    return client.post('/api/plan', json=body)


def test_1_messages가_비면_422():
    assert post({'messages': []}).status_code == 422


def test_2_마지막이_assistant이면_422():
    assert post({'messages': [user(), assistant()]}).status_code == 422


def test_3_처음이_assistant이면_422():
    assert post({'messages': [assistant(), user()]}).status_code == 422


def test_4_content가_비거나_공백이면_422():
    assert post({'messages': [user('')]}).status_code == 422
    assert post({'messages': [user('   ')]}).status_code == 422


def test_5_메시지가_21개이면_422():
    messages = [user() if i % 2 == 0 else assistant() for i in range(21)]
    assert messages[0]['role'] == 'user' and messages[-1]['role'] == 'user'
    assert post({'messages': messages}).status_code == 422


def test_6_기존_request_모양은_422():
    assert post({'request': '1박 2일 역사 여행'}).status_code == 422
