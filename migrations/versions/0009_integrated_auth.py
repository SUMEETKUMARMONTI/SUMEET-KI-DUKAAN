"""Join signup verification and customer/admin changes without replaying either."""

revision = "0009"
down_revision = ("0006", "0008")


def upgrade() -> None:
    """Both parents have already applied their independent changes."""


def downgrade() -> None:
    """Retain both parent revisions when splitting the graph."""
