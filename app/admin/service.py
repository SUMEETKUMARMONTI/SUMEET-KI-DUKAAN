from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.catalog.schemas import Page
from app.catalog.service import product_page

from . import repository as repo
from .schemas import Daily, Dashboard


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
