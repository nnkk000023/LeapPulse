"""The 📍 manual recalculation button, on a single charge.

Its whole reason to exist is that the unattended sweep has to guess: it takes the nearest name
and moves on. The button lets a human look instead — and, when the sources disagree, decide.

Which makes one behaviour non-negotiable: it must never end up DESTROYING the label it was asked
to refresh. An empty answer from the lookup is not proof that the station is gone; it is equally
what you get when the Open Charge Map key was removed, when a node was deleted from OSM, or when
the charge sits a few metres further out than the search radius. And an empty string is not a
blank in this column — it is the sweep's "resolved: nothing here" sentinel, so a wiped name is
never looked up again by itself.
"""
import asyncio

import pytest

import db as D
import db_reader


class _Req:
    """The endpoint only ever passes this to the template renderer, which is faked below."""


class _FakeTemplates:
    """Captures what the endpoint decided to render, without needing Starlette."""

    def __init__(self):
        self.rendered = []

    def TemplateResponse(self, request, name, ctx):   # noqa: N802 — mirrors Starlette's name
        self.rendered.append((name, ctx))
        return ctx


@pytest.fixture
def env(tmp_path, monkeypatch):
    pytest.importorskip("fastapi", reason="web.main needs fastapi (absent in the minimal CI test env)")
    import charger_locator
    import main

    path = str(tmp_path / "t.db")
    pdb = D.Database(path)
    monkeypatch.setattr(db_reader, "DB_PATH", path)
    monkeypatch.setattr(db_reader, "get_language", lambda: "en")
    fake = _FakeTemplates()
    monkeypatch.setattr(main, "templates", fake)

    def add_charge(name=None, url=None, lat=45.0, lon=9.0, location_type="FAST"):
        pdb._conn.execute(
            "INSERT INTO charges (vehicle_id, started_at, ended_at, latitude, longitude,"
            " location_type, location_name, location_url)"
            " VALUES (1,'2026-07-01T10:00:00+00:00','2026-07-01T11:00:00+00:00',?,?,?,?,?)",
            (lat, lon, location_type, name, url))
        pdb._conn.commit()
        return db_reader._get().execute("SELECT MAX(id) AS id FROM charges").fetchone()["id"]

    def answer(options, ok=True):
        monkeypatch.setattr(charger_locator, "find_station_candidates", lambda la, lo: (options, ok))

    return main, fake, add_charge, answer


















# ── ✏️ manual station name (#193: "Where to add stationname") ────────────────────









def test_manual_entry_strings_present_in_every_locale():
    import i18n
    for lang in ("en", "it", "de", "fr", "pl", "pt-PT"):
        t = i18n.get_t(lang)
        for key in ("charger_locator_manual_hint", "charger_locator_manual_ph"):
            assert t(key) != key, f"{lang} is missing {key}"


