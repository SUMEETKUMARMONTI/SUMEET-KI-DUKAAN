import os
from unittest.mock import Mock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from redis import Redis, RedisError

from app import mail
from app.auth import router
from app.db import settings
from app.main import app


def _quota(
    monkeypatch: pytest.MonkeyPatch, store: Redis, path: str = "/api/v1/auth/login"
) -> None:
    host = uuid4().hex
    key = f"auth:{host}:{path}"
    monkeypatch.setattr(router, "cache", store)
    try:
        with TestClient(app, client=(host, 4000)) as client:
            for _ in range(10):
                response = client.post(path, json={"password": "sensitive-demo"})
                assert response.status_code == 422
                assert "sensitive-demo" not in response.text
            denied = client.post(path, json={})
            assert denied.status_code == 429 and denied.headers["Retry-After"] == "60"
            assert 0 < store.ttl(key) <= 60
            # Move past the boundary even when the fake clock has not ticked.
            assert store.expire(key, -1)
            assert store.exists(key) == 0
            assert client.post(path, json={}).status_code == 422
    finally:
        store.delete(key)
        store.close()


def test_local_quota(monkeypatch: pytest.MonkeyPatch) -> None:
    """Run the actual Lua counter without a network dependency."""
    from fakeredis import FakeRedis

    _quota(monkeypatch, FakeRedis())
    _quota(monkeypatch, FakeRedis(), "/api/v1/admin/signup")
    for action in ["verify-email", "resend-otp"]:
        _quota(monkeypatch, FakeRedis(), "/api/v1/auth/" + action)


@pytest.mark.integration
@pytest.mark.skipif(
    not os.environ.get("SHOP_TEST_REDIS"),
    reason="Set SHOP_TEST_REDIS to an isolated Redis service",
)
def test_redis_quota(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify quota expiry and Lua against Redis with a unique client key."""
    for action in ["login", "verify-email", "resend-otp"]:
        _quota(
            monkeypatch,
            Redis.from_url(os.environ["SHOP_TEST_REDIS"], socket_timeout=3),
            "/api/v1/auth/" + action,
        )


def test_outage(monkeypatch: pytest.MonkeyPatch) -> None:
    """Fail closed without revealing broker diagnostics."""
    monkeypatch.setattr(
        router.cache, "eval", Mock(side_effect=RedisError("internal-host"))
    )
    with TestClient(app) as c:
        response = c.post("/api/v1/auth/login", json={})
        assert response.status_code == 503 and "internal-host" not in response.text


def test_origins_and_authentication() -> None:
    """Check preflight and reject malformed credentials on private routes."""
    with TestClient(app) as c:
        for origin, expected in [
            (settings.cors_origin, 200),
            ("https://outside.invalid", 400),
        ]:
            res = c.options(
                "/api/v1/cart",
                headers={
                    "Origin": origin,
                    "Access-Control-Request-Method": "GET",
                    "Access-Control-Request-Headers": "authorization",
                },
            )
            assert res.status_code == expected
        for path in ["admin/dashboard", "cart", "orders", "auth/me"]:
            res = c.get("/api/v1/" + path, headers={"Authorization": "Bearer invalid"})
            assert (
                res.status_code == 401 and res.headers["www-authenticate"] == "Bearer"
            )


def test_mail_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    """A temporary SMTP outage must not expose reset codes in logs."""
    logger = Mock()
    monkeypatch.setattr(settings, "smtp_host", "mailpit")
    monkeypatch.setattr(mail, "SMTP", Mock(side_effect=OSError("connection lost")))
    monkeypatch.setattr(router.logging.getLogger("shopsphere"), "error", logger)
    router.send_reset("user@example.com", "private-code")
    logger.assert_called_once_with('{"event":"reset_delivery_failed"}')


def test_signup_delivery(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Only local development without a sender may print the signup code."""
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "smtp_host", "")
    monkeypatch.setattr(settings, "resend_api_key", None)
    address = "example@example.com"
    code = "014259"
    router.send_signup(address, code)
    assert code in capsys.readouterr().out
    monkeypatch.setattr(settings, "environment", "production")
    monkeypatch.setattr(settings, "smtp_host", "mailpit")
    monkeypatch.setattr(router, "deliver", Mock(side_effect=OSError("failed " + code)))
    logger = Mock()
    monkeypatch.setattr(router.logging.getLogger("shopsphere"), "error", logger)
    router.send_signup(address, code)
    logger.assert_called_once_with('{"event":"signup_delivery_failed"}')
    output = capsys.readouterr()
    assert code not in output.out + output.err + caplog.text
