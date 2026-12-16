from datetime import date, timedelta
import json
import re
from typing import Literal, TypedDict
import anthropic
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from schemas import PlanIn, PlanOut, PlanSaveIn, TripOut
from deps import SessionDep
from sqlalchemy import select
from models import Place, Trip, TripPlace
from routers.chat import sse
from routers import trips
from ai.tools import CHANGING_TOOLS, EDIT_TOOLS, TripContext, optimize_day_tool, search_places_tool
from config import settings
from langchain.agents import create_agent
from langchain.agents.structured_output import ProviderStrategy, StructuredOutputValidationError
from langchain_anthropic import ChatAnthropic
from langgraph.config import get_stream_writer
from langgraph.errors import GraphRecursionError
from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel, Field

router = APIRouter(prefix='/api/plan')

SYSTEM = '''
여행일정을 짠다. 장소는 search_places로 찾은곳만 쓰고, 찾은 contentid는 그대로 사용한다.
N박N+1일인 경우 마지막날을 제외하고 마지막 일정에 숙소까지 일정에 넣어준다.
장소마다 받은 좌표(mapx 경도, mapy 위도)를 보고 가까운 장소끼리 같은 날에 묶는다.
하루에 갈 장소를 정하면 일차마다 optimize_day로 가까운 순서를 받고, 그 순서대로 시간을 정한다(여러 일차는 한 번에 같이 부른다).
숙소로 끝나는 날은 end_contentid에 그 숙소를 준다. distance_km가 하루 수십 km로 크면 가까운 장소끼리 다시 묶은 뒤 다시 정렬한다.
식사는 시간대에 맞게 식당만 앞뒤로 옮겨도 된다. optimize_day가 오류를 돌려주면 이유를 보고 고쳐 다시 부른다.
앞서 만든 플랜이 대화에 있으면 사용자가 고쳐 달라고 한 부분만 바꾸고 나머지 일차와 장소는 그대로 둔다. 결과는 항상 전체 일정으로 준다.
'''

# 저장된 일정을 도구로 고칠 때 (spec/plan-edit.md)
EDIT_SYSTEM = '''
오늘은 {today}이다. 여행 일정(번호 {trip_id}) 하나를 사용자가 말한 대로 고친다.
먼저 get_trip으로 지금 일정을 본다. 사용자가 말한 부분만 도구로 바꾸고, 말하지 않은 일차와 장소는 건드리지 않는다.
바꿀 칸은 get_trip이 준 trip_place_id로 지목한다. 새 장소는 search_places로 찾은 contentid만 쓴다.
도구가 오류를 돌려주면 이유를 보고 다시 시도하거나, 안 되면 사용자에게 안 된다고 알린다.
끝나면 무엇을 바꿨는지 한국어로 짧게 알려 준다. 바꾸지 않았으면 바꾸지 않았다고 말한다.
'''

STEP_LIMIT = 25  # 모델 호출 + 도구 실행을 합친 단계 수. 이전 10번 반복과 비슷하다
model = ChatAnthropic(model='claude-haiku-5-5', api_key=settings.ANTHROPIC_API_KEY)
# 한국어 일정 JSON은 길다. 4000에서 2박 3일이 중간에 잘렸다
plan_model = ChatAnthropic(model='claude-haiku-5-5', max_tokens=8000, api_key=settings.ANTHROPIC_API_KEY)

# haiku 5.5 단가(입력: 0.10, 출력 0.50 / 100만토큰)
def won(input_tokens, output_tokens):
    dollars = input_tokens * 0.10 + output_tokens * 0.50
    return dollars / 1_000_000 * 1400


def to_messages(body):
    return [{ 'role': m.role, 'content': m.content } for m in body.messages]


