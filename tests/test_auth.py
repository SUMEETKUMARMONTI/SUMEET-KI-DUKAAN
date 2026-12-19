from collections.abc import Iterator
from pathlib import Path
from secrets import token_urlsafe
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import create_engine, update
from sqlalchemy.orm import Session

from app.auth import router
from app.main import app, get_session
from app.models import Base, User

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
    app.dependency_overrides[get_session] = session
    try:
        with TestClient(app) as c:
            assert c.post(root + "register", json=account).status_code == 201
            yield c
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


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
    assert secret not in created.text
    count = Mock(return_value=11)
    monkeypatch.setattr(router.cache, "eval", count)
    assert client.post(path, json=body).status_code == 429
    assert count.call_args.args[2].endswith(path)
