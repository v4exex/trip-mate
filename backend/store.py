"""LangChain 벡터 검색 (PGVectorStore). places 표를 그대로 쓴다 (새 표 · 새 컬럼 없음).

-lc의 ai/store.py와 같은 방식이다. 가져오면서 달라진 점:
- AI플랜은 가까운 곳끼리 묶으려고 좌표(mapx, mapy)와 종류(contenttypeid)가 필요해서 metadata_columns에 더했다
"""
import asyncio
import sys

from langchain_postgres import PGEngine, PGVectorStore
from langchain_voyageai import VoyageAIEmbeddings

from config import settings

# PGEngine이 만드는 비동기 DB 연결은 Windows 기본 이벤트 루프(Proactor)에서 안 된다
if sys.platform == 'win32':
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

# places.embedding을 만들 때 쓴 모델과 같아야 한다 (/api/places/similar도 voyage-4-lite)
embeddings = VoyageAIEmbeddings(model='voyage-4-lite', voyage_api_key=settings.VOYAGE_API_KEY)

pg_engine = PGEngine.from_connection_string(url=settings.DB_URL)

place_store = PGVectorStore.create_sync(
    engine=pg_engine,
    table_name='places',
    embedding_service=embeddings,
    id_column='contentid',
    content_column='overview',  # Document.page_content = 소개글
    embedding_column='embedding',
    metadata_columns=['title', 'addr1', 'mapx', 'mapy', 'contenttypeid'],
)
