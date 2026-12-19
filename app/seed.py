"""Load the demonstration catalog once per slug."""

import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import engine
from app.models import Category, Product

CATALOG = """Audio
Harbor Wireless Headphones|719920|Over-ear cushions and a folding frame with 40 hours of playback.
Pebble Pocket Speaker|279920|Water-resistant Bluetooth speaker with a woven carry loop.
Studio USB Microphone|559920|Cardioid desktop microphone with a tap-to-mute switch.
Sprint Sport Earbuds|399920|Secure ear hooks and three silicone tip sizes for running.
Willow Record Player|1272000|Two-speed belt drive with a built-in phono preamp.
Echo Monitor Pair|1432000|Powered bookshelf speakers with rear bass controls.
Braided Aux Cable|71920|A 1.5 m stereo cable with slim 3.5 mm connectors.
Walnut Headphone Stand|199920|Curved wood support with a weighted felt-lined base.
Metro Wired Earbuds|119920|Inline microphone and a right-angle plug for commuting.
Travel Audio Case|151920|Zipped hard shell with a mesh pocket for charging cables.

Office
Orbit Wireless Mouse|239920|Quiet buttons and adjustable tracking for two paired devices.
Slate Mechanical Keyboard|792000|Compact 75% layout with tactile switches and USB-C.
Linen Desk Mat|196000|A 75 by 35 cm writing surface with a rubber base.
Rise Laptop Stand|336000|Adjustable aluminum riser for laptops up to 16 inches.
Focus Desk Lamp|439920|Dimmable LED task lamp with three color temperatures.
Grid Dot Journal|103920|192 numbered A5 pages on ivory paper.
Brass Pen Cup|127920|Weighted metal organizer with a cork underside.
Dock USB Hub|319920|Four USB ports and a full-size SD card reader.
Cable Clips Set|63920|Six adhesive silicone clips for desk edges.
Weekly Planner Pad|87920|52 undated tear-off pages with space for priorities.

Kitchen
Stoneware Mug Set|215920|Four stackable ceramic mugs with a speckled glaze.
Pour Over Dripper|156000|Ribbed ceramic cone for two cups of filter coffee.
Burr Coffee Grinder|599920|Manual stainless burrs with 24 grind settings.
Maple Cutting Board|360000|Reversible hardwood board with a juice groove.
Cast Iron Skillet|319920|Preseasoned 10-inch pan with a helper handle.
Glass Storage Set|263920|Three nesting containers with snap-lock lids.
Digital Kitchen Scale|151920|Gram precision up to 5 kg with a tare button.
Gooseneck Kettle|527920|One-liter electric kettle with a narrow pouring spout.
Silicone Spatula Trio|103920|Flexible one-piece spatulas in three sizes.
Cotton Tea Towels|119920|Four machine-washable waffle weave towels.

Outdoors
Summit Daypack|552000|A 22-liter hiking pack with a ventilated back panel.
Trail Steel Bottle|207920|Insulated 750 ml bottle with a leak-resistant cap.
Ridge Trekking Poles|479920|Collapsible aluminum pair with cork grips.
Dune Picnic Blanket|279920|Foldable two-person mat with waterproof backing.
Camp Lantern|239920|Rechargeable LED light with a hanging hook.
Pine Hammock|359920|Lightweight nylon sling supplied with tree straps.
Dry Bag 10L|159920|Roll-top sack with welded seams for paddling trips.
Field Compass|119920|Clear baseplate with a rotating degree bezel.
Peak Rain Cover|135920|Reflective pack cover for bags from 20 to 35 liters.
Cedar Camp Stool|223920|Folding tripod seat with a shoulder strap.

Fitness
Cork Yoga Mat|399920|Natural cork surface over a 5 mm rubber base.
Resistance Loop Set|143920|Five color-coded bands from light to heavy.
Speed Jump Rope|111920|Adjustable coated cable with bearing handles.
Core Foam Roller|183920|Firm 45 cm roller with a textured finish.
Balance Yoga Blocks|151920|Two high-density foam blocks with beveled edges.
Iron Kettlebell 8kg|319920|Flat-bottom weight with a powder-coated handle.
Grip Training Pair|95920|Spring hand grips with padded handles.
Gym Duffel 30L|367920|Separate shoe compartment and removable shoulder strap.
Microfiber Gym Towel|79920|Quick-drying towel with a hanging loop.
Pilates Ring|199920|Flexible 38 cm ring with padded inner and outer grips."""


def _slug(text: str) -> str:
    return re.sub("[^a-z0-9]+", "-", text.lower())


def seed(db: Session) -> int:
    """Insert missing items in one transaction without resetting edited stock."""
    categories = {c.slug: c for c in db.scalars(select(Category))}
    existing = set(db.scalars(select(Product.slug)))
    added = 0
    for group in CATALOG.split("\n\n"):
        name, *rows = group.splitlines()
        slug = _slug(name)
        if slug not in categories:
            categories[slug] = Category(name=name, slug=slug)
            db.add(categories[slug])
            db.flush()
        for index, row in enumerate(rows):
            title, price, description = row.split("|")
            if _slug(title) in existing:
                continue
            db.add(
                Product(
                    category_id=categories[slug].id,
                    name=title,
                    slug=_slug(title),
                    description=description,
                    stock=(index * 13) % 47,
                    price_cents=int(price),
                    active=True,
                )
            )
            added += 1
    db.commit()
    return added


if __name__ == "__main__":
    with Session(engine) as session:
        print(f"Added {seed(session)} products.")
