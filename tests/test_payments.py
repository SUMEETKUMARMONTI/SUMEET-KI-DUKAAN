import hmac
import json
import time
from contextlib import nullcontext
from datetime import UTC, datetime, timedelta
from secrets import token_hex
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from app import jobs, mail
from app.auth.router import get_current_user
from app.db import settings
from app.main import app
from app.models import Confirmation, Order, Product, User
from app.payments import gateway, repository

from .test_orders import address

path = "payments/orders/1/intent"
obj = {
    "object": "payment_intent",
    "id": "pi_example",
    "amount": 250,
    "currency": "inr",
    "metadata": {"order_id": "1"},
    "livemode": False,
    "status": "requires_payment_method",
    "client_secret": "dummy",
}


@pytest.fixture
def payment(
    shop: tuple[TestClient, Engine], monkeypatch: pytest.MonkeyPatch
) -> tuple[TestClient, Engine, Mock]:
    """Create one pending order and isolate external services."""
    c, engine = shop
    c.post("cart/items", json={"product_id": 1, "quantity": 1})
    assert c.post("checkout", json=address).status_code == 201
    monkeypatch.setattr(
        settings, "stripe_webhook_secret", SecretStr("whsec_" + token_hex())
    )
    monkeypatch.setattr(
        settings, "stripe_secret_key", SecretStr("sk_test_" + token_hex())
    )
    monkeypatch.setattr(jobs, "engine", engine)
    request = Mock(return_value=Mock(json=Mock(return_value=obj)))
    monkeypatch.setattr(gateway.httpx, "request", request)
    return c, engine, request


def _send(
    c: TestClient, status: str = "succeeded", received: int = 250, age: int = 0
) -> int:
    event = {
        "id": "evt_example",
        "object": "event",
        "type": "payment_intent." + status,
        "livemode": False,
        "data": {"object": {**obj, "status": status, "amount_received": received}},
    }
    raw = json.dumps(event)
    now = int(time.time()) - age
    key = settings.stripe_webhook_secret.get_secret_value()
    signature = hmac.digest(key.encode(), f"{now}.{raw}".encode(), "sha256").hex()
    return c.post(
        "payments/webhook",
        content=raw,
        headers={"stripe-signature": f"t={now},v1={signature}"},
    ).status_code


