"""${message}"""
from alembic import op
import sqlalchemy as sa
${imports or ""}
revision = ${repr(up_revision)}
down_revision = ${repr(down_revision)}

def upgrade() -> None:
    """Apply schema changes."""
    ${upgrades if upgrades else "pass"}

def downgrade() -> None:
    """Reverse schema changes."""
    ${downgrades if downgrades else "pass"}
