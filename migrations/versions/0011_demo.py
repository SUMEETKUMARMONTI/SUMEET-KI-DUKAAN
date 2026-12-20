"""Support confirmed demo orders separately from paid sales."""

import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
OLD = "status IN ('pending','paid','shipped','delivered','cancelled','refunded')"
NEW = OLD.replace("'pending'", "'pending','confirmed'")


def _change(rule: str) -> None:
    bind = op.get_bind()
    if bind.dialect.name == "sqlite":
        # Batch recreation omits unnamed checks. Preserve the amount check.
        table = sa.Table("orders", sa.MetaData(), autoload_with=bind)
        for constraint in list(table.constraints):
            if isinstance(constraint, sa.CheckConstraint) and "status" in str(
                constraint.sqltext
            ):
                table.constraints.remove(constraint)
        with op.batch_alter_table(
            "orders", copy_from=table, recreate="always"
        ) as batch:
            batch.create_check_constraint("orders_status_check", rule)
        return
    checks = sa.inspect(bind).get_check_constraints("orders")
    name = next(c["name"] for c in checks if "status" in c["sqltext"])
    assert name
    op.drop_constraint(name, "orders", type_="check")
    op.create_check_constraint("orders_status_check", "orders", rule)


def upgrade() -> None:
    """Allow confirmed demo orders."""
    _change(NEW)


def downgrade() -> None:
    """Keep confirmed orders intact by rejecting incompatible downgrades."""
    if op.get_bind().scalar(
        sa.text("SELECT count(*) FROM orders WHERE status='confirmed'")
    ):
        raise RuntimeError("Confirmed orders require revision 0011")
    _change(OLD)
