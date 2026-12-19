from datetime import UTC, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.auth.repository import owner, revoke
from app.catalog.schemas import Page
from app.catalog.service import product_page

from . import repository as repo
from .schemas import Comment, Customer, Daily, Dashboard


def dashboard(db: Session, days: int) -> Dashboard:
    """Fill empty dates so chart intervals stay uniform."""
    start = datetime.now(UTC).replace(
        hour=0, minute=0, second=0, microsecond=0
    ) - timedelta(days=days - 1)
    rows = repo.daily(db, start)
    dates = [start.date() + timedelta(days=i) for i in range(days)]
    daily = [rows.get(str(d), Daily(day=d, sales_cents=0, purchases=0)) for d in dates]
    return Dashboard(
        **repo.metrics(db), daily=daily, sales_cents=sum(d.sales_cents for d in daily)
    )


def inventory(db: Session, q: str, low: bool, page: int) -> Page:
    """Reuse the catalog gallery batch loader for administrative pages."""
    total, rows = repo.inventory(db, q, low, page)
    return product_page(db, rows, total, page, 12)


def customers(db: Session, q: str, page: int) -> list[Customer]:
    """Return a limited account projection."""
    return [
        Customer.model_validate(u, from_attributes=True)
        for u in repo.customers(db, q, page)
    ]


def access(db: Session, uid: int, blocked: bool) -> None:
    """Revoke all device and recovery grants while holding the account lock."""
    user = owner(db, uid, True)
    if not user or user.role != "customer":
        raise HTTPException(404, "Customer not found")
    user.blocked = blocked
    if blocked:
        revoke(db, uid)
    db.commit()


def comments(db: Session, page: int, hidden: bool | None) -> list[Comment]:
    """Include hidden reviews for restoration."""
    return [
        Comment(id=r.id, product=p, rating=r.rating, body=r.body, hidden=r.hidden)
        for r, p in repo.comments(db, page, hidden)
    ]


def moderate(db: Session, rid: int, hidden: bool) -> None:
    """Change visibility while preserving the original feedback."""
    review = repo.review(db, rid)
    if not review:
        raise HTTPException(404, "Review not found")
    review.hidden = hidden
    db.commit()
