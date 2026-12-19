from collections.abc import Iterator
from contextlib import contextmanager

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Category, Product

from . import repository as repo
from .schemas import (
    CategoryInput,
    CategoryView,
    Filters,
    Page,
    ProductInput,
    ProductView,
)


@contextmanager
def _write(db: Session) -> Iterator[None]:
    try:
        yield
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Duplicate value or referenced record") from exc


def _category(db: Session, cid: int) -> Category:
    c = repo.category(db, cid)
    if not c:
        raise HTTPException(404, "Category not found")
    return c


def categories(db: Session) -> list[CategoryView]:
    """Return available categories."""
    return [CategoryView.model_validate(c) for c in repo.categories(db)]


def save_category(
    db: Session, body: CategoryInput, cid: int | None = None
) -> CategoryView:
    """Create or rename a category."""
    with _write(db):
        c = Category() if cid is None else _category(db, cid)
        c.name, c.slug = body.name, body.slug
        repo.save(db, c)
        return CategoryView.model_validate(c)


def remove_category(db: Session, cid: int) -> None:
    """Only empty categories may be removed."""
    with _write(db):
        if not repo.remove_category(db, _category(db, cid)):
            raise HTTPException(409, "Category is in use")


def product_view(p: Product, c: Category, urls: list[str]) -> ProductView:
    """Combine a product with its prefetched category and gallery."""
    return ProductView.model_validate(
        {
            **{k: getattr(p, k) for k in ProductInput.model_fields if k != "images"},
            "id": p.id,
            "category": c,
            "images": urls,
        }
    )


def browse(db: Session, f: Filters) -> Page:
    """Combine product rows with one gallery lookup."""
    total, rows = repo.browse(db, f)
    return product_page(db, rows, total, f.page, f.page_size)


def product_page(
    db: Session, rows: list[tuple[Product, Category]], total: int, page: int, size: int
) -> Page:
    """Build product views with one image query per page."""
    urls = repo.images(db, [p.id for p, c in rows])
    return Page(
        items=[product_view(p, c, urls[p.id]) for p, c in rows],
        total=total,
        page=page,
        page_size=size,
    )


def _product(db: Session, pid: int, admin: bool = False) -> Product:
    p = repo.product(db, pid, admin)
    if not p or (not admin and not p.active):
        raise HTTPException(404, "Product not found")
    return p


def detail(db: Session, pid: int) -> ProductView:
    """Hide archived products from storefront visitors."""
    p = _product(db, pid)
    return product_view(p, _category(db, p.category_id), repo.images(db, [pid])[pid])


def save_product(
    db: Session,
    body: ProductInput,
    pid: int | None = None,
    expected_stock: int | None = None,
) -> ProductView:
    """Replace a product and all its images together."""
    with _write(db):
        p = Product() if pid is None else _product(db, pid, True)
        if expected_stock is not None and p.stock != expected_stock:
            raise HTTPException(
                409, "Stock changed. Close and reopen the editor to refresh."
            )
        c = _category(db, body.category_id)
        for key, value in body.model_dump(exclude={"images"}).items():
            setattr(p, key, value)
        repo.save(db, p)
        urls = [str(url) for url in body.images]
        repo.gallery(db, p.id, urls)
        return product_view(p, c, urls)


def archive(db: Session, pid: int) -> None:
    """Preserve references for historical orders."""
    with _write(db):
        _product(db, pid, True).active = False
