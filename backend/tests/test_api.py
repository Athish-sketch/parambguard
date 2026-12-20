"""Integration tests for ParambGuard FastAPI endpoints."""

from __future__ import annotations

import hashlib
import json
import os
import tempfile
from datetime import datetime, timedelta, timezone

import pytest
from httpx import ASGITransport, AsyncClient

# Configure an isolated temporary SQLite database before importing app modules
_TEMP_DB = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_TEMP_DB.close()
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_TEMP_DB.name.replace(chr(92), '/')}"

from app.database import Base, engine, init_db  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(autouse=True)
async def _reset_database():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
    await init_db()
    yield


@pytest.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac


async def test_health_and_cors(client: AsyncClient):
    res = await client.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert res.status_code == 200
    assert res.json()["status"] == "ok"
    assert res.headers.get("access-control-allow-origin") == "*"


async def test_gmail_verification_blocks_temp_and_tracks_registration(client: AsyncClient):
    # 1. Disposable / temporary email must be blocked
    temp_res = await client.post(
        "/api/auth/verify-email",
        json={"email": "throwaway123@tempmail.com"},
    )
    assert temp_res.status_code == 200
    temp_body = temp_res.json()
    assert temp_body["is_temporary"] is True
    assert temp_body["is_valid"] is False

    # 2. Short invalid Gmail local-part (<6 chars) must fail
    short_res = await client.post(
        "/api/auth/verify-email",
        json={"email": "abc@gmail.com"},
    )
    assert short_res.status_code == 200
    assert short_res.json()["is_valid"] is False

    # 3. Valid real Gmail format (unregistered)
    valid_res = await client.post(
        "/api/auth/verify-email",
        json={"email": "athish.landowner@gmail.com"},
    )
    assert valid_res.status_code == 200
    valid_body = valid_res.json()
    assert valid_body["is_valid"] is True
    assert valid_body["is_gmail"] is True
    assert valid_body["is_temporary"] is False
    assert valid_body["account_exists"] is False

    # 4. Register account
    reg_res = await client.post(
        "/api/auth/register",
        json={
            "email": "athish.landowner@gmail.com",
            "password": "forest-password-99",
            "full_name": "Athish George",
        },
    )
    assert reg_res.status_code == 201
    token = reg_res.json()["access_token"]
    assert reg_res.json()["user"]["email"] == "athish.landowner@gmail.com"

    # 5. Verify-email now detects existing ParambGuard account
    existing_res = await client.post(
        "/api/auth/verify-email",
        json={"email": "athish.landowner@gmail.com"},
    )
    assert existing_res.status_code == 200
    assert existing_res.json()["account_exists"] is True

    # 6. Login succeeds with right password and fails with wrong password
    bad_login = await client.post(
        "/api/auth/login",
        json={"email": "athish.landowner@gmail.com", "password": "wrong"},
    )
    assert bad_login.status_code == 401

    good_login = await client.post(
        "/api/auth/login",
        json={"email": "athish.landowner@gmail.com", "password": "forest-password-99"},
    )
    assert good_login.status_code == 200
    assert good_login.json()["user"]["full_name"] == "Athish George"

    # 7. Authenticated plot creation is scoped to owner_email
    plot_res = await client.post(
        "/api/plots",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "name": "Home Homestead",
            "location_text": "Perumbavoor, Ernakulam",
            "boundary_geojson": {
                "type": "Polygon",
                "coordinates": [[[76.58, 9.98], [76.59, 9.98], [76.59, 9.99], [76.58, 9.98]]],
            },
        },
    )
    assert plot_res.status_code == 201
    assert plot_res.json()["owner_email"] == "athish.landowner@gmail.com"


async def test_google_auth_rejects_missing_token_and_verifies_valid_google_user(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
):
    missing_res = await client.post("/api/auth/google", json={})
    assert missing_res.status_code == 400

    class FakeResp:
        status_code = 200

        def json(self):
            return {
                "email": "google.landowner@gmail.com",
                "email_verified": True,
                "name": "Google Landowner",
            }

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, *args, **kwargs):
            return FakeResp()

    monkeypatch.setattr("app.services.httpx.AsyncClient", FakeClient)

    google_res = await client.post(
        "/api/auth/google",
        json={"access_token": "mock-google-oauth-token"},
    )
    assert google_res.status_code == 200
    body = google_res.json()
    assert body["user"]["email"] == "google.landowner@gmail.com"
    assert body["user"]["full_name"] == "Google Landowner"
    assert body["access_token"]


