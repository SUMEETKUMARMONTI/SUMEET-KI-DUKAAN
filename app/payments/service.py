from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import Order
from app.orders.service import restore

from . import gateway
from . import repository as repo

TTL = timedelta(minutes=30)


def _validate(order: Order, obj: dict[str, Any]) -> None:
    if (
        obj.get("currency") != order.currency.lower()
        or obj.get("amount") != order.total_cents
        or obj.get("metadata", {}).get("order_id") != str(order.id)
        or obj.get("livemode") is not False
    ):
        raise HTTPException(409, "Payment does not match order")


def start(db: Session, oid: int, uid: int) -> dict[str, str]:
    """Issue a test client secret only to the pending order owner."""
    order = repo.locked(db, oid, uid)
    if not order:
        raise HTTPException(404, "Order not found")
    created = order.created_at
    if created.tzinfo is None:
        created = created.replace(tzinfo=UTC)
    if order.status != "pending" or created + TTL <= datetime.now(UTC):
        raise HTTPException(409, "Order unavailable for payment")
    if not 50 <= order.total_cents <= 99999999:
        raise HTTPException(422, f"Unsupported {order.currency} payment amount")
    obj = gateway.intent(order)
    _validate(order, obj)
    if obj.get("status") not in {
        "requires_payment_method",
        "requires_confirmation",
        "requires_action",
    } or (order.payment_intent_id and order.payment_intent_id != obj["id"]):
        raise HTTPException(409, "Payment cannot be started")
    order.payment_intent_id = obj["id"]
    result = {"payment_intent_id": obj["id"], "client_secret": obj["client_secret"]}
    db.commit()
    return result


def process(db: Session, event: dict[str, Any]) -> None:
    """Apply terminal events once, leaving declines retryable until expiry."""
    kind = event.get("type")
    if event.get("livemode") is not False:
        raise HTTPException(400, "Test events only")
    if kind not in {
        "payment_intent.succeeded",
        "payment_intent.canceled",
        "payment_intent.payment_failed",
    }:
        return
    obj = event.get("data", {}).get("object", {})
    if not obj.get("id") or obj.get("object") != "payment_intent":
        raise HTTPException(400, "Invalid payment event")
    order = repo.by_intent(db, obj["id"])
    if not order or order.status != "pending":
        return
    _validate(order, obj)
    if kind == "payment_intent.succeeded":
        if (
            obj.get("status") != "succeeded"
            or obj.get("amount_received") != order.total_cents
        ):
            raise HTTPException(409, "Payment incomplete")
        repo.mark_paid(db, order)
    elif kind == "payment_intent.canceled":
        if obj.get("status") != "canceled":
            raise HTTPException(409, "Cancellation incomplete")
        restore(db, order)
        order.status = "cancelled"
    db.commit()
