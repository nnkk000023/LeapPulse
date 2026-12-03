"""The chart of each tyre's daily pressure on the Vehicle page, as the server hands it out (D#483).

The page asks /api/tyre-history once, for 30 or 90 days. A day with no reading is a hole on the
axis, not a missing day and not a 0; with no history yet the card says so instead of drawing an
empty chart; without an outside temperature there is no temperature line.
"""
import json
import re
from datetime import datetime, timedelta, timezone

import pytest

pytest.importorskip("fastapi", reason="web/main.py needs fastapi (absent in the minimal CI env)")

import db_reader
from test_missed_charge_scan import _seed

NEW_KEYS = ("tyre_history_title", "tyre_history_empty", "tyre_history_min", "tyre_history_max",
            "tyre_history_90d")


def _client(tmp_path, monkeypatch, rows=(), lang="en"):
    """`rows` = [(days_ago, fl, fr, rl, rr, outside_temp), …], at noon UTC."""
    import main
    from starlette.testclient import TestClient
    for var in ("MATE_AUTH_PASSWORD", "SUPERVISOR_TOKEN", "HASSIO_TOKEN"):
        monkeypatch.delenv(var, raising=False)
    db = _seed(tmp_path, monkeypatch)
    for k, v in (("setup_complete", "1"), ("timezone", "UTC"), ("language", lang)):
        db.set_setting(k, v)
    db_reader._lang_memo[0] = None
    noon = datetime.now(timezone.utc).replace(hour=12, minute=0, second=0, microsecond=0)
    for ago, *vals in rows:
        db._conn.execute(
            "INSERT INTO positions (vehicle_id, recorded_at, tire_fl_bar, tire_fr_bar, tire_rl_bar,"
            " tire_rr_bar, outside_temp) VALUES (1,?,?,?,?,?,?)",
            ((noon - timedelta(days=ago)).isoformat(), *vals))
    db._conn.commit()
    return TestClient(main.app)


def _data(html):
    """The JSON the partial hands to the chart."""
    m = re.search(r'<script type="application/json" id="tyre-history-data">(.*?)</script>', html, re.S)
    assert m, "no chart data in the partial"
    return json.loads(m.group(1))














def test_every_new_key_is_in_every_locale():
    import pathlib
    for f in sorted(pathlib.Path(__file__).resolve().parent.parent.joinpath("web", "locales").glob("*.json")):
        keys = json.loads(f.read_text(encoding="utf-8"))["translations"]
        missing = [k for k in NEW_KEYS if not keys.get(k)]
        assert not missing, f"{f.name} misses {missing}"






