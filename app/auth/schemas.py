from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, SecretStr


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Account(Input):
    email: EmailStr


class Credentials(Account):
    password: SecretStr = Field(min_length=12, max_length=128)


def _new_password(value: SecretStr) -> SecretStr:
    raw = value.get_secret_value()
    if len(raw) < 12 or len(raw.encode()) > 72:
        raise ValueError("Use at least 12 characters and at most 72 UTF-8 bytes")
    return value


NewPassword = Annotated[SecretStr, AfterValidator(_new_password)]


class Signup(Account):
    password: NewPassword


class AdminSignup(Signup):
    invite_code: SecretStr = Field(max_length=1024)


class Profile(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    role: str
    is_verified: bool


class Verification(Account):
    code: str = Field(pattern=r"^[0-9]{6}$")


Token = Annotated[str, Field(min_length=1, max_length=2048)]


class Refresh(Input):
    refresh_token: Token


class Reset(Input):
    token: Token
    new_password: NewPassword


class Pair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int = 900


class ChangePassword(Input):
    current_password: SecretStr = Field(min_length=12, max_length=128)
    new_password: NewPassword
