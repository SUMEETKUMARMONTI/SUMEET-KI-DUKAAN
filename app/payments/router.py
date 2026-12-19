from typing import Annotated

import stripe
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.auth.router import require_customer
from app.catalog.schemas import Id
from app.db import get_session, settings
from app.models import User

from . import service

router = APIRouter(prefix="/payments", tags=["Payments"])
DB = Annotated[Session, Depends(get_session)]


@router.post("/orders/{oid}/intent")
def intent(
    oid: Id,
    user: Annotated[User, Depends(require_customer)],
    db: DB,
    response: Response,
) -> dict[str, str]:
    """Return Stripe test credentials for this checkout only."""
    response.headers["Cache-Control"] = "no-store"
    return service.start(db, oid, user.id)


@router.post("/webhook", status_code=204)
async def webhook(request: Request, db: DB) -> None:
    """Verify the exact raw body before dispatching a test event."""
    key = settings.stripe_webhook_secret
    if not key or not key.get_secret_value().startswith("whsec_"):
        raise HTTPException(503, "Webhook signing secret required")
    try:
        event = stripe.Webhook.construct_event(
            await request.body(),
            request.headers.get("stripe-signature", ""),
            key.get_secret_value(),
            tolerance=300,
        )
    except (ValueError, stripe.SignatureVerificationError):
        raise HTTPException(400, "Invalid webhook") from None
    await run_in_threadpool(service.process, db, dict(event))
