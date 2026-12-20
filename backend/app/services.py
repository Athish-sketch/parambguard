"""Business logic for ParambGuard: auth, Gmail verification, hashing, and sync."""

from __future__ import annotations

import hashlib
import json
import uuid
from collections.abc import Sequence
from datetime import datetime, timezone

import httpx
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import (
    create_access_token,
    hash_password,
    inspect_gmail_syntax,
    normalize_email,
    verify_domain_mx,
    verify_password,
)
from app.config import settings
from app.models import Plot, ProtectedTree, User
from app.schemas import (
    AuditStatus,
    AuthLoginRequest,
    AuthRegisterRequest,
    AuthResponse,
    EmailVerifyResponse,
    GoogleAuthRequest,
    PlotCreate,
    PlotDetailResponse,
    PlotLockResponse,
    PlotResponse,
    ProtectedTreeResponse,
    SyncRequest,
    SyncResponse,
    UserProfile,
    ensure_utc,
)

LEGACY_SAMPLE_PLOT_UUID = "demo-plot-vengola-north-001"


async def verify_email_service(db: AsyncSession, raw_email: str) -> EmailVerifyResponse:
    """Validate Gmail format, check disposable domains, DNS MX, and existing registration."""
    check = inspect_gmail_syntax(raw_email)
    normalized = check["normalized_email"]

    mx_verified: bool | None = None
    if check["is_valid"] and check["domain"]:
        mx_verified = await verify_domain_mx(check["domain"])

    existing_user = None
    if normalized:
        existing_user = await db.scalar(select(User).where(User.email == normalized))
    account_exists = existing_user is not None

    if not check["is_valid"]:
        status_label = (
            "Temporary Email Blocked"
            if check["is_temporary"]
            else "Invalid Gmail Address"
        )
        detail = check["detail"]
    elif mx_verified is False:
        status_label = "Mail Domain Unreachable"
        detail = f"No mail exchange records found for @{check['domain']}."
    elif account_exists:
        status_label = "Registered Landowner Gmail"
        detail = "Verified Gmail format & existing ParambGuard account found. Enter your password to sign in."
    else:
        status_label = "Verified Real Gmail (New Account)"
        detail = "Valid non-temporary Gmail & mail server verified. Create a password to register."

    return EmailVerifyResponse(
        email=raw_email,
        normalized_email=normalized,
        is_valid=check["is_valid"] and mx_verified is not False,
        is_gmail=check["is_gmail"],
        is_temporary=check["is_temporary"],
        mx_verified=mx_verified,
        account_exists=account_exists,
        status_label=status_label,
        detail=detail,
    )


async def register_user_service(
    db: AsyncSession, payload: AuthRegisterRequest
) -> AuthResponse:
    """Register a new landowner account after enforcing real non-temp Gmail verification."""
    verification = await verify_email_service(db, payload.email)
    if not verification.is_valid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=verification.detail,
        )
    if verification.account_exists:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this Gmail already exists. Please sign in.",
        )

    user = User(
        email=verification.normalized_email,
        full_name=payload.full_name.strip()
        or verification.normalized_email.split("@", 1)[0],
        password_hash=hash_password(payload.password),
        is_gmail=True,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)

    token = create_access_token(user.email)
    return AuthResponse(
        access_token=token,
        user=UserProfile(
            id=user.id,
            email=user.email,
            full_name=user.full_name,
            is_gmail=user.is_gmail,
        ),
    )


