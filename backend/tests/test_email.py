"""Outgoing mail: delivery over SMTP, sending on Vercel, and what the health page reports."""
import smtplib

from fastapi import BackgroundTasks
import pytest

from app.core.config import Settings, settings
from app.services import email_service


class FakeSMTP:
    log = []

    def __init__(self, host, port, timeout=None):
        self.log.append(("connect", host, port))

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def starttls(self, context=None):
        self.log.append(("tls", context.check_hostname))

    def login(self, username, password):
        self.log.append(("login", username, password))

    def send_message(self, message):
        text, html = (message.get_body((kind,)).get_content() for kind in ("plain", "html"))
        self.log.append(("send", message["From"], message["To"], text, html))


@pytest.fixture
def smtp(monkeypatch):
    FakeSMTP.log = []
    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    values = {
        "SMTP_HOST": "smtp.gmail.com",
        "SMTP_PORT": 587,
        "SMTP_USERNAME": "anvil@gmail.test",
        "SMTP_PASSWORD": "app-password",
        "SMTP_FROM": "ANVIL <anvil@gmail.test>",
        "FRONTEND_URL": "https://site.test",
    }
    for name, value in values.items():
        monkeypatch.setattr(settings, name, value)
    return FakeSMTP.log


def test_verification_mail_is_sent_encrypted_with_a_website_link(smtp):
    email_service.send_verification_email("student@anvil.test", "tok")
    assert [step[0] for step in smtp] == ["connect", "tls", "login", "send"]
    assert smtp[1] == ("tls", True)
    _, sender, to, body, html = smtp[-1]
    assert (sender, to) == ("ANVIL <anvil@gmail.test>", "student@anvil.test")
    assert "https://site.test/verify-email#token=tok" in body
    assert 'href="https://site.test/verify-email#token=tok"' in html
    assert "https://site.test/email/verify.gif" in html


def test_a_mail_failure_does_not_break_the_request(smtp, monkeypatch):
    def refuse(*_):
        raise smtplib.SMTPAuthenticationError(535, b"no")

    monkeypatch.setattr(FakeSMTP, "login", refuse)
    email_service.send_verification_email("student@anvil.test", "tok")


@pytest.mark.parametrize("vercel, sent_before_response", [("1", 1), ("", 0)])
def test_mail_goes_out_before_the_response_on_vercel(monkeypatch, vercel, sent_before_response):
    monkeypatch.setattr(settings, "VERCEL", vercel)
    sent, background = [], BackgroundTasks()
    email_service.dispatch(background, lambda to, token: sent.append(to), "a@anvil.test", "tok")
    assert len(sent) == sent_before_response and len(background.tasks) == 1 - sent_before_response


def test_spaces_in_a_gmail_app_password_are_ignored():
    gmail = Settings(_env_file=None, SMTP_HOST="smtp.gmail.com", SMTP_PASSWORD="abcd efgh\u00a0ijkl mnop")
    other = Settings(_env_file=None, SMTP_HOST="mail.test", SMTP_PASSWORD="a b")
    assert (gmail.SMTP_PASSWORD, other.SMTP_PASSWORD) == ("abcdefghijklmnop", "a b")


def test_health_reports_email(client, smtp, monkeypatch):
    status = lambda: client.get("/health/ready").json()["checks"]["email"]  # noqa: E731
    assert status() == "configured"
    monkeypatch.setattr(settings, "FRONTEND_URL", "http://localhost:3000")
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    assert email_service.email_status() == "frontend_url_missing"
    monkeypatch.setattr(settings, "SMTP_HOST", "")
    assert email_service.email_status() == "not_configured"
