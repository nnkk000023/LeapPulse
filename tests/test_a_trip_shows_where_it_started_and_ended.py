"""A trip says where it started and ended: "A → B" on its row, a line for each end on its page, and a
search finds it by either place.

The name is worked out when the trip is read (db_reader.trip_places), from the address stored for the
spot (place_lookup) and the charging places: a charging place whose radius holds the point names it,
then the place's own name, then "road number" and the town. An address from OpenStreetMap is credited
once on every view showing one. The trip page has no 🧭 for the note any more: the note is the user's.
"""
import csv
import io
import re
import urllib.error
from datetime import datetime, timedelta, timezone
from html import unescape

import db as D
import db_reader
import geohash
import place_lookup
import pytest

pytest.importorskip("fastapi", reason="web/main.py needs fastapi (absent in the minimal CI env)")

DAY = datetime(2026, 9, 15, 8, 0, tzinfo=timezone.utc)
HOME, WORK, SHOP = (45.0700, 7.6800), (45.0800, 7.6900), (45.0900, 7.7000)
CREDIT = "openstreetmap.org/copyright"


@pytest.fixture
def car(tmp_path, monkeypatch):
    import main
    from starlette.testclient import TestClient
    db = D.Database(str(tmp_path / "t.db"))
    for var in ("MATE_AUTH_PASSWORD", "SUPERVISOR_TOKEN", "HASSIO_TOKEN"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setattr(db_reader, "DB_PATH", str(tmp_path / "t.db"))
    monkeypatch.setattr(place_lookup, "_asked_at", float("-inf"))     # no request made a moment ago
    db.vid = db.ensure_vehicle("VINPLACES00000001", "B10")
    for key, value in (("setup_complete", "1"), ("timezone", "UTC"), ("language", "en")):
        db.set_setting(key, value)
    db_reader._lang_memo[0] = None
    db.client = TestClient(main.app)
    return db


def trip(db, start, end, at=DAY, minutes=20, note=None, soc=(80, 78)):
    cur = db._conn.execute(
        "INSERT INTO trips (vehicle_id, started_at, ended_at, start_lat, start_lon, end_lat, end_lon, distance_km,"
        " duration_min, start_soc, end_soc, note) VALUES (?, ?, ?, ?, ?, ?, ?, 5.0, ?, ?, ?, ?)",
        (db.vid, at.isoformat(), (at + timedelta(minutes=minutes)).isoformat(), *(start or (None, None)),
         *(end or (None, None)), minutes, *soc, note))
    db._conn.commit()
    return cur.lastrowid


def address(point, provider="nominatim", **parts):
    place_lookup._store(geohash.encode(*point, 8), *point, provider, DAY, "found", parts)


def charging_place(db, point, name, radius_m=100):
    db._conn.execute("INSERT INTO charging_places (vehicle_id, name, latitude, longitude, radius_m, rate, enabled)"
                     " VALUES (?, ?, ?, ?, ?, 0.2, 1)", (db.vid, name, *point, radius_m))
    db._conn.commit()


def drawer(db, day=DAY, **q):
    query = "&".join(f"{k}={v}" for k, v in q.items())
    return db.client.get(f"/api/trips/calendar/day?year={day.year}&month={day.month}&day={day.day}&{query}").text


def lines(html):
    """Each row's "from → to" as a wide row shows it (a narrow row's copy, `trip-places-under`, is the same line)."""
    out = []
    for attrs, inner in re.findall(r"<div([^>]*\bdata-trip-places\b[^>]*)>(.*?)</div>", html, re.DOTALL):
        if "trip-places-beside" in re.search(r'class="([^"]*)"', attrs).group(1).split():
            start, end = re.split(r"<span[^>]*>→</span>", inner)
            out.append((re.sub(r"<[^>]+>", "", start), re.sub(r"<[^>]+>", "", end)))
    return out


def page_lines(html):
    """The trip page's line for each end: (end, its name, "—" while it has none), without its ⓘ and 🧭."""
    out = []
    for end, inner in re.findall(r'<div[^>]*\bdata-trip-place="(start|end)"[^>]*>(.*?)</div>', html, re.DOTALL):
        text = re.sub(r"<[^>]+>", "", re.sub(r"<button.*?</button>", "", inner, flags=re.DOTALL)).replace("ⓘ", "").strip()
        out.append((end, "", "—") if text == "—" else (end, text, ""))
    return out












def _refused(code, reason, body):
    return urllib.error.HTTPError("https://provider/reverse", code, reason, {}, io.BytesIO(body))




def test_the_trip_page_has_no_compass_for_the_note_any_more(car):
    tid = trip(car, HOME, WORK)
    page = car.client.get(f"/trips/{tid}").text
    assert f"api/trips/{tid}/auto-note" not in page and "auto_note" not in page
    assert car.client.post(f"/api/trips/{tid}/auto-note").status_code in (404, 405)


# ── the credit ────────────────────────────────────────────────────────────────





# ── the search ────────────────────────────────────────────────────────────────



def test_the_csv_export_says_where_each_trip_started_and_ended(car):
    address(HOME, road="Via Roma", locality="Torino")
    address(WORK, road="Corso Francia", locality="Torino")
    trip(car, HOME, WORK)
    rows = list(csv.DictReader(io.StringIO(car.client.get("/api/export/trips.csv").text)))
    assert [(r["start_place"], r["end_place"]) for r in rows] == [("Via Roma, Torino", "Corso Francia, Torino")]
    assert not {"search_text", "start_place_osm", "end_place_osm", "start_place_charging"} & set(rows[0])




