"""Add customer preferences independently of signup verification."""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0005"


def upgrade() -> None:
    """Keep existing customers and receipts intact."""
    op.add_column("users", sa.Column("display_name", sa.String(80)))
    op.create_table(
        "saved_addresses",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "user_id", sa.Integer, sa.ForeignKey("users.id"), nullable=False, index=True
        ),
        sa.Column("shipping_address", sa.String(1000), nullable=False),
    )
    op.create_table(
        "wishes",
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id"), primary_key=True),
        sa.Column(
            "product_id", sa.Integer, sa.ForeignKey("products.id"), primary_key=True
        ),
    )


def downgrade() -> None:
    """Remove only customer preference data."""
    op.drop_table("wishes")
    op.drop_table("saved_addresses")
    op.drop_column("users", "display_name")
