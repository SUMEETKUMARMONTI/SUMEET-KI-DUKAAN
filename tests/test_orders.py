import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from app.auth.router import get_current_user
from app.main import app
from app.models import CartItem, Order, Product, User
from app.orders import repository, service

from .conftest import setup_shop

address = {"shipping_address": "12 Market Street, Pune"}


def test_cart(shop: tuple[TestClient, Engine]) -> None:
    """Cart edits persist and never trust quantity or price overrides."""
    c, engine = shop
    line = {"product_id": 1, "quantity": 2}
    assert c.post("cart/items", json={**line, "price_cents": 1}).status_code == 422
    assert c.post("cart/items", json=line).json()["total_cents"] == 500
    assert c.post("cart/items", json=line).json()["total_cents"] == 1000
    assert c.post("cart/items", json=line).status_code == 409
    assert c.put("cart/items/1", json={"quantity": 0}).status_code == 422
    assert c.put("cart/items/1", json={"quantity": 3}).json()["total_cents"] == 750
    with Session(engine) as db:
        assert db.get(Product, 1).stock == 5
    assert c.delete("cart/items/1").json()["items"] == []
    assert c.post("checkout", json=address).status_code == 409


def test_checkout(shop: tuple[TestClient, Engine]) -> None:
    """Reprice at checkout, snapshot order lines and enforce ownership."""
    c, engine = shop
    c.post("cart/items", json={"product_id": 1, "quantity": 2})
    with Session(engine) as db:
        db.get(Product, 1).price_cents = 300
        db.commit()
    assert c.post("checkout", json={**address, "total_cents": 0}).status_code == 422
    order = c.post("checkout", json=address).json()
    assert order["status"] == "pending" and order["total_cents"] == 600
    assert c.get("cart").json()["items"] == []
    assert c.post("checkout", json=address).status_code == 409
    with Session(engine) as db:
        assert db.get(Product, 1).stock == 3
        db.get(Product, 1).price_cents = 700
        db.commit()
    assert c.get("orders/1").json()["items"][0]["unit_price_cents"] == 300
    assert len(c.get("orders").json()) == 1
    assert c.get("admin/orders").status_code == 403
    app.dependency_overrides[get_current_user] = lambda: User(id=2, role="customer")
    assert c.get("orders").json() == []
    assert c.get("orders/1").status_code == 404
    assert (
        c.put("admin/orders/1/status", json={"status": "cancelled"}).status_code == 403
    )


def test_status(shop: tuple[TestClient, Engine]) -> None:
    """Return inventory once and prevent payment bypass."""
    c, engine = shop
    c.post("cart/items", json={"product_id": 2, "quantity": 1})
    c.post("checkout", json=address)
    app.dependency_overrides[get_current_user] = lambda: User(id=2, role="admin")
    path = "admin/orders/1/status"
    assert c.put(path, json={"status": "paid"}).status_code == 422
    assert c.put(path, json={"status": "shipped"}).status_code == 409
    assert c.put(path, json={"status": "cancelled"}).status_code == 200
    assert c.put(path, json={"status": "cancelled"}).status_code == 409
    with Session(engine) as db:
        assert db.get(Product, 2).stock == 1


