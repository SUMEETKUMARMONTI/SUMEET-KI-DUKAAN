from collections.abc import Iterator
from contextlib import contextmanager

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import CartItem, Order, OrderItem, Product
from app.payments import gateway

from . import repository as repo
from .schemas import Basket, CartLine, Line, Receipt, Summary


@contextmanager
def _transaction(db: Session) -> Iterator[None]:
    # Authentication may have already opened the session transaction.
    try:
        yield
        db.commit()
    except Exception:
        db.rollback()
        raise


def basket(db: Session, uid: int) -> Basket:
    """Reprice the cart and flag items that can no longer be purchased."""
    items = [
        CartLine(
            product_id=p.id,
            product_name=p.name,
            unit_price_cents=p.price_cents,
            quantity=i.quantity,
            available=p.active and p.stock >= i.quantity,
        )
        for i, p in repo.contents(db, uid)
    ]
    return Basket(
        items=items, total_cents=sum(i.quantity * i.unit_price_cents for i in items)
    )


def _check(p: Product, quantity: int) -> None:
    if not p.active or p.stock < quantity or quantity > 999:
        raise HTTPException(409, f"Requested quantity unavailable for product {p.id}")


def change(
    db: Session, uid: int, pid: int, quantity: int | None, add: bool = False
) -> Basket:
    """Increment, replace or remove a line without holding inventory."""
    with _transaction(db):
        cart = repo.lock_cart(db, uid)
        line = repo.item(db, cart.id, pid)
        if not add and line is None:
            raise HTTPException(404, "Cart item not found")
        if quantity is None:
            db.delete(line)
        else:
            p = repo.product(db, pid)
            if not p or not p.active:
                raise HTTPException(404, "Product not found")
            if add and line:
                quantity += line.quantity
            _check(p, quantity)
            if line:
                line.quantity = quantity
            else:
                repo.save(
                    db, CartItem(cart_id=cart.id, product_id=pid, quantity=quantity)
                )
        db.flush()
        return basket(db, uid)


def _receipt(db: Session, order: Order) -> Receipt:
    return Receipt(
        **Summary.model_validate(order).model_dump(),
        shipping_address=order.shipping_address,
        items=[Line.model_validate(row) for row in repo.lines(db, order.id)],
    )


def checkout(db: Session, uid: int, address: str) -> Receipt:
    """Reserve inventory and persist a pending order in one transaction."""
    with _transaction(db):
        cart = repo.lock_cart(db, uid)
        rows = repo.contents(db, uid, lock=True)
        if not rows:
            raise HTTPException(409, "Cart is empty")
        total = 0
        for i, p in rows:
            _check(p, i.quantity)
            total += i.quantity * p.price_cents
        if total > 2147483647:
            raise HTTPException(409, "Order total exceeds supported limit")
        order = Order(
            user_id=uid, status="pending", shipping_address=address, total_cents=total
        )
        repo.save(db, order)
        db.flush()
        for i, p in rows:
            p.stock -= i.quantity
            repo.save(
                db,
                OrderItem(
                    order_id=order.id,
                    product_id=p.id,
                    product_name=p.name,
                    unit_price_cents=p.price_cents,
                    quantity=i.quantity,
                ),
            )
        repo.clear(db, cart.id)
        return _receipt(db, order)


def history(
    db: Session, uid: int | None, page: int, size: int, status: str | None = None
) -> list[Summary]:
    """Return summaries without fetching every order's lines."""
    return [
        Summary.model_validate(o) for o in repo.history(db, uid, page, size, status)
    ]


def detail(db: Session, uid: int | None, oid: int) -> Receipt:
    """Return the same error for foreign and missing orders."""
    order = repo.order(db, oid, uid)
    if not order:
        raise HTTPException(404, "Order not found")
    return _receipt(db, order)


def transition(
    db: Session, oid: int, status: str, *, customer_id: int | None = None
) -> Receipt:
    """Restrict fulfillment to paid orders and restore cancelled stock once."""
    with _transaction(db):
        order = repo.order(db, oid, None)
        if not order or (customer_id is not None and order.user_id != customer_id):
            raise HTTPException(404, "Order not found")
        allowed = {"pending": "cancelled", "paid": "shipped", "shipped": "delivered"}
        if allowed.get(order.status) != status or (
            customer_id is not None and status != "cancelled"
        ):
            raise HTTPException(409, "Invalid order transition")
        if status == "cancelled":
            if order.payment_intent_id:
                gateway.cancel(order.payment_intent_id)
            restore(db, order)
        order.status = status
        return _receipt(db, order)


def restore(db: Session, order: Order) -> None:
    """Return reserved units after locking and validating a pending order."""
    amounts = {i.product_id: i.quantity for i in repo.lines(db, order.id)}
    for p in repo.inventory(db, list(amounts)):
        if p.stock + amounts[p.id] > 2147483647:
            raise HTTPException(409, "Stock exceeds supported limit")
        p.stock += amounts[p.id]
