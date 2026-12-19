from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session

from app.auth.router import get_current_user
from app.main import app, get_session
from app.models import Base, User
from app.seed import seed

products = "/api/v1/products"
categories = "/api/v1/categories"


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    """Seed a disposable catalog twice to verify repeatability."""
    engine = create_engine(f"sqlite:///{tmp_path/'store.db'}")
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        assert seed(db) == 50
        assert seed(db) == 0

    def session() -> Iterator[Session]:
        with Session(engine) as db:
            yield db

    app.dependency_overrides[get_session] = session
    try:
        with TestClient(app) as c:
            yield c
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def test_search(client: TestClient) -> None:
    """Combine price, category, text and availability filters."""
    assert len(client.get(categories).json()) == 5
    result = client.get(
        products,
        params=dict(
            q="COFFEE",
            category="kitchen",
            min_price=156000,
            max_price=156000,
            in_stock=True,
        ),
    ).json()
    assert result["total"] == 1
    assert result["items"][0]["name"] == "Pour Over Dripper"
    assert client.get(products, params={"q": "%"}).json()["total"] == 1
    assert client.get(products + "?in_stock=false").json()["total"] == 5
    for invalid in [
        "min_price=12&max_price=1",
        "page_size=101",
        "sort=drop",
        "page=0",
        "unexpected=x",
    ]:
        assert client.get(products + "?" + invalid).status_code == 422


def test_pages(client: TestClient) -> None:
    """Check stable ordering across price ties and page boundaries."""
    rows = []
    for page in range(1, 6):
        data = client.get(products + f"?page={page}&page_size=10&sort=price_asc").json()
        assert data["total"] == 50
        rows.extend((p["price_cents"], p["id"]) for p in data["items"])
    assert len(set(rows)) == 50 and rows == sorted(rows)


def test_queries(client: TestClient) -> None:
    """Count SQL statements for small and large pages."""
    statements = []

    def record(*args: object) -> None:
        statements.append(args[2])

    for db in app.dependency_overrides[get_session]():
        event.listen(db.get_bind(), "before_cursor_execute", record)
        for size in [1, 50]:
            statements.clear()
            assert (
                len(client.get(products + f"?page_size={size}").json()["items"]) == size
            )
            assert len(statements) == 3


def test_admin(client: TestClient) -> None:
    """Enforce roles, image order, uniqueness and archival."""
    category = {"name": "Books", "slug": "books"}
    assert client.post(categories, json=category).status_code == 401
    app.dependency_overrides[get_current_user] = lambda: User(role="customer")
    assert client.delete(products + "/1").status_code == 403
    app.dependency_overrides[get_current_user] = lambda: User(role="admin")
    cid = client.post(categories, json=category).json()["id"]
    path = f"{categories}/{cid}"
    assert client.put(path, json={**category, "name": "Reading"}).status_code == 200
    assert client.delete(path).status_code == 204
    item = dict(
        category_id=1,
        name="Headset",
        slug="headset",
        price_cents=500,
        description="Test headset",
        stock=2,
        images=["https://example.com/b", "https://example.com/a"],
    )
    assert (
        client.post(products, json={**item, "images": ["javascript:bad"]}).status_code
        == 422
    )
    created = client.post(products, json=item)
    assert created.status_code == 201
    url = products + "/" + str(created.json()["id"])
    assert client.get(url).json()["images"] == item["images"]
    assert client.post(products, json=item).status_code == 409
    assert client.delete(categories + "/1").status_code == 409
    item["images"].reverse()
    assert client.put(url, json=item).status_code == 200
    assert client.get(url).json()["images"] == item["images"]
    assert client.delete(url).status_code == 204
    assert client.get(url).status_code == 404
    assert client.get(products).json()["total"] == 50