def run_agent(agent, messages, context=None, thread_id=None, stream_text=False):
    """에이전트를 돌리며 (종류, 값)을 내보낸다. 종류: keyword · changed · reply · plan · won
    thread_id를 주면 에이전트의 checkpointer가 그 대화를 기억한다 (그때 messages는 새 말만 보낸다)
    stream_text면 모델이 쓰는 글을 조각(text)으로도 내보낸다. 도구를 부르려는 차례에 이미 보낸 글이 있으면
    reset을 내보낸다 (그 글은 최종 답이 아니라 도구 부르기 전 군말이라 화면에서 지운다)"""
    config = { 'recursion_limit': STEP_LIMIT }
    if thread_id is not None:
        config['configurable'] = { 'thread_id': thread_id }
    # updates: 모델 호출 · 도구 실행이 끝날 때마다 새 메시지를 준다. messages: 모델이 쓰는 글 조각
    modes = ['updates', 'messages'] if stream_text else 'updates'
    sent_text = False  # 마지막 reset 뒤에 글 조각을 보냈는지
    for item in agent.stream(
        { 'messages': messages },
        context=context,
        config=config,
        stream_mode=modes,
    ):
        if stream_text:
            mode, chunk = item
            if mode == 'messages':
                token, meta = chunk
                if meta.get('langgraph_node') == 'model':
                    if token.text:
                        sent_text = True
                        yield 'text', token.text
                    if token.tool_call_chunks and sent_text:
                        sent_text = False
                        yield 'reset', True
                continue
        else:
            chunk = item
        for update in chunk.values():
            update = update or {}
            for message in update.get('messages', []):
                if message.type == 'ai':
                    usage = message.usage_metadata or {}
                    yield 'won', won(usage.get('input_tokens', 0), usage.get('output_tokens', 0))
                    for call in message.tool_calls:
                        if call['name'] == 'search_places':
                            yield 'keyword', call['args'].get('keyword', '')
                    if not message.tool_calls:
                        yield 'reply', message.text
                elif message.type == 'tool':
                    if stream_text and message.name == 'search_places':  # 답에 우리 데이터 장소 링크를 붙이려고 찾은 결과를 넘긴다
                        yield 'found', message.content
                    if message.name in CHANGING_TOOLS and not message.content.startswith('오류'):
                        yield 'changed', message.content
            if update.get('structured_response') is not None:  # response_format을 준 에이전트의 최종 결과
                yield 'plan', update['structured_response'].model_dump()


def build_edit_agent(trip_id, checkpointer=None):
    """일정 하나를 도구로 고치는 에이전트. 오늘 날짜가 매 요청 새로 들어가게 요청마다 만든다"""
    return create_agent(
        model=model,
        tools=EDIT_TOOLS,
        system_prompt=EDIT_SYSTEM.format(today=date.today(), trip_id=trip_id),
        context_schema=TripContext,
        checkpointer=checkpointer,
    )


def edit_events(trip_id, messages, checkpointer=None):
    """저장된 일정을 도구로 고친다. 이벤트: keyword · changed · reply · error
    checkpointer가 있으면 일정 번호를 thread_id로 대화를 기억한다 (messages는 새 말 하나)"""
    agent = build_edit_agent(trip_id, checkpointer)
    thread_id = str(trip_id) if checkpointer is not None else None
    total_won = 0
    reply = ''

    try:
        for kind, value in run_agent(agent, messages, TripContext(trip_id=trip_id), thread_id):
            if kind == 'won':
                total_won += value
            elif kind == 'reply':
                reply = value
            else:
                yield sse({ kind: value })
    except GraphRecursionError:
        reply = '도구를 너무 많이 불러서 여기서 멈췄습니다. 바뀐 내용은 위 목록을 확인해 주세요.'
    except anthropic.APIError as e:
        print('plan edit API 오류', e)
        yield sse({ 'error': 'AI 요청에 실패했습니다. 잠시 뒤 다시 시도해 주세요.' })
        return

    print('plan edit', round(total_won, 2), '원')
    yield sse({ 'reply': reply or '처리했습니다.' })


def new_plan_events(messages):
    """새 플랜(PlanOut)을 만든다. 이벤트: keyword · plan · error"""
    agent = create_agent(
        model=plan_model,
        tools=[search_places_tool, optimize_day_tool],
        system_prompt=SYSTEM,
        # 모델이 PlanOut 모양으로 답하게 한다. 잘린 응답은 다시 시키지 않고(또 잘려 비용만 든다) 오류로 알린다
        response_format=ProviderStrategy(PlanOut),
    )
    total_won = 0
    plan_out = None

    try:
        for kind, value in run_agent(agent, messages):
            if kind == 'won':
                total_won += value
            elif kind == 'plan':
                plan_out = value
            elif kind == 'keyword':
                yield sse({ 'keyword': value })
    except StructuredOutputValidationError:  # 응답 JSON이 잘렸거나 PlanOut 모양이 아님
        print('plan 응답을 PlanOut으로 읽지 못함')
        yield sse({ 'error': 'AI 응답을 끝까지 받지 못했습니다. 일수나 장소를 줄여 다시 요청해 주세요.' })
        return
    except GraphRecursionError:
        yield sse({ 'error': '장소를 너무 많이 찾다가 멈췄습니다. 요청을 줄여 다시 시도해 주세요.' })
        return
    except anthropic.APIError as e:
        print('plan API 오류', e)
        yield sse({ 'error': 'AI 요청에 실패했습니다. 잠시 뒤 다시 시도해 주세요.' })
        return

    print('plan', round(total_won, 2), '원')
    if plan_out is None:
        yield sse({ 'error': 'AI 응답을 끝까지 받지 못했습니다. 일수나 장소를 줄여 다시 요청해 주세요.' })
        return
    yield sse({ 'plan': plan_out })