async def google_auth_service(
    db: AsyncSession, payload: GoogleAuthRequest
) -> AuthResponse:
    """Verify a Google ID token or OAuth access token and sign in / register the user."""
    if not payload.credential and not payload.access_token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing Google authentication token.",
        )

    google_info: dict = {}
    try:
        async with httpx.AsyncClient(timeout=8.0) as http:
            if payload.credential:
                resp = await http.get(
                    "https://oauth2.googleapis.com/tokeninfo",
                    params={"id_token": payload.credential},
                )
            else:
                resp = await http.get(
                    "https://www.googleapis.com/oauth2/v3/userinfo",
                    headers={"Authorization": f"Bearer {payload.access_token}"},
                )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to reach Google authentication servers.",
        ) from exc

    if resp.status_code != 200:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google sign-in token could not be verified.",
        )

    google_info = resp.json()
    if settings.google_client_id and payload.credential:
        if google_info.get("aud") != settings.google_client_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Google token audience mismatch.",
            )

    verified_flag = google_info.get("email_verified")
    if verified_flag not in (True, "true", "True"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google account email is not verified.",
        )

    email = normalize_email(google_info.get("email", ""))
    if not email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Google account did not provide an email address.",
        )

    user = await db.scalar(select(User).where(User.email == email))
    if user is None:
        full_name = str(google_info.get("name") or "").strip() or email.split("@", 1)[0]
        user = User(
            email=email,
            full_name=full_name,
            password_hash="",
            is_gmail=email.endswith("@gmail.com") or email.endswith("@googlemail.com"),
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)

    token = create_access_token(user.email)
    return AuthResponse(
        access_token=token,
        user=UserProfile(
            id=user.id,
            email=user.email,
            full_name=user.full_name,
            is_gmail=user.is_gmail,
        ),
    )


async def login_user_service(
    db: AsyncSession, payload: AuthLoginRequest
) -> AuthResponse:
    """Authenticate an existing landowner using Gmail + password."""
    email = normalize_email(payload.email)
    check = inspect_gmail_syntax(email)
    if check["is_temporary"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=check["detail"],
        )

    user = await db.scalar(select(User).where(User.email == email))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect Gmail or password.",
        )

    token = create_access_token(user.email)
    return AuthResponse(
        access_token=token,
        user=UserProfile(
            id=user.id,
            email=user.email,
            full_name=user.full_name,
            is_gmail=user.is_gmail,
        ),
    )


async def google_auth_service(
    db: AsyncSession, payload: GoogleAuthRequest
) -> AuthResponse:
    """Verify a Google ID token or OAuth access token and sign in / register the user."""
    if not payload.credential and not payload.access_token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing Google authentication token.",
        )

    google_info: dict = {}
    try:
        async with httpx.AsyncClient(timeout=8.0) as http:
            if payload.credential:
                resp = await http.get(
                    "https://oauth2.googleapis.com/tokeninfo",
                    params={"id_token": payload.credential},
                )
            else:
                resp = await http.get(
                    "https://www.googleapis.com/oauth2/v3/userinfo",
                    headers={"Authorization": f"Bearer {payload.access_token}"},
                )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to reach Google authentication servers.",
        ) from exc

    if resp.status_code != 200:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google sign-in token could not be verified.",
        )

    google_info = resp.json()
    if settings.google_client_id and payload.credential:
        if google_info.get("aud") != settings.google_client_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Google token audience mismatch.",
            )

    verified_flag = google_info.get("email_verified")
    if verified_flag not in (True, "true", "True"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google account email is not verified.",
        )

    email = normalize_email(google_info.get("email", ""))
    if not email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Google account did not provide an email address.",
        )

    user = await db.scalar(select(User).where(User.email == email))
    if user is None:
        full_name = str(google_info.get("name") or "").strip() or email.split("@", 1)[0]
        user = User(
            email=email,
            full_name=full_name,
            password_hash="",
            is_gmail=email.endswith("@gmail.com") or email.endswith("@googlemail.com"),
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)

    token = create_access_token(user.email)
    return AuthResponse(
        access_token=token,
        user=UserProfile(
            id=user.id,
            email=user.email,
            full_name=user.full_name,
            is_gmail=user.is_gmail,
        ),
    )


