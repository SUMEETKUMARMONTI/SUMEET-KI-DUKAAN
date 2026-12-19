import logging
from collections.abc import Callable
from email.message import EmailMessage
from ipaddress import ip_address
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from redis import Redis, RedisError
from sqlalchemy.orm import Session

from app.db import get_session, settings
from app.mail import deliver
from app.models import User

from . import service
from .schemas import (
    Account,
    AdminSignup,
    Credentials,
    Pair,
    Profile,
    Refresh,
    Reset,
    Signup,
    Verification,
)

DB = Annotated[Session, Depends(get_session)]
cache = Redis.from_url(settings.redis_url, socket_timeout=2, socket_connect_timeout=2)


def limit(request: Request) -> None:
    """Apply an atomic per-client, per-route one-minute quota."""
    client = request.client.host if request.client else "unknown"
    if settings.shop_hosted:
        try:
            client = str(
                ip_address(
                    request.headers.get("x-forwarded-for", "").split(",")[-1].strip()
                )
            )
        except ValueError:
            pass
    key = f"auth:{client}:{request.url.path}"
    try:
        count: object = cache.eval(
            "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",
            1,
            key,
        )
    except RedisError:
        raise HTTPException(503, "Authentication temporarily unavailable") from None
    if not isinstance(count, int):
        raise HTTPException(503, "Authentication temporarily unavailable")
    if count > 10:
        raise HTTPException(429, "Too many requests", headers={"Retry-After": "60"})


router = APIRouter(prefix="/auth", tags=["Authentication"])
write = [Depends(limit)]
invite_router = APIRouter(tags=["Administration"])


@invite_router.post("/admin/signup", status_code=201, dependencies=write)
def signup(body: AdminSignup, db: DB, tasks: BackgroundTasks) -> Profile:
    """Create an administrator with a valid private invitation."""
    profile, code = service.register_admin(db, body)
    tasks.add_task(send_signup, profile.email, code)
    return profile


def get_current_user(
    db: DB,
    credentials: Annotated[
        HTTPAuthorizationCredentials | None, Depends(HTTPBearer(auto_error=False))
    ],
) -> User:
    """Resolve an active bearer session."""
    if not credentials:
        raise HTTPException(
            401, "Bearer token required", headers={"WWW-Authenticate": "Bearer"}
        )
    return service.authenticate(db, credentials.credentials, "access")[0]


def require_role(role: Literal["admin", "customer"]) -> Callable[[User], User]:
    """Resolve the current database role on each request, without role inheritance."""

    def check_role(user: Annotated[User, Depends(get_current_user)]) -> User:
        if user.role != role:
            raise HTTPException(403, f"{role.capitalize()} role required")
        return user

    return check_role


require_admin = require_role("admin")
require_customer = require_role("customer")


@router.get("/me", response_model=Profile)
def me(user: Annotated[User, Depends(get_current_user)]) -> User:
    """Return the signed-in account."""
    return user


@router.get("/admin", response_model=Profile)
def admin(user: Annotated[User, Depends(require_admin)]) -> User:
    """Verify administrator permissions."""
    return user


@router.post("/register", status_code=201, dependencies=write)
def register(body: Signup, db: DB, tasks: BackgroundTasks) -> Profile:
    """Create a customer account."""
    profile, code = service.register(db, body)
    tasks.add_task(send_signup, profile.email, code)
    return profile


def send_signup(email: str, code: str) -> None:
    """Send the one-time code without exposing it through the API."""
    if not settings.production and not settings.mail_enabled:
        print(f"Development signup OTP: {code}", flush=True)
        return
    message = EmailMessage()
    message["To"] = email
    message["From"] = "support@shopsphere.test"
    message["Subject"] = "Verify your SUMEET KI DUKAAN email"
    message.set_content(
        f"Your signup code is {code}. It expires in 10 minutes. Never share this code."
    )
    try:
        deliver(message)
    except OSError:
        logging.getLogger("shopsphere").error('{"event":"signup_delivery_failed"}')


@router.post("/verify-email", status_code=204, dependencies=write)
def verify_email(body: Verification, db: DB) -> None:
    """Verify a pending signup without starting a session."""
    service.verify_email(db, body)


@router.post("/resend-otp", status_code=202, dependencies=write)
def resend_otp(body: Account, db: DB, tasks: BackgroundTasks) -> dict[str, str]:
    """Queue a replacement code for eligible accounts."""
    code = service.resend_code(db, body.email)
    if code:
        tasks.add_task(send_signup, body.email.lower(), code)
    return {"message": "If verification is pending, check your inbox."}


@router.post("/login", dependencies=write)
def login(body: Credentials, db: DB) -> Pair:
    """Start a customer session."""
    return service.login(db, body, role="customer")


@invite_router.post("/admin/login", dependencies=write)
def admin_login(body: Credentials, db: DB) -> Pair:
    """Start a session for an existing administrator."""
    return service.login(db, body, role="admin")


@router.post("/refresh", dependencies=write)
def refresh(body: Refresh, db: DB) -> Pair:
    """Exchange the current refresh token once."""
    return service.refresh(db, body.refresh_token)


@router.post("/logout", status_code=204, dependencies=write)
def logout(body: Refresh, db: DB) -> None:
    """Close the current device session."""
    service.logout(db, body.refresh_token)


def send_reset(email: str, token: str) -> None:
    """Expose a console OTP only during unconfigured local development."""
    if not settings.production and not settings.mail_enabled:
        print(f"Development reset OTP: {token}", flush=True)
        return
    message = EmailMessage()
    message["To"] = email
    message["From"] = "support@shopsphere.test"
    message["Subject"] = "Reset your SUMEET KI DUKAAN password"
    message.set_content(f"Enter this code within 15 minutes:\n\n{token}\n")
    try:
        deliver(message)
    except OSError:
        logging.getLogger("shopsphere").error('{"event":"reset_delivery_failed"}')


@router.post("/forgot-password", status_code=202, dependencies=write)
def forgot(body: Account, db: DB, tasks: BackgroundTasks) -> dict[str, str]:
    """Return the same response regardless of account existence."""
    if settings.production and not settings.mail_enabled:
        raise HTTPException(503, "Password recovery is unavailable on this demo.")
    token = service.request_reset(db, body.email)
    if token:
        tasks.add_task(send_reset, body.email.lower(), token)
    return {"message": "If registered, check your inbox."}


@router.post("/reset-password", status_code=204, dependencies=write)
def reset(body: Reset, db: DB) -> None:
    """Set a new password using the emailed code."""
    service.reset(db, body)
