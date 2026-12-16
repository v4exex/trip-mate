# 일정 안 채팅 — spec/trip-chat.md. LLM을 부르지 않는다.

from types import SimpleNamespace

from fastapi.testclient import TestClient

from main import app
from routers import trip_chat

client = TestClient(app)


def make_trip():
    res = client.post('/api/trips', json={'title': '채팅 테스트', 'start_date': '2026-05-01', 'end_date': '2026-05-02'})
    assert res.status_code == 201
    return res.json()['id']


def drop_trip(trip_id):
    client.delete(f'/api/trips/{trip_id}')


def test_없는_일정의_기록은_404():
    res = client.get('/api/trips/999999/chat')
    assert res.status_code == 404


def test_없는_일정에_말하면_404():
    res = client.post('/api/trips/999999/chat', json={'message': '안녕'})
    assert res.status_code == 404


def test_빈_말은_422():
    trip_id = make_trip()
    try:
        for message in ('', '   '):
            assert client.post(f'/api/trips/{trip_id}/chat', json={'message': message}).status_code == 422
        assert client.post(f'/api/trips/{trip_id}/chat', json={}).status_code == 422
        assert client.post(f'/api/trips/{trip_id}/chat', json={'message': 'a' * 1001}).status_code == 422
    finally:
        drop_trip(trip_id)


def test_새_일정의_기록은_빈_목록():
    trip_id = make_trip()
    try:
        res = client.get(f'/api/trips/{trip_id}/chat')
        assert res.status_code == 200
        assert res.json() == []
    finally:
        drop_trip(trip_id)


def test_말하면_새_말_하나와_일정_번호로_에이전트를_부른다(monkeypatch):
    seen = {}

    def fake_events(trip_id, messages, checkpointer=None):
        seen.update(trip_id=trip_id, messages=messages, has_memory=checkpointer is not None)
        yield 'data: {"reply": "답"}\n\n'

    monkeypatch.setattr(trip_chat, 'edit_events', fake_events)
    trip_id = make_trip()
    try:
        res = client.post(f'/api/trips/{trip_id}/chat', json={'message': '  둘째 날 점심 바꿔 줘  '})
        assert res.status_code == 200
        assert res.headers['content-type'].startswith('text/event-stream')
        assert 'data: {"reply": "답"}' in res.text
        assert seen == {
            'trip_id': trip_id,
            'messages': [{'role': 'user', 'content': '둘째 날 점심 바꿔 줘'}],  # 앞뒤 공백은 뗀다
            'has_memory': True,
        }
    finally:
        drop_trip(trip_id)


def test_기록에는_사람_말과_AI_글_답만_남긴다():
    def msg(type, text):
        return SimpleNamespace(type=type, text=text)

    messages = [
        msg('human', '일정 보여 줘'),
        msg('ai', ''),  # 도구만 부른 차례는 글이 없다
        msg('tool', '{"days": []}'),
        msg('ai', '둘째 날 점심을 바꿨습니다.'),
    ]
    assert trip_chat.to_history(messages) == [
        {'role': 'user', 'content': '일정 보여 줘'},
        {'role': 'assistant', 'content': '둘째 날 점심을 바꿨습니다.'},
    ]
