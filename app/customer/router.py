from fastapi import APIRouter, Depends

from app.auth.router import limit
from app.auth.schemas import ChangePassword
from app.auth.service import change_password
from app.catalog.schemas import Id, ProductView
from app.orders.router import DB, Buyer
from app.orders.schemas import Checkout

from . import service
from .schemas import Name, Panel

router = APIRouter(prefix="/customer", tags=["Customer account"])


@router.get("")
def panel(db: DB, user: Buyer) -> Panel:
    """Read your profile, addresses and reviews."""
    return service.panel(db, user.id)


@router.put("/profile", status_code=204)
def rename(db: DB, user: Buyer, body: Name) -> None:
    """Edit your display name."""
    service.rename(db, user.id, body.display_name)


@router.put("/password", status_code=204, dependencies=[Depends(limit)])
def password(db: DB, user: Buyer, body: ChangePassword) -> None:
    """Change your password and sign out on every device."""
    change_password(db, user.id, body)


@router.post("/addresses", status_code=204)
def add(db: DB, user: Buyer, body: Checkout) -> None:
    """Save a shipping address."""
    service.save_address(db, user.id, body.shipping_address)


@router.put("/addresses/{aid}", status_code=204)
def update(db: DB, user: Buyer, aid: Id, body: Checkout) -> None:
    """Replace a saved address."""
    service.save_address(db, user.id, body.shipping_address, aid)


@router.delete("/addresses/{aid}", status_code=204)
def remove(db: DB, user: Buyer, aid: Id) -> None:
    """Forget a saved address."""
    service.save_address(db, user.id, None, aid)


@router.get("/wishlist")
def wishlist(db: DB, user: Buyer) -> list[ProductView]:
    """List your saved products."""
    return service.wishlist(db, user.id)


@router.put("/wishlist/{pid}", status_code=204)
def save(db: DB, user: Buyer, pid: Id) -> None:
    """Save a product once."""
    service.set_wish(db, user.id, pid, True)


@router.delete("/wishlist/{pid}", status_code=204)
def forget(db: DB, user: Buyer, pid: Id) -> None:
    """Remove a saved product."""
    service.set_wish(db, user.id, pid, False)