# ---- 일정이 없는 상단 AI: 일정 요청인지 질문인지 가르는 그래프 ----

ANSWER_SYSTEM = '''
오늘은 {today}이다. 너는 여행 도우미야. 장소는 search_places로 찾은 곳만 말하고, 찾은 곳의 정보로만 답해.
다섯 문장 이내로 답하고, 모르는 건 모른다고 말해. 일정을 짜 달라는 말이 아니면 일정을 만들지 않는다.
'''

INTENT_PROMPT = '''다음 대화에서 사용자의 마지막 요청을 둘 중 하나로 가른다.
- 일정: 날짜별 여행 일정(코스)을 새로 만들어 달라거나, 앞서 만든 일정을 고쳐 달라는 요청
- 질문: 장소 추천 · 정보 · 이용 질문 · 인사 같은 그 밖의 모든 말
애매하면 질문으로 가른다.

대화:
'''


class Intent(BaseModel):
    kind: Literal['일정', '질문'] = Field(description='마지막 요청의 종류')


classifier = model.with_structured_output(Intent)


def transcript(messages, limit=6):
    """분류에 줄 최근 대화. 앞서 만든 일정(JSON)은 길어서 한 줄로 줄인다."""
    lines = []
    for m in messages[-limit:]:
        who = '사용자' if m['role'] == 'user' else 'AI'
        text = '(일정을 만들어 줌)' if m['content'].lstrip().startswith('{') else m['content'][:300]
        lines.append(f'{who}: {text}')
    return '\n'.join(lines)


class AssistantState(TypedDict):
    messages: list
    kind: str


def classify(state: AssistantState):
    try:
        result = classifier.invoke(INTENT_PROMPT + transcript(state['messages']))
    except anthropic.APIError as e:
        print('분류 API 오류', e)
        get_stream_writer()(sse({ 'error': 'AI 요청에 실패했습니다. 잠시 뒤 다시 시도해 주세요.' }))
        return { 'kind': '오류' }
    kind = result.kind if result else '질문'  # 분류를 못 받으면 질문으로 (일정을 괜히 만들지 않는다)
    print('분류:', kind)
    return { 'kind': kind }


def base_title(title):
    """'경주 불국사 [유네스코 세계유산]' → '경주 불국사', '나주집 (본점)' → '나주집' (답에 괄호 없이 쓰는 이름과 맞추려고)"""
    return re.sub(r'\s*[\[(][^\])]*[\])]', '', title).strip()


def mentioned_places(found, reply):
    """search_places로 찾은 장소 중 이름이 답 글에 나온 것만 → [{contentid, title, match}]
    match는 글에 실제로 나온 이름(괄호를 뗀 이름일 수 있다). 글에 나온 순서대로, 같은 장소는 한 번만"""
    seen = {}
    for content in found:
        try:
            places = json.loads(content)
        except (TypeError, ValueError):
            continue
        for place in places if isinstance(places, list) else []:
            if not isinstance(place, dict) or 'contentid' not in place or 'title' not in place:
                continue
            for name in (place['title'], base_title(place['title'])):
                at = reply.find(name) if name else -1
                if at >= 0:
                    if place['contentid'] not in seen or at < seen[place['contentid']][0]:
                        seen[place['contentid']] = (at, {'contentid': place['contentid'], 'title': place['title'], 'match': name})
                    break
    return [item for _, item in sorted(seen.values(), key=lambda v: v[0])]


