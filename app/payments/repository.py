from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Confirmation, Order, User


def locked(db: Session, oid: int, uid: int) -> Order | None:
    """Serialize intent creation with order cancellation."""
    return db.scalar(
        select(Order).where(Order.id == oid, Order.user_id == uid).with_for_update()
    )


def by_intent(db: Session, pid: str) -> Order | None:
    """Use the unique stored payment ID as the webhook binding."""
    return db.scalar(
        select(Order).where(Order.payment_intent_id == pid).with_for_update()
    )


def mark_paid(db: Session, order: Order) -> None:
    """Record payment and enqueue a durable receipt in the same commit."""
    order.status = "paid"
    db.add(Confirmation(order_id=order.id))


def expired(db: Session, cutoff: datetime) -> list[int]:
    """Find stale reservations for individual cleanup tasks."""
    return list(
        db.scalars(
            select(Order.id)
            .where(Order.status == "pending", Order.created_at <= cutoff)
            .order_by(Order.id)
        )
    )


def waiting(db: Session) -> list[int]:
    """Find unsent receipts, including interrupted attempts."""
    return list(
        db.scalars(
            select(Confirmation.id).where(
                Confirmation.sent_at.is_(None), Confirmation.held.is_(False)
            )
        )
    )


def delivery(db: Session, cid: int) -> tuple[Confirmation, Order, str] | None:
    """Lock one unsent confirmation across competing workers."""
    row = db.execute(
        select(Confirmation, Order, User.email)
        .join(Order, Order.id == Confirmation.order_id)
        .join(User, User.id == Order.user_id)
        .where(
            Confirmation.id == cid,
            Confirmation.sent_at.is_(None),
            Confirmation.held.is_(False),
        )
        .with_for_update(of=Confirmation, skip_locked=True)
    ).first()
    return (row[0], row[1], row[2]) if row else None
