"""A charge says where it happened: its card names the station with the address after it, or else the
nearest charging place or the address, and a search finds it by any of them.

The name is worked out when the charge is read (db_reader.charge_places), in one order: the charging
place assigned to it, the station, the charging place whose radius holds its point, the address stored
for its spot (place_lookup). Every route that redraws the card's 📍 line names it the same way. A missing
address is looked up on request by the line's 🧭; the note is the user's, Mate writes nothing into it.
"""
import csv
import io
import re
from datetime import timedelta

import db_reader
import pytest
import test_a_trip_shows_where_it_started_and_ended as trips
from test_a_trip_shows_where_it_started_and_ended import (
    CREDIT,
    DAY,
    HOME,
    SHOP,
    WORK,
    address,
    charging_place,
)

pytest.importorskip("fastapi", reason="web/main.py needs fastapi (absent in the minimal CI env)")

car = trips.car          # the fixture


def charge(db, point, at=DAY, station=None, url=None, kind="AC", note=None):
    cur = db._conn.execute(
        "INSERT INTO charges (vehicle_id, started_at, ended_at, start_soc, end_soc, energy_added_kwh, latitude,"
        " longitude, location_type, location_name, location_url, note) VALUES (?, ?, ?, 40, 60, 9, ?, ?, ?, ?, ?, ?)",
        (db.vid, at.isoformat(), (at + timedelta(hours=1)).isoformat(), *(point or (None, None)), kind, station,
         url, note))
    db._conn.commit()
    return cur.lastrowid


def place_id(db, name):
    return db._conn.execute("SELECT id FROM charging_places WHERE name = ?", (name,)).fetchone()[0]


def drawer(db, day=DAY):
    return db.client.get(f"/api/charges/calendar/day?year={day.year}&month={day.month}&day={day.day}").text


def where(html, cid):
    """What the card's 📍 line reads, without its link and buttons; None without the line."""
    m = re.search(rf'<div id="loc-{cid}"[^>]*>(.*?)(?:<button|<form|</div>)', html, re.DOTALL)
    if not m:
        return None
    text = re.sub(r"<a [^>]*>.*?</a>", "", m.group(1), flags=re.DOTALL)
    return " ".join(re.sub(r"<[^>]+>", " ", text).split())


def osm_marked(html, cid):
    """Whether the card's 📍 line shows an address from OpenStreetMap."""
    m = re.search(rf'<div id="loc-{cid}".*?(?:<button|<form|</div>)', html, re.DOTALL)
    return "data-address-osm" in m.group(0)


# ── the card ──────────────────────────────────────────────────────────────────













# ── the routes that redraw the line ───────────────────────────────────────────





# ── the 🧭 ──────────────────────────────────────────────────────────────────────

def look_up(cid):
    return f'hx-post="api/charges/{cid}/address"'






def _station_with_its_address(car):
    address(WORK, road="Corso Francia", locality="Torino")
    return charge(car, WORK, station="Ionity Torino")


def _inside_a_charging_place(car):
    charging_place(car, WORK, "Office")
    return charge(car, WORK)


def _a_place_assigned(car):
    charging_place(car, SHOP, "Office")
    cid = charge(car, WORK)
    db_reader.assign_charging_place(cid, place_id(car, "Office"))
    return cid


def _only_the_providers_full_text(car):
    """The provider answered, without a part the line shows beside a station: asking again brings the same."""
    address(WORK, display_name="Località Sconosciuta, Piemonte, Italia")
    return charge(car, WORK, station="Ionity Torino")






# ── the credit ────────────────────────────────────────────────────────────────



# ── the search ────────────────────────────────────────────────────────────────







# ── the export ────────────────────────────────────────────────────────────────

def test_the_csv_export_says_where_each_charge_happened(car):
    """Each charge's place as its card names it, and its address, also where a station names it."""
    address(WORK, road="Corso Francia", locality="Torino")
    address(HOME, road="Via Roma", locality="Torino")
    charge(car, WORK, station="Ionity Torino")
    charge(car, HOME, at=DAY + timedelta(hours=3))
    rows = list(csv.DictReader(io.StringIO(car.client.get("/api/export/charges.csv").text)))
    assert [(r["place"], r["address"]) for r in rows] == [("Via Roma, Torino", "Via Roma, Torino"),
                                                          ("Ionity Torino", "Corso Francia, Torino")]
    probe = {"vehicle_id": car.vid, "latitude": WORK[0], "longitude": WORK[1]}
    db_reader.charge_places([probe])
    helpers = set(probe) - {"vehicle_id", "latitude", "longitude", "place", "address"}
    assert helpers and not helpers & set(rows[0]), "what only a card needs stays out of the export"
