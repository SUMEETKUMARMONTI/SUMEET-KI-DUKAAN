from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import AuthGrant, User


def by_email(db: Session, email: str) -> User | None:
    """Serialize authentication changes per account."""
    return db.scalar(select(User).where(User.email == email.lower()).with_for_update())


def owner(db: Session, uid: int, lock: bool) -> User | None:
    """Read the current role and optionally lock before modifying grants."""
    return db.get(User, uid, with_for_update=lock)


def grant(db: Session, sid: int) -> AuthGrant | None:
    """Load a session or reset record."""
    return db.get(AuthGrant, sid)


def revoke(db: Session, uid: int, kind: str | None = None) -> None:
    """Delete all grants or just those of one type."""
    stmt = delete(AuthGrant).where(AuthGrant.user_id == uid)
    db.execute(stmt.where(AuthGrant.kind == kind) if kind else stmt)


def save(db: Session, record: User | AuthGrant) -> None:
    """Obtain generated IDs without committing the service transaction."""
    db.add(record)
    db.flush()
