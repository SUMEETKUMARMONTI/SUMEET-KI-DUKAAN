from email.message import EmailMessage
from pathlib import Path
from secrets import token_urlsafe
from unittest.mock import Mock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError

from app import mail, main
from app.auth import router
from app.db import Settings, settings
from app.hosted import build_app


def test_hosted_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    """Reject implicit signing keys, partial payments and live credentials."""
    for key in (
        "ADMIN_SECRET_KEY",
        "JWT_SECRET",
        "STRIPE_SECRET_KEY",
        "STRIPE_WEBHOOK_SECRET",
        "RESEND_API_KEY",
        "EMAIL_FROM",
    ):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("SHOP_HOSTED", "true")
    monkeypatch.setenv("DATABASE_URL", "postgres://shop@internal/store")
    monkeypatch.setenv("REDIS_URL", "redis://cache:6379")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)
    monkeypatch.setenv("JWT_SECRET", token_urlsafe(48))
    for key in ("", token_urlsafe(9), " " * 20):
        monkeypatch.setenv("ADMIN_SECRET_KEY", key)
        with pytest.raises(ValidationError, match="ADMIN_SECRET_KEY"):
            Settings(_env_file=None)
    monkeypatch.setenv("ADMIN_SECRET_KEY", token_urlsafe(32))
    assert Settings(_env_file=None).database_url.startswith("postgresql+psycopg://")
    for key in ["sk_live_", "sk_test_"]:
        monkeypatch.setenv("STRIPE_SECRET_KEY", key + token_urlsafe())
        with pytest.raises(ValidationError):
            Settings(_env_file=None)


def test_hosted_storefront(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Check static mounting, route priority and browser headers without a worker."""
    (tmp_path / "index.html").write_text("SUMEET KI DUKAAN")
    stub = FastAPI()

    @stub.get("/api/sample")
    def sample() -> dict[str, bool]:
        return {"ok": True}

    monkeypatch.setattr(main, "app", stub)
    client = TestClient(build_app(tmp_path))
    assert client.get("/").text == "SUMEET KI DUKAAN"
    assert client.get("/").headers["cache-control"] == "no-cache"
    for path in ("/signup", "/admin/signup", "/login", "/admin/login", "/verify-email"):
        assert client.get(path).text == "SUMEET KI DUKAAN"
        assert client.get(path).headers["cache-control"] == "no-cache"
        assert client.get(path + "/").text == "SUMEET KI DUKAAN"
    assert client.get("/api/missing").status_code == 404
    response = client.get("/api/sample")
    assert response.json() == {"ok": True}
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-frame-options"] == "DENY"


def test_hosted_mail(monkeypatch: pytest.MonkeyPatch) -> None:
    """Exercise HTTPS delivery with an isolated provider stub."""
    monkeypatch.setattr(settings, "resend_api_key", SecretStr(token_urlsafe()))
    monkeypatch.setattr(settings, "email_from", "store@example.com")
    send = Mock()
    monkeypatch.setattr(mail.httpx, "post", send)
    msg = EmailMessage()
    msg["Subject"] = "Demo"
    msg["To"] = "user@example.com"
    msg.set_content("hello")
    mail.send_hosted(msg)
    assert send.call_args.kwargs["json"]["to"] == ["user@example.com"]


def test_hosted_quota(monkeypatch: pytest.MonkeyPatch) -> None:
    """Use the edge address instead of a client-supplied prefix."""
    monkeypatch.setattr(settings, "shop_hosted", True)
    counter = Mock(return_value=1)
    monkeypatch.setattr(router.cache, "eval", counter)
    with TestClient(main.app) as c:
        c.post(
            "/api/v1/auth/login",
            json={},
            headers={"X-Forwarded-For": "203.0.113.2, 192.0.2.1"},
        )
        assert counter.call_args.args[2] == "auth:192.0.2.1:/api/v1/auth/login"
