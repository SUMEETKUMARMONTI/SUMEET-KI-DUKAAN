"""Preserve existing accounts and public reviews."""

import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"


def upgrade() -> None:
    """Default all existing records to their original visibility."""
    for table, column in [("users", "blocked"), ("reviews", "hidden")]:
        op.add_column(
            table,
            sa.Column(column, sa.Boolean(), server_default=sa.false(), nullable=False),
        )


def downgrade() -> None:
    """Drop moderation flags."""
    op.drop_column("reviews", "hidden")
    op.drop_column("users", "blocked")
