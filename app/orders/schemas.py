from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.catalog.schemas import Id


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Quantity(Input):
    quantity: int = Field(strict=True, ge=1, le=999)


class AddItem(Quantity):
    product_id: Id


class Checkout(Input):
    shipping_address: str = Field(min_length=5, max_length=1000, pattern=r"^[^\x00]+$")


class Transition(Input):
    status: Literal["cancelled", "shipped", "delivered"]


class Line(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    product_id: int
    product_name: str
    unit_price_cents: int
    quantity: int


class CartLine(Line):
    available: bool


class Basket(BaseModel):
    items: list[CartLine]
    total_cents: int


class Summary(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    currency: str
    created_at: datetime
    total_cents: int
    status: str


class Receipt(Summary):
    shipping_address: str
    items: list[Line]
