from contextlib import nullcontext
from secrets import token_urlsafe
from unittest.mock import Mock

import pytest
from pydantic import SecretStr, ValidationError

from app import mail
from app.auth.router import send_reset
from app.db import Settings, settings


@pytest.mark.parametrize(
    "host,port,user",
    [
        ("smtp.gmail.com", 587, "owner@gmail.com"),
        ("sandbox.smtp.mailtrap.io", 2525, "inbox"),
    ],
)
def test_smtp(monkeypatch: pytest.MonkeyPatch, host: str, port: int, user: str) -> None:
    """Check that credentials are sent only after STARTTLS."""
    password = token_urlsafe()
    for name, value in dict(
        smtp_host=host,
        smtp_port=port,
        smtp_user=user,
        smtp_password=SecretStr(password),
        smtp_starttls=True,
        email_from=None,
    ).items():
        monkeypatch.setattr(settings, name, value)
    smtp = Mock()

    connect = Mock(return_value=nullcontext(smtp))
    monkeypatch.setattr(mail, "SMTP", connect)
    send_reset("buyer@example.com", token_urlsafe())
    connect.assert_called_once_with(host, port, timeout=8)
    assert [c[0] for c in smtp.method_calls] == ["starttls", "login", "send_message"]
    smtp.login.assert_called_once_with(user, password)
    if host == "smtp.gmail.com":
        assert smtp.send_message.call_args.args[0]["From"] == user


def test_console(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """No production OTP output even without a mail provider."""
    token = token_urlsafe()
    monkeypatch.setattr(settings, "smtp_host", "")
    monkeypatch.setattr(settings, "resend_api_key", None)
    monkeypatch.setattr(settings, "shop_hosted", False)
    monkeypatch.setattr(settings, "environment", "development")
    send_reset("buyer@example.com", token)
    assert token in capsys.readouterr().out
    monkeypatch.setattr(settings, "environment", "production")
    send_reset("buyer@example.com", token)
    assert token not in capsys.readouterr().out


def test_startup(monkeypatch: pytest.MonkeyPatch) -> None:
    """Production requires a key and plaintext login is forbidden."""
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.delenv("ADMIN_SECRET_KEY", raising=False)
    with pytest.raises(ValidationError, match="ADMIN_SECRET_KEY"):
        Settings(_env_file=None)
    monkeypatch.setenv("ADMIN_SECRET_KEY", token_urlsafe())
    monkeypatch.setenv("SMTP_HOST", "smtp.gmail.com")
    monkeypatch.setenv("SMTP_STARTTLS", "false")
    with pytest.raises(ValidationError, match="STARTTLS"):
        Settings(_env_file=None)
