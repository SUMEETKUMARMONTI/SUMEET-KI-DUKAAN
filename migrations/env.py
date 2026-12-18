from alembic import context

from app.db import engine
from app.models import Base


def include_object(
    obj: object, name: str | None, type_: str, reflected: bool, compare_to: object
) -> bool:
    """Leave PostgreSQL expression indexes under manual migration control."""
    return not (
        type_ == "index"
        and reflected
        and name in {"ix_catalog_name_trgm", "ix_catalog_description_trgm"}
    )


if context.is_offline_mode():
    context.configure(url=engine.url, target_metadata=Base.metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    with engine.connect() as connection:
        context.configure(
            connection=connection,
            include_object=include_object,
            target_metadata=Base.metadata,
        )
        with context.begin_transaction():
            context.run_migrations()
