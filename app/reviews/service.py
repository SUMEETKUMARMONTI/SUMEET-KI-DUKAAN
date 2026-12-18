from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.catalog.repository import product
from app.models import Review

from . import repository as repo
from .schemas import PublicReview, Reviews, Submission


def _active(db: Session, pid: int) -> None:
    p = product(db, pid)
    if not p or not p.active:
        raise HTTPException(404, "Product not found")


def listing(db: Session, pid: int, page: int) -> Reviews:
    """Expose comments without customer identifiers."""
    _active(db, pid)
    total, avg, rows = repo.listing(db, pid, page)
    return Reviews(
        total=total, average=avg, items=[PublicReview.model_validate(r) for r in rows]
    )


def publish(db: Session, uid: int, pid: int, body: Submission) -> PublicReview:
    """Allow one review per verified buyer, including repeat customers."""
    _active(db, pid)
    if not repo.delivered(db, uid, pid):
        raise HTTPException(
            403, "Only buyers with a delivered order can review this item."
        )
    review = Review(user_id=uid, product_id=pid, **body.model_dump())
    try:
        repo.insert(db, review)
        result = PublicReview.model_validate(review)
        db.commit()
        return result
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "You already reviewed this item.") from exc
