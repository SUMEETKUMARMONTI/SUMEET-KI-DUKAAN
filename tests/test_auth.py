from collections.abc import Iterator
from hashlib import sha256
from pathlib import Path
from secrets import token_urlsafe
from unittest.mock import Mock

import bcrypt
import jwt
import pytest
from argon2 import PasswordHasher
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import create_engine, select, update
from sqlalchemy.orm import Session

from app.auth import router, service
from app.db import settings
from app.main import app, get_session
from app.models import AuthGrant, Base, User

root = "/api/v1/auth/"
account = {"email": "buyer@example.com", "password": "testing-only-1234"}


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    """Isolate storage and replace the Redis counter."""
    engine = create_engine(f"sqlite:///{tmp_path/'auth.db'}")
    Base.metadata.create_all(engine)

    def session() -> Iterator[Session]:
        with Session(engine) as db:
            yield db

    monkeypatch.setattr(router.cache, "eval", Mock(return_value=1))
    monkeypatch.setattr(router, "send_signup", Mock())
    app.dependency_overrides[get_session] = session
    try:
        with TestClient(app) as c:
            assert c.post(root + "register", json=account).status_code == 201
            _verify(c, account["email"])
            yield c
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def _verify(client: TestClient, email: str) -> None:
    recipient, code = router.send_signup.call_args.args
    assert recipient == email
    assert (
        client.post(
            root + "verify-email", json={"email": email, "code": code}
        ).status_code
        == 204
    )


def _login(client: TestClient) -> dict[str, str]:
    return client.post(root + "login", json=account).json()


def _headers(pair: dict[str, str]) -> dict[str, str]:
    return {"Authorization": "Bearer " + pair["access_token"]}


def test_roles(client: TestClient) -> None:
    """Public registration cannot choose a role."""
    assert client.post(root + "register", json=account).status_code == 409
    assert (
        client.post(root + "register", json={**account, "role": "admin"}).status_code
        == 422
    )
    h = _headers(_login(client))
    assert client.get(root + "me", headers=h).json()["role"] == "customer"
    assert client.get(root + "admin", headers=h).status_code == 403
    for db in app.dependency_overrides[get_session]():
        db.execute(update(User).values(role="admin"))
        db.commit()
    assert client.get(root + "admin", headers=h).status_code == 200


def test_rotation(client: TestClient) -> None:
    """Replaying a spent refresh credential kills the device session."""
    pair = _login(client)
    body = {"refresh_token": pair["refresh_token"]}
    assert (
        client.get(
            root + "me", headers={"Authorization": "Bearer " + pair["refresh_token"]}
        ).status_code
        == 401
    )
    new = client.post(root + "refresh", json=body).json()
    assert new["refresh_token"] != body["refresh_token"]
    assert client.post(root + "refresh", json=body).status_code == 401
    assert client.get(root + "me", headers=_headers(new)).status_code == 401


def test_logout(client: TestClient) -> None:
    """A subsequent login cannot resurrect logged-out credentials."""
    pair = _login(client)
    assert (
        client.post(
            root + "logout", json={"refresh_token": pair["refresh_token"]}
        ).status_code
        == 204
    )
    _login(client)
    assert client.get(root + "me", headers=_headers(pair)).status_code == 401


