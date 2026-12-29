"""Transactional email for verification and password reset.

Links carry the token in the URL fragment, which browsers never send to servers or in Referer.
Tokens are never logged.
"""
from datetime import datetime, timezone
from email.message import EmailMessage
import logging
import smtplib
import ssl

from app.core.config import BACKEND_ROOT, settings

logger = logging.getLogger("anvil.email")
DEV_OUTBOX = BACKEND_ROOT / ".dev-outbox"


def send_email(to: str, subject: str, body: str) -> None:
    """Deliver one message. Runs as a background task, so failures are logged, not raised."""
    message = EmailMessage()
    message["To"], message["Subject"] = to, subject
    message["From"] = settings.SMTP_FROM or settings.SMTP_USERNAME or "ANVIL <no-reply@localhost>"
    message.set_content(body)

    try:
        if settings.SMTP_HOST:
            context = ssl.create_default_context()
            if settings.SMTP_PORT == 465:
                smtp = smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15, context=context)
            else:
                smtp = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15)
            with smtp:
                if settings.SMTP_PORT != 465:
                    smtp.starttls(context=context)
                if settings.SMTP_USERNAME:
                    smtp.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
                smtp.send_message(message)
        elif settings.is_production:
            logger.error("SMTP_HOST is not configured; '%s' email was not sent.", subject)
        else:
            DEV_OUTBOX.mkdir(exist_ok=True)
            path = DEV_OUTBOX / f"{datetime.now(timezone.utc):%Y%m%dT%H%M%S%f}.txt"
            path.write_text(f"To: {to}\nSubject: {subject}\n\n{body}", encoding="utf-8")
            logger.info("Development email '%s' written to %s", subject, path)
    except Exception as exc:
        logger.error("Sending '%s' email failed: %s", subject, type(exc).__name__)


def _link(path: str, token: str) -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}{path}#token={token}"


def send_verification_email(to: str, token: str) -> None:
    send_email(
        to,
        "Verify your ANVIL ID email",
        f"Confirm your email address:\n\n{_link('/verify-email', token)}\n\n"
        "The link expires in 24 hours. If you did not create an ANVIL ID, ignore this message.",
    )


def send_password_reset_email(to: str, token: str) -> None:
    send_email(
        to,
        "Reset your ANVIL ID password",
        f"Choose a new password:\n\n{_link('/reset-password', token)}\n\n"
        "The link expires in 30 minutes. If you did not request this, ignore this message.",
    )
