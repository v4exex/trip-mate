# 일정이 없는 상단 AI(POST /api/plan, trip_id 없음) — 일정 요청이면 플랜 노드, 질문이면 답 노드.
# LLM을 부르지 않는다 (분류기 · 두 노드의 이벤트를 가짜로 바꿔 끼운다).

from types import SimpleNamespace

from fastapi.testclient import TestClient

from main import app
from routers import plan as plan_router

client = TestClient(app)


def user(text):
    return {'role': 'user', 'content': text}


def events(text):
    return [line for line in text.split('\n\n') if line]


def fake(monkeypatch, kind):
    seen = {}

    def classifier_invoke(prompt):
        seen['prompt'] = prompt
        return SimpleNamespace(kind=kind) if kind else None

    def fake_plan(messages):
        seen['plan'] = messages
        yield 'data: {"plan": "카드"}\n\n'

    def fake_answer(messages):
        seen['answer'] = messages
        yield 'data: {"reply": "글 답"}\n\n'

    monkeypatch.setattr(plan_router, 'classifier', SimpleNamespace(invoke=classifier_invoke))
    monkeypatch.setattr(plan_router, 'new_plan_events', fake_plan)
    monkeypatch.setattr(plan_router, 'answer_events', fake_answer)
    return seen


def test_일정_요청이면_플랜_노드로_간다(monkeypatch):
    seen = fake(monkeypatch, '일정')
    res = client.post('/api/plan', json={'messages': [user('1박 2일 일정 짜 줘')]})
    assert res.status_code == 200
    assert events(res.text) == ['data: {"plan": "카드"}']
    assert seen['plan'] == [user('1박 2일 일정 짜 줘')]
    assert 'answer' not in seen


def test_질문이면_답_노드로_간다(monkeypatch):
    seen = fake(monkeypatch, '질문')
    res = client.post('/api/plan', json={'messages': [user('불국사 어때?')]})
    assert events(res.text) == ['data: {"reply": "글 답"}']
    assert 'answer' in seen and 'plan' not in seen


def test_분류를_못_받으면_질문으로_간다(monkeypatch):
    seen = fake(monkeypatch, None)
    res = client.post('/api/plan', json={'messages': [user('음…')]})
    assert events(res.text) == ['data: {"reply": "글 답"}']
    assert 'plan' not in seen


def test_분류_API가_실패하면_error_이벤트(monkeypatch):
    import anthropic
    fake(monkeypatch, '질문')

    def boom(prompt):
        raise anthropic.APIConnectionError(request=None)

    monkeypatch.setattr(plan_router, 'classifier', SimpleNamespace(invoke=boom))
    res = client.post('/api/plan', json={'messages': [user('안녕')]})
    lines = events(res.text)
    assert len(lines) == 1 and '"error"' in lines[0]


def test_분류에는_최근_대화가_가고_만든_일정_JSON은_줄인다(monkeypatch):
    seen = fake(monkeypatch, '일정')
    messages = [
        user('1박 2일 짜 줘'),
        {'role': 'assistant', 'content': '{"title": "t", "days": []}'},
        user('둘째 날만 바꿔 줘'),
    ]
    client.post('/api/plan', json={'messages': messages})
    assert '(일정을 만들어 줌)' in seen['prompt']
    assert '"days"' not in seen['prompt']
    assert '사용자: 둘째 날만 바꿔 줘' in seen['prompt']