async def test_create_list_get_and_lock_plot(client: AsyncClient):
    create_res = await client.post(
        "/api/plots",
        json={
            "name": "Muvattupuzha South Paramb",
            "location_text": "Muvattupuzha, Ernakulam, Kerala",
            "boundary_geojson": {
                "type": "Polygon",
                "coordinates": [[[76.58, 9.98], [76.59, 9.98], [76.59, 9.99], [76.58, 9.98]]],
            },
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    plot_id = created["id"]
    assert created["is_locked"] is False

    list_res = await client.get("/api/plots")
    assert list_res.status_code == 200
    assert any(p["id"] == plot_id for p in list_res.json())

    list_with_trees = await client.get("/api/plots?include_trees=true")
    assert list_with_trees.status_code == 200
    assert "trees" in list_with_trees.json()[0]

    not_found_res = await client.get("/api/plots/999999")
    assert not_found_res.status_code == 404

    # Sync trees into this plot (reverse order to test deterministic sorting)
    t_now = datetime(2026, 12, 12, 10, 0, 0, tzinfo=timezone.utc).isoformat()
    sync_res = await client.post(
        "/api/sync",
        json={
            "plots": [],
            "trees": [
                {
                    "client_uuid": "uuid-b",
                    "plot_id": plot_id,
                    "tag_code": "T-02",
                    "species": "Jackfruit (Plavu)",
                    "latitude": 9.9852,
                    "longitude": 76.5842,
                    "gps_accuracy_m": 4.1,
                    "compass_bearing": 90.0,
                    "cardinal_dir": "E",
                    "girth_cm": 140.0,
                    "updated_at": t_now,
                },
                {
                    "client_uuid": "uuid-a",
                    "plot_id": plot_id,
                    "tag_code": "T-01",
                    "species": "Teak (Thekk)",
                    "latitude": 9.9851,
                    "longitude": 76.5841,
                    "gps_accuracy_m": 3.5,
                    "compass_bearing": 180.0,
                    "cardinal_dir": "S",
                    "girth_cm": 175.0,
                    "updated_at": t_now,
                },
            ],
        },
    )
    assert sync_res.status_code == 200

    lock_res = await client.post(f"/api/plots/{plot_id}/lock")
    assert lock_res.status_code == 200
    lock_data = lock_res.json()
    assert lock_data["plot_id"] == plot_id
    assert lock_data["is_locked"] is True

    expected_records = [
        {
            "tag_code": "T-01",
            "species": "Teak (Thekk)",
            "latitude": 9.9851,
            "longitude": 76.5841,
            "girth_cm": 175.0,
        },
        {
            "tag_code": "T-02",
            "species": "Jackfruit (Plavu)",
            "latitude": 9.9852,
            "longitude": 76.5842,
            "girth_cm": 140.0,
        },
    ]
    expected_hash = hashlib.sha256(
        json.dumps(expected_records, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    assert lock_data["baseline_hash"] == expected_hash

    get_res = await client.get(f"/api/plots/{plot_id}")
    assert get_res.status_code == 200
    assert get_res.json()["baseline_hash"] == expected_hash
    assert get_res.json()["is_locked"] is True


async def test_sync_batch_upserts_lww_and_anchor_resolution(client: AsyncClient):
    t1 = datetime(2026, 12, 12, 8, 0, 0, tzinfo=timezone.utc)
    t2 = t1 + timedelta(minutes=10)
    t0 = t1 - timedelta(minutes=10)

    res1 = await client.post(
        "/api/sync",
        json={
            "plots": [
                {
                    "client_uuid": "offline-plot-1",
                    "name": "Kothamangalam East Paramb",
                    "location_text": "Kothamangalam, Ernakulam",
                    "boundary_geojson": json.dumps(
                        {"type": "Polygon", "coordinates": [[[76.62, 10.06], [76.63, 10.06], [76.63, 10.07], [76.62, 10.06]]]}
                    ),
                    "updated_at": t1.isoformat(),
                }
            ],
            "trees": [
                {
                    "client_uuid": "offline-tree-2",
                    "plot_client_uuid": "offline-plot-1",
                    "tag_code": "T-02",
                    "species": "Wild Jack (Anjili)",
                    "latitude": 10.064,
                    "longitude": 76.624,
                    "gps_accuracy_m": 8.0,
                    "compass_bearing": 45.0,
                    "cardinal_dir": "NE",
                    "girth_cm": 152.0,
                    "anchor_tree_client_uuid": "offline-tree-1",
                    "relative_steps": 14,
                    "relative_bearing": 45.0,
                    "audit_status": "PENDING",
                    "updated_at": t1.isoformat(),
                },
                {
                    "client_uuid": "offline-tree-1",
                    "plot_client_uuid": "offline-plot-1",
                    "tag_code": "T-01",
                    "species": "Teak (Thekk)",
                    "latitude": 10.063,
                    "longitude": 76.623,
                    "gps_accuracy_m": 4.0,
                    "compass_bearing": 120.0,
                    "cardinal_dir": "ESE",
                    "girth_cm": 180.0,
                    "audit_status": "PENDING",
                    "updated_at": t1.isoformat(),
                },
            ],
        },
    )
    assert res1.status_code == 200
    body1 = res1.json()
    assert body1["plots_upserted"] == 1
    assert body1["trees_upserted"] == 2
    plot = body1["plots"][0]
    tree1 = next(t for t in plot["trees"] if t["client_uuid"] == "offline-tree-1")
    tree2 = next(t for t in plot["trees"] if t["client_uuid"] == "offline-tree-2")
    assert tree2["anchor_tree_id"] == tree1["id"]

    # Stale update (t0 < t1) must be ignored (last-write-wins)
    res_stale = await client.post(
        "/api/sync",
        json={
            "plots": [],
            "trees": [
                {
                    "client_uuid": "offline-tree-1",
                    "plot_client_uuid": "offline-plot-1",
                    "tag_code": "T-01",
                    "species": "Teak (Thekk)",
                    "latitude": 10.063,
                    "longitude": 76.623,
                    "gps_accuracy_m": 4.0,
                    "compass_bearing": 120.0,
                    "cardinal_dir": "ESE",
                    "girth_cm": 99.0,
                    "audit_status": "FLAGGED_MISSING",
                    "updated_at": t0.isoformat(),
                }
            ],
        },
    )
    assert res_stale.status_code == 200
    assert res_stale.json()["conflicts_ignored"] == 1
    refreshed_t1 = next(
        t for t in res_stale.json()["plots"][0]["trees"] if t["client_uuid"] == "offline-tree-1"
    )
    assert refreshed_t1["girth_cm"] == 180.0
    assert refreshed_t1["audit_status"] == "PENDING"

    # Lock baseline, then sync a newer audit update (t2 > t1)
    lock_res = await client.post(f"/api/plots/{plot['id']}/lock")
    assert lock_res.status_code == 200

    res_audit = await client.post(
        "/api/sync",
        json={
            "plots": [],
            "trees": [
                {
                    "client_uuid": "offline-tree-1",
                    "plot_client_uuid": "offline-plot-1",
                    "tag_code": "TAMPERED",
                    "species": "Tampered Species",
                    "latitude": 0.0,
                    "longitude": 0.0,
                    "gps_accuracy_m": 4.0,
                    "compass_bearing": 120.0,
                    "cardinal_dir": "ESE",
                    "girth_cm": 10.0,
                    "audit_status": "VERIFIED_STANDING",
                    "audit_notes": "Verified intact.",
                    "updated_at": t2.isoformat(),
                }
            ],
        },
    )
    assert res_audit.status_code == 200
    updated_t1 = next(
        t for t in res_audit.json()["plots"][0]["trees"] if t["client_uuid"] == "offline-tree-1"
    )
    assert updated_t1["audit_status"] == "VERIFIED_STANDING"
    assert updated_t1["audit_notes"] == "Verified intact."
    assert updated_t1["tag_code"] == "T-01"
    assert updated_t1["girth_cm"] == 180.0
