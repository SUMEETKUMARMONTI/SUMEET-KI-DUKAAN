"""Exercise signup locking using independent PostgreSQL connections."""

import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from app.auth import service
from app.auth.schemas import Signup, Verification
from app.models import Base, User


@pytest.mark.integration
@pytest.mark.skipif(
    not os.environ.get("SHOP_TEST_POSTGRES"), reason="Requires isolated PostgreSQL"
)
@pytest.mark.parametrize("action", ["verify", "wrong", "resend"])
def test_otp_race(action: str, monkeypatch: pytest.MonkeyPatch) -> None:
    """Competing attempts cannot reuse a code, lose a failure or double-send."""
    schema = "otp_" + uuid4().hex
    engine = create_engine(
        os.environ["SHOP_TEST_POSTGRES"],
        connect_args={"options": f"-csearch_path={schema}"},
    )
    with engine.begin() as conn:
        conn.execute(CreateSchema(schema))
    try:
        Base.metadata.create_all(engine)
        now = 1_800_000_000
        monkeypatch.setattr(service, "time", lambda: now)
        email = "race@example.com"
        with Session(engine) as db:
            _, code = service.register(
                db, Signup.model_validate({"email": email, "password": uuid4().hex})
            )
        now += 60
        if action == "wrong":
            code = f"{(int(code)+1)%1000000:06d}"
        body = Verification(email=email, code=code)
        barrier = Barrier(2, timeout=15)
        hits: list[int] = []

        @event.listens_for(engine, "before_cursor_execute")
        def sync(*args: object) -> None:
            if "FOR UPDATE" in str(args[2]):
                hits.append(barrier.wait())

        def attempt() -> int:
            with Session(engine) as db:
                try:
                    if action == "resend":
                        assert service.resend_code(db, email)
                        return 202
                    service.verify_email(db, body)
                    return 204
                except HTTPException as exc:
                    return exc.status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(attempt) for _ in range(2)]
            results = sorted(f.result() for f in futures)
        assert sorted(hits) == [0, 1]
        assert (
            results
            == {"verify": [204, 400], "wrong": [400, 400], "resend": [202, 429]}[action]
        )
        with Session(engine) as db:
            user = db.scalars(select(User)).one()
            assert user.is_verified == (action == "verify")
            assert user.otp_attempts == (2 if action == "wrong" else 0)
            assert (user.otp_digest is None) == user.is_verified
    finally:
        with engine.begin() as conn:
            conn.execute(DropSchema(schema, cascade=True))
        engine.dispose()
