"""Phase 7 tests: verify Complete Migration (1.0 templates/HTMX/Jinja2 retired, core APIs intact)."""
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


def test_legacy_v1_templates_and_htmx_retired() -> None:
    assert not (WEB_DIR / "templates").exists(), "web/templates should be deleted"
    assert not (WEB_DIR / "static" / "vendor" / "htmx.min.js").exists(), "HTMX should be deleted"
    assert not (
        ROOT / "frontend" / "src" / "features" / "placeholders"
    ).exists(), "placeholder directory should be deleted"

    main_src = (WEB_DIR / "main.py").read_text(encoding="utf-8")
    assert "Jinja2Templates" not in main_src
    assert "TemplateResponse" not in main_src

    reqs = (WEB_DIR / "requirements.txt").read_text(encoding="utf-8").lower()
    assert "jinja2" not in reqs


@pytest.fixture
def client_phase7(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_path = tmp_path / "phase7.db"
    monkeypatch.setenv("DB_PATH", str(db_path))
    monkeypatch.delenv("LEAPPULSE_DEMO", raising=False)
    monkeypatch.delenv("WEB_PASSWORD", raising=False)
    monkeypatch.delenv("MATE_AUTH_PASSWORD", raising=False)

    from poller.schema import ensure_schema

    conn = sqlite3.connect(db_path)
    ensure_schema(conn)
    conn.execute(
        "INSERT INTO vehicles (id, vin, car_type, year, capacity_kwh) "
        "VALUES (1, 'LFPHASE7MIGR0001', 'C11', 2025, 43.7)"
    )
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('setup_complete', '1')")
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('region', 'CN')")
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('active_vehicle_id', '1')")
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('language', 'zh-CN')")
    import time

    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('last_loop_ts', ?)",
        (str(time.time()),),
    )
    conn.execute(
        "INSERT INTO positions (vehicle_id, recorded_at, odometer_km, soc) "
        "VALUES (1, datetime('now'), 1000, 80)"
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


def test_preserved_endpoints_and_pure_json_command(client_phase7: TestClient) -> None:
    assert client_phase7.get("/healthz").status_code == 200
    assert client_phase7.get("/api/export/trips.csv").status_code == 200
    assert client_phase7.get("/api/export/charges.csv").status_code == 200
    assert client_phase7.get("/api/charges/import-template.csv").status_code == 200
    assert client_phase7.get("/api/diagnostics/bundle").status_code == 200
    assert client_phase7.post("/api/boost").status_code == 200

    # /api/command/{name} always returns JSON even without Accept: application/json
    r_cmd = client_phase7.post("/api/command/unknown_cmd")
    assert r_cmd.status_code == 400
    assert r_cmd.headers["content-type"].startswith("application/json")
    assert r_cmd.json()["ok"] is False

    # Root serves 2.0 SPA and legacy /trips redirects cleanly
    r_root = client_phase7.get("/")
    assert r_root.status_code == 200
    assert "window.__LEAPPULSE__" in r_root.text
    assert client_phase7.get("/trips", follow_redirects=False).status_code == 302
