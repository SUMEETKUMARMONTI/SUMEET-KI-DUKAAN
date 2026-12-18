import os
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.main import app, get_session


def test_foundation(tmp_path: Path) -> None:
    """Exercise migrations and HTTP readiness on a disposable database."""
    url = f"sqlite:///{tmp_path / 'test.db'}"

    def migrate(*args: str) -> None:
        subprocess.run(
            [sys.executable, "-m", "alembic", *args],
            env={**os.environ, "DATABASE_URL": url},
            check=True,
        )

    engine = create_engine(url)
    with Session(engine) as session, TestClient(app) as client:
        app.dependency_overrides[get_session] = lambda: session
        try:
            assert client.get("/health").status_code == 503
            session.rollback()
            migrate("upgrade", "head")
            migrate("check")
            assert client.get("/api/v1/health").json() == {"status": "ok"}
            assert client.get("/missing").json()["error"]["status"] == 404
            with pytest.raises(IntegrityError, match="stock"):
                session.execute(
                    text(
                        "INSERT INTO products(category_id,name,slug,description,price_cents,stock,active) VALUES (1,'a','a','a',100,-1,true)"
                    )
                )
            session.rollback()
        finally:
            app.dependency_overrides.clear()
    engine.dispose()
    migrate("downgrade", "base")
    assert set(inspect(engine).get_table_names()) <= {"alembic_version"}
    engine.dispose()
