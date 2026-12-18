from sqlalchemy import case, delete, func, select
from sqlalchemy.orm import Session

from app.models import Category, Product, ProductImage

from .schemas import Filters


def categories(db: Session) -> list[Category]:
    """List categories alphabetically."""
    return list(db.scalars(select(Category).order_by(Category.name)))


def category(db: Session, cid: int) -> Category | None:
    """Load a category by primary key."""
    return db.get(Category, cid)


def product(db: Session, pid: int, lock: bool = False) -> Product | None:
    """Lock the product before changing its gallery or stock."""
    return db.get(Product, pid, with_for_update=lock)


def images(db: Session, ids: list[int]) -> dict[int, list[str]]:
    """Batch the ordered galleries for one page."""
    result: dict[int, list[str]] = {i: [] for i in ids}
    if ids:
        for pid, url in db.execute(
            select(ProductImage.product_id, ProductImage.url)
            .where(ProductImage.product_id.in_(ids))
            .order_by(ProductImage.position)
        ):
            result[pid].append(url)
    return result


def browse(db: Session, f: Filters) -> tuple[int, list[tuple[Product, Category]]]:
    """Join categories before paging and break sort ties by ID."""
    query = select(Product, Category).join(Category).where(Product.active.is_(True))
    if f.q:
        term = f.q.lower()
        query = query.where(
            func.lower(Product.name).contains(term, autoescape=True)
            | func.lower(Product.description).contains(term, autoescape=True)
        )
    if f.category:
        query = query.where(Category.slug == f.category)
    if f.min_price is not None:
        query = query.where(Product.price_cents >= f.min_price)
    if f.max_price is not None:
        query = query.where(Product.price_cents <= f.max_price)
    if f.in_stock is not None:
        query = query.where(Product.stock > 0 if f.in_stock else Product.stock == 0)
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    order = {
        "featured": case(
            {
                "pebble-pocket-speaker": 0,
                "slate-mechanical-keyboard": 1,
                "gooseneck-kettle": 2,
                "trail-steel-bottle": 3,
                "willow-record-player": 4,
                "focus-desk-lamp": 5,
                "dune-picnic-blanket": 6,
                "gym-duffel-30l": 7,
            },
            value=Product.slug,
            else_=8,
        ).asc(),
        "newest": Product.created_at.desc(),
        "price_asc": Product.price_cents.asc(),
        "price_desc": Product.price_cents.desc(),
        "name": Product.name.asc(),
    }[f.sort]
    rows = db.execute(
        query.order_by(order, Product.id)
        .offset((f.page - 1) * f.page_size)
        .limit(f.page_size)
    )
    return total, [(p, c) for p, c in rows]


def save(db: Session, row: Product | Category) -> None:
    """Flush constraints inside the service transaction."""
    db.add(row)
    db.flush()


def gallery(db: Session, pid: int, urls: list[str]) -> None:
    """Replace ordered image URLs atomically."""
    db.execute(delete(ProductImage).where(ProductImage.product_id == pid))
    db.add_all(
        ProductImage(product_id=pid, url=url, position=i) for i, url in enumerate(urls)
    )


def remove_category(db: Session, c: Category) -> bool:
    """Keep referenced categories, including those with archived items."""
    if db.scalar(select(Product.id).where(Product.category_id == c.id).limit(1)):
        return False
    db.delete(c)
    return True
