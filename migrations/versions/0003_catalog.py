"""PostgreSQL substring search indexes."""

from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade() -> None:
    """Index both lowercased operands of the substring search."""
    if op.get_bind().dialect.name == "postgresql":
        op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
        for column in ("name", "description"):
            op.execute(
                f"CREATE INDEX ix_catalog_{column}_trgm ON products USING gin (lower({column}) gin_trgm_ops)"
            )


def downgrade() -> None:
    """Leave the shared extension installed."""
    if op.get_bind().dialect.name == "postgresql":
        for column in ("name", "description"):
            op.drop_index(f"ix_catalog_{column}_trgm", table_name="products")
