from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routers import directions, favorites, places, regions, trips, ask, chat, plan

app = FastAPI(title="trip-mate")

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
