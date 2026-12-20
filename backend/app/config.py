"""Application configuration loaded from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    """Runtime settings for the ParambGuard backend."""

    app_name: str = os.getenv("PARAMBGUARD_APP_NAME", "ParambGuard API")
    app_version: str = "1.0.0"
    database_url: str = os.getenv(
        "DATABASE_URL",
        "sqlite+aiosqlite:///./parambguard.db",
    )
    cors_origins: tuple[str, ...] = tuple(
        origin.strip()
        for origin in os.getenv("CORS_ORIGINS", "*").split(",")
        if origin.strip()
    )
    google_client_id: str = os.getenv("GOOGLE_CLIENT_ID", "").strip()


settings = Settings()
