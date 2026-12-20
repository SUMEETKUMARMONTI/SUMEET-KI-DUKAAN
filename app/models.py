from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    String,
    UniqueConstraint,
    false,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Entity(Base):
    __abstract__ = True
    id: Mapped[int] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class User(Entity):
    __tablename__ = "users"
    email: Mapped[str] = mapped_column(String(254), unique=True)
    blocked: Mapped[bool] = mapped_column(server_default=false())
    display_name: Mapped[str | None] = mapped_column(String(80))
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(16))
    is_verified: Mapped[bool] = mapped_column(default=False, server_default=false())
    otp_digest: Mapped[str | None] = mapped_column(String(64))
    otp_sent_at: Mapped[int | None]
    otp_attempts: Mapped[int] = mapped_column(default=0, server_default="0")
    __table_args__ = (CheckConstraint("role IN ('customer','admin')"),)


class Category(Entity):
    __tablename__ = "categories"
    name: Mapped[str] = mapped_column(String(100), unique=True)
    slug: Mapped[str] = mapped_column(String(120), unique=True)


class Product(Entity):
    __tablename__ = "products"
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id"), index=True)
    name: Mapped[str] = mapped_column(String(160), index=True)
    slug: Mapped[str] = mapped_column(String(180), unique=True)
    description: Mapped[str] = mapped_column(String(4000))
    price_cents: Mapped[int] = mapped_column(index=True)
    stock: Mapped[int] = mapped_column(index=True)
    active: Mapped[bool] = mapped_column()
    __table_args__ = (
        CheckConstraint("price_cents >= 0"),
        CheckConstraint("stock >= 0"),
    )


class ProductImage(Entity):
    __tablename__ = "product_images"
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    url: Mapped[str] = mapped_column(String(2048))
    position: Mapped[int] = mapped_column()
    __table_args__ = (
        UniqueConstraint("product_id", "position"),
        CheckConstraint("position >= 0"),
    )


class Cart(Entity):
    __tablename__ = "carts"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), unique=True)


class CartItem(Entity):
    __tablename__ = "cart_items"
    cart_id: Mapped[int] = mapped_column(ForeignKey("carts.id"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    quantity: Mapped[int] = mapped_column()
    __table_args__ = (
        UniqueConstraint("cart_id", "product_id"),
        CheckConstraint("quantity > 0"),
    )


class Order(Entity):
    __tablename__ = "orders"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    status: Mapped[str] = mapped_column(String(24), index=True)
    shipping_address: Mapped[str] = mapped_column(String(1000))
    currency: Mapped[str] = mapped_column(String(3), default="INR")
    total_cents: Mapped[int] = mapped_column()
    payment_intent_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    __table_args__ = (
        CheckConstraint("total_cents >= 0"),
        CheckConstraint(
            "status IN ('pending','confirmed','paid','shipped','delivered','cancelled','refunded')"
        ),
    )


class OrderItem(Entity):
    __tablename__ = "order_items"
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    product_name: Mapped[str] = mapped_column(String(160))
    unit_price_cents: Mapped[int] = mapped_column()
    quantity: Mapped[int] = mapped_column()
    __table_args__ = (
        UniqueConstraint("order_id", "product_id"),
        CheckConstraint("quantity > 0"),
        CheckConstraint("unit_price_cents >= 0"),
    )


class Review(Entity):
    __tablename__ = "reviews"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    hidden: Mapped[bool] = mapped_column(server_default=false())
    rating: Mapped[int] = mapped_column()
    body: Mapped[str] = mapped_column(String(2000))
    __table_args__ = (
        UniqueConstraint("user_id", "product_id"),
        CheckConstraint("rating BETWEEN 1 AND 5"),
    )


class AuthGrant(Entity):
    __tablename__ = "auth_grants"
    __table_args__ = {"sqlite_autoincrement": True}
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    kind: Mapped[str] = mapped_column(String(10))
    digest: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[int]


class Confirmation(Entity):
    __tablename__ = "confirmations"
    held: Mapped[bool] = mapped_column(server_default=false())
    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id"), unique=True)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SavedAddress(Entity):
    __tablename__ = "saved_addresses"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    shipping_address: Mapped[str] = mapped_column(String(1000))


class Wish(Base):
    __tablename__ = "wishes"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), primary_key=True)
