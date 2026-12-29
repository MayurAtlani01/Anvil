import logging
from typing import Generator
from sqlalchemy import create_engine, inspect
from sqlalchemy.engine import make_url
from sqlalchemy.orm import declarative_base, sessionmaker, Session
from app.core.config import settings

logger = logging.getLogger("anvil.db")


def normalize_database_url(url: str) -> str:
    """Select the psycopg 3 driver for plain postgres:// and postgresql:// URLs."""
    url = url.strip()
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


db_url = normalize_database_url(settings.DATABASE_URL)

connect_args = {}
engine_kwargs = {
    "pool_pre_ping": True,
    # Never echo bound parameters (emails, hashes) into logs or tracebacks.
    "hide_parameters": True,
}
if db_url.startswith("sqlite"):
    connect_args["check_same_thread"] = False
else:
    # Require TLS for remote hosts such as Neon, unless the URL already says how to connect.
    _url = make_url(db_url)
    if "." in (_url.host or "") and _url.host != "127.0.0.1" and "sslmode" not in _url.query:
        connect_args["sslmode"] = "require"
    engine_kwargs["pool_size"] = settings.DB_POOL_SIZE
    engine_kwargs["max_overflow"] = settings.DB_MAX_OVERFLOW
    engine_kwargs["pool_recycle"] = 300

engine = create_engine(
    db_url,
    connect_args=connect_args,
    **engine_kwargs,
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db() -> Generator[Session, None, None]:
    """Dependency for providing a transactional database session per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def check_or_init_engine(target_engine, target_url: str) -> str:
    """Set up an empty local SQLite file through Alembic. Any other database is only looked at.

    The application never changes a PostgreSQL schema at startup: run `alembic upgrade head`.
    """
    tables = set(inspect(target_engine).get_table_names())
    if "alembic_version" in tables:
        return "alembic_present"

    if target_url.startswith("sqlite") and not settings.is_production and not tables:
        from alembic import command
        from app.db.schema_state import alembic_config

        config = alembic_config()
        config.attributes["database_url"] = target_url
        command.upgrade(config, "head")
        logger.info("Created the local SQLite database.")
        return "bootstrapped_alembic"

    return "unstamped_warning"


def init_db() -> None:
    check_or_init_engine(engine, db_url)
