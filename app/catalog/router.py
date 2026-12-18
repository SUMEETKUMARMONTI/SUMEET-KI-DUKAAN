from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.auth.router import require_admin
from app.db import get_session

from . import service
from .schemas import (
    Amount,
    CategoryInput,
    CategoryView,
    Filters,
    Id,
    Page,
    ProductInput,
    ProductView,
)

router = APIRouter(tags=["Catalog"])
admin = [Depends(require_admin)]
DB = Annotated[Session, Depends(get_session)]


@router.get("/categories")
def categories(db: DB) -> list[CategoryView]:
    """List category names and filter slugs."""
    return service.categories(db)


@router.post("/categories", status_code=201, dependencies=admin)
def create_category(db: DB, body: CategoryInput) -> CategoryView:
    """Create a category as an administrator."""
    return service.save_category(db, body)


@router.put("/categories/{cid}", dependencies=admin)
def edit_category(db: DB, cid: Id, body: CategoryInput) -> CategoryView:
    """Replace a category."""
    return service.save_category(db, body, cid)


@router.delete("/categories/{cid}", status_code=204, dependencies=admin)
def remove_category(db: DB, cid: Id) -> None:
    """Delete an unused category."""
    service.remove_category(db, cid)


@router.get("/products")
def products(db: DB, filters: Annotated[Filters, Query()]) -> Page:
    """Search active items. Both inclusive price bounds use cents."""
    return service.browse(db, filters)


@router.get("/products/{pid}")
def detail(db: DB, pid: Id) -> ProductView:
    """Display a product with ordered image URLs."""
    return service.detail(db, pid)


@router.post("/products", status_code=201, dependencies=admin)
def create_product(db: DB, body: ProductInput) -> ProductView:
    """Publish or stage a product."""
    return service.save_product(db, body)


@router.put("/products/{pid}", dependencies=admin)
def edit_product(
    db: DB, pid: Id, body: ProductInput, expected_stock: Amount | None = None
) -> ProductView:
    """Replace all fields and images, including for archived products."""
    return service.save_product(db, body, pid, expected_stock)


@router.delete("/products/{pid}", status_code=204, dependencies=admin)
def archive(db: DB, pid: Id) -> None:
    """Archive an item while preserving order references."""
    service.archive(db, pid)
