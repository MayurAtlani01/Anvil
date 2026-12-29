"""Transactional email for verification and password reset.

Links carry the token in the URL fragment, which browsers never send to servers or in Referer.
Tokens are never logged.
"""
from datetime import datetime, timezone
from email.message import EmailMessage
from html import escape
import logging
import smtplib
import ssl
from typing import Callable

from fastapi import BackgroundTasks

from app.core.config import BACKEND_ROOT, settings

logger = logging.getLogger("anvil.email")
DEV_OUTBOX = BACKEND_ROOT / ".dev-outbox"


def email_status() -> str:
    """For the health page: whether emails can go out and carry working links."""
    if not settings.SMTP_HOST:
        return "not_configured"
    if settings.is_production and "localhost" in settings.FRONTEND_URL:
        return "frontend_url_missing"
    return "configured"


def dispatch(background: BackgroundTasks, send: Callable[[str, str], None], to: str, token: str) -> None:
    """Send after the response. Vercel may pause the process by then, so there it is sent first."""
    if settings.VERCEL == "1":
        send(to, token)
    else:
        background.add_task(send, to, token)


def send_email(to: str, subject: str, body: str, html: str = "") -> None:
    """Deliver one message. The account action already succeeded, so failures are logged, not raised."""
    message = EmailMessage()
    message["To"], message["Subject"] = to, subject
    message["From"] = settings.SMTP_FROM or settings.SMTP_USERNAME or "ANVIL <no-reply@localhost>"
    message.set_content(body)
    if html:
        message.add_alternative(html, subtype="html")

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
            if html:
                path.with_suffix(".html").write_text(html, encoding="utf-8")
            logger.info("Development email '%s' written to %s", subject, path)
    except Exception as exc:
        logger.error("Sending '%s' email failed: %s", subject, type(exc).__name__)


def _link(path: str, token: str) -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}{path}#token={token}"


def _forge_html(*, art: str, word: str, line: str, button: str, link: str, note: str) -> str:
    """The website's forge look in what mail apps support: tables, inline styles and one hosted GIF.

    Everything that matters is real text, so the mail also works while pictures are blocked.
    """
    site = escape(settings.FRONTEND_URL.rstrip("/"))
    link = escape(link)
    font = "font-family:Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>{escape(word)}</title>
</head>
<body bgcolor="#111111" style="margin:0;padding:0;background-color:#111111;">
<div style="display:none;max-height:0;overflow:hidden;">{escape(line)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#111111" style="background-color:#111111;">
<tr><td align="center" style="padding:24px 0 40px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
<tr><td align="center" style="padding:0 20px 8px;">
<a href="{site}" style="{font};font-size:18px;font-weight:800;letter-spacing:3px;color:#F5F5F5;text-decoration:none;">ANVIL</a>
</td></tr>
<tr><td align="center">
<img src="{site}/email/{art}.gif" width="600" alt="{escape(word)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;{font};font-size:64px;font-weight:900;letter-spacing:-3px;line-height:1.3;color:#FF6B5A;">
</td></tr>
<tr><td align="center" style="padding:12px 20px 0;">
<p style="margin:0 0 24px;{font};font-size:20px;font-weight:700;line-height:1.4;color:#F5F5F5;">{escape(line)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:400px;">
<tr><td align="center" bgcolor="#FF6B5A" style="background-color:#FF6B5A;border-radius:16px;">
<a href="{link}" style="display:block;padding:18px 24px;{font};font-size:18px;font-weight:800;color:#111111;text-decoration:none;border-radius:16px;">{escape(button)}</a>
</td></tr>
</table>
<p style="margin:24px 0 0;{font};font-size:14px;line-height:1.6;color:#A7A7A7;">{escape(note)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
"""


def send_verification_email(to: str, token: str) -> None:
    link = _link("/verify-email", token)
    note = "The link works for 24 hours. Not you? Ignore this email."
    html = _forge_html(
        art="verify", word="VERIFY.", line="Confirm your email address.", button="Verify Email", link=link, note=note
    )
    send_email(to, "One strike left: verify your email", f"Confirm your email address:\n\n{link}\n\n{note}", html)


def send_password_reset_email(to: str, token: str) -> None:
    link = _link("/reset-password", token)
    note = "The link works for 30 minutes. Not you? Ignore this email, your password stays the same."
    html = _forge_html(
        art="reset", word="RESET.", line="Choose a new password.", button="Reset Password", link=link, note=note
    )
    send_email(to, "Reset your ANVIL password", f"Choose a new password:\n\n{link}\n\n{note}", html)
