from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Category, Product, Review, SavedAddress, Wish


def addresses(db: Session, uid: int) -> list[SavedAddress]:
    """Fetch personal addresses newest first."""
    return list(
        db.scalars(
            select(SavedAddress)
            .where(SavedAddress.user_id == uid)
            .order_by(SavedAddress.id.desc())
        )
    )


def address(db: Session, uid: int, aid: int) -> SavedAddress | None:
    """Scope mutations to one address book."""
    return db.scalar(
        select(SavedAddress)
        .where(SavedAddress.user_id == uid, SavedAddress.id == aid)
        .with_for_update()
    )


def reviews(db: Session, uid: int) -> list[tuple[Review, str]]:
    """Include the product name without per-review queries."""
    return [
        (r, n)
        for r, n in db.execute(
            select(Review, Product.name)
            .join(Product)
            .where(Review.user_id == uid)
            .order_by(Review.id.desc())
        )
    ]


def wishlist(db: Session, uid: int) -> list[tuple[Product, Category]]:
    """Hide archived products and include current prices."""
    rows = db.execute(
        select(Product, Category)
        .join(Category, Category.id == Product.category_id)
        .join(Wish, Wish.product_id == Product.id)
        .where(Wish.user_id == uid, Product.active.is_(True))
        .order_by(Product.name, Product.id)
    )
    return [(p, c) for p, c in rows]


def wish(db: Session, uid: int, pid: int) -> Wish | None:
    """Use the composite owner and product key."""
    return db.get(Wish, (uid, pid))
