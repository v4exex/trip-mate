from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routers import directions, favorites, places, regions, trips, ask, chat, plan, trip_chat

from ai.memory import get_checkpointer


@asynccontextmanager
async def lifespan(app):
    get_checkpointer()  # 일정 채팅의 기억 표를 서버를 띄울 때 한 번 만든다 (요청 도중에 만들다 멈추지 않게)
    yield


app = FastAPI(title="trip-mate", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(places.router)
app.include_router(regions.router)
app.include_router(favorites.router)
app.include_router(trips.router)
app.include_router(directions.router)
app.include_router(ask.router)
app.include_router(chat.router)
app.include_router(plan.router)
app.include_router(trip_chat.router)
