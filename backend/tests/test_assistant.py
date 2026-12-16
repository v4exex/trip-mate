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


# ---- 질문 답을 글자 단위로 보낸다 (stream_text) ----

def token(text='', tool_call_chunks=()):
    return SimpleNamespace(text=text, tool_call_chunks=list(tool_call_chunks))


def ai(text='', tool_calls=()):
    return SimpleNamespace(
        type='ai', text=text, tool_calls=list(tool_calls),
        usage_metadata={'input_tokens': 10, 'output_tokens': 5},
    )


class FakeAgent:
    """찾아보겠다는 군말 → 도구 호출 → 최종 답 순서로 조각을 흘린다."""

    def __init__(self):
        self.modes = None

    def stream(self, inputs, context=None, config=None, stream_mode=None):
        self.modes = stream_mode
        model = {'langgraph_node': 'model'}
        yield 'messages', (token('찾아볼게요'), model)
        yield 'messages', (token('', [{'name': 'search_places'}]), model)  # 도구를 부르려는 차례
        yield 'updates', {'model': {'messages': [ai('', [{'name': 'search_places', 'args': {'keyword': '불국사'}}])]}}
        yield 'messages', (token('쓸모없는 글'), {'langgraph_node': 'tools'})  # 모델이 아닌 노드의 글은 무시
        yield 'messages', (token('불국사는 '), model)
        yield 'messages', (token('9시에 엽니다.'), model)
        yield 'updates', {'model': {'messages': [ai('불국사는 9시에 엽니다.')]}}


def test_글_조각과_reset과_최종_답을_차례로_보낸다():
    agent = FakeAgent()
    got = [(k, v) for k, v in plan_router.run_agent(agent, [user('불국사 몇 시?')], stream_text=True) if k != 'won']
    assert agent.modes == ['updates', 'messages']
    assert got == [
        ('text', '찾아볼게요'),
        ('reset', True),   # 군말은 최종 답이 아니라 지운다
        ('keyword', '불국사'),
        ('text', '불국사는 '),
        ('text', '9시에 엽니다.'),
        ('reply', '불국사는 9시에 엽니다.'),
    ]


def test_stream_text가_아니면_글_조각을_보내지_않는다():
    class UpdatesOnly:
        def stream(self, inputs, context=None, config=None, stream_mode=None):
            assert stream_mode == 'updates'
            yield {'model': {'messages': [ai('답')]}}

    got = [(k, v) for k, v in plan_router.run_agent(UpdatesOnly(), [user('안녕')]) if k != 'won']
    assert got == [('reply', '답')]


def test_질문_답은_text_이벤트로_흘러나온다(monkeypatch):
    monkeypatch.setattr(plan_router, 'create_agent', lambda **kwargs: FakeAgent())
    lines = events(''.join(plan_router.answer_events([user('불국사 몇 시?')])))
    assert lines == [
        'data: {"text": "찾아볼게요"}',
        'data: {"reset": true}',
        'data: {"keyword": "불국사"}',
        'data: {"text": "불국사는 "}',
        'data: {"text": "9시에 엽니다."}',
        'data: {"reply": "불국사는 9시에 엽니다."}',
    ]


# ---- 답에 나온 우리 데이터 장소 (places 이벤트) ----

def found_json(*titles):
    import json
    return json.dumps([{'contentid': str(100 + i), 'title': t} for i, t in enumerate(titles)], ensure_ascii=False)


def test_답에_이름이_나온_장소만_골라_글에_나온_순서로_준다():
    found = [found_json('강계봉진막국수', '금계닭갈비', '안 나온 집')]
    reply = '금계닭갈비가 좋고, 강계봉진막국수도 인기입니다.'
    assert plan_router.mentioned_places(found, reply) == [
        {'contentid': '101', 'title': '금계닭갈비', 'match': '금계닭갈비'},
        {'contentid': '100', 'title': '강계봉진막국수', 'match': '강계봉진막국수'},
    ]


def test_괄호를_뗀_이름으로도_찾고_같은_장소는_한_번만():
    found = [found_json('경주 불국사 [유네스코 세계유산]'), found_json('경주 불국사 [유네스코 세계유산]')]
    got = plan_router.mentioned_places(found, '경주 불국사는 9시에 엽니다. 경주 불국사 추천!')
    assert got == [{'contentid': '100', 'title': '경주 불국사 [유네스코 세계유산]', 'match': '경주 불국사'}]


def test_깨진_결과나_빈_이름은_건너뛴다():
    found = ['오류: 검색 실패', '{"a": 1}', found_json('')]
    assert plan_router.mentioned_places(found, '아무 말') == []


def test_질문_답에_places_이벤트가_reply_앞에_온다(monkeypatch):
    class Agent(FakeAgent):
        def stream(self, inputs, context=None, config=None, stream_mode=None):
            yield from super().stream(inputs, context, config, stream_mode)

    # 도구 결과(tool 메시지)를 끼워 넣은 가짜 흐름: 찾은 장소의 이름이 최종 답에 나온다
    def stream(self, inputs, context=None, config=None, stream_mode=None):
        yield 'updates', {'tools': {'messages': [SimpleNamespace(type='tool', name='search_places', content=found_json('불국사'))]}}
        yield 'messages', (token('불국사는 '), {'langgraph_node': 'model'})
        yield 'updates', {'model': {'messages': [ai('불국사는 9시에 엽니다.')]}}

    monkeypatch.setattr(FakeAgent, 'stream', stream)
    monkeypatch.setattr(plan_router, 'create_agent', lambda **kwargs: FakeAgent())
    lines = events(''.join(plan_router.answer_events([user('불국사 몇 시?')])))
    assert lines[-2] == 'data: {"places": [{"contentid": "100", "title": "불국사", "match": "불국사"}]}'
    assert lines[-1] == 'data: {"reply": "불국사는 9시에 엽니다."}'
