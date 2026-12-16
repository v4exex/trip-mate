from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from ai.memory import get_checkpointer
from deps import SessionDep
from routers import trips
from routers.plan import build_edit_agent, edit_events
from schemas import TripChatIn

router = APIRouter(prefix='/api/trips', tags=['trip-chat'])

# get_checkpointer()를 DB를 읽기 전에 먼저 부르는 이유: 처음 쓸 때 표를 만드는 setup()이
# CREATE INDEX CONCURRENTLY를 쓰는데, 이 요청의 DB 세션이 이미 트랜잭션을 열었으면
# 그 트랜잭션이 끝나기를 기다리며 영영 멈춘다 (서버를 띄울 때 main.py가 미리 한 번 부르기도 한다)


def to_history(messages):
    """에이전트가 기억한 메시지에서 사람이 쓴 말과 AI의 글 답만 뽑는다 (도구 호출 · 결과는 뺀다)."""
    history = []
    for message in messages:
        if message.type == 'human' and message.text:
            history.append({ 'role': 'user', 'content': message.text })
        elif message.type == 'ai' and message.text:
            history.append({ 'role': 'assistant', 'content': message.text })
    return history


@router.post('/{trip_id}/chat')
def chat(trip_id: int, body: TripChatIn, db: SessionDep):
    checkpointer = get_checkpointer()  # DB를 읽기 전에 부른다 (아래 주석 참고)
    trips.get_trip_or_404(db, trip_id)  # 없는 일정이면 스트림을 시작하기 전에 404
    messages = [{ 'role': 'user', 'content': body.message }]
    return StreamingResponse(
        edit_events(trip_id, messages, checkpointer),
        media_type='text/event-stream',
    )


@router.get('/{trip_id}/chat')
def chat_history(trip_id: int, db: SessionDep):
    checkpointer = get_checkpointer()
    trips.get_trip_or_404(db, trip_id)
    agent = build_edit_agent(trip_id, checkpointer)
    state = agent.get_state({ 'configurable': { 'thread_id': str(trip_id) } })
    return to_history(state.values.get('messages', [])) if state.values else []
