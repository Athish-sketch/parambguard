"""Authentication, scrypt password hashing, HMAC tokens, and Gmail verification."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
from datetime import datetime, timedelta, timezone

import dns.exception
import dns.resolver
from fastapi import Header

GMAIL_DOMAINS = {"gmail.com", "googlemail.com"}

DISPOSABLE_EMAIL_DOMAINS = {
    "10minutemail.com",
    "10minutemail.net",
    "10minutemail.org",
    "20minutemail.com",
    "anonbox.net",
    "burnermail.io",
    "crazymailing.com",
    "discard.email",
    "dispostable.com",
    "dropmail.me",
    "emailondeck.com",
    "fakeinbox.com",
    "fakemailgenerator.com",
    "getairmail.com",
    "getnada.com",
    "grr.la",
    "guerrillamail.biz",
    "guerrillamail.com",
    "guerrillamail.de",
    "guerrillamail.info",
    "guerrillamail.net",
    "guerrillamail.org",
    "guerrillamailblock.com",
    "harakirimail.com",
    "inboxkitten.com",
    "jetable.org",
    "mailcatch.com",
    "maildrop.cc",
    "mailexpire.com",
    "mailinator.com",
    "mailinator.net",
    "mailnesia.com",
    "mintemail.com",
    "moakt.com",
    "mohmal.com",
    "mytemp.email",
    "mytrashmail.com",
    "nada.email",
    "nowmymail.com",
    "pokemail.net",
    "sharklasers.com",
    "spam4.me",
    "spambox.us",
    "spamfree24.org",
    "spamgourmet.com",
    "temp-mail.io",
    "temp-mail.org",
    "tempail.com",
    "tempemail.co",
    "tempmail.com",
    "tempmail.dev",
    "tempmail.net",
    "tempmailaddress.com",
    "tempr.email",
    "throwawaymail.com",
    "tmail.ws",
    "tmpmail.net",
    "tmpmail.org",
    "trashmail.com",
    "trashmail.net",
    "trashmail.ws",
    "wegwerfmail.de",
    "yopmail.com",
    "yopmail.fr",
    "yopmail.net",
}

TEMP_DOMAIN_KEYWORDS = (
    "tempmail",
    "temp-mail",
    "throwaway",
    "10minute",
    "guerrilla",
    "yopmail",
    "trashmail",
    "disposable",
    "fakeinbox",
    "mailinator",
    "burnermail",
)

EMAIL_SYNTAX_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
GMAIL_LOCAL_RE = re.compile(r"^[a-z0-9.]+$")

SECRET_KEY = os.getenv(
    "PARAMBGUARD_SECRET_KEY",
    "parambguard-dev-signing-key-change-in-production",
).encode("utf-8")


def normalize_email(raw_email: str) -> str:
    return raw_email.strip().lower()


def is_disposable_domain(domain: str) -> bool:
    clean = domain.strip().lower()
    if clean in DISPOSABLE_EMAIL_DOMAINS:
        return True
    return any(keyword in clean for keyword in TEMP_DOMAIN_KEYWORDS)


def inspect_gmail_syntax(raw_email: str) -> dict:
    """Validate format, temporary-domain status, and Google Gmail username rules."""
    email = normalize_email(raw_email)
    if not email or not EMAIL_SYNTAX_RE.match(email):
        return {
            "normalized_email": email,
            "is_valid": False,
            "is_gmail": False,
            "is_temporary": False,
            "domain": "",
            "detail": "Enter a valid email address (e.g. name@gmail.com).",
        }

    local_part, domain = email.rsplit("@", 1)
    if is_disposable_domain(domain):
        return {
            "normalized_email": email,
            "is_valid": False,
            "is_gmail": False,
            "is_temporary": True,
            "domain": domain,
            "detail": f"Temporary/disposable domain '@{domain}' is blocked. Use a real Gmail address.",
        }

    if domain not in GMAIL_DOMAINS:
        return {
            "normalized_email": email,
            "is_valid": False,
            "is_gmail": False,
            "is_temporary": False,
            "domain": domain,
            "detail": f"Only real @gmail.com accounts are supported (received @{domain}).",
        }

    base_user = local_part.split("+", 1)[0]
    if (
        len(base_user) < 6
        or len(base_user) > 30
        or base_user.startswith(".")
        or base_user.endswith(".")
        or ".." in base_user
        or not GMAIL_LOCAL_RE.match(base_user)
    ):
        return {
            "normalized_email": email,
            "is_valid": False,
            "is_gmail": True,
            "is_temporary": False,
            "domain": domain,
            "detail": "Invalid Gmail username: must be 6–30 letters/numbers with no consecutive or edge dots.",
        }

    return {
        "normalized_email": email,
        "is_valid": True,
        "is_gmail": True,
        "is_temporary": False,
        "domain": domain,
        "detail": "Valid real Gmail format.",
    }


def _resolve_mx_sync(domain: str) -> bool | None:
    try:
        resolver = dns.resolver.Resolver()
        resolver.lifetime = 2.0
        answers = resolver.resolve(domain, "MX")
        return len(answers) > 0
    except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer):
        return False
    except (dns.exception.DNSException, OSError):
        return None


async def verify_domain_mx(domain: str) -> bool | None:
    """Resolve MX DNS records for domain; returns None if network/DNS is offline."""
    if not domain:
        return False
    return await asyncio.to_thread(_resolve_mx_sync, domain)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=16384,
        r=8,
        p=1,
        dklen=32,
    )
    return f"scrypt${base64.b64encode(salt).decode()}${base64.b64encode(derived).decode()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, salt_b64, digest_b64 = stored_hash.split("$", 2)
        if algo != "scrypt":
            return False
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(digest_b64)
        derived = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=16384,
            r=8,
            p=1,
            dklen=32,
        )
        return hmac.compare_digest(derived, expected)
    except Exception:
        return False


def create_access_token(email: str, expires_days: int = 30) -> str:
    payload = {
        "sub": normalize_email(email),
        "exp": int((datetime.now(timezone.utc) + timedelta(days=expires_days)).timestamp()),
    }
    payload_b64 = base64.urlsafe_b64encode(
        json.dumps(payload, separators=(",", ":")).encode("utf-8")
    ).decode("ascii")
    sig = hmac.new(SECRET_KEY, payload_b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{payload_b64}.{sig}"


def decode_access_token(token: str) -> str | None:
    try:
        payload_b64, sig = token.strip().split(".", 1)
        expected_sig = hmac.new(
            SECRET_KEY,
            payload_b64.encode("ascii"),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(sig, expected_sig):
            return None
        payload = json.loads(base64.urlsafe_b64decode(payload_b64.encode("ascii")))
        if int(payload.get("exp", 0)) < int(datetime.now(timezone.utc).timestamp()):
            return None
        sub = payload.get("sub")
        return str(sub).lower() if sub else None
    except Exception:
        return None


async def get_optional_user_email(
    authorization: str | None = Header(default=None),
) -> str | None:
    """Extract authenticated user email from Bearer token if supplied."""
    if not authorization:
        return None
    parts = authorization.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    return decode_access_token(parts[1])
