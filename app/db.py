from collections.abc import Iterator
from secrets import token_urlsafe
from typing import Literal, Self

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_ignore_empty=True,
        extra="ignore",
        hide_input_in_errors=True,
    )
    database_url: str = "postgresql+psycopg://postgres@/shop?host=/var/run/postgresql"
    jwt_secret: SecretStr = Field(
        default_factory=lambda: SecretStr(token_urlsafe(48)), min_length=32
    )
    stripe_secret_key: SecretStr | None = None
    stripe_webhook_secret: SecretStr | None = None
    redis_url: str = "redis://redis:6379/0"
    shop_hosted: bool = False
    resend_api_key: SecretStr | None = None
    email_from: str | None = None
    environment: Literal["development", "production"] = "development"
    admin_secret_key: SecretStr | None = None
    smtp_host: str = ""
    smtp_port: int = Field(default=1025, ge=1, le=65535)
    smtp_user: str = ""
    smtp_password: SecretStr | None = None
    smtp_starttls: bool = True
    cors_origin: str = "http://localhost:5173"

    @property
    def production(self) -> bool:
        """Hosted deployments always use production safeguards."""
        return self.shop_hosted or self.environment == "production"

    @property
    def mail_enabled(self) -> bool:
        """Indicate whether an actual transport is configured."""
        return bool(self.smtp_host or self.resend_api_key)

    @model_validator(mode="after")
    def hosted_config(self) -> Self:
        """Reject local defaults and live keys on the public demo."""
        key = self.admin_secret_key
        if (self.production or key) and (
            not key or len(key.get_secret_value().strip()) < 16
        ):
            raise ValueError("ADMIN_SECRET_KEY must contain at least 16 characters")
        if bool(self.smtp_user) != bool(self.smtp_password) or (
            self.smtp_user and not self.smtp_host
        ):
            raise ValueError(
                "Configure SMTP_HOST, SMTP_USER and SMTP_PASSWORD together"
            )
        if self.smtp_host == "mailpit" and not self.smtp_user and not self.production:
            self.smtp_starttls = False
        if (
            self.smtp_host
            and not self.smtp_starttls
            and (self.production or self.smtp_user)
        ):
            raise ValueError("Authenticated and production SMTP require STARTTLS")
        if self.smtp_host.strip().lower() == "smtp-relay.brevo.com" and (
            not self.smtp_user.strip()
            or not self.email_from
            or not self.email_from.strip()
        ):
            raise ValueError(
                "Brevo requires SMTP_USER, SMTP_PASSWORD and verified EMAIL_FROM"
            )
        if self.resend_api_key and not self.email_from:
            raise ValueError("Resend requires EMAIL_FROM")
        if self.shop_hosted:
            if not {"database_url", "redis_url", "jwt_secret"}.issubset(
                self.model_fields_set
            ):
                raise ValueError(
                    "Hosted mode requires DATABASE_URL, REDIS_URL and JWT_SECRET"
                )
            if not self.database_url.startswith(
                ("postgres://", "postgresql://", "postgresql+psycopg://")
            ) or not self.redis_url.startswith(("redis://", "rediss://")):
                raise ValueError("Expected PostgreSQL and Redis connection URLs")
            if (
                self.stripe_secret_key
                and not self.stripe_secret_key.get_secret_value().startswith("sk_test_")
            ):
                raise ValueError("Use a Stripe test key")
            if bool(self.stripe_secret_key) != bool(self.stripe_webhook_secret):
                raise ValueError("Configure both Stripe secrets together")
            if not self.smtp_host and bool(self.resend_api_key) != bool(
                self.email_from
            ):
                raise ValueError("Configure both mail settings together")
        if self.database_url.startswith(("postgres://", "postgresql://")):
            self.database_url = (
                "postgresql+psycopg://" + self.database_url.split("://", 1)[1]
            )
        return self


settings = Settings()
is_neon = (make_url(settings.database_url).host or "").endswith(".neon.tech")
engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,
    hide_parameters=True,
    pool_size=2 if is_neon else 5,
    max_overflow=2 if is_neon else 10,
    pool_timeout=10 if is_neon else 30,
    pool_recycle=300 if is_neon else -1,
)


def get_session() -> Iterator[Session]:
    """Scope a session to one request. Services own transaction boundaries."""
    with Session(engine) as session:
        yield session
