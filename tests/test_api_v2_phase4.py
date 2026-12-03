"""Phase 4 tests for LeapPulse 2.0 Vehicle/Insights and Settings API v2 endpoints."""
from __future__ import annotations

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
def client_phase4(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_path = tmp_path / "phase4.db"
    monkeypatch.setenv("DB_PATH", str(db_path))
    monkeypatch.delenv("LEAPPULSE_DEMO", raising=False)
    monkeypatch.delenv("WEB_PASSWORD", raising=False)
    monkeypatch.delenv("MATE_AUTH_PASSWORD", raising=False)

    from poller.schema import ensure_schema

    conn = sqlite3.connect(db_path)
    ensure_schema(conn)
    conn.execute(
        "INSERT INTO vehicles (id, vin, car_type, year, capacity_kwh) "
        "VALUES (1, 'LFPHASE4BEV00001', 'C10', 2025, 69.9)"
    )
    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('setup_complete', '1')"
    )
    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('region', 'INTL')"
    )
    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('active_vehicle_id', '1')"
    )
    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('language', 'en')"
    )
    conn.execute(
        "INSERT INTO positions (vehicle_id, recorded_at, odometer_km, soc, tire_fl_bar, tire_fr_bar, tire_rl_bar, tire_rr_bar) "
        "VALUES (1, '2026-06-15T10:00:00+00:00', 12000, 75, 2.5, 2.5, 2.5, 2.5)"
    )
    conn.commit()
    conn.close()

    import db_reader
    import main

    monkeypatch.setattr(db_reader, "DB_PATH", str(db_path))
    if hasattr(db_reader, "_close_all"):
        db_reader._close_all()
    with TestClient(main.app) as client:
        yield client


def test_v2_vehicle_endpoints(client_phase4: TestClient) -> None:
    r = client_phase4.get("/api/v2/vehicle/diagnostics")
    assert r.status_code == 200
    assert r.json()["tyres"]["fl"]["bar"] == 2.5

    r = client_phase4.get("/api/v2/vehicle/diagnostics/logs?which=poller")
    assert r.status_code == 200
    assert r.json()["which"] == "poller"

    r = client_phase4.get("/api/v2/vehicle/diagnostics/missed-charges")
    assert r.status_code == 200
    assert "candidates" in r.json()

    r = client_phase4.get("/api/v2/vehicle/battery")
    assert r.status_code == 200
    assert r.json()["capacity_kwh"] == 69.9

    r = client_phase4.get("/api/v2/vehicle/statistics")
    assert r.status_code == 200
    assert "totals" in r.json()

    r = client_phase4.get("/api/v2/vehicle/report")
    assert r.status_code == 200
    assert "report" in r.json()

    r = client_phase4.get("/api/v2/vehicle/maintenance")
    assert r.status_code == 200
    assert "maint" in r.json()

    r = client_phase4.post(
        "/api/v2/vehicle/maintenance/event",
        json={"kind": "other", "date": "2026-06-15", "km": 12000, "cost": 50.0, "note": "Wipers"},
    )
    assert r.status_code == 200
    ev_id = r.json()["registry"][0]["id"]
    assert client_phase4.delete(f"/api/v2/vehicle/maintenance/event/{ev_id}").status_code == 200


def test_v2_settings_endpoints(client_phase4: TestClient) -> None:
    r = client_phase4.get("/api/v2/settings")
    assert r.status_code == 200
    data = r.json()
    assert "preferences" in data
    assert "integrations" in data
    assert "security" in data

    r = client_phase4.put(
        "/api/v2/settings/preferences",
        json={"language": "zh-CN", "currency": "EUR", "unit_system": "metric"},
    )
    assert r.status_code == 200

    r = client_phase4.put(
        "/api/v2/settings/vehicle/capacity",
        json={"capacity_kwh": 68.5, "nominal_kwh": 69.9},
    )
    assert r.status_code == 200
    assert r.json()["capacity_kwh"] == 68.5

    r = client_phase4.put(
        "/api/v2/settings/integrations/mqtt",
        json={"enabled": True, "broker": "192.168.1.10", "port": "1883"},
    )
    assert r.status_code == 200

    r = client_phase4.put(
        "/api/v2/settings/integrations/wallbox",
        json={"enabled": True, "ha_url": "http://homeassistant.local:8123"},
    )
    assert r.status_code == 200

    # Password mismatch -> 422
    r = client_phase4.put(
        "/api/v2/settings/security/password",
        json={"password": "secret123", "password2": "different"},
    )
    assert r.status_code == 422

    # Valid password -> 200 + clear
    r = client_phase4.put(
        "/api/v2/settings/security/password",
        json={"password": "secret123", "password2": "secret123"},
    )
    assert r.status_code == 200
    assert r.json()["auth_enabled"] is True

    r = client_phase4.delete("/api/v2/settings/security/password")
    assert r.status_code == 200
    assert r.json()["auth_enabled"] is False