def compute_baseline_hash(trees: Sequence[ProtectedTree]) -> str:
    """Deterministically hash sorted tree baseline records using SHA-256."""
    sorted_trees = sorted(trees, key=lambda t: (t.tag_code, t.client_uuid))
    canonical_records = [
        {
            "tag_code": str(tree.tag_code),
            "species": str(tree.species),
            "latitude": float(tree.latitude),
            "longitude": float(tree.longitude),
            "girth_cm": float(tree.girth_cm),
        }
        for tree in sorted_trees
    ]
    serialized = json.dumps(
        canonical_records,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def _tree_counts(trees: Sequence[ProtectedTree]) -> tuple[int, int, int, int]:
    total = len(trees)
    pending = sum(1 for t in trees if t.audit_status == AuditStatus.PENDING.value)
    verified = sum(
        1 for t in trees if t.audit_status == AuditStatus.VERIFIED_STANDING.value
    )
    flagged = sum(
        1 for t in trees if t.audit_status == AuditStatus.FLAGGED_MISSING.value
    )
    return total, pending, verified, flagged


def serialize_tree(
    tree: ProtectedTree,
    plot_client_uuid: str,
    tree_id_to_uuid: dict[int, str],
) -> ProtectedTreeResponse:
    """Convert an ORM ProtectedTree into a ProtectedTreeResponse."""
    return ProtectedTreeResponse(
        id=tree.id,
        client_uuid=tree.client_uuid,
        plot_id=tree.plot_id,
        plot_client_uuid=plot_client_uuid,
        tag_code=tree.tag_code,
        species=tree.species,
        latitude=tree.latitude,
        longitude=tree.longitude,
        gps_accuracy_m=tree.gps_accuracy_m,
        compass_bearing=tree.compass_bearing,
        cardinal_dir=tree.cardinal_dir,
        girth_cm=tree.girth_cm,
        anchor_tree_id=tree.anchor_tree_id,
        anchor_tree_client_uuid=(
            tree_id_to_uuid.get(tree.anchor_tree_id)
            if tree.anchor_tree_id is not None
            else None
        ),
        relative_steps=tree.relative_steps,
        relative_bearing=tree.relative_bearing,
        trunk_photo_b64=tree.trunk_photo_b64,
        context_photo_b64=tree.context_photo_b64,
        audit_status=AuditStatus(tree.audit_status),
        audit_notes=tree.audit_notes,
        audit_photo_b64=tree.audit_photo_b64,
        updated_at=ensure_utc(tree.updated_at),
    )


def serialize_plot_summary(plot: Plot) -> PlotResponse:
    """Convert an ORM Plot (with loaded trees) into a PlotResponse."""
    total, pending, verified, flagged = _tree_counts(plot.trees)
    return PlotResponse(
        id=plot.id,
        client_uuid=plot.client_uuid,
        owner_email=plot.owner_email,
        name=plot.name,
        location_text=plot.location_text,
        contractor_name=plot.contractor_name,
        contract_start=plot.contract_start,
        contract_end=plot.contract_end,
        boundary_geojson=plot.boundary_geojson,
        baseline_hash=plot.baseline_hash,
        is_locked=plot.is_locked,
        created_at=ensure_utc(plot.created_at),
        updated_at=ensure_utc(plot.updated_at),
        tree_count=total,
        pending_count=pending,
        verified_count=verified,
        flagged_count=flagged,
    )


def serialize_plot_detail(plot: Plot) -> PlotDetailResponse:
    """Convert an ORM Plot (with loaded trees) into a PlotDetailResponse."""
    total, pending, verified, flagged = _tree_counts(plot.trees)
    tree_id_to_uuid = {tree.id: tree.client_uuid for tree in plot.trees}
    sorted_trees = sorted(plot.trees, key=lambda t: (t.tag_code, t.id))
    return PlotDetailResponse(
        id=plot.id,
        client_uuid=plot.client_uuid,
        owner_email=plot.owner_email,
        name=plot.name,
        location_text=plot.location_text,
        contractor_name=plot.contractor_name,
        contract_start=plot.contract_start,
        contract_end=plot.contract_end,
        boundary_geojson=plot.boundary_geojson,
        baseline_hash=plot.baseline_hash,
        is_locked=plot.is_locked,
        created_at=ensure_utc(plot.created_at),
        updated_at=ensure_utc(plot.updated_at),
        tree_count=total,
        pending_count=pending,
        verified_count=verified,
        flagged_count=flagged,
        trees=[
            serialize_tree(tree, plot.client_uuid, tree_id_to_uuid)
            for tree in sorted_trees
        ],
    )


async def create_plot(
    db: AsyncSession,
    payload: PlotCreate,
    owner_email: str | None = None,
) -> PlotDetailResponse:
    """Create a new land plot."""
    client_uuid = (payload.client_uuid or "").strip() or str(uuid.uuid4())
    existing = await db.scalar(select(Plot).where(Plot.client_uuid == client_uuid))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Plot with client_uuid '{client_uuid}' already exists",
        )

    now = ensure_utc(payload.updated_at)
    plot = Plot(
        client_uuid=client_uuid,
        owner_email=owner_email,
        name=payload.name.strip(),
        location_text=payload.location_text.strip(),
        contractor_name=(payload.contractor_name or "").strip(),
        contract_start=payload.contract_start,
        contract_end=payload.contract_end,
        boundary_geojson=payload.boundary_geojson,
        baseline_hash=None,
        is_locked=False,
        created_at=now,
        updated_at=now,
    )
    db.add(plot)
    await db.commit()

    loaded = await get_plot_or_404(db, plot.id, owner_email=owner_email)
    return serialize_plot_detail(loaded)


