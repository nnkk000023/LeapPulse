"""Phase 5 tests: PWA static serving, auth-bypass for manifest/SW/icons, and full E2E user journey."""
from __future__ import annotations

import json
import sqlite3
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
if str(WEB_DIR) not in sys.path:
    sys.path.insert(0, str(WEB_DIR))


@pytest.fixture
def client_phase5(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_path = tmp_path / "phase5.db"
    monkeypatch.setenv("DB_PATH", str(db_path))
    monkeypatch.delenv("LEAPPULSE_DEMO", raising=False)
    monkeypatch.delenv("WEB_PASSWORD", raising=False)
    monkeypatch.delenv("MATE_AUTH_PASSWORD", raising=False)

    from poller.schema import ensure_schema

    conn = sqlite3.connect(db_path)
    ensure_schema(conn)
    conn.execute(
        "INSERT INTO vehicles (id, vin, car_type, year, capacity_kwh) "
        "VALUES (1, 'LFPHASE5E2E00001', 'C11', 2025, 43.7)"
    )
    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('setup_complete', '1')"
    )
    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('region', 'CN')"
    )
    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('active_vehicle_id', '1')"
    )
    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('language', 'zh-CN')"
    )
    conn.execute(
        "INSERT INTO positions (vehicle_id, recorded_at, odometer_km, soc, range_km) "
        "VALUES (1, '2026-06-15T10:00:00+00:00', 5500, 82, 180)"
    )
    conn.commit()
    conn.close()

    import auth
    import db_reader
    import main

    monkeypatch.setattr(db_reader, "DB_PATH", str(db_path))
    if hasattr(db_reader, "_close_all"):
        db_reader._close_all()
    auth.clear_password()
    with TestClient(main.app) as client:
        yield client
    auth.clear_password()


def test_v2_pwa_artifacts_and_auth_bypass(client_phase5: TestClient) -> None:
    import auth

    # SPA shell has no-cache and __LEAPPULSE__ runtime injection
    r = client_phase5.get("/v2/")
    assert r.status_code == 200
    assert "no-cache" in r.headers.get("cache-control", "")
    assert "window.__LEAPPULSE__" in r.text

    # Manifest is valid JSON with standalone display
    r = client_phase5.get("/v2/manifest.webmanifest")
    assert r.status_code == 200
    assert "application/manifest+json" in r.headers.get("content-type", "")
    manifest = json.loads(r.text)
    assert manifest["display"] == "standalone"
    assert len(manifest["icons"]) >= 2

    # Service worker has no-cache and Service-Worker-Allowed
    r = client_phase5.get("/v2/sw.js")
    assert r.status_code == 200
    assert "no-cache" in r.headers.get("cache-control", "")
    assert r.headers.get("service-worker-allowed") == "/"

    # Icon reachable
    r = client_phase5.get("/v2/icons/leappulse-icon-192.png")
    assert r.status_code == 200

    # Enable password auth: PWA manifest/SW/icons stay public while /api/v2/cockpit returns 401
    assert auth.set_password("secret123")
    assert client_phase5.get("/v2/manifest.webmanifest").status_code == 200
    assert client_phase5.get("/v2/sw.js").status_code == 200
    assert client_phase5.get("/v2/icons/leappulse-icon-192.png").status_code == 200
    assert client_phase5.get("/api/v2/cockpit").status_code == 401


def test_v2_full_six_domain_e2e_journey(client_phase5: TestClient) -> None:
    for endpoint in (
        "/api/v2/bootstrap",
        "/api/v2/cockpit",
        "/api/v2/control/state",
        "/api/v2/journeys/summary",
        "/api/v2/energy/summary",
        "/api/v2/vehicle/diagnostics",
        "/api/v2/settings",
    ):
        resp = client_phase5.get(endpoint)
        assert resp.status_code == 200, f"{endpoint} failed with {resp.status_code}"
