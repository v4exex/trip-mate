from datetime import timedelta
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import ValidationError
from schemas import PlanIn, PlanOut, PlanSaveIn, TripOut
from deps import SessionDep, ClientDep
from sqlalchemy import select, or_
from models import Place, Trip, TripPlace
import json
from routers.chat import sse

router = APIRouter(prefix='/api/plan')

SYSTEM = '''
경주 여행일정을 짠다. 장소는 search_places로 찾은곳만 쓰고, 찾은 contentid는 그대로 사용한다.
N박N+1일인 경우 마지막날을 제외하고 마지막 일정에 숙소까지 일정에 넣어준다.
장소마다 받은 좌표(mapx 경도, mapy 위도)를 보고 가까운 장소끼리 같은 날에 묶고, 하루 안에서는 왔다 갔다 하지 않는 순서로 짠다.
앞서 만든 플랜이 대화에 있으면 사용자가 고쳐 달라고 한 부분만 바꾸고 나머지 일차와 장소는 그대로 둔다. 결과는 항상 전체 일정으로 준다.
'''

TOOLS = [{
    'name': 'search_places',
    'description': '경주 장소 데이터에서 키워드가 이름이나 소개글에 들어간 곳을 최대 5개 찾는다. 장소마다 contentid, 이름, 주소, 좌표(mapx 경도, mapy 위도), 소개를 돌려준다',
    'input_schema': {
        'type': 'object',
        'properties': {
            'keyword': { 'type': 'string', 'description': '찾을 단어하나. 예: 박물관' }
        },
        'required': ['keyword'],
    },
}]

# haiku 5.5 단가(입력: 0.10, 출력 0.50 / 100만토큰)
def won(usage):
    dollars = usage.input_tokens * 0.10 + usage.output_tokens * 0.50
    return dollars / 1_000_000 * 1400

def search_places(db, keyword):
    condition = or_(
        Place.title.contains(keyword),
        Place.overview.contains(keyword),
    )
    
    places = db.scalars(select(Place).where(condition).limit(5))

    results = []

    for place in places:
        result = {
            'contentid': place.contentid,
            'title': place.title,
            'addr1': place.addr1,
            'mapx': place.mapx,  # 경도 — 가까운 곳끼리 같은 날에 묶는 데 쓴다
            'mapy': place.mapy,  # 위도
            'overview': place.overview,
        }
        results.append(result)

    return results 

def run_tools(db, response):
    results = []

    for block in response.content:
        if block.type == 'tool_use':
            output = search_places(db, block.input['keyword'])
            result = {
                'type': 'tool_result',
                'tool_use_id': block.id,
                'content': json.dumps(output, ensure_ascii=False)
            }
            results.append(result)
    return results            



@router.post('')
def plan(body: PlanIn, db: SessionDep, client: ClientDep):
    def events():
        messages = [{ 'role': m.role, 'content': m.content } for m in body.messages]
        total_won = 0

        for turn in range(10):
            try:
                response = client.messages.parse(
                    model= 'claude-haiku-5-5',
                    max_tokens=8000,  # 한국어 일정 JSON은 길다. 4000에서 2박 3일이 중간에 잘렸다
                    messages=messages,
                    output_format=PlanOut,
                    system=SYSTEM,
                    tools=TOOLS,
                )
            except ValidationError:  # 응답 JSON이 잘렸거나 PlanOut 모양이 아님
                print('plan', turn, '응답을 PlanOut으로 읽지 못함')
                yield sse({ 'error': 'AI 응답을 끝까지 받지 못했습니다. 일수나 장소를 줄여 다시 요청해 주세요.' })
                return

            usage = response.usage
            total_won += won(usage)
            print('plan', turn, '입력', usage.input_tokens, '출력', usage.output_tokens)

            if response.stop_reason != 'tool_use':
                break

            for block in response.content:
                if block.type == 'tool_use':
                    yield sse({ 'keyword': block.input['keyword'] })

            messages.append({ 'role': 'assistant', 'content': response.content })
            messages.append({ 'role': 'user', 'content': run_tools(db, response) })

        yield sse({ 'plan': response.parsed_output.model_dump() }) 

    return StreamingResponse(events(), media_type='text/event-stream')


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

