from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.auth.router import require_admin
from app.catalog.schemas import Id, Page
from app.db import get_session
from app.orders import service as orders
from app.orders.schemas import Receipt

from . import service
from .schemas import Access, Comment, Customer, Dashboard, Visibility

router = APIRouter(
    prefix="/admin", tags=["Administration"], dependencies=[Depends(require_admin)]
)
DB = Annotated[Session, Depends(get_session)]


@router.get("/dashboard")
def dashboard(db: DB, days: Literal["7", "30", "90"] = "7") -> Dashboard:
    """Summarize sales and current operations."""
    return service.dashboard(db, int(days))


@router.get("/products")
def inventory(
    db: DB,
    q: Annotated[str, Query(max_length=100)] = "",
    low: bool = False,
    page: Annotated[int, Query(ge=1, le=1000000)] = 1,
) -> Page:
    """Search inventory and optionally restrict it to active low stock."""
    return service.inventory(db, q.strip(), low, page)


@router.get("/orders/{oid}")
def order(db: DB, oid: Id) -> Receipt:
    """Read the shipping address and lines for fulfillment."""
    return orders.detail(db, None, oid)


PageNumber = Annotated[int, Query(ge=1, le=1000000)]


@router.get("/users")
def customers(
    db: DB, page: PageNumber = 1, q: Annotated[str, Query(max_length=254)] = ""
) -> list[Customer]:
    """Find customer accounts by email."""
    return service.customers(db, q.strip(), page)


@router.put("/users/{uid}", status_code=204)
def access(db: DB, uid: Id, body: Access) -> None:
    """Suspend or restore a customer account."""
    service.access(db, uid, body.blocked)


@router.get("/reviews")
def comments(db: DB, page: PageNumber = 1, hidden: bool | None = None) -> list[Comment]:
    """List reviews by visibility."""
    return service.comments(db, page, hidden)


@router.put("/reviews/{rid}", status_code=204)
def moderate(db: DB, rid: Id, body: Visibility) -> None:
    """Hide or restore a review and its rating."""
    service.moderate(db, rid, body.hidden)
