"""Shared SMTP and HTTPS delivery for recovery codes and receipts."""

import ssl
from email.message import EmailMessage
from smtplib import SMTP

import httpx

from app.db import settings


def deliver(message: EmailMessage) -> None:
    """Use verified STARTTLS before login and never downgrade on errors."""
    if not settings.smtp_host:
        send_hosted(message)
        return
    sender = settings.email_from or (
        settings.smtp_user if "@" in settings.smtp_user else ""
    )
    if sender:
        message.replace_header("From", sender)
    _smtp(message)


def _smtp(message: EmailMessage | None) -> None:
    try:
        with SMTP(settings.smtp_host, settings.smtp_port, timeout=8) as smtp:
            if settings.smtp_starttls:
                smtp.starttls(context=ssl.create_default_context())
            if settings.smtp_user and settings.smtp_password:
                smtp.login(
                    settings.smtp_user, settings.smtp_password.get_secret_value()
                )
            if message is not None:
                smtp.send_message(message)
    except (OSError, ValueError):
        raise OSError("SMTP delivery failed") from None


def check_rollout_mail() -> None:
    """Verify deployment credentials without sending any message."""
    if settings.smtp_host != "smtp-relay.brevo.com" or not settings.mail_enabled:
        raise RuntimeError("Brevo configuration missing")
    _smtp(None)


def send_hosted(message: EmailMessage) -> None:
    """Send via a verified Resend sender without logging credentials or content."""
    if not settings.resend_api_key or not settings.email_from:
        raise OSError("Hosted email is not configured")
    try:
        response = httpx.post(
            "https://api.resend.com/emails",
            headers={
                "Authorization": "Bearer " + settings.resend_api_key.get_secret_value()
            },
            json={
                "from": settings.email_from,
                "to": [str(message["To"])],
                "subject": str(message["Subject"]),
                "text": message.get_content(),
            },
            timeout=6,
        )
        response.raise_for_status()
    except httpx.HTTPError:
        raise OSError("Email provider unavailable") from None