async def list_plots(
    db: AsyncSession,
    owner_email: str | None = None,
) -> list[Plot]:
    """Return plots ordered by ID (filtered by owner_email when authenticated)."""
    stmt = select(Plot).options(selectinload(Plot.trees)).order_by(Plot.id.asc())
    if owner_email is not None:
        stmt = stmt.where(Plot.owner_email == owner_email)
    result = await db.scalars(stmt)
    return list(result.all())


async def get_plot_or_404(
    db: AsyncSession,
    plot_id: int,
    owner_email: str | None = None,
) -> Plot:
    """Fetch a plot by primary key ID or raise 404."""
    stmt = select(Plot).options(selectinload(Plot.trees)).where(Plot.id == plot_id)
    if owner_email is not None:
        stmt = stmt.where(Plot.owner_email == owner_email)
    plot = await db.scalar(stmt)
    if plot is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Plot {plot_id} not found",
        )
    return plot


async def lock_plot_baseline(
    db: AsyncSession,
    plot_id: int,
    owner_email: str | None = None,
) -> PlotLockResponse:
    """Hash all sorted trees in the plot with SHA-256 and lock inventory."""
    plot = await get_plot_or_404(db, plot_id, owner_email=owner_email)
    if plot.is_locked and plot.baseline_hash:
        return PlotLockResponse(
            plot_id=plot.id,
            baseline_hash=plot.baseline_hash,
            is_locked=True,
            tree_count=len(plot.trees),
        )

    baseline_hash = compute_baseline_hash(plot.trees)
    plot.baseline_hash = baseline_hash
    plot.is_locked = True
    plot.updated_at = datetime.now(timezone.utc)
    await db.commit()

    return PlotLockResponse(
        plot_id=plot.id,
        baseline_hash=baseline_hash,
        is_locked=True,
        tree_count=len(plot.trees),
    )


