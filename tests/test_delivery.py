from contextlib import nullcontext
from secrets import token_urlsafe
from unittest.mock import Mock

import pytest
from pydantic import SecretStr, ValidationError

from app import mail
from app.auth.router import send_reset, send_signup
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


def test_brevo_signup(monkeypatch: pytest.MonkeyPatch) -> None:
    """Send OTP from the verified mailbox using separate SMTP credentials."""
    login = "relay@smtp-brevo.com"
    key = token_urlsafe()
    sender = "owner@example.com"
    for name, value in dict(
        smtp_host="smtp-relay.brevo.com",
        smtp_port=2525,
        smtp_user=login,
        smtp_password=SecretStr(key),
        email_from=sender,
        smtp_starttls=True,
        environment="production",
    ).items():
        monkeypatch.setattr(settings, name, value)
    smtp = Mock()
    connect = Mock(return_value=nullcontext(smtp))
    monkeypatch.setattr(mail, "SMTP", connect)
    mail.check_rollout_mail()
    smtp.login.assert_called_once_with(login, key)
    smtp.send_message.assert_not_called()
    smtp.reset_mock()
    connect.reset_mock()
    send_signup("buyer@example.com", "012345")
    connect.assert_called_once_with("smtp-relay.brevo.com", 2525, timeout=8)
    assert [call[0] for call in smtp.method_calls] == [
        "starttls",
        "login",
        "send_message",
    ]
    smtp.login.assert_called_once_with(login, key)
    message = smtp.send_message.call_args.args[0]
    assert message["From"] == sender and message["To"] == "buyer@example.com"
    assert "012345" in message.get_content() and key not in message.as_string()


def test_brevo_configuration(monkeypatch: pytest.MonkeyPatch) -> None:
    """Require authenticated TLS and a sender before accepting Brevo mail."""
    for key in ("EMAIL_FROM", "SMTP_USER", "SMTP_PASSWORD"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("SMTP_HOST", "smtp-relay.brevo.com")
    monkeypatch.setenv("SMTP_PORT", "2525")
    monkeypatch.setenv("SMTP_STARTTLS", "true")
    with pytest.raises(ValidationError, match="Brevo"):
        Settings(_env_file=None)
    monkeypatch.setenv("SMTP_USER", "relay@smtp-brevo.com")
    monkeypatch.setenv("SMTP_PASSWORD", token_urlsafe())
    with pytest.raises(ValidationError, match="Brevo"):
        Settings(_env_file=None)
    monkeypatch.setenv("EMAIL_FROM", "owner@example.com")
    assert Settings(_env_file=None).mail_enabled
    monkeypatch.setenv("SMTP_STARTTLS", "false")
    with pytest.raises(ValidationError, match="STARTTLS"):
        Settings(_env_file=None)
