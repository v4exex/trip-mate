from fastapi import APIRouter, HTTPException
from schemas import AskIn, AskOut
from deps import SessionDep, ClientDep
from models import Place, Document

router = APIRouter(prefix='/api/ask')

def text_of(response):
    return ''.join([block.text for block in response.content if block.type == 'text'])

@router.post('', response_model=AskOut)
def ask(body: AskIn, db: SessionDep, client: ClientDep):
    place = db.get(Place, body.contentid)
    if place is None:
        raise HTTPException(status_code=404, detail='장소가 없습니다.')

    # 이용정보 글(document)이 없는 장소가 많다 — 그때는 장소 소개(overview)를 자료로 쓴다
    document = db.get(Document, 'place-' + body.contentid)
    material = document.text if document else place.overview

    system = f"""
        너는 여행 도우미야. 아래 장소 자료를 근거로 답하고, 자료에 없는것은 모른다고 답해.
        이름 : {place.title}
        주소 : {place.addr1}
        소개 : {material}
    """
    
    response = client.messages.create(
        model='claude-haiku-5-5',
        max_tokens=1000,
        system=system,
        messages=[{'role': 'user', 'content': body.question}],
    )

    return { 'answer': text_of(response) }