def test_intent(
    payment: tuple[TestClient, Engine, Mock], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Reject live keys, reuse one intent and check ownership."""
    c, _, request = payment
    with monkeypatch.context() as m:
        m.setattr(settings, "stripe_secret_key", SecretStr("sk_live_" + token_hex()))
        assert c.post(path).status_code == 503
    assert c.post(path).json()["payment_intent_id"] == "pi_example"
    assert request.call_args.kwargs["data"]["amount"] == "250"
    assert request.call_args.kwargs["headers"]["Idempotency-Key"]
    assert c.post(path).status_code == 200
    assert request.call_args.args[0] == "GET"
    app.dependency_overrides[get_current_user] = lambda: User(id=2, role="customer")
    assert c.post(path).status_code == 404


def test_payment(
    payment: tuple[TestClient, Engine, Mock], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Verify Stripe signatures, exact amounts, replay and email deduplication."""
    c, engine, _ = payment
    assert c.post(path).status_code == 200
    assert c.post("payments/webhook", content=b"{}").status_code == 400
    assert _send(c, age=600) == 400
    assert _send(c, received=249) == 409
    assert _send(c, "payment_failed") == 204
    assert c.get("orders/1").json()["status"] == "pending"
    assert _send(c) == _send(c) == 204
    assert c.get("orders/1").json()["status"] == "paid"
    assert _send(c, "canceled") == 204
    with Session(engine) as db:
        cid = db.scalars(select(Confirmation.id)).one()
        assert db.get(Product, 1).stock == 4
    smtp = Mock()
    monkeypatch.setattr(settings, "smtp_host", "mailpit")
    monkeypatch.setattr(settings, "smtp_starttls", False)
    monkeypatch.setattr(mail, "SMTP", lambda *a, **kw: nullcontext(smtp))
    with Session(engine) as db:
        assert repository.waiting(db) == [cid]
        db.get(Confirmation, cid).held = True
        db.commit()
        assert repository.waiting(db) == []
    jobs.confirm.run(cid)
    smtp.send_message.assert_not_called()
    with Session(engine) as db:
        db.get(Confirmation, cid).held = False
        db.commit()
    jobs.confirm.run(cid)
    jobs.confirm.run(cid)
    smtp.send_message.assert_called_once()
    assert "2.50" in smtp.send_message.call_args.args[0].get_content()


def test_expire(payment: tuple[TestClient, Engine, Mock]) -> None:
    """Keep stock reserved during processing and restore it only once."""
    c, engine, request = payment
    c.post(path)
    jobs.expire.run(1)
    with Session(engine) as db:
        db.get(Order, 1).created_at = datetime.now(UTC) - timedelta(hours=1)
        db.commit()
    request.return_value.json.return_value = {**obj, "status": "processing"}
    jobs.expire.run(1)
    assert c.get("orders/1").json()["status"] == "pending"
    request.return_value.json.side_effect = [obj, {**obj, "status": "canceled"}]
    jobs.expire.run(1)
    jobs.expire.run(1)
    assert _send(c, "canceled") == 204
    assert c.get("orders/1").json()["status"] == "cancelled"
    with Session(engine) as db:
        assert db.get(Product, 1).stock == 5


def test_dispatch(
    payment: tuple[TestClient, Engine, Mock], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Run scheduled work through Celery eager mode without Redis."""
    c, engine, _ = payment
    with Session(engine) as db:
        db.get(Order, 1).created_at = datetime.now(UTC) - timedelta(minutes=31)
        db.commit()
    monkeypatch.setitem(jobs.celery.conf, "task_always_eager", True)
    monkeypatch.setitem(jobs.celery.conf, "task_eager_propagates", True)
    jobs.dispatch.run()
    assert c.get("orders/1").json()["status"] == "cancelled"
    with Session(engine) as db:
        assert db.get(Product, 1).stock == 5


@pytest.mark.parametrize(
    ("change", "expected"),
    [
        ({"currency": "usd"}, 409),
        ({"amount": 251}, 409),
        ({"metadata": {"order_id": "2"}}, 409),
        ({"livemode": True}, 502),
        ({"status": "processing"}, 409),
    ],
)
def test_mismatched_intent(
    payment: tuple[TestClient, Engine, Mock], change: dict[str, object], expected: int
) -> None:
    """Reject unexpected Stripe responses before binding an intent."""
    c, engine, request = payment
    request.return_value.json.return_value = {**obj, **change}
    assert c.post(path).status_code == expected
    with Session(engine) as db:
        order = db.get(Order, 1)
        assert order and order.status == "pending" and order.payment_intent_id is None


def test_cancel_webhook(payment: tuple[TestClient, Engine, Mock]) -> None:
    """A signed cancellation restores inventory once even on redelivery."""
    c, engine, _ = payment
    assert c.post(path).status_code == 200
    assert _send(c, "canceled") == 204
    assert _send(c, "canceled") == 204
    assert c.post(path).status_code == 409
    with Session(engine) as db:
        assert db.get(Product, 1).stock == 5
        assert db.get(Order, 1).status == "cancelled"
        assert db.scalar(select(Confirmation.id)) is None


def test_payment_configuration(
    payment: tuple[TestClient, Engine, Mock], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Disable unsigned webhook ingestion and unsupported payment amounts."""
    c, engine, _ = payment
    monkeypatch.setattr(settings, "stripe_webhook_secret", None)
    assert c.post("payments/webhook", content=b"{}").status_code == 503
    with Session(engine) as db:
        db.get(Order, 1).total_cents = 49
        db.commit()
    assert c.post(path).status_code == 422


def test_demo_confirmation(
    payment: tuple[TestClient, Engine, Mock], monkeypatch: pytest.MonkeyPatch
) -> None:
    """A scan releases stock and queues one honest customer email."""
    c, engine, _ = payment
    url = "payments/orders/1/demo"
    assert c.post(url).status_code == 409
    monkeypatch.setattr(settings, "stripe_secret_key", None)
    proof = c.post(url).json()
    send = Mock()
    monkeypatch.setattr(jobs, "deliver", send)
    with Session(engine) as db:
        stock = db.get(Product, 1).stock
        email = db.get(User, db.get(Order, 1).user_id).email
    url += "/confirm"
    assert c.post(url, json={"proof": "0" * 64}).status_code == 403
    for _ in range(2):
        assert c.post(url, json=proof).json() == {"status": "confirmed"}
    assert c.get("orders/1").json()["status"] == "confirmed"
    with Session(engine) as db:
        assert db.get(Product, 1).stock == stock + 1
        receipt = db.scalars(select(Confirmation)).one()
        jobs.confirm.run(receipt.id)
        jobs.confirm.run(receipt.id)
    send.assert_called_once()
    msg = send.call_args.args[0]
    assert msg["To"] == email
    assert "confirmed" in msg["Subject"]
    assert "No money was charged" in msg.get_content()
