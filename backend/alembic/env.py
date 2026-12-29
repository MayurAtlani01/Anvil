from logging.config import fileConfig
from alembic import context
from sqlalchemy import create_engine, pool

from app.core.config import settings
from app.db.database import Base, normalize_database_url
import app.db.models  # noqa: F401

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata


def get_migration_url() -> str:
    # A caller (tests, local setup) may name the database; otherwise prefer the non-pooled URL.
    override = config.attributes.get("database_url") or config.get_main_option("sqlalchemy.url")
    return normalize_database_url(override or settings.DIRECT_DATABASE_URL.strip() or settings.DATABASE_URL)


def include_object(obj, name, type_, reflected, compare_to) -> bool:
    """Ignore tables this backend does not own (e.g. studio_*), so autogenerate never drops them."""
    return not (type_ == "table" and reflected and compare_to is None)


def run_migrations_offline() -> None:
    context.configure(
        url=get_migration_url(),
        target_metadata=target_metadata,
        include_object=include_object,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = create_engine(get_migration_url(), poolclass=pool.NullPool, hide_parameters=True)

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            include_object=include_object,
            render_as_batch=connection.dialect.name == "sqlite",
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
