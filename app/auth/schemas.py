from typing import Annotated

from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Account(Input):
    email: EmailStr


class Credentials(Account):
    password: SecretStr = Field(min_length=12, max_length=128)


class AdminSignup(Credentials):
    invite_code: SecretStr = Field(max_length=1024)


class Profile(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    role: str


Token = Annotated[str, Field(min_length=1, max_length=2048)]


class Refresh(Input):
    refresh_token: Token


class Reset(Input):
    token: Token
    new_password: SecretStr = Field(min_length=12, max_length=128)


class Pair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int = 900
