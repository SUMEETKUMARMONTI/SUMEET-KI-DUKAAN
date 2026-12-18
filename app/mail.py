"""Optional HTTPS mail transport for the hosted sandbox."""

from email.message import EmailMessage

import httpx

from app.db import settings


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
