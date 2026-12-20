"""Keep pre-rollout receipts out of automatic delivery."""

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"


def upgrade() -> None:
    """Preserve unsent confirmations for manual review and report their count."""
    op.add_column(
        "confirmations",
        sa.Column("held", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    result = op.get_bind().execute(
        sa.text("UPDATE confirmations SET held=TRUE WHERE sent_at IS NULL")
    )
    print(f"Legacy receipts held for review: {result.rowcount}", flush=True)


def downgrade() -> None:
    """Prevent rollback from releasing held receipts to an old worker."""
    if op.get_bind().scalar(
        sa.text("SELECT count(*) FROM confirmations WHERE held AND sent_at IS NULL")
    ):
        raise RuntimeError("Resolve held receipts before downgrading")
    op.drop_column("confirmations", "held")
