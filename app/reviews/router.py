from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.auth.router import require_customer
from app.catalog.schemas import Id
from app.db import get_session
from app.models import User

from . import service
from .schemas import PublicReview, Reviews, Submission

router = APIRouter(prefix="/products/{pid}/reviews", tags=["Reviews"])
DB = Annotated[Session, Depends(get_session)]


@router.get("")
def listing(
    db: DB, pid: Id, page: Annotated[int, Query(ge=1, le=1000000)] = 1
) -> Reviews:
    """List public ratings and verified buyer comments."""
    return service.listing(db, pid, page)


@router.post("", status_code=201)
def publish(
    db: DB, pid: Id, user: Annotated[User, Depends(require_customer)], body: Submission
) -> PublicReview:
    """Review an item after delivery."""
    return service.publish(db, user.id, pid, body)
