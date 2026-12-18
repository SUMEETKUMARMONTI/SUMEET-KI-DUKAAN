"""Build transient SQLAlchemy rows. Tests own their sessions and commits."""

import factory

from app.models import Category, Product, User


class UserFactory(factory.Factory):
    class Meta:
        model = User

    email = factory.Sequence(lambda n: f"shopper-{n}@example.com")
    password_hash = "unused"
    role = "customer"


class CategoryFactory(factory.Factory):
    class Meta:
        model = Category

    name = factory.Sequence(lambda n: f"Category {n}")
    slug = factory.LazyAttribute(lambda obj: obj.name.lower().replace(" ", "-"))


class ProductFactory(factory.Factory):
    class Meta:
        model = Product

    name = factory.Sequence(lambda n: f"Book {n}")
    slug = factory.LazyAttribute(lambda obj: obj.name.lower().replace(" ", "-"))
    description = "Book"
    stock = 5
    price_cents = 250
    active = True
