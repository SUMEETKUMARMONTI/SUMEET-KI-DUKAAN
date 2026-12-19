from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Order, OrderItem, Review


def delivered(db: Session, uid: int, pid: int) -> bool:
    """Require a delivered order line for this exact user and product."""
    stmt = (
        select(Order.id)
        .join(OrderItem)
        .where(
            Order.user_id == uid,
            Order.status == "delivered",
            OrderItem.product_id == pid,
        )
    )
    return bool(db.scalar(select(stmt.exists())))


def insert(db: Session, review: Review) -> None:
    """Flush for the ID and enforce the unique buyer/product constraint."""
    db.add(review)
    db.flush()


def listing(db: Session, pid: int, page: int) -> tuple[int, float | None, list[Review]]:
    """Compute the rating across all pages before paging the comments."""
    match = (Review.product_id == pid) & Review.hidden.is_(False)
    total, avg = db.execute(
        select(func.count(Review.id), func.avg(Review.rating)).where(match)
    ).one()
    rows = db.scalars(
        select(Review)
        .where(match)
        .order_by(Review.id.desc())
        .limit(5)
        .offset((page - 1) * 5)
    )
    return total, float(avg) if avg is not None else None, list(rows)
