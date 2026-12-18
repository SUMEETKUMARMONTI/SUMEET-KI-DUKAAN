from collections.abc import Iterator
from secrets import token_urlsafe
from typing import Self

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import create_engine
from sqlalchemy.orm import Session


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", extra="ignore", hide_input_in_errors=True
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
    smtp_host: str = "mailpit"
    cors_origin: str = "http://localhost:5173"

    @model_validator(mode="after")
    def hosted_config(self) -> Self:
        """Reject local defaults and live keys on the public demo."""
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
            if bool(self.resend_api_key) != bool(self.email_from):
                raise ValueError("Configure both mail settings together")
        if self.database_url.startswith(("postgres://", "postgresql://")):
            self.database_url = (
                "postgresql+psycopg://" + self.database_url.split("://", 1)[1]
            )
        return self


settings = Settings()
engine = create_engine(settings.database_url, pool_pre_ping=True, hide_parameters=True)


def get_session() -> Iterator[Session]:
    """Scope a session to one request. Services own transaction boundaries."""
    with Session(engine) as session:
        yield session
