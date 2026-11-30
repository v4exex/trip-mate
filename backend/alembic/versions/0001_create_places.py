"""create places

Revision ID: 0001
Revises:
Create Date: 2026-11-30
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "places",
        sa.Column("contentid", sa.String(), nullable=False),
        sa.Column("contenttypeid", sa.String(), nullable=False),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("addr1", sa.String(), nullable=False),
        sa.Column("firstimage", sa.String(), nullable=False),
        sa.Column("cpyrhtDivCd", sa.String(), nullable=False),
        sa.Column("mapx", sa.String(), nullable=False),
        sa.Column("mapy", sa.String(), nullable=False),
        sa.Column("modifiedtime", sa.String(), nullable=False),
        sa.Column("overview", sa.String(), nullable=False),
        sa.PrimaryKeyConstraint("contentid"),
    )


def downgrade() -> None:
    op.drop_table("places")
