"""Require email verification for new accounts and preserve legacy access."""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"


def upgrade() -> None:
    """Grandfather accounts created before the signup verification rollout."""
    op.add_column(
        "users",
        sa.Column(
            "is_verified", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
    )
    op.execute("UPDATE users SET is_verified = TRUE")
    op.add_column("users", sa.Column("otp_digest", sa.String(64)))
    op.add_column("users", sa.Column("otp_sent_at", sa.Integer()))
    op.add_column(
        "users",
        sa.Column("otp_attempts", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    """Avoid silently enabling pending accounts on rollback."""
    if op.get_bind().scalar(
        sa.text("SELECT count(*) FROM users WHERE NOT is_verified")
    ):
        raise RuntimeError("Resolve pending signups before downgrade")
    for name in ("otp_attempts", "otp_sent_at", "otp_digest", "is_verified"):
        op.drop_column("users", name)