def answer_events(messages):
    """질문에 글로 답한다. 이벤트: keyword · reply · error"""
    agent = create_agent(
        model=model,
        tools=[search_places_tool],
        system_prompt=ANSWER_SYSTEM.format(today=date.today()),
    )
    total_won = 0
    reply = ''
    found = []  # search_places가 돌려준 결과 (JSON 글)

    try:
        for kind, value in run_agent(agent, messages, stream_text=True):
            if kind == 'won':
                total_won += value
            elif kind == 'found':
                found.append(value)
            elif kind == 'reply':
                reply = value
            elif kind == 'keyword':
                yield sse({ 'keyword': value })
            elif kind == 'text':
                yield sse({ 'text': value })
            elif kind == 'reset':
                yield sse({ 'reset': True })
    except GraphRecursionError:
        reply = '장소를 너무 많이 찾다가 멈췄습니다. 질문을 줄여 다시 해 주세요.'
    except anthropic.APIError as e:
        print('answer API 오류', e)
        yield sse({ 'error': 'AI 요청에 실패했습니다. 잠시 뒤 다시 시도해 주세요.' })
        return

    print('answer', round(total_won, 2), '원')
    places = mentioned_places(found, reply)
    if places:  # 답에 나온 장소 중 우리 데이터에 있는 것 (화면이 링크로 바꾼다)
        yield sse({ 'places': places })
    yield sse({ 'reply': reply or '답을 받지 못했습니다. 다시 물어봐 주세요.' })


def forward(events):
    """노드 안에서 만든 SSE 글을 그래프 스트림(custom)으로 내보낸다."""
    writer = get_stream_writer()
    for line in events:
        writer(line)


def plan_node(state: AssistantState):
    forward(new_plan_events(state['messages']))
    return {}


def answer_node(state: AssistantState):
    forward(answer_events(state['messages']))
    return {}


def route_by_kind(state: AssistantState):
    return state['kind']


builder = StateGraph(AssistantState)
builder.add_node('classify', classify)
builder.add_node('plan', plan_node)
builder.add_node('answer', answer_node)
builder.add_edge(START, 'classify')
builder.add_conditional_edges('classify', route_by_kind, { '일정': 'plan', '질문': 'answer', '오류': END })
builder.add_edge('plan', END)
builder.add_edge('answer', END)
assistant_graph = builder.compile()


def assistant_events(messages):
    """일정이 없는 AI 대화. 일정 요청이면 플랜(plan), 아니면 글 답(reply)을 보낸다."""
    for line in assistant_graph.stream({ 'messages': messages, 'kind': '' }, stream_mode='custom'):
        yield line


@router.post('')
def plan(body: PlanIn, db: SessionDep):
    if body.trip_id is not None:
        trips.get_trip_or_404(db, body.trip_id)  # 없는 일정이면 스트림을 시작하기 전에 404
        return StreamingResponse(edit_events(body.trip_id, to_messages(body)), media_type='text/event-stream')
    return StreamingResponse(assistant_events(to_messages(body)), media_type='text/event-stream')


MAX_DAYS = 366
DEFAULT_TITLE = 'AI 여행 플랜'


@router.post('/save', response_model=TripOut, status_code=201)
def save_plan(body: PlanSaveIn, db: SessionDep):
    """LLM이 준 플랜을 일정으로 저장한다. LLM 출력은 믿지 않고 여기서 거른다."""
    asked = {stop.contentid for d in body.plan.days for stop in d.stops}
    known = set(db.scalars(select(Place.contentid).where(Place.contentid.in_(asked))))

    rows = []  # (day, contentid) — 플랜 순서 그대로
    seen = set()
    for plan_day in body.plan.days:
        if plan_day.day < 1 or plan_day.day > MAX_DAYS:
            continue
        for stop in plan_day.stops:
            key = (plan_day.day, stop.contentid)
            if stop.contentid not in known or key in seen:
                continue
            seen.add(key)
            rows.append(key)

    if not rows:
        raise HTTPException(status_code=400, detail='저장할 장소가 없습니다.')

    days = max(day for day, _ in rows)
    title = body.plan.title.strip()[:100] or DEFAULT_TITLE
    trip = Trip(
        title=title,
        start_date=body.start_date,
        end_date=body.start_date + timedelta(days=days - 1),
    )
    db.add(trip)
    db.flush()  # trip.id를 얻는다. 커밋은 아래에서 한 번만

    positions = {}  # 일차마다 1부터
    for day, contentid in rows:
        positions[day] = positions.get(day, 0) + 1
        db.add(TripPlace(trip_id=trip.id, contentid=contentid, day=day, position=positions[day]))

    db.commit()
    return trip

