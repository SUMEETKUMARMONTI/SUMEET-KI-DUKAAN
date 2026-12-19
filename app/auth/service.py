import hmac
import logging
import secrets
from hashlib import sha256
from secrets import compare_digest, token_urlsafe
from threading import BoundedSemaphore
from time import time
from typing import Literal

import bcrypt
import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import settings
from app.models import AuthGrant, User

from . import repository as repo
from .schemas import (
    AdminSignup,
    ChangePassword,
    Credentials,
    Pair,
    Profile,
    Reset,
    Signup,
    Verification,
)

legacy_hasher = PasswordHasher()
_hash_slots = BoundedSemaphore(1 if settings.shop_hosted else 4)


def _hash(password: str) -> str:
    with _hash_slots:
        return bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=12)).decode()


_dummy = _hash(token_urlsafe())


def _matches(encoded: str, password: str) -> bool:
    raw = password.encode()
    with _hash_slots:
        try:
            if encoded.startswith("$argon2id$"):
                return legacy_hasher.verify(encoded, password)
            if len(raw) > 72:
                return False
            return bcrypt.checkpw(raw, encoded.encode())
        except (VerificationError, InvalidHashError, ValueError):
            return False


_week = 7 * 86400


def _digest(value: str) -> str:
    return sha256(value.encode()).hexdigest()


def _sign(g: AuthGrant, kind: str, expiry: int) -> str:
    return jwt.encode(
        dict(
            sub=str(g.user_id),
            sid=g.id,
            kind=kind,
            iat=int(time()),
            exp=expiry,
            jti=token_urlsafe(),
        ),
        settings.jwt_secret.get_secret_value(),
        algorithm="HS256",
    )


def authenticate(db: Session, token: str, kind: str) -> tuple[User, AuthGrant]:
    """Verify purpose, expiry, live session and single-use credentials."""
    invalid = HTTPException(
        401, "Invalid or expired token", headers={"WWW-Authenticate": "Bearer"}
    )
    try:
        data = jwt.decode(
            token,
            settings.jwt_secret.get_secret_value(),
            algorithms=["HS256"],
            options={"require": ["exp", "iat", "sub", "kind", "sid", "jti"]},
        )
        if data["kind"] != kind:
            raise invalid
        user = repo.owner(db, int(data["sub"]), kind != "access")
        g = repo.grant(db, data["sid"])
    except (jwt.InvalidTokenError, ValueError, TypeError) as exc:
        raise invalid from exc
    if (
        not user
        or user.blocked
        or not user.is_verified
        or not g
        or g.user_id != user.id
        or g.expires_at <= time()
        or g.kind != ("reset" if kind == "reset" else "refresh")
    ):
        raise invalid
    if kind != "access" and not compare_digest(g.digest, _digest(token)):
        if kind == "refresh":
            db.delete(g)
            db.commit()
        raise invalid
    return user, g


def register(db: Session, body: Signup) -> tuple[Profile, str]:
    """Keep public registration customer-only."""
    return _create_account(db, body, "customer")


def register_admin(db: Session, body: AdminSignup) -> tuple[Profile, str]:
    """Validate the private invite before looking up or hashing an account."""
    key = settings.admin_secret_key
    if not key:
        raise HTTPException(503, "Admin signup is disabled")
    if not secrets.compare_digest(
        body.invite_code.get_secret_value().encode(), key.get_secret_value().encode()
    ):
        logging.getLogger("shopsphere").warning(
            '{"event":"admin_invite_failed","status":403}'
        )
        raise HTTPException(403, "Invalid invite code")
    return _create_account(db, body, "admin")


def _create_account(db: Session, body: Signup, role: str) -> tuple[Profile, str]:
    _require_delivery()
    user = User(
        email=body.email.lower(),
        password_hash=_hash(body.password.get_secret_value()),
        role=role,
    )
    try:
        repo.save(db, user)
        code = _issue_code(user)
        result = Profile.model_validate(user)
        db.commit()
        return result, code
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Email already registered") from exc


def _new(db: Session, user: User, kind: str, ttl: int) -> AuthGrant:
    g = AuthGrant(
        user_id=user.id,
        kind=kind,
        digest=_digest(token_urlsafe()),
        expires_at=int(time()) + ttl,
    )
    repo.save(db, g)
    return g


def _issue(db: Session, g: AuthGrant) -> Pair:
    refresh = _sign(g, "refresh", g.expires_at)
    g.digest = _digest(refresh)
    result = Pair(
        access_token=_sign(g, "access", min(int(time()) + 900, g.expires_at)),
        refresh_token=refresh,
        expires_in=min(900, g.expires_at - int(time())),
    )
    db.commit()
    return result


