"""Phase 6 tests: root / cutover to LeapPulse 2.0, LEAPPULSE_UI=v1 rollback, redirects & backup."""
from __future__ import annotations

import json
import re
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
def client_phase6(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_path = tmp_path / "phase6.db"
    monkeypatch.setenv("DB_PATH", str(db_path))
    monkeypatch.delenv("LEAPPULSE_UI", raising=False)
    monkeypatch.delenv("LEAPPULSE_DEMO", raising=False)
    monkeypatch.delenv("WEB_PASSWORD", raising=False)
    monkeypatch.delenv("MATE_AUTH_PASSWORD", raising=False)

    from poller.schema import ensure_schema

    conn = sqlite3.connect(db_path)
    ensure_schema(conn)
    conn.execute(
        "INSERT INTO vehicles (id, vin, car_type, year, capacity_kwh) "
        "VALUES (1, 'LFPHASE6CUT00001', 'C11', 2025, 43.7)"
    )
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('setup_complete', '1')")
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('region', 'CN')")
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('active_vehicle_id', '1')")
    conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('language', 'zh-CN')")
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


def test_v2_root_cutover_and_ingress_and_pwa(client_phase6: TestClient) -> None:
    import auth

    r = client_phase6.get("/")
    assert r.status_code == 200
    m = re.search(r"window\.__LEAPPULSE__=(\{.*?\});", r.text)
    assert m, "root / did not inject __LEAPPULSE__"
    cfg = json.loads(m.group(1))
    assert cfg["basePath"] == ""
    assert cfg["apiBase"] == "/api/v2"
    assert cfg["ingress"] is False

    for route in ("/control", "/journeys", "/energy", "/vehicle", "/settings"):
        resp = client_phase6.get(route)
        assert resp.status_code == 200
        assert "window.__LEAPPULSE__" in resp.text

    # Ingress prefix at root /
    r_ing = client_phase6.get("/", headers={"X-Ingress-Path": "/api/hassio_ingress/tok99"})
    assert r_ing.status_code == 200
    m_ing = re.search(r"window\.__LEAPPULSE__=(\{.*?\});", r_ing.text)
    assert m_ing
    cfg_ing = json.loads(m_ing.group(1))
    assert cfg_ing["basePath"] == "/api/hassio_ingress/tok99"
    assert cfg_ing["apiBase"] == "/api/hassio_ingress/tok99/api/v2"

    # Root PWA artifacts stay public even with Web Password enabled
    assert auth.set_password("secret123")
    assert client_phase6.get("/manifest.webmanifest").status_code == 200
    r_sw = client_phase6.get("/sw.js")
    assert r_sw.status_code == 200
    assert r_sw.headers.get("service-worker-allowed") == "/"
    assert client_phase6.get("/icons/leappulse-icon-192.png").status_code == 200
    # Root SPA shell renders even when auth enabled, while /api/v2/cockpit returns 401
    assert client_phase6.get("/").status_code == 200
    assert client_phase6.get("/api/v2/cockpit").status_code == 401


def test_v2_legacy_bookmark_redirects(client_phase6: TestClient) -> None:
    cases = [
        ("/trips", "/journeys"),
        ("/trips/42", "/journeys"),
        ("/map", "/journeys?tab=map"),
        ("/events", "/journeys?tab=events"),
        ("/charges", "/energy"),
        ("/fuel", "/energy?tab=fuel"),
        ("/costs", "/energy?tab=tariffs"),
        ("/wallbox", "/energy?tab=wallbox"),
        ("/battery", "/vehicle?tab=battery"),
        ("/statistics", "/vehicle?tab=statistics"),
        ("/report", "/vehicle?tab=statistics"),
        ("/maintenance", "/vehicle?tab=maintenance"),
    ]
    for old_path, new_dest in cases:
        r = client_phase6.get(old_path, follow_redirects=False)
        assert r.status_code == 302, f"{old_path} returned {r.status_code}"
        assert r.headers["location"] == new_dest

    r_ing = client_phase6.get(
        "/trips",
        headers={"X-Ingress-Path": "/api/hassio_ingress/tok99"},
        follow_redirects=False,
    )
    assert r_ing.status_code == 302
    assert r_ing.headers["location"] == "/api/hassio_ingress/tok99/journeys"


def test_ensure_pre_v2_backup_is_idempotent(tmp_path: Path) -> None:
    from shared.backup import ensure_pre_v2_backup

    db_file = tmp_path / "mate.db"
    conn = sqlite3.connect(db_file)
    conn.execute("CREATE TABLE demo (x INTEGER)")
    conn.execute("INSERT INTO demo (x) VALUES (1)")
    conn.commit()
    conn.close()

    bak = ensure_pre_v2_backup(db_file)
    assert bak is not None
    assert bak.exists()

    # Mutate live DB and verify second call does NOT overwrite the backup
    conn = sqlite3.connect(db_file)
    conn.execute("INSERT INTO demo (x) VALUES (2)")
    conn.commit()
    conn.close()

    bak2 = ensure_pre_v2_backup(db_file)
    assert bak2 == bak
    bak_conn = sqlite3.connect(bak)
    rows = bak_conn.execute("SELECT x FROM demo").fetchall()
    bak_conn.close()
    assert rows == [(1,)]
