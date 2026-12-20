"""FastAPI application entrypoint for ParambGuard."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Query, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_optional_user_email
from app.config import settings
from app.database import get_db, init_db
from app.schemas import (
    AuthLoginRequest,
    AuthRegisterRequest,
    AuthResponse,
    EmailVerifyRequest,
    EmailVerifyResponse,
    GoogleAuthRequest,
    PlotCreate,
    PlotDetailResponse,
    PlotLockResponse,
    PlotResponse,
    SyncRequest,
    SyncResponse,
)
from app.services import (
    create_plot,
    get_plot_or_404,
    google_auth_service,
    list_plots,
    lock_plot_baseline,
    login_user_service,
    register_user_service,
    serialize_plot_detail,
    serialize_plot_summary,
    sync_batch,
    verify_email_service,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize SQLite schema on application startup."""
    await init_db()
    yield


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "Offline-first Land & Spatial Tree Inventory backend for "
        "protecting high-value trees on landowner properties."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins) or ["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health", tags=["System"])
async def health_check() -> dict[str, str]:
    """Return service health status."""
    return {"status": "ok", "service": "parambguard-api"}


@app.post(
    "/api/auth/verify-email",
    response_model=EmailVerifyResponse,
    tags=["Auth"],
)
async def verify_email_endpoint(
    payload: EmailVerifyRequest,
    db: AsyncSession = Depends(get_db),
) -> EmailVerifyResponse:
    """Verify Gmail validity, disposable/temp domain blocking, MX records, and registration."""
    return await verify_email_service(db, payload.email)


@app.post(
    "/api/auth/register",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Auth"],
)
async def register_endpoint(
    payload: AuthRegisterRequest,
    db: AsyncSession = Depends(get_db),
) -> AuthResponse:
    """Register a new landowner with a verified Gmail address and password."""
    return await register_user_service(db, payload)


@app.post(
    "/api/auth/login",
    response_model=AuthResponse,
    tags=["Auth"],
)
async def login_endpoint(
    payload: AuthLoginRequest,
    db: AsyncSession = Depends(get_db),
) -> AuthResponse:
    """Sign in an existing landowner with Gmail + password."""
    return await login_user_service(db, payload)


@app.post(
    "/api/auth/google",
    response_model=AuthResponse,
    tags=["Auth"],
)
async def google_auth_endpoint(
    payload: GoogleAuthRequest,
    db: AsyncSession = Depends(get_db),
) -> AuthResponse:
    """Sign in or sign up with a verified Google OAuth token."""
    return await google_auth_service(db, payload)


@app.post(
    "/api/plots",
    response_model=PlotDetailResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Plots"],
)
async def create_plot_endpoint(
    payload: PlotCreate,
    db: AsyncSession = Depends(get_db),
    owner_email: str | None = Depends(get_optional_user_email),
) -> PlotDetailResponse:
    """Create a new land plot."""
    return await create_plot(db, payload, owner_email=owner_email)


@app.get(
    "/api/plots",
    response_model=list[PlotDetailResponse] | list[PlotResponse],
    tags=["Plots"],
)
async def list_plots_endpoint(
    include_trees: bool = Query(
        default=False,
        description="Set true to embed full protected trees array in each plot.",
    ),
    db: AsyncSession = Depends(get_db),
    owner_email: str | None = Depends(get_optional_user_email),
) -> list[PlotDetailResponse] | list[PlotResponse]:
    """List plots with tree summary counts."""
    plots = await list_plots(db, owner_email=owner_email)
    if include_trees:
        return [serialize_plot_detail(plot) for plot in plots]
    return [serialize_plot_summary(plot) for plot in plots]


@app.get(
    "/api/plots/{plot_id}",
    response_model=PlotDetailResponse,
    tags=["Plots"],
)
async def get_plot_endpoint(
    plot_id: int,
    db: AsyncSession = Depends(get_db),
    owner_email: str | None = Depends(get_optional_user_email),
) -> PlotDetailResponse:
    """Retrieve a single plot along with all tagged protected trees."""
    plot = await get_plot_or_404(db, plot_id, owner_email=owner_email)
    return serialize_plot_detail(plot)


@app.post(
    "/api/plots/{plot_id}/lock",
    response_model=PlotLockResponse,
    tags=["Plots"],
)
async def lock_plot_endpoint(
    plot_id: int,
    db: AsyncSession = Depends(get_db),
    owner_email: str | None = Depends(get_optional_user_email),
) -> PlotLockResponse:
    """Deterministically SHA-256 hash all tree baseline records and lock the plot."""
    return await lock_plot_baseline(db, plot_id, owner_email=owner_email)


@app.post(
    "/api/sync",
    response_model=SyncResponse,
    tags=["Sync"],
)
async def sync_endpoint(
    payload: SyncRequest,
    db: AsyncSession = Depends(get_db),
    owner_email: str | None = Depends(get_optional_user_email),
) -> SyncResponse:
    """Batch-upsert plots and trees by client_uuid using last-write-wins (updated_at)."""
    return await sync_batch(db, payload, owner_email=owner_email)
