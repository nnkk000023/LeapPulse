"""Phase 0 verification tests for LeapPulse 2.0 foundation."""
from __future__ import annotations

import json
import re
import sqlite3
import sys
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent


def test_shared_modules_importable_from_poller_and_web():
    import crypto as web_crypto
    import geohash as web_geohash
    import gps_position as web_gps
    import session_share as web_ss
    import mate_api as web_mate
    from shared import crypto as sh_crypto
    from shared import geohash as sh_geohash
    from shared import gps_position as sh_gps
    from shared import session_share as sh_ss
    from shared import mate_api as sh_mate

    assert web_crypto.encrypt is sh_crypto.encrypt
    assert web_geohash.encode is sh_geohash.encode
    assert web_geohash.neighbors is sh_geohash.neighbors
    assert web_gps.resolve is sh_gps.resolve
    assert web_ss.install is sh_ss.install
    assert web_mate.ROOT == sh_mate.ROOT
    assert str(ROOT / "poller" / "vendor") in sys.path


def test_ensure_schema_creates_consolidated_tables(tmp_path):
    import schema

    db_file = tmp_path / "fresh.db"
    conn = sqlite3.connect(db_file)
    try:
        schema.ensure_schema(conn)
        tables = {
            r[0]
            for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        for expected in (
            "settings",
            "vehicles",
            "positions",
            "trips",
            "charges",
            "settings_audit",
            "fuel_purchases",
            "fuel_detected",
        ):
            assert expected in tables, f"missing consolidated table: {expected}"
    finally:
        conn.close()


def test_v2_health_and_bootstrap_and_auth_401(monkeypatch):
    import main as web_main

    client = TestClient(web_main.app)

    # 1. /api/v2/health is public even when auth is enabled
    monkeypatch.setenv("MATE_AUTH_PASSWORD", "super-secret-pass-123")
    r_health = client.get("/api/v2/health")
    assert r_health.status_code == 200
    body_h = r_health.json()
    assert body_h["api_version"] == "2.0"
    assert "ok" in body_h

    # 2. /api/v2/bootstrap returns 401 JSON envelope when unauthenticated
    r_unauth = client.get("/api/v2/bootstrap")
    assert r_unauth.status_code == 401
    err = r_unauth.json()["error"]
    assert err["code"] == "AUTH_REQUIRED"

    # 3. /api/v2/bootstrap succeeds without password
    monkeypatch.delenv("MATE_AUTH_PASSWORD", raising=False)
    r_boot = client.get("/api/v2/bootstrap")
    assert r_boot.status_code == 200
    data = r_boot.json()
    assert data["api_version"] == "2.0"
    assert data["preferences"]["supported_languages"] == ["zh-CN", "en"]
    assert isinstance(data["vehicles"], list)


def test_v2_spa_serves_runtime_config_and_ingress_prefix():
    import main as web_main

    client = TestClient(web_main.app)
    r = client.get("/v2/")
    assert r.status_code == 200
    m = re.search(r"window\.__LEAPPULSE__=(\{.*?\});", r.text)
    assert m, "missing injected window.__LEAPPULSE__ config"
    cfg = json.loads(m.group(1))
    assert cfg["basePath"] == "/v2"
    assert cfg["apiBase"] == "/api/v2"
    assert cfg["ingress"] is False

    r_ing = client.get("/v2/control", headers={"X-Ingress-Path": "/api/hassio_ingress/tok123"})
    assert r_ing.status_code == 200
    m2 = re.search(r"window\.__LEAPPULSE__=(\{.*?\});", r_ing.text)
    assert m2
    cfg2 = json.loads(m2.group(1))
    assert cfg2["basePath"] == "/api/hassio_ingress/tok123/v2"
    assert cfg2["apiBase"] == "/api/hassio_ingress/tok123/api/v2"
