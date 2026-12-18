from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import Cart, CartItem, Order, OrderItem, Product, User


def lock_cart(db: Session, uid: int) -> Cart:
    """Serialize same-user mutations even before the first cart exists."""
    db.execute(select(User.id).where(User.id == uid).with_for_update())
    cart = db.scalar(select(Cart).where(Cart.user_id == uid))
    if cart is None:
        cart = Cart(user_id=uid)
        db.add(cart)
        db.flush()
    return cart


def contents(
    db: Session, uid: int, lock: bool = False
) -> list[tuple[CartItem, Product]]:
    """Read current prices and optionally lock products in primary key order."""
    stmt = (
        select(CartItem, Product)
        .join(Cart, Cart.id == CartItem.cart_id)
        .join(Product, Product.id == CartItem.product_id)
        .where(Cart.user_id == uid)
        .order_by(Product.id)
    )
    if lock:
        stmt = stmt.with_for_update(of=Product).execution_options(
            populate_existing=True
        )
    return [(i, p) for i, p in db.execute(stmt)]


def item(db: Session, cid: int, pid: int) -> CartItem | None:
    """Look up one line in the caller's cart."""
    return db.scalar(
        select(CartItem).where(CartItem.cart_id == cid, CartItem.product_id == pid)
    )


def product(db: Session, pid: int) -> Product | None:
    """Read current availability without reserving stock."""
    return db.get(Product, pid)


def save(db: Session, row: CartItem | Order | OrderItem) -> None:
    """Stage a new order or line."""
    db.add(row)


def clear(db: Session, cid: int) -> None:
    """Empty the locked cart as part of checkout."""
    db.execute(delete(CartItem).where(CartItem.cart_id == cid))


def history(
    db: Session, uid: int | None, page: int, size: int, status: str | None = None
) -> list[Order]:
    """Restrict customer history to the authenticated owner."""
    stmt = select(Order)
    if status:
        stmt = stmt.where(Order.status == status)
    if uid is not None:
        stmt = stmt.where(Order.user_id == uid)
    return list(
        db.scalars(stmt.order_by(Order.id.desc()).offset((page - 1) * size).limit(size))
    )


def order(db: Session, oid: int, uid: int | None) -> Order | None:
    """Lock for admin updates or scope a read by owner."""
    stmt = select(Order).where(Order.id == oid)
    return db.scalar(
        stmt.with_for_update() if uid is None else stmt.where(Order.user_id == uid)
    )


def lines(db: Session, oid: int) -> list[OrderItem]:
    """Fetch immutable order snapshots."""
    return list(
        db.scalars(
            select(OrderItem)
            .where(OrderItem.order_id == oid)
            .order_by(OrderItem.product_id)
        )
    )


def inventory(db: Session, ids: list[int]) -> list[Product]:
    """Use the same lock ordering as checkout for stock returns."""
    return list(
        db.scalars(
            select(Product)
            .where(Product.id.in_(ids))
            .order_by(Product.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    )
