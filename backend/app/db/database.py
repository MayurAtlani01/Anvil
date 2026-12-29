from pathlib import Path
import logging
from typing import Generator
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker, Session
from app.core.config import settings

logger = logging.getLogger("anvil.db")

db_url = settings.DATABASE_URL
if db_url.startswith("postgres://"):
    db_url = db_url.replace("postgres://", "postgresql+psycopg://", 1)
elif db_url.startswith("postgresql://") and not db_url.startswith("postgresql+"):
    db_url = db_url.replace("postgresql://", "postgresql+psycopg://", 1)

connect_args = {}
engine_kwargs = {"pool_pre_ping": True, "echo": settings.DEBUG and False}

if db_url.startswith("sqlite"):
    connect_args["check_same_thread"] = False
else:
    # Ensure TLS for remote PostgreSQL hosts (e.g. Neon) unless explicitly configured
    if "sslmode=" not in db_url and "localhost" not in db_url and "127.0.0.1" not in db_url:
        connect_args["sslmode"] = "require"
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


def check_or_init_engine(target_engine, target_url: str, alembic_dir: Path | None = None) -> str:
    """Verify or initialize local SQLite database strictly via Alembic; warn clearly on unstamped DBs."""
    inspector = inspect(target_engine)
    existing_tables = set(inspector.get_table_names())

    if "alembic_version" in existing_tables:
        with target_engine.connect() as conn:
            rev = conn.execute(text("SELECT version_num FROM alembic_version")).scalar()
        logger.info("Database schema managed by Alembic (revision=%s).", rev)
        return "alembic_present"

    if target_url.startswith("sqlite") and not settings.is_production and len(existing_tables) == 0:
        from alembic import command
        from alembic.config import Config

        backend_dir = alembic_dir or Path(__file__).resolve().parents[2]
        cfg = Config(str(backend_dir / "alembic.ini"))
        cfg.set_main_option("script_location", str(backend_dir / "alembic"))
        cfg.set_main_option("sqlalchemy.url", target_url.replace("%", "%%"))
        command.upgrade(cfg, "head")
        logger.info("Bootstrapped empty local SQLite database via Alembic to head.")
        return "bootstrapped_alembic"

    if "anvil_schema_migrations" in existing_tables:
        logger.warning(
            "Legacy anvil_schema_migrations table detected without alembic_version. "
            "Run 'alembic upgrade head' or perform a controlled development reset."
        )
        return "legacy_migrations_warning"

    logger.warning(
        "Database is not yet stamped by Alembic (alembic_version missing). "
        "Skipping startup DDL; run 'alembic upgrade head' to initialize schema."
    )
    return "unstamped_warning"


def init_db() -> None:
    """Verify or initialize local development schema strictly through Alembic.

    Never runs competing custom DDL alongside an Alembic-managed database, and never
    auto-mutates non-SQLite/production databases at application startup.
    """
    check_or_init_engine(engine, db_url)
