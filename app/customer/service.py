from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.auth.repository import owner
from app.catalog import repository as catalog
from app.catalog.schemas import ProductView
from app.catalog.service import product_view
from app.models import SavedAddress, User, Wish

from . import repository as repo
from .schemas import Address, Feedback, Panel


def _user(db: Session, uid: int, lock: bool = True) -> User:
    user = owner(db, uid, lock)
    if user is None:
        raise HTTPException(404, "Customer not found")
    return user


def panel(db: Session, uid: int) -> Panel:
    """Return only customer-facing account data."""
    return Panel(
        display_name=_user(db, uid, False).display_name or "",
        addresses=[
            Address.model_validate(a, from_attributes=True)
            for a in repo.addresses(db, uid)
        ],
        reviews=[
            Feedback(
                product_name=n, product_id=r.product_id, rating=r.rating, body=r.body
            )
            for r, n in repo.reviews(db, uid)
        ],
    )


def rename(db: Session, uid: int, name: str) -> None:
    """Update the display name without changing the login identity."""
    _user(db, uid).display_name = name
    db.commit()


def save_address(
    db: Session, uid: int, value: str | None, aid: int | None = None
) -> None:
    """Serialize address book edits without modifying order snapshots."""
    _user(db, uid)
    if aid is None:
        if len(repo.addresses(db, uid)) >= 20:
            raise HTTPException(409, "Address book is full (20 addresses)")
        row = SavedAddress(user_id=uid)
        db.add(row)
    else:
        row_found = repo.address(db, uid, aid)
        if not row_found:
            raise HTTPException(404, "Address not found")
        row = row_found
    if value is None:
        db.delete(row)
    else:
        row.shipping_address = value
    db.commit()


def wishlist(db: Session, uid: int) -> list[ProductView]:
    """Batch gallery reads for saved items."""
    rows = repo.wishlist(db, uid)
    images = catalog.images(db, [p.id for p, _ in rows])
    return [product_view(p, c, images[p.id]) for p, c in rows]


def set_wish(db: Session, uid: int, pid: int, saved: bool) -> None:
    """Serialize idempotent changes per owner."""
    _user(db, uid)
    item = repo.wish(db, uid, pid)
    if saved:
        product = catalog.product(db, pid)
        if not product or not product.active:
            raise HTTPException(404, "Product not found")
        if not item:
            db.add(Wish(user_id=uid, product_id=pid))
    elif item:
        db.delete(item)
    db.commit()
