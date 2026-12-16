"""일정 채팅의 대화 기억 (LangGraph PostgresSaver). 일정마다 thread_id = 일정 번호.

-lc는 import할 때 바로 DB에 연결하고 표를 만든다. 여기서는 처음 쓸 때 한 번만 하게 미룬다
(서버를 띄우거나 테스트를 import하는 것만으로 DB를 건드리지 않게).
표(checkpoints · checkpoint_blobs · checkpoint_writes · checkpoint_migrations)는 setup()이 만든다.
"""
import threading

import psycopg
from langgraph.checkpoint.postgres import PostgresSaver
from psycopg.rows import dict_row

from config import settings

_lock = threading.Lock()
_checkpointer: PostgresSaver | None = None


def get_checkpointer() -> PostgresSaver:
    global _checkpointer
    with _lock:
        if _checkpointer is None:
            # PostgresSaver는 autocommit · dict_row 연결을 요구한다. DB_URL의 '+psycopg'는 SQLAlchemy용이라 뗀다
            conn = psycopg.connect(
                settings.DB_URL.replace('+psycopg', ''),
                autocommit=True,
                prepare_threshold=0,
                row_factory=dict_row,
            )
            saver = PostgresSaver(conn)
            saver.setup()
            _checkpointer = saver
    return _checkpointer
