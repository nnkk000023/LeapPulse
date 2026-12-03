"""REEV variant in the setup wizard — B10 and C10 get a range-extender battery option,
and selecting it persists is_reev=1 (the gate that later turns on the fuel features). T03
has no REEV variant. Cuts: C10 REEV 28.4 kWh, B10 REEV 18.8 kWh (per published EU specs;
B10 REEV to be confirmed against a real car).

The REEV packs are offered by the BetaTester build ONLY: the official Mate has no REEV support,
so listing the pack would promise something that isn't there. The map holds them for both builds;
the wizard endpoint filters them out unless research mode is on.

Needs web.main (fastapi); the minimal CI env skips this module cleanly.
"""
import asyncio
import pytest

pytest.importorskip("fastapi", reason="web.main needs fastapi (absent in the minimal CI test env)")

import json
import re

import db as D
import db_reader
import main
import research


class _Req:
    """Minimal Starlette Request stand-in: setup_submit awaits .form() and reads .headers."""
    def __init__(self, data):
        self._data = data
        self.headers = {}

    async def form(self):
        return self._data


def test_eu_battery_map_offers_reev_for_b10_and_c10():
    reev_c10 = [o for o in main._EU_BATTERY_MAP["C10"] if o.get("reev")]
    reev_b10 = [o for o in main._EU_BATTERY_MAP["B10"] if o.get("reev")]
    assert [o["v"] for o in reev_c10] == ["28.4"]
    assert [o["v"] for o in reev_b10] == ["18.8"]


def test_t03_has_no_reev_variant():
    assert not any(o.get("reev") for o in main._EU_BATTERY_MAP["T03"])


def test_reev_option_does_not_replace_the_bev_variants():
    # The BEV packs must still be selectable — REEV is an *added* option, not a swap.
    assert {"67.0", "81.9"} <= {o["v"] for o in main._EU_BATTERY_MAP["C10"]}
    assert {"55.0", "65.0"} <= {o["v"] for o in main._EU_BATTERY_MAP["B10"]}


class _JsonReq:
    """Minimal Request stand-in for the detect-vehicle endpoint (awaits .json())."""
    def __init__(self, data):
        self._data = data
        self.headers = {}

    async def json(self):
        return self._data


def _detect(monkeypatch, car_type, *, research_on):
    monkeypatch.setattr(research, "research_enabled", lambda: research_on)
    monkeypatch.setattr(main.command_client, "detect_vehicle",
                        lambda u, p, pin: {"car_type": car_type, "vin": "LVIN0000000000001"})
    resp = asyncio.run(main.detect_vehicle_api(
        _JsonReq({"user": "u@example.com", "password": "pw", "pin": "1234"})))
    return json.loads(resp.body)








def _wizard_page(monkeypatch, *, research_on):
    monkeypatch.setattr(research, "research_enabled", lambda: research_on)
    return asyncio.run(main.setup_page(_JsonReq({}))).body.decode()


def _rendered_options(html):
    """The battery map as the wizard page actually ships it to the browser."""
    m = re.search(r"const BATTERY_OPTIONS = (\{.*?\});\s*\n", html, re.S)
    assert m, "the wizard must render the server's battery map"
    return json.loads(m.group(1))








def _run_setup(tmp_path, monkeypatch, form):
    D.Database(str(tmp_path / "t.db"))
    monkeypatch.setattr(db_reader, "DB_PATH", str(tmp_path / "t.db"))
    asyncio.run(main.setup_submit(_Req(form)))


_BASE = {"user": "u@example.com", "password": "pw", "pin": "1234", "language": "en",
         "vin": "LVIN0000000000001"}






