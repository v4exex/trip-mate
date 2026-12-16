"""add places.lDongRegnCd, lDongSignguCd (지역 구분)

Revision ID: 0004
Revises: 2f9a84a9ca44
Create Date: 2026-12-16
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: Union[str, None] = "2f9a84a9ca44"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 기존 행은 빈 문자열로 둔다. seed.py를 다시 돌리면 채워진다
    for name in ("lDongRegnCd", "lDongSignguCd"):
        op.add_column("places", sa.Column(name, sa.String(), nullable=False, server_default=""))


def downgrade() -> None:
    op.drop_column("places", "lDongSignguCd")
    op.drop_column("places", "lDongRegnCd")
