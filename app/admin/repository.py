from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Category, Order, Product, Review, User

from .schemas import Daily

LOW = 5
SOLD = ("paid", "shipped", "delivered")


def daily(db: Session, start: datetime) -> dict[str, Daily]:
    """Aggregate settled orders by placement day in UTC."""
    day = (
        func.date(func.timezone("UTC", Order.created_at))
        if db.get_bind().dialect.name == "postgresql"
        else func.date(Order.created_at)
    )
    rows = db.execute(
        select(day, func.sum(Order.total_cents), func.count())
        .where(
            Order.currency == "INR", Order.created_at >= start, Order.status.in_(SOLD)
        )
        .group_by(day)
    )
    return {
        str(d): Daily(day=d, sales_cents=amount, purchases=n) for d, amount, n in rows
    }


def metrics(db: Session) -> dict[str, int]:
    """Collect current counts without materializing customer or order lists."""
    customers = (
        select(func.count(User.id)).where(User.role == "customer").scalar_subquery()
    )
    low = (
        select(func.count(Product.id))
        .where(Product.active.is_(True), Product.stock <= LOW)
        .scalar_subquery()
    )
    row = db.execute(
        select(
            customers.label("customers"),
            low.label("low_stock"),
            func.count(Order.id).label("orders"),
            func.count(Order.id).filter(Order.status == "pending").label("pending"),
            func.count(Order.id)
            .filter(Order.status == "paid")
            .label("awaiting_shipment"),
        )
    ).one()
    return dict(row._mapping)


def inventory(
    db: Session, q: str, low: bool, page: int
) -> tuple[int, list[tuple[Product, Category]]]:
    """Page through all products, including unpublished entries."""
    stmt = select(Product, Category).join(Category)
    if q:
        stmt = stmt.where(
            func.lower(Product.name).contains(q.lower(), autoescape=True)
            | Product.slug.contains(q.lower(), autoescape=True)
        )
    if low:
        stmt = stmt.where(Product.active.is_(True), Product.stock <= LOW)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(
        stmt.order_by(Product.stock, Product.id).limit(12).offset((page - 1) * 12)
    )
    return total, [(p, c) for p, c in rows]


def customers(db: Session, q: str, page: int) -> list[User]:
    """Search customer emails with literal wildcard handling."""
    stmt = select(User).where(User.role == "customer")
    if q:
        stmt = stmt.where(func.lower(User.email).contains(q.lower(), autoescape=True))
    return list(
        db.scalars(stmt.order_by(User.id.desc()).offset((page - 1) * 20).limit(20))
    )


def comments(db: Session, page: int, hidden: bool | None) -> list[tuple[Review, str]]:
    """Include product names without querying per review."""
    stmt = select(Review, Product.name).join(Product)
    if hidden is not None:
        stmt = stmt.where(Review.hidden == hidden)
    return [
        (r, p)
        for r, p in db.execute(
            stmt.order_by(Review.id.desc()).offset((page - 1) * 20).limit(20)
        )
    ]


def review(db: Session, rid: int) -> Review | None:
    """Serialize moderation updates."""
    return db.get(Review, rid, with_for_update=True)
