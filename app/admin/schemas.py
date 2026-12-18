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
