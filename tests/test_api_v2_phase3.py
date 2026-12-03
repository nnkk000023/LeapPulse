"""Phase 3 tests for LeapPulse 2.0 Journeys and Energy API v2 endpoints."""
from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
if str(WEB_DIR) not in sys.path:
    sys.path.insert(0, str(WEB_DIR))


@pytest.fixture
def client_phase3(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_path = tmp_path / "phase3.db"
    monkeypatch.setenv("DB_PATH", str(db_path))
    monkeypatch.delenv("LEAPPULSE_DEMO", raising=False)
    monkeypatch.delenv("WEB_PASSWORD", raising=False)

    from poller.schema import ensure_schema
    import sqlite3

    conn = sqlite3.connect(db_path)
    ensure_schema(conn)
    conn.execute(
        "INSERT INTO vehicles (id, vin, car_type, year, capacity_kwh) "
        "VALUES (1, 'LFPHASE3REEV0001', 'C11', 2025, 43.7)"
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
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('language', 'en')"
    )
    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('is_reev', '1')"
    )
    # Seed 2 trips
    conn.execute(
        "INSERT INTO trips (id, vehicle_id, started_at, ended_at, distance_km, duration_min, "
        "start_soc, end_soc, efficiency_kwh_100km, start_lat, start_lon, end_lat, end_lon) "
        "VALUES (101, 1, '2026-06-15T08:00:00+00:00', '2026-06-15T08:30:00+00:00', 18.5, 30, "
        "80, 74, 14.1, 31.2304, 121.4737, 31.2404, 121.4837)"
    )
    conn.execute(
        "INSERT INTO trips (id, vehicle_id, started_at, ended_at, distance_km, duration_min, "
        "start_soc, end_soc, efficiency_kwh_100km, start_lat, start_lon, end_lat, end_lon) "
        "VALUES (102, 1, '2026-06-15T08:33:00+00:00', '2026-06-15T08:45:00+00:00', 5.2, 12, "
        "74, 72, 17.3, 31.2404, 121.4837, 31.2504, 121.4937)"
    )
    conn.execute(
        "INSERT INTO positions (vehicle_id, recorded_at, latitude, longitude, speed_kmh, soc) "
        "VALUES (1, '2026-06-15T08:10:00+00:00', 31.235, 121.478, 45.0, 77)"
    )
    # Seed 1 charge
    conn.execute(
        "INSERT INTO charges (id, vehicle_id, started_at, ended_at, energy_added_kwh, cost, "
        "location_type, start_soc, end_soc) "
        "VALUES (201, 1, '2026-06-15T12:00:00+00:00', '2026-06-15T13:00:00+00:00', 22.4, 15.6, 'AC', 40, 80)"
    )
    # Seed 1 detected fuel event
    conn.execute(
        "INSERT INTO fuel_detected (id, vehicle_id, ts, ts_from, liters, fuel_before_pct, fuel_after_pct, status) "
        "VALUES (301, 1, '2026-06-15T14:00:00+00:00', '2026-06-15T13:55:00+00:00', 20.0, 20.0, 60.0, 'pending')"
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


def test_v2_journeys_endpoints(client_phase3: TestClient) -> None:
    r = client_phase3.get("/api/v2/journeys/summary")
    assert r.status_code == 200
    assert r.json()["region"] == "CN"

    r = client_phase3.get("/api/v2/journeys/calendar?year=2026&month=6")
    assert r.status_code == 200
    assert "days" in r.json()

    r = client_phase3.get("/api/v2/journeys/calendar/day?year=2026&month=6&day=15")
    assert r.status_code == 200
    assert len(r.json()["trips"]) >= 1

    r = client_phase3.get("/api/v2/journeys/trips")
    assert r.status_code == 200
    assert r.json()["total"] >= 2

    r = client_phase3.get("/api/v2/journeys/trips/101")
    assert r.status_code == 200
    assert r.json()["trip"]["id"] == 101

    r = client_phase3.patch(
        "/api/v2/journeys/trips/101/note",
        json={"note": "Morning commute", "drive_mode": "Comfort"},
    )
    assert r.status_code == 200
    assert r.json()["note"] == "Morning commute"

    r = client_phase3.get("/api/v2/journeys/map")
    assert r.status_code == 200
    assert "track" in r.json()

    r = client_phase3.get("/api/v2/journeys/events?range=all")
    assert r.status_code == 200
    assert "ev" in r.json()

    r = client_phase3.delete("/api/v2/journeys/trips/102")
    assert r.status_code == 200
    assert r.json()["deleted"] is True


def test_v2_energy_endpoints(client_phase3: TestClient) -> None:
    r = client_phase3.get("/api/v2/energy/summary")
    assert r.status_code == 200
    assert r.json()["is_reev"] is True

    r = client_phase3.get("/api/v2/energy/charges/calendar?year=2026&month=6")
    assert r.status_code == 200

    r = client_phase3.get("/api/v2/energy/charges")
    assert r.status_code == 200
    assert r.json()["total"] >= 1

    r = client_phase3.get("/api/v2/energy/charges/201/curve")
    assert r.status_code == 200
    assert r.json()["charge_id"] == 201

    r = client_phase3.patch(
        "/api/v2/energy/charges/201",
        json={"location_type": "HOME", "note": "Home wallbox"},
    )
    assert r.status_code == 200

    r = client_phase3.post(
        "/api/v2/energy/charges/manual",
        json={"started_at": "2026-06-16T09:00:00", "energy_kwh": 15.0, "cost": 9.0},
    )
    assert r.status_code == 200
    manual_id = r.json()["id"]
    assert client_phase3.delete(f"/api/v2/energy/charges/{manual_id}").status_code == 200

    # REEV & Fuel
    r = client_phase3.get("/api/v2/energy/reev")
    assert r.status_code == 200
    assert len(r.json()["detected"]) == 1

    r = client_phase3.post(
        "/api/v2/energy/fuel/detected/301/confirm",
        json={"liters": 20.5, "total_cost": 160.0},
    )
    assert r.status_code == 200
    assert r.json()["ok"] is True

    r = client_phase3.post(
        "/api/v2/energy/fuel/purchases",
        json={"ts": "2026-06-16T12:00:00", "liters": 18.0, "total_cost": 140.0},
    )
    assert r.status_code == 200
    pid = r.json()["id"]
    assert client_phase3.delete(f"/api/v2/energy/fuel/purchases/{pid}").status_code == 200

    # Tariffs & Wallbox
    assert client_phase3.get("/api/v2/energy/tariffs").status_code == 200
    assert (
        client_phase3.put(
            "/api/v2/energy/tariffs/prices", json={"price_home_kwh": 0.55}
        ).status_code
        == 200
    )
    assert client_phase3.get("/api/v2/energy/wallbox").status_code == 200
