"""add trip_places.position (순서 바꾸기)

Revision ID: 0003
Revises: 0002
Create Date: 2026-11-30
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: Union[str, None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 기존 행이 있어도 넣을 수 있게 기본값 0으로 더한 뒤, 채우고, 기본값을 없앤다
    op.add_column(
        "trip_places",
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
    )
    # 기존 항목은 일정 · 일차별로 담은 순서(id)대로 1, 2, 3 …
    op.execute(
        """
        UPDATE trip_places SET position = ranked.rn
        FROM (
            SELECT id, ROW_NUMBER() OVER (PARTITION BY trip_id, day ORDER BY id) AS rn
            FROM trip_places
        ) AS ranked
        WHERE trip_places.id = ranked.id
        """
    )
    op.alter_column("trip_places", "position", server_default=None)


def downgrade() -> None:
    op.drop_column("trip_places", "position")