def login(
    db: Session, body: Credentials, *, role: Literal["customer", "admin"]
) -> Pair:
    """Check credentials first, then the route's role before creating any grant."""
    user = repo.by_email(db, body.email)
    password = body.password.get_secret_value()
    if not _matches(user.password_hash if user else _dummy, password) or not user:
        raise HTTPException(401, "Invalid credentials")
    if user.blocked:
        raise HTTPException(403, "Account suspended. Contact the store.")
    if user.role != role:
        raise HTTPException(403, "Use the other sign-in page for this account.")
    if not user.is_verified:
        raise HTTPException(
            403,
            "Verify your email before signing in.",
            headers={"X-Verification-Required": "true"},
        )
    if user.password_hash.startswith("$argon2id$") and len(password.encode()) <= 72:
        user.password_hash = _hash(password)
    return _issue(db, _new(db, user, "refresh", _week))


def refresh(db: Session, token: str) -> Pair:
    """Rotate the refresh credential under the account lock."""
    return _issue(db, authenticate(db, token, "refresh")[1])


def logout(db: Session, token: str) -> None:
    """Invalidate both tokens for this device."""
    db.delete(authenticate(db, token, "refresh")[1])
    db.commit()


def request_reset(db: Session, email: str) -> str | None:
    """Replace previous reset grants and return a token only to the mailer."""
    user = repo.by_email(db, email)
    if not user or user.blocked or not user.is_verified:
        return None
    repo.revoke(db, user.id, "reset")
    g = _new(db, user, "reset", 900)
    token = _sign(g, "reset", g.expires_at)
    g.digest = _digest(token)
    db.commit()
    return token


def reset(db: Session, body: Reset) -> None:
    """Consume the reset and sign out all devices atomically."""
    user, _ = authenticate(db, body.token, "reset")
    user.password_hash = _hash(body.new_password.get_secret_value())
    repo.revoke(db, user.id)
    db.commit()


def change_password(db: Session, uid: int, body: ChangePassword) -> None:
    """Recheck the current credential and revoke all sessions and recovery links."""
    user = repo.owner(db, uid, True)
    current = body.current_password.get_secret_value()
    new = body.new_password.get_secret_value()
    if not user or not _matches(user.password_hash, current):
        raise HTTPException(403, "Current password is incorrect")
    if current == new:
        raise HTTPException(422, "Choose a different password")
    user.password_hash = _hash(new)
    repo.revoke(db, uid)
    db.commit()


OTP_TTL = 600
RESEND_DELAY = 60
MAX_ATTEMPTS = 5


def _require_delivery() -> None:
    if settings.production and not settings.mail_enabled:
        raise HTTPException(503, "Email verification is unavailable. Please try later.")


def _code_digest(user: User, code: str) -> str:
    payload = f"signup:{user.id}:{user.otp_sent_at}:{code}".encode()
    return hmac.digest(
        settings.jwt_secret.get_secret_value().encode(), payload, "sha256"
    ).hex()


def _issue_code(user: User) -> str:
    code = f"{secrets.randbelow(1000000):06d}"
    if user.otp_digest and compare_digest(user.otp_digest, _code_digest(user, code)):
        code = f"{(int(code)+1)%1000000:06d}"
    user.otp_sent_at = int(time())
    user.otp_attempts = 0
    user.otp_digest = _code_digest(user, code)
    return code


def resend_code(db: Session, email: str) -> str | None:
    """Replace a pending code under the same account lock as verification."""
    _require_delivery()
    user = repo.by_email(db, email)
    if not user or user.is_verified:
        return None
    remaining = (user.otp_sent_at or 0) + RESEND_DELAY - int(time())
    if remaining > 0:
        raise HTTPException(
            429,
            "Please wait before requesting another code.",
            headers={"Retry-After": str(remaining)},
        )
    code = _issue_code(user)
    db.commit()
    return code


def verify_email(db: Session, body: Verification) -> None:
    """Consume a single code and commit each failed attempt under the user lock."""
    user = repo.by_email(db, body.email)
    if not user or user.is_verified or not user.otp_digest or user.otp_sent_at is None:
        raise HTTPException(400, "Invalid or already used code.")
    if int(time()) >= user.otp_sent_at + OTP_TTL:
        raise HTTPException(410, "Code expired. Request a new code.")
    exhausted = HTTPException(429, "Too many incorrect attempts. Request a new code.")
    if user.otp_attempts >= MAX_ATTEMPTS:
        raise exhausted
    if not compare_digest(user.otp_digest, _code_digest(user, body.code)):
        user.otp_attempts += 1
        locked = user.otp_attempts >= MAX_ATTEMPTS
        db.commit()
        if locked:
            raise exhausted
        raise HTTPException(400, "Incorrect verification code.")
    user.is_verified = True
    user.otp_digest = None
    user.otp_sent_at = None
    user.otp_attempts = 0
    db.commit()
