from alembic import context
from backend.app.core.config import engine
from backend.app.models.database import meta

with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=meta)
    with context.begin_transaction():
        context.run_migrations()
