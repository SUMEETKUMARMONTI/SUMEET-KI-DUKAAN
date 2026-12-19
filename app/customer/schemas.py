from pydantic import BaseModel, Field

from app.orders.schemas import Input


class Name(Input):
    display_name: str = Field(min_length=1, max_length=80, pattern=r"^[^\x00-\x1f]+$")


class Address(BaseModel):
    id: int
    shipping_address: str


class Feedback(BaseModel):
    product_name: str
    product_id: int
    rating: int
    body: str


class Panel(BaseModel):
    display_name: str
    addresses: list[Address]
    reviews: list[Feedback]
