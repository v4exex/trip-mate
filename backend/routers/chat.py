from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from schemas import ChatIn
from deps import ClientDep
import json

router = APIRouter(prefix='/api/chat')

def sse(data, event=None):
    text = json.dumps(data, ensure_ascii=False)

    # 마지막 단어가 들어온다면
    if event:
        return f'event: {event}\ndata: {text}\n\n'

    return f'data: {text}\n\n'

@router.post('')    
def chat(body: ChatIn, client: ClientDep):
    system = '너는 경주 여행 도우미야. 다섯 문장 이내로 답하고, 모르는건 모른다고 말해.'
    messages = body.model_dump()['messages']

    def events():
        with client.messages.stream(
            model='claude-haiku-5-5',
            max_tokens=4000,
            system=system,
            messages=messages
        ) as stream:
            for text in stream.text_stream:
                yield sse({ 'text': text })
            yield sse({}, event='done')    

    return StreamingResponse(events(), media_type='text/event-stream')
