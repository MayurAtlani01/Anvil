"""Compare the connected database with the migrations shipped in this codebase.

The application never creates or alters tables itself: `create_all()` adds missing tables but
not missing columns, which is how `users` drifted from the ORM. Alembic owns the schema.
"""
from functools import lru_cache
from typing import NamedTuple, Optional

from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy.engine import Connection

from app.core.config import BACKEND_ROOT


class SchemaState(NamedTuple):
    current: Optional[str]
    head: Optional[str]

    @property
    def up_to_date(self) -> bool:
        return self.current == self.head


def alembic_config() -> Config:
    config = Config(str(BACKEND_ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_ROOT / "alembic").replace("%", "%%"))
    return config


@lru_cache(maxsize=1)
def _head_revision() -> Optional[str]:
    return ScriptDirectory.from_config(alembic_config()).get_current_head()


def get_schema_state(connection: Connection) -> SchemaState:
    current = MigrationContext.configure(connection).get_current_revision()
    return SchemaState(current=current, head=_head_revision())
