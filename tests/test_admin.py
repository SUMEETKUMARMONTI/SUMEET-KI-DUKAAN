from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlalchemy.orm import Session

from app.auth.router import get_current_user
from app.main import app
from app.models import Order, Product, User

from .test_orders import address


def _admin() -> None:
    app.dependency_overrides[get_current_user] = lambda: User(id=2, role="admin")


def test_access(shop: tuple[TestClient, Engine]) -> None:
    """Protect every new admin read, even if the ID is known."""
    c, _ = shop
    for path in ["admin/dashboard", "admin/products", "admin/orders/1"]:
        assert c.get(path).status_code == 403
    _admin()
    assert c.get("admin/dashboard?days=31").status_code == 422
    assert c.get("admin/orders/1").status_code == 404
    data = c.get("admin/dashboard").json()
    assert data["sales_cents"] == data["orders"] == 0
    assert data["customers"] == 2 and data["low_stock"] == 2


def test_metrics(shop: tuple[TestClient, Engine]) -> None:
    """Exclude unsettled and refunded orders and respect date ranges."""
    c, engine = shop
    with Session(engine) as db:
        for status in [
            "paid",
            "shipped",
            "delivered",
            "pending",
            "cancelled",
            "refunded",
        ]:
            db.add(
                Order(
                    user_id=1,
                    total_cents=900,
                    shipping_address="Example",
                    status=status,
                )
            )
        db.add(
            Order(
                user_id=1,
                total_cents=100,
                shipping_address="Example",
                status="delivered",
                created_at=datetime.now(UTC) - timedelta(days=15),
            )
        )
        db.commit()
    _admin()
    data = c.get("admin/dashboard").json()
    assert len(data["daily"]) == 7 and data["sales_cents"] == 2700
    assert len(c.get("admin/orders?status=paid").json()) == 1
    assert c.get("admin/orders?status=unknown").status_code == 422
    assert data["orders"] == 7 and data["pending"] == data["awaiting_shipment"] == 1
    assert sum(day["purchases"] for day in data["daily"]) == 3
    assert c.get("admin/dashboard?days=30").json()["sales_cents"] == 2800
    assert c.get("admin/orders/1").json()["shipping_address"] == "Example"


def test_inventory(shop: tuple[TestClient, Engine]) -> None:
    """Reject stale inventory edits and allow archived product recovery."""
    c, engine = shop
    _admin()
    item = c.get("admin/products?q=Title%201").json()["items"][0]
    with Session(engine) as db:
        db.get(Product, 1).slug = "unique-test-slug"
        db.commit()
    assert c.get("admin/products?q=UNIQUE-TEST").json()["total"] == 1
    assert c.get("admin/products?q=%25").json()["total"] == 0
    body = {k: v for k, v in item.items() if k not in {"id", "category"}}
    with Session(engine) as db:
        db.get(Product, 1).stock = 4
        db.commit()
    assert c.put("products/1?expected_stock=5", json=body).status_code == 409
    assert c.get("products/1").json()["stock"] == 4
    assert c.delete("products/1").status_code == 204
    assert c.get("products/1").status_code == 404
    archived = c.get("admin/products?q=unique-test-slug").json()["items"]
    assert len(archived) == 1 and archived[0]["active"] is False
    assert c.get("admin/products?low=true").json()["total"] == 1
    assert c.get("admin/products").json()["total"] == 2
    assert c.put("products/1?expected_stock=4", json=body).status_code == 200


def test_reviews(shop: tuple[TestClient, Engine]) -> None:
    """Require a delivered line, protect identity and limit repeat reviews."""
    c, engine = shop
    path = "products/1/reviews"
    body = {"rating": 4, "body": "Comfortable grip"}
    assert c.post(path, json=body).status_code == 403
    assert c.post(path, json={**body, "rating": 6}).status_code == 422
    assert c.post(path, json={**body, "user_id": 2}).status_code == 422
    c.post("cart/items", json={"product_id": 1, "quantity": 1})
    c.post("checkout", json=address)
    assert c.post(path, json=body).status_code == 403
    with Session(engine) as db:
        db.get(Order, 1).status = "delivered"
        db.commit()
    assert c.post("products/2/reviews", json=body).status_code == 403
    assert c.post(path, json=body).status_code == 201
    assert c.post(path, json=body).status_code == 409
    _admin()
    assert c.post(path, json=body).status_code == 403
    app.dependency_overrides.pop(get_current_user)
    assert c.post(path, json=body).status_code == 401
    data = c.get(path).json()
    assert data["total"] == 1 and data["average"] == 4
    assert set(data["items"][0]) == {"rating", "body", "id", "created_at"}


def test_moderation(shop: tuple[TestClient, Engine]) -> None:
    """Keep hidden reviews out of both public comments and ratings."""
    from app.models import Review

    c, engine = shop
    with Session(engine) as db:
        db.add_all(
            [
                Review(id=i, user_id=i, product_id=1, rating=i, body="Feedback")
                for i in [1, 2]
            ]
        )
        db.commit()
    for route, key in [("admin/reviews", "hidden"), ("admin/users", "blocked")]:
        assert c.get(route).status_code == 403
        assert c.put(route + "/1", json={key: True}).status_code == 403
    _admin()
    path = "admin/reviews"
    assert c.get(path + "?page=2").json() == []
    assert c.get(path).json()[0]["product"] == "Title 1"
    assert c.put(path + "/99", json={"hidden": True}).status_code == 404
    assert c.put(path + "/1", json={"hidden": "yes"}).status_code == 422
    assert c.put(path + "/1", json={"hidden": True}).status_code == 204
    assert [r["id"] for r in c.get(path + "?hidden=true").json()] == [1]
    public = "products/1/reviews"
    data = c.get(public).json()
    assert data["total"] == 1 and data["average"] == 2 and data["items"][0]["id"] == 2
    assert c.put(path + "/1", json={"hidden": False}).status_code == 204
    assert c.get(public).json()["average"] == 1.5
