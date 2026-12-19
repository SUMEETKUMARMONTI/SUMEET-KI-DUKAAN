from datetime import date

from pydantic import BaseModel


class Daily(BaseModel):
    day: date
    sales_cents: int
    purchases: int


class Dashboard(BaseModel):
    customers: int
    orders: int
    pending: int
    awaiting_shipment: int
    low_stock: int
    sales_cents: int
    daily: list[Daily]


class Customer(BaseModel):
    id: int
    email: str
    blocked: bool


class Comment(BaseModel):
    id: int
    product: str
    rating: int
    body: str
    hidden: bool


class Access(BaseModel, extra="forbid", strict=True):
    blocked: bool


class Visibility(BaseModel, extra="forbid", strict=True):
    hidden: bool
