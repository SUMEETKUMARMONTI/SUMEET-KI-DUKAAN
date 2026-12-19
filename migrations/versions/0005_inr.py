"""Preserve original receipt currencies and reprice unedited demo products."""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
PRICES = {
    "harbor-wireless-headphones": 8999,
    "pebble-pocket-speaker": 3499,
    "studio-usb-microphone": 6999,
    "sprint-sport-earbuds": 4999,
    "willow-record-player": 15900,
    "echo-monitor-pair": 17900,
    "braided-aux-cable": 899,
    "walnut-headphone-stand": 2499,
    "metro-wired-earbuds": 1499,
    "travel-audio-case": 1899,
    "orbit-wireless-mouse": 2999,
    "slate-mechanical-keyboard": 9900,
    "linen-desk-mat": 2450,
    "rise-laptop-stand": 4200,
    "focus-desk-lamp": 5499,
    "grid-dot-journal": 1299,
    "brass-pen-cup": 1599,
    "dock-usb-hub": 3999,
    "cable-clips-set": 799,
    "weekly-planner-pad": 1099,
    "stoneware-mug-set": 2699,
    "pour-over-dripper": 1950,
    "burr-coffee-grinder": 7499,
    "maple-cutting-board": 4500,
    "cast-iron-skillet": 3999,
    "glass-storage-set": 3299,
    "digital-kitchen-scale": 1899,
    "gooseneck-kettle": 6599,
    "silicone-spatula-trio": 1299,
    "cotton-tea-towels": 1499,
    "summit-daypack": 6900,
    "trail-steel-bottle": 2599,
    "ridge-trekking-poles": 5999,
    "dune-picnic-blanket": 3499,
    "camp-lantern": 2999,
    "pine-hammock": 4499,
    "dry-bag-10l": 1999,
    "field-compass": 1499,
    "peak-rain-cover": 1699,
    "cedar-camp-stool": 2799,
    "cork-yoga-mat": 4999,
    "resistance-loop-set": 1799,
    "speed-jump-rope": 1399,
    "core-foam-roller": 2299,
    "balance-yoga-blocks": 1899,
    "iron-kettlebell-8kg": 3999,
    "grip-training-pair": 1199,
    "gym-duffel-30l": 4599,
    "microfiber-gym-towel": 999,
    "pilates-ring": 2499,
}


def _prices(old: int, new: int) -> None:
    op.get_bind().execute(
        sa.text(
            "UPDATE products SET price_cents=:new WHERE slug=:slug AND price_cents=:old"
        ),
        [dict(slug=s, old=v * old, new=v * new) for s, v in PRICES.items()],
    )


def upgrade() -> None:
    """Backfill existing orders as USD. New orders use INR."""
    op.add_column(
        "orders",
        sa.Column("currency", sa.String(3), nullable=False, server_default="USD"),
    )
    _prices(1, 80)


def downgrade() -> None:
    """Restore the demo price list only before any INR orders exist."""
    if op.get_bind().scalar(
        sa.text("SELECT count(*) FROM orders WHERE currency='INR'")
    ):
        raise RuntimeError("Cannot discard INR receipt currency")
    _prices(80, 1)
    op.drop_column("orders", "currency")
