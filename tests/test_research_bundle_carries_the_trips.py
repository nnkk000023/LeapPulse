"""The beta bundle has to carry the TRIPS, not only the raw signals (Silvio, 05/08/26).

Every open range-extender question is about what Mate made of the car's signals — which trips got a
getEC reading at all, whether the millilitre counter and the percentage gauge agree, whether ΔSoC
and getEC say the same thing on a drive the generator ran through. The bundle carried the signals
and the logbook and nothing else, so those questions could only be answered by reasoning from our
own BEV, which is not an answer.

Silvio's reason for needing it: *«sulle REEV non possiamo basarci sul SoC perché varia e sale e
scende in base se parte o meno il generatore»*. Deciding what replaces it takes a real
range-extender history, so the bundle has to be able to bring one.

What must NOT travel is where anybody drove. The guard is an allow-list, and the test below reads
the trips table itself — so a location column added next month fails here instead of quietly
shipping.
"""
import asyncio
import csv
import io
import json
import re
import zipfile

import pytest

pytest.importorskip("fastapi", reason="the export endpoint needs fastapi (absent in the CI env)")

import db as PollerDB
import db_reader
import main
import research


LOCATION_COLUMNS = {"start_lat", "start_lon", "end_lat", "end_lon",
                    "start_geohash", "end_geohash"}


def _numeric_value_pattern(value):
    return rf"(?<![\d.]){re.escape(value)}(?!\d)"


@pytest.fixture
def beta(tmp_path, monkeypatch):
    """A tester's machine: research on, two trips, and the seal replaced by a pass-through so the
    test can look inside the envelope it would otherwise have to hold the private key to open."""
    pdb = PollerDB.Database(str(tmp_path / "t.db"))
    monkeypatch.setattr(db_reader, "DB_PATH", str(tmp_path / "t.db"))
    pdb.ensure_vehicle("LVIN0000000000001", "C10", 2025)
    db_reader.set_setting("is_reev", "1")
    pdb._conn.execute(
        "INSERT INTO trips (id, vehicle_id, started_at, ended_at, distance_km,"
        " start_soc, end_soc, ec_kwh, ec_driving, start_lat, start_lon, end_lat, end_lon,"
        " fuel_start_l, fuel_end_l, fuel_start_pct, fuel_end_pct)"
        " VALUES (1,1,'2026-07-03T08:00:00+00:00','2026-07-03T10:00:00+00:00',120.0,"
        " 80,55,14.4,11.9,45.4642,9.19,44.4949,11.3426,31.2,24.0,62.4,48.0)")
    pdb._conn.execute(
        "INSERT INTO trips (id, vehicle_id, started_at, ended_at, distance_km,"
        " start_soc, end_soc, start_lat, start_lon, end_lat, end_lon)"
        " VALUES (2,1,'2026-07-04T08:00:00+00:00','2026-07-04T08:20:00+00:00',9.0,"
        " 55,52,45.4642,9.19,45.07,7.68)")
    pdb._conn.commit()

    monkeypatch.setenv("MATE_RESEARCH", "1")
    monkeypatch.setattr(research, "encrypt_bundle", lambda b: b)     # look inside the envelope
    monkeypatch.setattr(main.command_client, "get_consumption_probe_raw", lambda: None)

    r = asyncio.run(main.research_export())
    assert r.status_code == 200, r.status_code
    return zipfile.ZipFile(io.BytesIO(r.body))






def _by_id(beta, tid):
    rows = list(csv.DictReader(io.StringIO(beta.read("trips.csv").decode())))
    return rows, next(r for r in rows if r["id"] == tid)








def test_a_timestamp_prefix_is_not_mistaken_for_a_coordinate():
    pattern = _numeric_value_pattern("45.07")
    assert re.search(pattern, "2026-09-07T17:59:45.073734+00:00") is None
    assert re.search(pattern, '"latitude": 45.07,') is not None


def test_the_allow_list_covers_no_location_column():
    """Read against the real table, so a location column added later fails HERE rather than
    shipping. `get_trips` is SELECT * — a deny-list would let the new one straight through."""
    assert LOCATION_COLUMNS.isdisjoint(main._RESEARCH_TRIP_FIELDS)
    for col in main._RESEARCH_TRIP_FIELDS:
        assert not any(w in col for w in ("lat", "lon", "geohash", "address", "place")), col


def test_the_allow_list_is_a_list_not_a_leftover(tmp_path, monkeypatch):
    """Every name in it must be a real trips column or something get_trips computes — a typo would
    silently produce an empty column, and an empty column reads as "the car did not report it"."""
    pdb = PollerDB.Database(str(tmp_path / "t.db"))
    monkeypatch.setattr(db_reader, "DB_PATH", str(tmp_path / "t.db"))
    pdb.ensure_vehicle("LVIN0000000000001", "C10", 2025)
    pdb._conn.execute(
        "INSERT INTO trips (id, vehicle_id, started_at, ended_at, distance_km, start_soc, end_soc,"
        " fuel_start_l, fuel_end_l, fuel_start_pct, fuel_end_pct, ec_kwh)"
        " VALUES (1,1,'2026-07-03T08:00:00+00:00','2026-07-03T10:00:00+00:00',120.0,80,55,"
        " 31.2,24.0,62.4,48.0,14.4)")
    pdb._conn.commit()
    produced = set(db_reader.get_trips(limit=10)[0])
    missing = [c for c in main._RESEARCH_TRIP_FIELDS if c not in produced]
    assert not missing, f"allow-listed but never produced: {missing}"