def test_reset(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """Recovery revokes every session and consumes its code."""
    mail = Mock()
    monkeypatch.setattr(router, "send_reset", mail)
    sessions = [_login(client), _login(client)]

    def request(email: str) -> str:
        return client.post(root + "forgot-password", json={"email": email}).text

    assert request("nobody@example.com") == request(account["email"])
    mail.assert_called_once()
    body = {"token": mail.call_args.args[1], "new_password": "new-test-passphrase"}
    assert client.post(root + "reset-password", json=body).status_code == 204
    _assert_bcrypt(account["email"], body["new_password"])
    assert client.post(root + "reset-password", json=body).status_code == 401
    for pair in sessions:
        assert client.get(root + "me", headers=_headers(pair)).status_code == 401
    assert client.post(root + "login", json=account).status_code == 401
    assert (
        client.post(
            root + "login", json={**account, "password": body["new_password"]}
        ).status_code
        == 200
    )


def test_limit(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """Reject requests over quota."""
    monkeypatch.setattr(router.cache, "eval", Mock(return_value=11))
    assert client.post(root + "login", json=account).status_code == 429


def test_invite(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """Only a valid invite grants access. Reject replay against existing accounts."""
    path = "/api/v1/admin/signup"
    secret = token_urlsafe(32)
    body = {**account, "email": "staff@example.com", "invite_code": secret}
    monkeypatch.setattr(router.settings, "admin_secret_key", None)
    assert client.post(path, json=body).status_code == 503
    monkeypatch.setattr(router.settings, "admin_secret_key", SecretStr(secret))
    log = Mock()
    monkeypatch.setattr(router.logging.getLogger("shopsphere"), "warning", log)
    wrong = token_urlsafe() + "\u2603"
    rejected = client.post(path, json={**body, "invite_code": wrong})
    assert rejected.status_code == 403
    log.assert_called_once_with('{"event":"admin_invite_failed","status":403}')
    assert secret not in rejected.text
    assert (
        client.post(path, json={**body, "email": account["email"]}).status_code == 409
    )
    created = client.post(path, json=body)
    assert created.status_code == 201 and created.json()["role"] == "admin"
    _assert_bcrypt(body["email"], body["password"])
    assert secret not in created.text
    count = Mock(return_value=11)
    monkeypatch.setattr(router.cache, "eval", count)
    assert client.post(path, json=body).status_code == 429
    assert count.call_args.args[2].endswith(path)


def test_session_contract(client: TestClient) -> None:
    """Check both signed lifetimes, persisted digests and logout revocation."""
    pair = _login(client)
    key = settings.jwt_secret.get_secret_value()

    def claims(token: str) -> dict[str, int]:
        return jwt.decode(token, key, algorithms=["HS256"])

    access = claims(pair["access_token"])
    refresh = claims(pair["refresh_token"])
    assert 899 <= access["exp"] - access["iat"] <= 900
    assert 604799 <= refresh["exp"] - refresh["iat"] <= 604800
    for idx in range(2):
        raw = pair["refresh_token"]
        for db in app.dependency_overrides[get_session]():
            assert (
                db.scalars(select(AuthGrant.digest)).one()
                == sha256(raw.encode()).hexdigest()
            )
        if idx == 0:
            pair = client.post(root + "refresh", json={"refresh_token": raw}).json()
            assert claims(pair["refresh_token"])["exp"] == refresh["exp"]
    body = {"refresh_token": pair["refresh_token"]}
    assert client.post(root + "logout", json=body).status_code == 204
    assert client.post(root + "refresh", json=body).status_code == 401


def _assert_bcrypt(email: str, password: str) -> None:
    for db in app.dependency_overrides[get_session]():
        encoded = db.scalars(
            select(User.password_hash).where(User.email == email)
        ).one()
        assert encoded.startswith("$2b$12$")
        assert bcrypt.checkpw(password.encode(), encoded.encode())


def test_bcrypt_policy(client: TestClient) -> None:
    """Validate password boundaries and reject suffixes beyond bcrypt's byte limit."""
    _assert_bcrypt(account["email"], account["password"])
    email = "second@example.com"
    for bad in ("a" * 11, "b" * 73, "🚀" * 19):
        body = {"email": email, "password": bad}
        assert client.post(root + "register", json=body).status_code == 422
        assert (
            client.post(
                "/api/v1/admin/signup", json={**body, "invite_code": token_urlsafe()}
            ).status_code
            == 422
        )
        assert (
            client.post(
                root + "reset-password", json={"token": "test", "new_password": bad}
            ).status_code
            == 422
        )
    for n, password in enumerate(("a" * 12, "🚀" * 18)):
        body = {"email": f"second{n}@example.com", "password": password}
        assert client.post(root + "register", json=body).status_code == 201
        _verify(client, body["email"])
        _assert_bcrypt(body["email"], password)
        assert (
            client.post(
                root + "login", json={**body, "password": password + "x"}
            ).status_code
            == 401
        )
        assert client.post(root + "login", json=body).status_code == 200


@pytest.mark.parametrize("size", [20, 90])
def test_legacy_password(client: TestClient, size: int) -> None:
    """Only migrate a legacy hash after exact, successful verification."""
    password = "a" * size
    original = PasswordHasher().hash(password)
    for db in app.dependency_overrides[get_session]():
        db.execute(update(User).values(password_hash=original))
        db.commit()
    assert (
        client.post(
            root + "login", json={**account, "password": password + "x"}
        ).status_code
        == 401
    )
    for db in app.dependency_overrides[get_session]():
        assert db.scalars(select(User.password_hash)).one() == original
    assert (
        client.post(root + "login", json={**account, "password": password}).status_code
        == 200
    )
    if size <= 72:
        _assert_bcrypt(account["email"], password)
    else:
        for db in app.dependency_overrides[get_session]():
            assert db.scalars(select(User.password_hash)).one() == original


def test_route_roles(client: TestClient) -> None:
    """Exercise both role boundaries with a real session, including live role changes."""
    customer = [
        ("GET", "customer"),
        ("PUT", "customer/profile"),
        ("PUT", "customer/password"),
        ("POST", "customer/addresses"),
        ("PUT", "customer/addresses/1"),
        ("DELETE", "customer/addresses/1"),
        ("GET", "customer/wishlist"),
        ("PUT", "customer/wishlist/1"),
        ("DELETE", "customer/wishlist/1"),
        ("POST", "orders/1/cancel"),
        ("GET", "cart"),
        ("POST", "cart/items"),
        ("PUT", "cart/items/1"),
        ("DELETE", "cart/items/1"),
        ("POST", "checkout"),
        ("GET", "orders"),
        ("GET", "orders/1"),
        ("POST", "payments/orders/1/intent"),
        ("POST", "products/1/reviews"),
    ]
    admin = [
        ("GET", "auth/admin"),
        ("GET", "admin/users"),
        ("PUT", "admin/users/1"),
        ("GET", "admin/reviews"),
        ("PUT", "admin/reviews/1"),
        ("GET", "admin/dashboard"),
        ("GET", "admin/products"),
        ("GET", "admin/orders"),
        ("GET", "admin/orders/1"),
        ("PUT", "admin/orders/1/status"),
        ("POST", "categories"),
        ("PUT", "categories/1"),
        ("DELETE", "categories/1"),
        ("POST", "products"),
        ("PUT", "products/1"),
        ("DELETE", "products/1"),
    ]
    prefix = "/api/v1/"
    for method, path in customer + admin:
        r = client.request(method, prefix + path)
        assert r.status_code == 401 and r.headers["www-authenticate"] == "Bearer", path

    headers = _headers(_login(client))
    assert client.get(prefix + "cart", headers=headers).status_code == 200
    for method, path in admin:
        assert (
            client.request(method, prefix + path, headers=headers).status_code == 403
        ), path

    for db in app.dependency_overrides[get_session]():
        db.execute(update(User).values(role="admin"))
        db.commit()
    assert client.get(root + "me", headers=headers).json()["role"] == "admin"
    assert client.get(prefix + "admin/dashboard", headers=headers).status_code == 200
    for method, path in customer:
        assert (
            client.request(method, prefix + path, headers=headers).status_code == 403
        ), path

    for db in app.dependency_overrides[get_session]():
        db.execute(update(User).values(role="customer"))
        db.commit()
    assert client.get(prefix + "admin/dashboard", headers=headers).status_code == 403
    assert client.get(prefix + "orders", headers=headers).status_code == 200
    assert client.get(prefix + "products").status_code == 200


def test_login_roles(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """Reject crossed credentials before persisting or returning either token."""
    admin_path = "/api/v1/admin/login"
    customer_path = root + "login"
    admin = {**account, "email": "operator@example.com"}
    invite = token_urlsafe()
    monkeypatch.setattr(settings, "admin_secret_key", SecretStr(invite))
    assert (
        client.post(
            "/api/v1/admin/signup", json={**admin, "invite_code": invite}
        ).status_code
        == 201
    )

    _verify(client, admin["email"])
    for path, wrong_user in [(customer_path, admin), (admin_path, account)]:
        denied = client.post(path, json=wrong_user)
        assert denied.status_code == 403
        assert set(denied.json()) == {"error"}
        invalid = client.post(path, json={**wrong_user, "password": token_urlsafe()})
        assert invalid.status_code == 401
        assert invalid.json()["error"]["message"] == "Invalid credentials"
        assert (
            client.post(path, json={**wrong_user, "role": "admin"}).status_code == 422
        )
    for db in app.dependency_overrides[get_session]():
        assert db.scalar(select(AuthGrant.id)) is None
    for path, user, role in [
        (customer_path, account, "customer"),
        (admin_path, admin, "admin"),
    ]:
        result = client.post(path, json=user)
        assert result.status_code == 200
        pair = result.json()
        assert pair["refresh_token"]
        assert client.get(root + "me", headers=_headers(pair)).json()["role"] == role
    monkeypatch.setattr(router.cache, "eval", Mock(return_value=11))
    assert client.post(admin_path, json=admin).status_code == 429


@pytest.mark.parametrize("admin", [False, True])
def test_signup_otp(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, admin: bool
) -> None:
    """Only a fresh code unlocks either role. No code or token is returned."""
    invite = token_urlsafe()
    monkeypatch.setattr(settings, "admin_secret_key", SecretStr(invite))
    monkeypatch.setattr(service.secrets, "randbelow", lambda n: 42)
    email = "signup@example.com"
    credentials = {**account, "email": email}
    login = "/api/v1/admin/login" if admin else root + "login"
    response = client.post(
        "/api/v1/admin/signup" if admin else root + "register",
        json={**credentials, **({"invite_code": invite} if admin else {})},
    )
    assert response.status_code == 201 and response.json()["is_verified"] is False
    assert set(response.json()) == {"id", "email", "role", "is_verified"}
    recipient, code = router.send_signup.call_args.args
    assert recipient == email and code == "000042"
    blocked = client.post(login, json=credentials)
    assert (
        blocked.status_code == 403
        and blocked.headers["X-Verification-Required"] == "true"
    )
    assert (
        client.post(
            login, json={**credentials, "password": token_urlsafe()}
        ).status_code
        == 401
    )
    for db in app.dependency_overrides[get_session]():
        user = db.scalars(select(User).where(User.email == email)).one()
        assert (
            user.otp_digest and len(user.otp_digest) == 64 and user.otp_digest != code
        )
        assert db.scalar(select(AuthGrant.id)) is None
    endpoint = root + "verify-email"
    body = {"email": email, "code": code}
    for invalid in ["1234", "1234567", "abc123", 42]:
        assert client.post(endpoint, json={**body, "code": invalid}).status_code == 422
    assert client.post(endpoint, json=body).status_code == 204
    assert client.post(endpoint, json=body).status_code == 400
    pair = client.post(login, json=credentials).json()
    assert client.get(root + "me", headers=_headers(pair)).json()["is_verified"]
    for db in app.dependency_overrides[get_session]():
        user = db.scalars(select(User).where(User.email == email)).one()
        assert user.otp_digest is None and user.otp_sent_at is None


def test_otp_limits(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """Exercise exact TTL and cooldown boundaries, replacement and the fifth failure."""
    now = 1_800_000_000
    monkeypatch.setattr(service, "time", lambda: now)
    email = "pending@example.com"
    body = {"email": email}
    assert client.post(root + "register", json={**account, **body}).status_code == 201
    verify = root + "verify-email"
    resend = root + "resend-otp"
    old = router.send_signup.call_args.args[1]
    now += 59
    early = client.post(resend, json=body)
    assert early.status_code == 429 and early.headers["retry-after"] == "1"
    now += 1
    assert client.post(resend, json=body).status_code == 202
    fresh = router.send_signup.call_args.args[1]
    assert old != fresh
    for status in [400, 400, 400, 400, 429]:
        assert client.post(verify, json={**body, "code": old}).status_code == status
    assert client.post(verify, json={**body, "code": fresh}).status_code == 429
    now += 60
    assert client.post(resend, json=body).status_code == 202
    fresh = router.send_signup.call_args.args[1]
    now += 600
    assert client.post(verify, json={**body, "code": fresh}).status_code == 410
    assert client.post(resend, json=body).status_code == 202
    now += 599
    _verify(client, email)
    router.send_signup.reset_mock()
    for addr in [email, "absent@example.com"]:
        assert client.post(resend, json={"email": addr}).status_code == 202
    router.send_signup.assert_not_called()


def test_otp_no_provider(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """Never create a pending user in production without a sender."""
    monkeypatch.setattr(settings, "environment", "production")
    monkeypatch.setattr(settings, "smtp_host", "")
    monkeypatch.setattr(settings, "resend_api_key", None)
    body = {**account, "email": "unavailable@example.com"}
    assert client.post(root + "register", json=body).status_code == 503
    for db in app.dependency_overrides[get_session]():
        assert db.scalar(select(User.id).where(User.email == body["email"])) is None


def test_pending_recovery(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """Pending accounts cannot collect reset credentials before verification."""
    send = Mock()
    monkeypatch.setattr(router, "send_reset", send)
    address = {"email": "pending@example.com"}
    assert (
        client.post(root + "register", json={**account, **address}).status_code == 201
    )
    forgot = root + "forgot-password"
    pending = client.post(forgot, json=address)
    assert pending.status_code == 202
    assert (
        pending.json()
        == client.post(forgot, json={"email": "absent@example.com"}).json()
    )
    send.assert_not_called()
    for db in app.dependency_overrides[get_session]():
        assert db.scalar(select(AuthGrant.id)) is None
    _verify(client, address["email"])
    assert client.post(forgot, json=address).json() == pending.json()
    send.assert_called_once()


def test_otp_isolation(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    """Bind codes to the recipient, preserve the attempt budget and handle a repeated draw."""
    now = 1_800_000_000
    monkeypatch.setattr(service, "time", lambda: now)
    draws = iter([123, 456, 456])
    monkeypatch.setattr(service.secrets, "randbelow", lambda n: next(draws))
    a, b = "alpha@example.com", "beta@example.com"
    for email in (a, b):
        assert (
            client.post(root + "register", json={**account, "email": email}).status_code
            == 201
        )
    verify = root + "verify-email"
    body = {"email": b, "code": "000123"}
    assert client.post(verify, json={**body, "role": "admin"}).status_code == 422
    assert client.post(verify, json=body).status_code == 400
    assert (
        client.post(root + "register", json={**account, "email": b}).status_code == 409
    )
    assert client.post(verify, json={**body, "email": a}).status_code == 204
    for db in app.dependency_overrides[get_session]():
        user = db.scalars(select(User).where(User.email == b)).one()
        assert not user.is_verified and user.otp_attempts == 1
    now += 60
    response = client.post(root + "resend-otp", json={"email": b.upper()})
    assert response.status_code == 202 and set(response.json()) == {"message"}
    recipient, code = router.send_signup.call_args.args
    assert recipient == b and code != "000456" and code not in response.text
    for _ in range(4):
        assert (
            client.post(verify, json={"email": b, "code": "000456"}).status_code == 400
        )
    _verify(client, b)
    for db in app.dependency_overrides[get_session]():
        user = db.scalars(select(User).where(User.email == b)).one()
        assert user.is_verified and user.otp_attempts == 0 and user.otp_digest is None


def test_unverified_grants(client: TestClient) -> None:
    """Check verification on protected reads and refresh even for preexisting grants."""
    pair = _login(client)
    for db in app.dependency_overrides[get_session]():
        db.execute(update(User).values(is_verified=False))
        db.commit()
    for path in (root + "me", "/api/v1/cart", "/api/v1/admin/dashboard"):
        assert client.get(path, headers=_headers(pair)).status_code == 401
    assert (
        client.post(
            root + "refresh", json={"refresh_token": pair["refresh_token"]}
        ).status_code
        == 401
    )


def test_change_password(client: TestClient) -> None:
    """Require the old password, validate the new one and revoke every device."""
    first, second = _login(client), _login(client)
    h = _headers(first)
    path = "/api/v1/customer/password"
    data = {
        "current_password": account["password"],
        "new_password": "replacement-password-1",
    }
    assert (
        client.put(
            path, json={**data, "current_password": "wrong-password"}, headers=h
        ).status_code
        == 403
    )
    assert (
        client.put(path, json={**data, "new_password": "short"}, headers=h).status_code
        == 422
    )
    assert client.put(path, json=data, headers=h).status_code == 204
    for pair in (first, second):
        assert client.get(root + "me", headers=_headers(pair)).status_code == 401
        assert (
            client.post(
                root + "refresh", json={"refresh_token": pair["refresh_token"]}
            ).status_code
            == 401
        )
    assert client.post(root + "login", json=account).status_code == 401
    assert (
        client.post(
            root + "login", json={**account, "password": data["new_password"]}
        ).status_code
        == 200
    )


def test_block(client: TestClient) -> None:
    """Block login and revoke existing sessions, even after reactivation."""
    from app.auth.service import request_reset

    pair = _login(client)
    h = _headers(pair)
    for db in app.dependency_overrides[get_session]():
        db.add(User(email="staff@example.com", role="admin", password_hash="unused"))
        db.commit()
        assert request_reset(db, account["email"])
    path = "/api/v1/admin/users"
    app.dependency_overrides[router.get_current_user] = lambda: User(id=2, role="admin")
    assert client.get(path + "?q=BUYER").json() == [
        {"email": account["email"], "id": 1, "blocked": False}
    ]
    assert client.get(path + "?q=%25").json() == []
    assert client.put(path + "/2", json={"blocked": True}).status_code == 404
    assert (
        client.put(path + "/1", json={"blocked": True, "role": "admin"}).status_code
        == 422
    )
    assert client.put(path + "/1", json={"blocked": True}).status_code == 204
    app.dependency_overrides.pop(router.get_current_user)
    assert client.get(root + "me", headers=h).status_code == 401
    assert client.post(root + "login", json=account).status_code == 403
    for db in app.dependency_overrides[get_session]():
        assert not request_reset(db, account["email"])
        assert db.scalar(select(AuthGrant)) is None
    app.dependency_overrides[router.get_current_user] = lambda: User(id=2, role="admin")
    assert client.put(path + "/1", json={"blocked": False}).status_code == 204
    app.dependency_overrides.pop(router.get_current_user)
    assert (
        client.post(
            root + "refresh", json={"refresh_token": pair["refresh_token"]}
        ).status_code
        == 401
    )
    assert client.get(root + "me", headers=h).status_code == 401
    assert _login(client)["access_token"]
