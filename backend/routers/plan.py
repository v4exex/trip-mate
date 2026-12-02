from fastapi import APIRouter
from schemas import PlanIn, PlanOut
from deps import SessionDep, ClientDep
from sqlalchemy import select, or_
from models import Place
import json

router = APIRouter(prefix='/api/plan')

SYSTEM = '경주 여행일정을 짠다. 장소는 search_places로 찾은곳만 쓰고, 찾은 contentid는 그대로 사용한다.'

TOOLS = [{
    'name': 'search_places',
    'description': '경주 장소 데이터에서 키워드가 이름이나 소개글에 들어간 곳을 최대 5개 찾는다. 장소마다 contentid, 이름 주소를 돌려준다',
    'input_schema': {
        'type': 'object',
        'properties': {
            'keyword': { 'type': 'string', 'description': '찾을 단어하나. 예: 박물관' }
        },
        'required': ['keyword'],
    },
}]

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
            'addr1': place.addr1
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



@router.post('', response_model=PlanOut)
def plan(body: PlanIn, db: SessionDep, client: ClientDep):
    messages = [{ 'role': 'user', 'content': body.request }]

    for turn in range(10):
        response = client.messages.parse(
            model= 'claude-haiku-5-5',
            max_tokens=4000,
            messages=messages,
            output_format=PlanOut,    
            system=SYSTEM,
            tools=TOOLS,    
        )

        if response.stop_reason != 'tool_use':
            break;

        messages.append({ 'role': 'assistant', 'content': response.content })
        messages.append({ 'role': 'user', 'content': run_tools(db, response) })

    return response.parsed_output

