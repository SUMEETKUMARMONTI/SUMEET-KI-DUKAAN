from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, model_validator

Slug = Annotated[str, Field(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$", max_length=120)]
Amount = Annotated[int, Field(ge=0, le=2147483647)]
Id = Annotated[int, Field(gt=0, le=2147483647)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class CategoryInput(Input):
    name: str = Field(min_length=1, max_length=100)
    slug: Slug


class CategoryView(CategoryInput):
    model_config = ConfigDict(from_attributes=True)
    id: int


class ProductInput(Input):
    category_id: Id
    name: str = Field(min_length=1, max_length=160)
    slug: Slug
    description: str = Field(min_length=1, max_length=4000)
    price_cents: Amount
    stock: Amount
    images: list[Annotated[HttpUrl, Field(max_length=2048)]] = Field(
        default_factory=list, max_length=12
    )
    active: bool = True


class ProductView(ProductInput):
    id: int
    category: CategoryView


class Filters(Input):
    q: str | None = Field(None, min_length=1, max_length=100)
    category: Slug | None = None
    min_price: Amount | None = None
    max_price: Amount | None = None
    in_stock: bool | None = None
    sort: Literal["featured", "newest", "price_asc", "price_desc", "name"] = "newest"
    page: int = Field(1, ge=1, le=1000000)
    page_size: int = Field(20, ge=1, le=100)

    @model_validator(mode="after")
    def price_range(self) -> Self:
        """Reject inverted price ranges."""
        if (
            self.min_price is not None
            and self.max_price is not None
            and self.min_price > self.max_price
        ):
            raise ValueError("Invalid price range")
        return self


class Page(BaseModel):
    items: list[ProductView]
    total: int
    page: int
    page_size: int
