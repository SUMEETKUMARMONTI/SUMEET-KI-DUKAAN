from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.auth.router import get_current_user
from app.main import app, get_session
from app.models import Base, User

from .factories import CategoryFactory, ProductFactory, UserFactory


def setup_shop(engine: Engine) -> None:
    """Build deterministic inventory shared by HTTP and concurrency tests."""
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        db.add_all([UserFactory(id=i) for i in (1, 2)])
        db.add(CategoryFactory(id=1, name="Books"))
        db.flush()
        db.add_all(
            [
                ProductFactory(
                    id=i,
                    category_id=1,
                    name=f"Title {i}",
                    stock=5 if i == 1 else 1,
                    price_cents=250 * i,
                )
                for i in (1, 2)
            ]
        )
        db.commit()


@pytest.fixture
def shop(tmp_path: Path) -> Iterator[tuple[TestClient, Engine]]:
    """Isolate each test and simulate an authenticated customer."""
    engine = create_engine(f"sqlite:///{tmp_path/'shop.db'}")
    setup_shop(engine)

    def session() -> Iterator[Session]:
        with Session(engine) as db:
            yield db

    app.dependency_overrides[get_session] = session
    app.dependency_overrides[get_current_user] = lambda: User(id=1, role="customer")
    try:
        with TestClient(app, base_url="http://testserver/api/v1/") as client:
            yield client, engine
    finally:
        app.dependency_overrides.clear()
        engine.dispose()
