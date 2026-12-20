from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.auth.router import require_admin, require_customer
from app.catalog.schemas import Id
from app.db import get_session
from app.models import User

from . import service
from .schemas import AddItem, Basket, Checkout, Quantity, Receipt, Summary, Transition

router = APIRouter(tags=["Cart and orders"])
DB = Annotated[Session, Depends(get_session)]
Buyer = Annotated[User, Depends(require_customer)]
Page = Annotated[int, Query(ge=1, le=1000000)]
Size = Annotated[int, Query(ge=1, le=100)]
admin = [Depends(require_admin)]


@router.get("/cart")
def cart(db: DB, user: Buyer) -> Basket:
    """Display live catalog prices and availability."""
    return service.basket(db, user.id)


@router.post("/cart/items")
def add(db: DB, user: Buyer, body: AddItem) -> Basket:
    """Add units to the current cart."""
    return service.change(db, user.id, body.product_id, body.quantity, add=True)


@router.put("/cart/items/{pid}")
def replace(db: DB, user: Buyer, pid: Id, body: Quantity) -> Basket:
    """Replace the quantity for a product ID."""
    return service.change(db, user.id, pid, body.quantity)


@router.delete("/cart/items/{pid}")
def remove(db: DB, user: Buyer, pid: Id) -> Basket:
    """Remove a line, including unavailable products."""
    return service.change(db, user.id, pid, None)


@router.post("/checkout", status_code=201)
def checkout(db: DB, user: Buyer, body: Checkout) -> Receipt:
    """Reserve stock and create a pending order at current prices."""
    return service.checkout(db, user.id, body.shipping_address)


@router.get("/orders")
def orders(db: DB, user: Buyer, page: Page = 1, page_size: Size = 20) -> list[Summary]:
    """List your orders, newest first."""
    return service.history(db, user.id, page, page_size)


@router.get("/orders/{oid}")
def detail(db: DB, user: Buyer, oid: Id) -> Receipt:
    """Read a personal order with its original line prices."""
    return service.detail(db, user.id, oid)


@router.get("/admin/orders", dependencies=admin)
def all_orders(
    db: DB,
    page: Page = 1,
    page_size: Size = 20,
    status: (
        Literal[
            "pending",
            "confirmed",
            "paid",
            "shipped",
            "delivered",
            "cancelled",
            "refunded",
        ]
        | None
    ) = None,
) -> list[Summary]:
    """List order summaries across customers."""
    return service.history(db, None, page, page_size, status)


@router.put("/admin/orders/{oid}/status", dependencies=admin)
def update(db: DB, oid: Id, body: Transition) -> Receipt:
    """Cancel pending orders or advance paid fulfillment."""
    return service.transition(db, oid, body.status)


@router.post("/orders/{oid}/cancel")
def cancel(db: DB, user: Buyer, oid: Id) -> Receipt:
    """Release the signed-in customer's pending reservation."""
    return service.transition(db, oid, "cancelled", customer_id=user.id)
