"""Initial shop schema."""

from alembic import op
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    func,
)

revision = "0001"
down_revision = None


def upgrade() -> None:
    """Create the shop schema."""
    op.create_table(
        "users",
        Column("id", Integer, primary_key=True),
        Column(
            "created_at",
            DateTime(timezone=True),
            nullable=False,
            server_default=func.now(),
        ),
        Column("email", String(254), unique=True, nullable=False),
        Column("password_hash", String(255), nullable=False),
        Column("role", String(16), nullable=False),
        CheckConstraint("role IN ('customer','admin')"),
    )
    op.create_table(
        "categories",
        Column("id", Integer, primary_key=True),
        Column(
            "created_at",
            DateTime(timezone=True),
            nullable=False,
            server_default=func.now(),
        ),
        Column("name", String(100), unique=True, nullable=False),
        Column("slug", String(120), unique=True, nullable=False),
    )
    op.create_table(
        "products",
        Column("id", Integer, primary_key=True),
        Column(
            "created_at",
            DateTime(timezone=True),
            nullable=False,
            server_default=func.now(),
        ),
        Column(
            "category_id",
            Integer,
            ForeignKey("categories.id"),
            index=True,
            nullable=False,
        ),
        Column("name", String(160), index=True, nullable=False),
        Column("slug", String(180), unique=True, nullable=False),
        Column("description", String(4000), nullable=False),
        Column("price_cents", Integer, index=True, nullable=False),
        Column("stock", Integer, index=True, nullable=False),
        Column("active", Boolean, nullable=False),
        CheckConstraint("price_cents >= 0"),
        CheckConstraint("stock >= 0"),
    )
    op.create_table(
        "product_images",
        Column("id", Integer, primary_key=True),
        Column(
            "created_at",
            DateTime(timezone=True),
            nullable=False,
            server_default=func.now(),
        ),
        Column(
            "product_id", Integer, ForeignKey("products.id"), index=True, nullable=False
        ),
        Column("url", String(2048), nullable=False),
        Column("position", Integer, nullable=False),
        UniqueConstraint("product_id", "position"),
        CheckConstraint("position >= 0"),
    )
    op.create_table(
        "carts",
        Column("id", Integer, primary_key=True),
        Column(
            "created_at",
            DateTime(timezone=True),
            nullable=False,
            server_default=func.now(),
        ),
        Column("user_id", Integer, ForeignKey("users.id"), unique=True, nullable=False),
    )
    op.create_table(
        "cart_items",
        Column("id", Integer, primary_key=True),
        Column(
            "created_at",
            DateTime(timezone=True),
            nullable=False,
            server_default=func.now(),
        ),
        Column("cart_id", Integer, ForeignKey("carts.id"), index=True, nullable=False),
        Column(
            "product_id", Integer, ForeignKey("products.id"), index=True, nullable=False
        ),
        Column("quantity", Integer, nullable=False),
        UniqueConstraint("cart_id", "product_id"),
        CheckConstraint("quantity > 0"),
    )
    op.create_table(
        "orders",
        Column("id", Integer, primary_key=True),
        Column(
            "created_at",
            DateTime(timezone=True),
            nullable=False,
            server_default=func.now(),
        ),
        Column("user_id", Integer, ForeignKey("users.id"), index=True, nullable=False),
        Column("status", String(24), index=True, nullable=False),
        Column("shipping_address", String(1000), nullable=False),
        Column("total_cents", Integer, nullable=False),
        Column("payment_intent_id", String(255), unique=True, nullable=True),
        CheckConstraint("total_cents >= 0"),
        CheckConstraint(
            "status IN ('pending','paid','shipped','delivered','cancelled','refunded')"
        ),
    )
    op.create_table(
        "order_items",
        Column("id", Integer, primary_key=True),
        Column(
            "created_at",
            DateTime(timezone=True),
            nullable=False,
            server_default=func.now(),
        ),
        Column(
            "order_id", Integer, ForeignKey("orders.id"), index=True, nullable=False
        ),
        Column(
            "product_id", Integer, ForeignKey("products.id"), index=True, nullable=False
        ),
        Column("product_name", String(160), nullable=False),
        Column("unit_price_cents", Integer, nullable=False),
        Column("quantity", Integer, nullable=False),
        UniqueConstraint("order_id", "product_id"),
        CheckConstraint("quantity > 0"),
        CheckConstraint("unit_price_cents >= 0"),
    )
    op.create_table(
        "reviews",
        Column("id", Integer, primary_key=True),
        Column(
            "created_at",
            DateTime(timezone=True),
            nullable=False,
            server_default=func.now(),
        ),
        Column("user_id", Integer, ForeignKey("users.id"), index=True, nullable=False),
        Column(
            "product_id", Integer, ForeignKey("products.id"), index=True, nullable=False
        ),
        Column("rating", Integer, nullable=False),
        Column("body", String(2000), nullable=False),
        UniqueConstraint("user_id", "product_id"),
        CheckConstraint("rating BETWEEN 1 AND 5"),
    )


def downgrade() -> None:
    """Remove tables in reverse dependency order."""
    op.drop_table("reviews")
    op.drop_table("order_items")
    op.drop_table("orders")
    op.drop_table("cart_items")
    op.drop_table("carts")
    op.drop_table("product_images")
    op.drop_table("products")
    op.drop_table("categories")
    op.drop_table("users")