def test_rollback(
    shop: tuple[TestClient, Engine], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Fail after database writes and verify the entire transaction rolls back."""
    c, engine = shop
    c.post("cart/items", json={"product_id": 1, "quantity": 2})
    original = repository.clear

    def fail(db: Session, cid: int) -> None:
        original(db, cid)
        db.flush()
        raise RuntimeError("simulated failure")

    monkeypatch.setattr(repository, "clear", fail)
    with pytest.raises(RuntimeError, match="simulated failure"):
        c.post("checkout", json=address)
    assert c.get("cart").json()["total_cents"] == 500
    assert c.get("orders").json() == []
    with Session(engine) as db:
        assert db.get(Product, 1).stock == 5


@pytest.mark.skipif(
    not os.getenv("SHOP_TEST_POSTGRES"),
    reason="Set SHOP_TEST_POSTGRES for PostgreSQL locking",
)
@pytest.mark.integration
def test_last_unit() -> None:
    """Race two transactions on the final unit in a disposable schema."""
    schema = "race_" + uuid4().hex
    engine = create_engine(
        os.environ["SHOP_TEST_POSTGRES"],
        connect_args={"options": f"-csearch_path={schema}"},
    )
    with engine.begin() as conn:
        conn.execute(CreateSchema(schema))
    try:
        setup_shop(engine)
        for uid in (1, 2):
            with Session(engine) as db:
                service.change(db, uid, 2, 1, add=True)
        hits: list[int] = []
        barrier = Barrier(2, timeout=10)

        @event.listens_for(engine, "before_cursor_execute")
        def sync(*args: object) -> None:
            if "FOR UPDATE OF products" in str(args[2]):
                hits.append(barrier.wait())

        def buy(uid: int) -> int:
            with Session(engine) as db:
                try:
                    service.checkout(db, uid, address["shipping_address"])
                    return 201
                except HTTPException as exc:
                    return exc.status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            assert sorted(pool.map(buy, [1, 2])) == [201, 409]
        assert sorted(hits) == [0, 1]
        with Session(engine) as db:
            assert db.get(Product, 2).stock == 0
            assert db.scalar(select(func.count()).select_from(Order)) == 1
            assert db.scalar(select(func.count()).select_from(CartItem)) == 1
    finally:
        with engine.begin() as conn:
            conn.execute(DropSchema(schema, cascade=True))
        engine.dispose()


def test_mixed_cart(shop: tuple[TestClient, Engine]) -> None:
    """An unavailable item blocks the whole checkout without losing other lines."""
    c, engine = shop
    for pid in (1, 2):
        c.post("cart/items", json={"product_id": pid, "quantity": 1})
    with Session(engine) as db:
        db.get(Product, 2).active = False
        db.commit()
    assert c.post("checkout", json=address).status_code == 409
    assert [i["available"] for i in c.get("cart").json()["items"]] == [True, False]
    assert c.get("orders").json() == []
    with Session(engine) as db:
        assert db.get(Product, 1).stock == 5
    assert c.delete("cart/items/2").status_code == 200


def test_fulfillment(shop: tuple[TestClient, Engine]) -> None:
    """Simulate payment confirmation and enforce forward-only shipping."""
    c, engine = shop
    c.post("cart/items", json={"product_id": 1, "quantity": 1})
    c.post("checkout", json=address)
    with Session(engine) as db:
        db.get(Order, 1).status = "paid"
        db.commit()
    app.dependency_overrides[get_current_user] = lambda: User(id=2, role="admin")
    assert c.get("admin/orders").json()[0]["status"] == "paid"
    path = "admin/orders/1/status"
    for status, code in [
        ("delivered", 409),
        ("shipped", 200),
        ("delivered", 200),
        ("shipped", 409),
    ]:
        assert c.put(path, json={"status": status}).status_code == code


def test_customer_panel(shop: tuple[TestClient, Engine]) -> None:
    """Profile, feedback, addresses and persistent wishes are private."""
    from app.models import Review

    c, engine = shop
    with Session(engine) as db:
        db.add(Review(user_id=1, product_id=1, rating=5, body="Excellent"))
        db.commit()
    profile = "customer/profile"
    path = "customer/addresses"
    wish = "customer/wishlist"
    assert c.put(profile, json={"display_name": "  "}).status_code == 422
    assert (
        c.put(profile, json={"display_name": "Riya", "role": "admin"}).status_code
        == 422
    )
    assert c.put(profile, json={"display_name": "Riya"}).status_code == 204
    assert c.post(path, json=address).status_code == 204
    assert (
        c.put(path + "/1", json={"shipping_address": "New Pune address"}).status_code
        == 204
    )
    for _ in range(2):
        assert c.put(wish + "/1").status_code == 204
    assert c.put(wish + "/99").status_code == 404
    assert [p["id"] for p in c.get(wish).json()] == [1]
    panel = c.get("customer").json()
    assert panel["display_name"] == "Riya"
    assert panel["addresses"][0]["shipping_address"] == "New Pune address"
    assert panel["reviews"][0]["product_name"] == "Title 1"
    app.dependency_overrides[get_current_user] = lambda: User(id=2, role="customer")
    assert c.get("customer").json() == {
        "display_name": "",
        "addresses": [],
        "reviews": [],
    }
    assert c.delete(path + "/1").status_code == 404
    assert c.put(path + "/1", json=address).status_code == 404
    assert c.get(wish).json() == []
    app.dependency_overrides[get_current_user] = lambda: User(id=1, role="customer")
    assert c.delete(wish + "/1").status_code == 204
    assert c.get(wish).json() == []
    assert c.delete(path + "/1").status_code == 204
    assert c.get("customer").json()["addresses"] == []
    app.dependency_overrides[get_current_user] = lambda: User(id=2, role="admin")
    assert c.get("customer").status_code == 403


def test_customer_cancel(shop: tuple[TestClient, Engine]) -> None:
    """Only the owner can release pending stock and only once."""
    c, engine = shop
    for _ in range(2):
        c.post("cart/items", json={"product_id": 1, "quantity": 1})
        c.post("checkout", json=address)
    with Session(engine) as db:
        db.get(Order, 2).status = "paid"
        db.commit()
    app.dependency_overrides[get_current_user] = lambda: User(id=2, role="customer")
    path = "orders/1/cancel"
    assert c.post(path).status_code == 404
    app.dependency_overrides[get_current_user] = lambda: User(id=1, role="customer")
    assert c.post(path).json()["status"] == "cancelled"
    assert c.post(path).status_code == 409
    assert c.post("orders/2/cancel").status_code == 409
    with Session(engine) as db:
        assert db.get(Product, 1).stock == 4