async def sync_batch(
    db: AsyncSession,
    payload: SyncRequest,
    owner_email: str | None = None,
) -> SyncResponse:
    """Batch-upsert plots and trees by client_uuid using last-write-wins (updated_at)."""
    all_plots = list((await db.scalars(select(Plot))).all())
    plots_by_uuid: dict[str, Plot] = {p.client_uuid: p for p in all_plots}
    plots_by_id: dict[int, Plot] = {p.id: p for p in all_plots}

    all_trees = list((await db.scalars(select(ProtectedTree))).all())
    trees_by_uuid: dict[str, ProtectedTree] = {t.client_uuid: t for t in all_trees}
    trees_by_id: dict[int, ProtectedTree] = {t.id: t for t in all_trees}

    plots_upserted = 0
    trees_upserted = 0
    conflicts_ignored = 0

    for plot_item in payload.plots:
        if plot_item.client_uuid == LEGACY_SAMPLE_PLOT_UUID:
            continue

        incoming_updated = ensure_utc(plot_item.updated_at)
        existing_plot = plots_by_uuid.get(plot_item.client_uuid)
        if existing_plot is None and plot_item.id is not None:
            candidate = plots_by_id.get(plot_item.id)
            if candidate is not None and candidate.client_uuid == plot_item.client_uuid:
                existing_plot = candidate

        if existing_plot is not None:
            if (
                owner_email is not None
                and existing_plot.owner_email is not None
                and existing_plot.owner_email != owner_email
            ):
                continue

            existing_updated = ensure_utc(existing_plot.updated_at)
            if incoming_updated > existing_updated:
                if not existing_plot.is_locked:
                    existing_plot.name = plot_item.name.strip()
                    existing_plot.location_text = plot_item.location_text.strip()
                    existing_plot.contractor_name = (
                        plot_item.contractor_name or ""
                    ).strip()
                    existing_plot.contract_start = plot_item.contract_start
                    existing_plot.contract_end = plot_item.contract_end
                    existing_plot.boundary_geojson = plot_item.boundary_geojson
                if owner_email is not None and existing_plot.owner_email is None:
                    existing_plot.owner_email = owner_email
                existing_plot.updated_at = incoming_updated
                plots_upserted += 1
            else:
                conflicts_ignored += 1
        else:
            new_plot = Plot(
                client_uuid=plot_item.client_uuid,
                owner_email=owner_email,
                name=plot_item.name.strip(),
                location_text=plot_item.location_text.strip(),
                contractor_name=(plot_item.contractor_name or "").strip(),
                contract_start=plot_item.contract_start,
                contract_end=plot_item.contract_end,
                boundary_geojson=plot_item.boundary_geojson,
                baseline_hash=None,
                is_locked=False,
                created_at=ensure_utc(plot_item.created_at),
                updated_at=incoming_updated,
            )
            db.add(new_plot)
            await db.flush()
            plots_by_uuid[new_plot.client_uuid] = new_plot
            plots_by_id[new_plot.id] = new_plot
            plots_upserted += 1

    deferred_anchors: list[tuple[ProtectedTree, str]] = []

    for tree_item in payload.trees:
        if tree_item.plot_client_uuid == LEGACY_SAMPLE_PLOT_UUID:
            continue

        target_plot: Plot | None = None
        if tree_item.plot_client_uuid:
            target_plot = plots_by_uuid.get(tree_item.plot_client_uuid)
        if target_plot is None and tree_item.plot_id is not None:
            target_plot = plots_by_id.get(tree_item.plot_id)
        if target_plot is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Referenced plot not found for tree '{tree_item.client_uuid}'",
            )

        incoming_updated = ensure_utc(tree_item.updated_at)
        existing_tree = trees_by_uuid.get(tree_item.client_uuid)

        resolved_anchor_id: int | None = None
        if tree_item.anchor_tree_client_uuid:
            anchor_obj = trees_by_uuid.get(tree_item.anchor_tree_client_uuid)
            if anchor_obj is not None:
                resolved_anchor_id = anchor_obj.id
        elif tree_item.anchor_tree_id is not None and tree_item.anchor_tree_id in trees_by_id:
            resolved_anchor_id = tree_item.anchor_tree_id

        if existing_tree is not None:
            existing_updated = ensure_utc(existing_tree.updated_at)
            if incoming_updated > existing_updated:
                if target_plot.is_locked:
                    existing_tree.audit_status = tree_item.audit_status.value
                    existing_tree.audit_notes = tree_item.audit_notes
                    existing_tree.audit_photo_b64 = tree_item.audit_photo_b64
                    existing_tree.updated_at = incoming_updated
                else:
                    existing_tree.plot_id = target_plot.id
                    existing_tree.tag_code = tree_item.tag_code.strip()
                    existing_tree.species = tree_item.species.strip()
                    existing_tree.latitude = tree_item.latitude
                    existing_tree.longitude = tree_item.longitude
                    existing_tree.gps_accuracy_m = tree_item.gps_accuracy_m
                    existing_tree.compass_bearing = tree_item.compass_bearing
                    existing_tree.cardinal_dir = tree_item.cardinal_dir.strip()
                    existing_tree.girth_cm = tree_item.girth_cm
                    existing_tree.anchor_tree_id = resolved_anchor_id
                    existing_tree.relative_steps = tree_item.relative_steps
                    existing_tree.relative_bearing = tree_item.relative_bearing
                    existing_tree.trunk_photo_b64 = tree_item.trunk_photo_b64
                    existing_tree.context_photo_b64 = tree_item.context_photo_b64
                    existing_tree.audit_status = tree_item.audit_status.value
                    existing_tree.audit_notes = tree_item.audit_notes
                    existing_tree.audit_photo_b64 = tree_item.audit_photo_b64
                    existing_tree.updated_at = incoming_updated
                    if (
                        tree_item.anchor_tree_client_uuid
                        and resolved_anchor_id is None
                    ):
                        deferred_anchors.append(
                            (existing_tree, tree_item.anchor_tree_client_uuid)
                        )
                trees_upserted += 1
            else:
                conflicts_ignored += 1
        else:
            if target_plot.is_locked:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=(
                        f"Plot '{target_plot.name}' is locked; cannot add new tree "
                        f"'{tree_item.tag_code}' to sealed inventory."
                    ),
                )

            new_tree = ProtectedTree(
                client_uuid=tree_item.client_uuid,
                plot_id=target_plot.id,
                tag_code=tree_item.tag_code.strip(),
                species=tree_item.species.strip(),
                latitude=tree_item.latitude,
                longitude=tree_item.longitude,
                gps_accuracy_m=tree_item.gps_accuracy_m,
                compass_bearing=tree_item.compass_bearing,
                cardinal_dir=tree_item.cardinal_dir.strip(),
                girth_cm=tree_item.girth_cm,
                anchor_tree_id=resolved_anchor_id,
                relative_steps=tree_item.relative_steps,
                relative_bearing=tree_item.relative_bearing,
                trunk_photo_b64=tree_item.trunk_photo_b64,
                context_photo_b64=tree_item.context_photo_b64,
                audit_status=tree_item.audit_status.value,
                audit_notes=tree_item.audit_notes,
                audit_photo_b64=tree_item.audit_photo_b64,
                updated_at=incoming_updated,
            )
            db.add(new_tree)
            await db.flush()
            trees_by_uuid[new_tree.client_uuid] = new_tree
            trees_by_id[new_tree.id] = new_tree
            if tree_item.anchor_tree_client_uuid and resolved_anchor_id is None:
                deferred_anchors.append((new_tree, tree_item.anchor_tree_client_uuid))
            trees_upserted += 1

    for tree_obj, anchor_uuid in deferred_anchors:
        anchor_target = trees_by_uuid.get(anchor_uuid)
        if anchor_target is not None and anchor_target.id != tree_obj.id:
            tree_obj.anchor_tree_id = anchor_target.id

    await db.commit()

    refreshed_plots = await list_plots(db, owner_email=owner_email)
    return SyncResponse(
        synced_at=datetime.now(timezone.utc),
        plots=[serialize_plot_detail(p) for p in refreshed_plots],
        plots_upserted=plots_upserted,
        trees_upserted=trees_upserted,
        conflicts_ignored=conflicts_ignored,
    )
