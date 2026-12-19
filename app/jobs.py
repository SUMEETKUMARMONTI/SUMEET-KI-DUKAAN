from datetime import UTC, datetime
from email.message import EmailMessage
from smtplib import SMTP

from celery import Celery
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.db import engine, settings
from app.mail import send_hosted
from app.orders.service import transition
from app.payments import repository as repo
from app.payments.service import TTL

celery = Celery("shopsphere", broker=settings.redis_url)
celery.conf.update(
    task_ignore_result=True,
    beat_schedule={"dispatch": {"task": "shop.dispatch", "schedule": 30.0}},
)


@celery.task(name="shop.dispatch")
def dispatch() -> None:
    """Redispatch pending work so broker outages do not lose confirmations."""
    with Session(engine) as db:
        receipts = (
            repo.waiting(db)
            if not settings.shop_hosted or settings.resend_api_key
            else []
        )
        orders = repo.expired(db, datetime.now(UTC) - TTL)
    for cid in receipts:
        confirm.delay(cid)
    for oid in orders:
        expire.delay(oid)


@celery.task(name="shop.expire")
def expire(oid: int) -> None:
    """Recheck age and state before cancelling a stale reservation."""
    with Session(engine) as db:
        from app.models import Order

        order = db.get(Order, oid)
        if not order or order.status != "pending":
            return
        created = order.created_at
        if created.tzinfo is None:
            created = created.replace(tzinfo=UTC)
        if created + TTL > datetime.now(UTC):
            return
        db.rollback()
        try:
            transition(db, oid, "cancelled")
        except HTTPException as exc:
            if exc.status_code != 409:
                raise


@celery.task(
    name="shop.confirm", autoretry_for=(OSError,), retry_backoff=True, max_retries=3
)
def confirm(cid: int) -> None:
    """Deliver one paid-order email to the development SMTP inbox."""
    with Session(engine) as db:
        row = repo.delivery(db, cid)
        if not row:
            return
        receipt, order, email = row
        msg = EmailMessage()
        msg["From"] = "orders@shopsphere.test"
        msg["To"] = email
        msg["Subject"] = f"SUMEET KI DUNKAN order #{order.id} confirmed"
        msg["Message-ID"] = f"<order-{order.id}@shopsphere.test>"
        msg.set_content(
            f"Thank you for your order! We received {order.currency} {order.total_cents//100}.{order.total_cents%100:02d} for order #{order.id}."
        )
        if settings.shop_hosted:
            send_hosted(msg)
        else:
            with SMTP(settings.smtp_host, 1025, timeout=5) as smtp:
                smtp.send_message(msg)
        receipt.sent_at = datetime.now(UTC)
        db.commit()
