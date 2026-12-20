"""Async SQLAlchemy engine, session factory, and schema initialization."""

from __future__ import annotations

from collections.abc import AsyncGenerator

from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from app.config import settings


class Base(DeclarativeBase):
    """Declarative base class for all ORM models."""


def _build_engine():
    connect_args = {}
    if settings.database_url.startswith("sqlite"):
        connect_args["check_same_thread"] = False

    eng = create_async_engine(
        settings.database_url,
        echo=False,
        future=True,
        connect_args=connect_args,
    )

    if settings.database_url.startswith("sqlite"):

        @event.listens_for(eng.sync_engine, "connect")
        def _set_sqlite_pragmas(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            if ":memory:" not in settings.database_url:
                cursor.execute("PRAGMA journal_mode=WAL")
            cursor.close()

    return eng


engine = _build_engine()

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def init_db() -> None:
    """Create all database tables, migrate columns if needed, and remove legacy demo rows."""
    import app.models  # noqa: F401  Ensure ORM models are registered on Base.metadata

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

        if settings.database_url.startswith("sqlite"):
            cols_result = await conn.execute(text("PRAGMA table_info(plots)"))
            column_names = {row[1] for row in cols_result.fetchall()}
            if "owner_email" not in column_names:
                await conn.execute(
                    text("ALTER TABLE plots ADD COLUMN owner_email VARCHAR(255)")
                )
            await conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_plots_owner_email ON plots (owner_email)"
                )
            )
            await conn.execute(
                text(
                    "DELETE FROM protected_trees WHERE plot_id IN "
                    "(SELECT id FROM plots WHERE client_uuid = 'demo-plot-vengola-north-001')"
                )
            )
            await conn.execute(
                text(
                    "DELETE FROM plots WHERE client_uuid = 'demo-plot-vengola-north-001'"
                )
            )


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Yield an async database session for FastAPI dependency injection."""
    async with AsyncSessionLocal() as session:
        yield session
