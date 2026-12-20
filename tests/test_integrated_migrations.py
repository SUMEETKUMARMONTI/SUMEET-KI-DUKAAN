"""Verify the upgrade paths with real Alembic revisions in isolated databases."""

from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text

from app import db


@pytest.mark.parametrize("start", ["0005", "0006", "0007", "0008"])
def test_merge_upgrade(
    start: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Keep pending OTPs, legacy access, saved addresses and suspended accounts."""
    engine = create_engine(f"sqlite:///{tmp_path/'upgrade.db'}")
    monkeypatch.setattr(db, "engine", engine)
    config = Config("alembic.ini")
    command.upgrade(config, start)
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO users (email,role,password_hash) VALUES ('buyer@example.com','customer','unused')"
            )
        )
        if start == "0006":
            conn.execute(
                text(
                    "UPDATE users SET otp_digest='pending',otp_sent_at=123,otp_attempts=3"
                )
            )
        if start in {"0007", "0008"}:
            conn.execute(
                text(
                    "INSERT INTO saved_addresses (user_id,shipping_address) VALUES (1,'Market Street')"
                )
            )
        if start == "0008":
            conn.execute(text("UPDATE users SET blocked=TRUE"))
        conn.execute(
            text(
                "INSERT INTO orders (user_id,status,shipping_address,total_cents) VALUES (1,'paid','Test street',250)"
            )
        )
        conn.execute(text("INSERT INTO confirmations (order_id) VALUES (1)"))
    command.upgrade(config, "head")
    command.upgrade(config, "head")
    with engine.begin() as conn:
        assert conn.execute(
            text("SELECT version_num FROM alembic_version")
        ).scalars().all() == ["0011"]
        assert (
            conn.scalar(text("SELECT held FROM confirmations WHERE sent_at IS NULL"))
            == 1
        )
        row = conn.execute(text("SELECT * FROM users")).mappings().one()
        assert bool(row["blocked"]) == (start == "0008")
        assert bool(row["is_verified"]) == (start != "0006")
        if start == "0006":
            assert (row["otp_digest"], row["otp_sent_at"], row["otp_attempts"]) == (
                "pending",
                123,
                3,
            )
        if start in {"0007", "0008"}:
            assert (
                conn.scalar(text("SELECT shipping_address FROM saved_addresses"))
                == "Market Street"
            )
        conn.execute(
            text(
                "INSERT INTO users (email,role,password_hash) VALUES ('new@example.com','customer','unused')"
            )
        )
        assert (
            conn.scalar(
                text("SELECT is_verified FROM users WHERE email='new@example.com'")
            )
            == 0
        )
    engine.dispose()
