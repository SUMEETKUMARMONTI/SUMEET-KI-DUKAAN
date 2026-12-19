from hashlib import sha256
from typing import Any

import httpx
from fastapi import HTTPException

from app.db import settings
from app.models import Order


def _request(
    method: str, path: str, key: str = "", data: dict[str, str] | None = None
) -> dict[str, Any]:
    secret = settings.stripe_secret_key
    if not secret or not secret.get_secret_value().startswith("sk_test_"):
        raise HTTPException(503, "Stripe test key required")
    headers = {"Authorization": "Bearer " + secret.get_secret_value()}
    if key:
        headers["Idempotency-Key"] = key
    try:
        response = httpx.request(
            method,
            "https://api.stripe.com/v1/payment_intents" + path,
            headers=headers,
            data=data,
            timeout=5,
        )
        response.raise_for_status()
        result = response.json()
        if result.get("livemode") is not False:
            raise ValueError
        return result
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "Stripe request failed") from None


def intent(order: Order) -> dict[str, Any]:
    """Reuse one card PaymentIntent for every retry of an order."""
    if order.payment_intent_id:
        return _request("GET", "/" + order.payment_intent_id)
    key = sha256(
        f"shop:{order.id}:{order.created_at.timestamp()}:{order.user_id}".encode()
    ).hexdigest()
    return _request(
        "POST",
        "",
        key,
        {
            "amount": str(order.total_cents),
            "currency": order.currency.lower(),
            "payment_method_types[]": "card",
            "metadata[order_id]": str(order.id),
        },
    )


def cancel(pid: str) -> None:
    """Require positive cancellation evidence before releasing inventory."""
    obj = _request("GET", "/" + pid)
    if obj.get("status") in {
        "requires_payment_method",
        "requires_confirmation",
        "requires_action",
        "requires_capture",
    }:
        obj = _request("POST", f"/{pid}/cancel", "cancel-" + pid)
    if obj.get("id") != pid or obj.get("status") != "canceled":
        raise HTTPException(409, "Payment is not safe to cancel")
