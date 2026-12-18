from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.auth.router import require_admin
from app.catalog.schemas import Id, Page
from app.db import get_session
from app.orders import service as orders
from app.orders.schemas import Receipt

from . import service
from .schemas import Dashboard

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
