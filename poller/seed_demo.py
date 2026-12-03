#!/usr/bin/env python3
"""Seed a self-contained DEMO database for Mate (MATE_DEMO mode).

Generates ~30 days of realistic, internally-consistent usage for a fictional
Leapmotor C11 range-extender (REEV) owner based in Shanghai: weekday commutes,
overnight home AC charging, one weekend trip to Suzhou where the range
extender burns fuel (with an expensive DC HPC charge on the way), and two
petrol-station refuels logged as fuel purchases — so the dual-energy pages
(Overview fuel gauge, Energy ▸ Fuel, per-trip fuel split) actually populate,
alongside Trips, Charges, Costs/WAC, Statistics, Monthly report, Battery SoH,
Vampire drain and Wallbox.

No real account, car or cloud. Dates are anchored to "now" at seed time, so the
demo always shows the last ~30 days. Re-run regenerates from scratch.

Run:  DB_PATH=/data/demo.db python /app/poller/seed_demo.py
"""
import json
import math
import os
import random
import shutil
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import geohash  # noqa: E402
from db import Database, haversine_km  # noqa: E402

DB_PATH = os.environ.get("DB_PATH", "/data/demo.db")
CAP = 43.7                      # usable kWh (C11 REEV, 43.74 kWh pack)
TANK_L = 50.0                   # fuel tank litres (C11 REEV)
EV_KM_PER_SOC = 3.0             # ~300 km CLTC electric range at 100 % SoC
FUEL_KM_PER_PCT = 9.1           # ~910 km on a full tank → ~1,210 km combined
random.seed(7)                  # reproducible → stable screenshots

# ── Neutral geography (NOT the owner's home) ─────────────────────────────────
# Coordinates are stored exactly as the rest of Mate stores them (the CN
# adapter's GCJ-02 ⇄ WGS-84 handling lives in the poller, not the seed).
HOME = (31.2304, 121.4737)      # Shanghai, Jing'an
WORK = (31.3180, 121.5600)      # ~13 km NE, Pudong / Zhangjiang
SUZHOU = (31.2990, 120.5850)    # weekend trip, ~88 km W
HPC = (31.3150, 120.9500)       # G42 service area near Kunshan (return-leg fast charge)
FUEL_STN = (31.2380, 121.4650)  # petrol station near home

COMMUTE_WP = [HOME, (31.2600, 121.5000), (31.2900, 121.5300), WORK]
SEA_WP = [HOME, (31.2700, 121.3000), (31.2900, 121.1000), HPC,
          (31.3000, 120.8000), SUZHOU]

EFF_CITY = 16.5                 # kWh/100km
EFF_HWY = 18.5


def iso(dt):
    return dt.astimezone(timezone.utc).isoformat()


def _seg_track(wps, n):
    """n points walked evenly along the polyline wps, with small lateral jitter."""
    segs = [(wps[i], wps[i + 1]) for i in range(len(wps) - 1)]
    seg_len = [haversine_km(a[0], a[1], b[0], b[1]) for a, b in segs]
    total = sum(seg_len) or 1.0
    out = []
    for k in range(n):
        d = total * k / max(1, n - 1)
        acc = 0.0
        for (a, b), L in zip(segs, seg_len):
            if acc + L >= d or (a, b) == segs[-1]:
                t = (d - acc) / L if L else 0.0
                lat = a[0] + (b[0] - a[0]) * t
                lon = a[1] + (b[1] - a[1]) * t
                if 0 < k < n - 1:
                    lat += random.uniform(-0.004, 0.004)
                    lon += random.uniform(-0.004, 0.004)
                out.append((lat, lon))
                break
            acc += L
    return out


def main():
    if os.path.exists(DB_PATH):
        os.remove(DB_PATH)
    for ext in ("-wal", "-shm"):
        if os.path.exists(DB_PATH + ext):
            os.remove(DB_PATH + ext)
    db = Database(DB_PATH)
    c = db._conn

    c.execute("INSERT INTO vehicles (id, vin, car_type, year) VALUES (1, ?, 'C11', 2024)",
              ("LFZDEMO0MATE000DEMO",))
    c.execute("INSERT INTO charging_places (vehicle_id, name, latitude, longitude, radius_m, rate) "
              "VALUES (1, '家', ?, ?, 100, 0.55)", HOME)

    bands = [{"start": "07:00", "end": "23:00",
              "prices": {"HOME": 0.55, "AC": 1.20, "FAST": 1.60, "HPC": 1.80},
              "days": []}]
    settings = {
        "setup_complete": "1",
        "demo_mode": "1",
        "language": "zh-CN",
        "unit_system": "metric",
        "leapmotor_user": "demo@leapmotor-mate.app",
        "battery_capacity_kwh": "43.7",
        "battery_capacity_nominal_kwh": "43.74",
        "cost_mode": "tou",
        "tou_method": "split",
        "tou_bands": json.dumps(bands),
        "price_home_kwh": "0.55",   # off-peak / off-band (Shanghai residential)
        "price_ac_kwh": "1.20",
        "price_fast_kwh": "1.60",
        "price_hpc_kwh": "1.80",
        "currency": "CNY",
        # REEV flags, as poller/main.py writes them the first time a car
        # reports a fuel tank (signal 3235): global + per-VIN.
        "is_reev": "1",
        "is_reev_lfzdemo0mate000demo": "1",
        "wallbox_auto_home": "1",
        "wallbox_enabled": "1",
    }
    for k, v in settings.items():
        c.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (k, v))

    # Bundle the generic B10 model image so /api/car-picture serves it (no cloud in demo).
    _src = os.path.join(os.path.dirname(os.path.abspath(__file__)), "demo_car.png")
    _dst = os.path.join(os.path.dirname(os.path.abspath(DB_PATH)), "car_picture.png")
    if os.path.exists(_src):
        try:
            shutil.copyfile(_src, _dst)
        except OSError:
            pass

    # Bundle the layer package too → /api/car-picture composes the LIVE image (charge-cable
    # animation / doors / windows) in the demo, not just the static render. Falls back to the
    # static one above if the package isn't shipped.
    _psrc = os.path.join(os.path.dirname(os.path.abspath(__file__)), "demo_car_pkg.zip")
    _pdst = os.path.join(os.path.dirname(os.path.abspath(DB_PATH)), "car_picture_pkg.zip")
    if os.path.exists(_psrc):
        try:
            shutil.copyfile(_psrc, _pdst)
        except OSError:
            pass

    # ── state ────────────────────────────────────────────────────────────────
    now = datetime.now(timezone.utc)
    start = (now - timedelta(days=30)).replace(hour=6, minute=30, second=0, microsecond=0)
    state = {"odo": 11840.0, "soc": 78.0, "fuel": 62.0, "t": start,
             # tyre pressures (bar) as the car would send them: 2.5 nominal, a natural
             # ±0.1 corner-to-corner spread; pos() drifts them slightly frame to frame
             "tires": [2.5, 2.4, 2.6, 2.5]}

    def pos(dt, lat, lon, **kw):
        d = {"speed_kmh": 0, "charging": 0, "is_locked": 1, "climate_on": 0,
             "gear": "P", "plug_connected": 0, "charge_voltage_v": None,
             "charge_current_a": None, "remaining_charge_min": None,
             "charge_completed": 0, "windows_open": 0, "windows_open_count": 0,
             "trunk_open": 0, "security_active": 1, "battery_min_temp": 17.0,
             "outside_temp": round(random.uniform(3, 16), 1),
             "inside_temp": round(random.uniform(16, 22), 1), "climate_target_temp": 21.0}
        d.update(kw)
        ev_range = round(state["soc"] * EV_KM_PER_SOC, 0)
        fuel_range = round(state["fuel"] * FUEL_KM_PER_PCT, 0)
        # tyres ride along on every frame, as the real car's frames carry them (the
        # diagnostics page reads the latest positions row): tiny drift, clamped to the
        # seeded 2.4–2.6 spread, alarm 0 = the car's own "no alarm" word
        state["tires"] = [round(min(2.6, max(2.4, p + random.uniform(-0.01, 0.01))), 2)
                          for p in state["tires"]]
        c.execute(
            "INSERT INTO positions (vehicle_id, recorded_at, latitude, longitude, speed_kmh, "
            "odometer_km, soc, range_km, gear, charging, is_locked, climate_on, plug_connected, "
            "charge_voltage_v, charge_current_a, remaining_charge_min, charge_completed, "
            "windows_open, windows_open_count, trunk_open, security_active, battery_min_temp, "
            "outside_temp, inside_temp, climate_target_temp, "
            "fuel_level_pct, fuel_liters, fuel_range_km, combined_range_km, "
            "tire_fl_bar, tire_fr_bar, tire_rl_bar, tire_rr_bar, "
            "tire_fl_alarm, tire_fr_alarm, tire_rl_alarm, tire_rr_alarm) "
            "VALUES (1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (iso(dt), lat, lon, d["speed_kmh"], round(state["odo"], 0), round(state["soc"], 1),
             ev_range, d["gear"], d["charging"], d["is_locked"], d["climate_on"],
             d["plug_connected"], d["charge_voltage_v"], d["charge_current_a"],
             d["remaining_charge_min"], d["charge_completed"], d["windows_open"],
             d["windows_open_count"], d["trunk_open"], d["security_active"], d["battery_min_temp"],
             d["outside_temp"], d["inside_temp"], d["climate_target_temp"],
             round(state["fuel"], 1), round(state["fuel"] / 100.0 * TANK_L, 2),
             fuel_range, ev_range + fuel_range,
             state["tires"][0], state["tires"][1], state["tires"][2], state["tires"][3],
             0, 0, 0, 0))

    def precondition(dep, lat, lon):
        """The cabin heated from the app before leaving: two frames, so the Events page keeps it,
        the first still cold and the last warm, so its end says what it did."""
        for minutes, cabin in ((9, 14.0), (5, 17.5), (1, 20.5)):
            pos(dep - timedelta(minutes=minutes), lat, lon, climate_on=1, inside_temp=cabin)
        pos(dep, lat, lon, inside_temp=20.5)

    def plug_in(at, lat, lon):
        """The cable in at the wallbox hours before its schedule starts the charge."""
        for minutes in (0, 3):
            pos(at + timedelta(minutes=minutes), lat, lon, plug_connected=1)

    def unload(arr, lat, lon):
        """The tailgate open for a couple of minutes after arriving."""
        for minutes in (1, 2):
            pos(arr + timedelta(minutes=minutes), lat, lon, is_locked=0, trunk_open=1)
        pos(arr + timedelta(minutes=4), lat, lon)

    def drive(dep, wps, dist_km, eff, avg_kmh, climate=False):
        e = dist_km * eff / 100.0
        dsoc = e / CAP * 100.0
        dur = dist_km / avg_kmh * 60.0
        arr = dep + timedelta(minutes=dur)
        s0, o0 = state["soc"], state["odo"]
        s1, o1 = s0 - dsoc, o0 + dist_km
        # REEV: on highway legs the range extender runs — it burns fuel
        # (~4.2 L/100 km of generator running) and holds back part of the
        # battery drain. City/commute legs stay pure-electric (fuel flat),
        # which is exactly the split the per-trip fuel logic keys on.
        f0 = state["fuel"]
        fuel_used_l = round(dist_km * 0.042, 2) if eff >= EFF_HWY else 0.0
        if fuel_used_l:
            dsoc *= 0.55                      # generator carries ~45 % of the leg
            s1 = s0 - dsoc
            e = dsoc / 100.0 * CAP
        f1 = f0 - fuel_used_l / TANK_L * 100.0
        n = max(8, int(dur / 4))
        track = _seg_track(wps, n)
        c.execute(
            "INSERT INTO trips (vehicle_id, started_at, ended_at, start_lat, start_lon, end_lat, "
            "end_lon, distance_km, start_soc, end_soc, start_odometer_km, end_odometer_km, "
            "regen_kwh, duration_min, efficiency_kwh_100km, "
            "fuel_start_pct, fuel_end_pct, fuel_start_l, fuel_end_l) "
            "VALUES (1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (iso(dep), iso(arr), wps[0][0], wps[0][1], wps[-1][0], wps[-1][1], round(dist_km, 1),
             round(s0, 1), round(s1, 1), round(o0, 0), round(o1, 0), round(e * 0.18, 2),
             round(dur, 0), round(eff, 1), round(f0, 1), round(f1, 1),
             round(f0 / 100.0 * TANK_L, 2), round(f1 / 100.0 * TANK_L, 2)))
        tid = c.execute("SELECT last_insert_rowid()").fetchone()[0]
        for i, (lat, lon) in enumerate(track):
            tt = dep + timedelta(minutes=dur * i / max(1, n - 1))
            sp = 0 if i in (0, n - 1) else round(avg_kmh * random.uniform(0.6, 1.4))
            sc = s0 - dsoc * i / max(1, n - 1)
            c.execute("INSERT INTO trip_positions (trip_id, recorded_at, latitude, longitude, "
                      "speed_kmh, soc) VALUES (?,?,?,?,?,?)", (tid, iso(tt), lat, lon, sp, round(sc, 1)))
            if i % 3 == 0:  # mirror a sparser path into positions (map/history)
                state["odo"] = o0 + dist_km * i / max(1, n - 1)
                state["soc"] = sc
                state["fuel"] = f0 - (f0 - f1) * i / max(1, n - 1)
                pos(tt, lat, lon, speed_kmh=sp, gear="D", is_locked=0, climate_on=int(climate),
                    climate_target_temp=20.0)
        state["soc"], state["odo"], state["fuel"], state["t"] = s1, o1, f1, arr
        return arr

    def refuel(at, target_pct, price_per_l=7.85):
        """A petrol-station stop: the tank jumps, and the purchase is logged in
        fuel_purchases (the table the Energy ▸ Fuel page and the fuel WAC read),
        snapshotting the tank % just before, exactly like a hand-logged refuel."""
        before = state["fuel"]
        if target_pct <= before:
            return at
        pos(at, *FUEL_STN, is_locked=0)
        liters = round((target_pct - before) / 100.0 * TANK_L, 2)
        c.execute(
            "INSERT INTO fuel_purchases (vehicle_id, ts, liters, price_per_l, total_cost, "
            "fuel_before_pct, note, created_at) VALUES (1,?,?,?,?,?,?,?)",
            (iso(at), liters, price_per_l, round(liters * price_per_l, 2),
             round(before, 1), "中石化 · 上海", iso(at)))
        state["fuel"] = target_pct
        pos(at + timedelta(minutes=8), *FUEL_STN)
        state["t"] = at + timedelta(minutes=8)
        return state["t"]

    def charge(plug_t, loc, target_soc, kw, price_per_kwh, dc=False, station=None):
        s0 = state["soc"]
        if target_soc <= s0:
            return plug_t
        dsoc = target_soc - s0
        energy = dsoc / 100.0 * CAP                         # battery energy
        # ∫V·I the charge frames deliver: the SoH estimator divides this by ΔSoC to get the
        # pack's estimated capacity, so it must sit BELOW the nominal pack size — delivered
        # = battery energy × 0.984 → estimated capacity ≈ 43.0 kWh → SoH ≈ 98.3% of the
        # 43.74 kWh nominal. (Was energy / 0.985, which inverted the ratio and read 101.3%.)
        dc_energy = energy * 0.984                          # ∫V·I delivered (SoH ~98.3%)
        dur = (dc_energy / kw) * 60.0 * (1.25 if dc else 1.0)  # DC tapers a bit
        end_t = plug_t + timedelta(minutes=dur)
        lat, lon = (HOME if loc == "HOME" else (HPC if dc else WORK))
        ac_energy = round(energy / 0.9, 2) if loc == "HOME" else None  # wallbox AC (≈11% loss)
        billed = ac_energy if loc == "HOME" else round(energy, 2)
        cost = round(billed * price_per_kwh, 2)
        c.execute(
            "INSERT INTO charges (vehicle_id, started_at, ended_at, start_soc, end_soc, "
            "energy_added_kwh, duration_min, latitude, longitude, charge_type, location_type, "
            "max_power_kw, cost, ac_energy_kwh, location_name) VALUES (1,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (iso(plug_t), iso(end_t), round(s0, 1), round(target_soc, 1), round(energy, 2),
             round(dur, 0), lat, lon, "DC" if dc else "AC", loc, round(kw, 0), cost, ac_energy, station))
        steps = max(5, int(dur / 3))
        for i in range(steps + 1):
            tt = plug_t + timedelta(minutes=dur * i / steps)
            sc = s0 + dsoc * i / steps
            taper = 1.0 - 0.5 * max(0.0, (sc - 60) / 40) if dc else 1.0
            v = 402 if dc else 366
            a = (kw * 1000 / v) * taper
            state["soc"] = sc
            pos(tt, lat, lon, charging=1, plug_connected=1, is_locked=1,
                charge_voltage_v=round(v + random.uniform(-4, 4), 1),
                charge_current_a=round(a, 1),
                remaining_charge_min=int(dur * (1 - i / steps)),
                charge_completed=1 if sc >= 99.5 else 0)
        state["soc"], state["t"] = target_soc, end_t
        # settle: plugged, idle
        pos(end_t + timedelta(minutes=2), lat, lon, plug_connected=1,
            charge_completed=1 if target_soc >= 99.5 else 0)
        return end_t

    def park(dt, lat, lon, hours):
        """Overnight/idle samples (vampire drain reads these)."""
        steps = max(1, int(hours / 3))
        for i in range(1, steps + 1):
            tt = dt + timedelta(hours=3 * i)
            state["soc"] = max(2.0, state["soc"] - 0.04 * 3)   # ~0.3 %/day vampire
            pos(tt, lat, lon)
        state["t"] = dt + timedelta(hours=hours)

    # ── generate the month ───────────────────────────────────────────────────
    day = start
    sea_done = False
    for n in range(30):
        wd = day.weekday()
        morning = day.replace(hour=8, minute=random.randint(0, 30))
        # the one weekend trip to Suzhou (a Saturday in week 3): top the tank
        # up the evening before, the extender burns fuel on both highway legs
        if wd == 5 and 12 <= n <= 20 and not sea_done:
            sea_done = True
            refuel(day.replace(hour=18, minute=40) - timedelta(days=1), 95)
            t = day.replace(hour=9, minute=10)
            if state["soc"] < 90:
                t = charge(day.replace(hour=1, minute=0), "HOME", 95, 7.4, 0.55)
                park(state["t"], *HOME, hours=6)
                t = day.replace(hour=9, minute=10)
            t = drive(t, SEA_WP, 88.0, EFF_HWY, 92, climate=True)   # Shanghai → Suzhou, cooled
            for minutes in (1, 2):                                   # parked, the cooling off
                pos(t + timedelta(minutes=minutes), *SUZHOU)
            park(t, *SUZHOU, hours=5)
            t = charge(state["t"], "HPC", 85, 110, 1.80, dc=True, station="沪宁高速 · 阳澄湖服务区 HPC")   # the expensive HPC
            t = drive(t + timedelta(minutes=20), list(reversed(SEA_WP)), 88.0, EFF_HWY, 90)
            park(t, *HOME, hours=10)
            day = day + timedelta(days=1)
            continue
        if wd < 5:  # weekday commute
            precondition(morning, *HOME)
            t = drive(morning, COMMUTE_WP, 14.0, EFF_CITY, 34)
            park(t, *WORK, hours=8)
            t = drive(state["t"], list(reversed(COMMUTE_WP)), 14.0, EFF_CITY, 32)
            unload(t, *HOME)
            # occasional evening errand
            if random.random() < 0.3:
                t = drive(t + timedelta(minutes=40),
                          [HOME, (31.2150, 121.4450), HOME], 7.0, EFF_CITY, 28)
            # charge overnight when low, on the off-peak band (after 23:00)
            if state["soc"] < 45:
                plug_in(day.replace(hour=19, minute=30), *HOME)
                charge(day.replace(hour=23, minute=20), "HOME", 90, 7.4, 0.55)
                park(state["t"], *HOME, hours=6)
            else:
                park(t, *HOME, hours=12)
        else:       # weekend: mostly parked, maybe an errand
            if random.random() < 0.6:
                t = drive(day.replace(hour=10, minute=30),
                          [HOME, (31.2550, 121.4350), (31.2150, 121.4450), HOME], 12.0, EFF_CITY, 26)
                park(t, *HOME, hours=20)
            else:
                park(day.replace(hour=8), *HOME, hours=22)
            if state["soc"] < 50:
                charge(day.replace(hour=23, minute=30), "HOME", 90, 7.4, 0.55)
        day = day + timedelta(days=1)

    # a second refuel late in the month, so the Fuel page shows a series,
    # not a single lonely purchase
    refuel(now - timedelta(days=2, hours=3), 88)

    # ── final "now" snapshot: CHARGING at home — shows the hero charge animation
    #    + the Wallbox live panel out of the box ──────────────────────────────
    if state["soc"] < 50:
        charge(now - timedelta(hours=10), "HOME", 75, 7.4, 0.55)
    state["soc"] = 64.0
    for minutes in (6, 3):                 # two frames, so the cable counts as connected on Events
        pos(now - timedelta(minutes=minutes), *HOME, charging=1, plug_connected=1, is_locked=1,
            charge_voltage_v=362.0, charge_current_a=20.0, remaining_charge_min=68,
            windows_open=0, windows_open_count=0)

    # Where the trips start and end and the charges are, as the address lookup stores it: asked at every
    # seeding, it would ask again.
    for (lat, lon), number, road, town in ((HOME, "1265号", "南京西路", "上海市"),
                                           (WORK, "238号", "祖冲之路", "上海市"),
                                           (SUZHOU, "688号", "观前街", "苏州市"),
                                           (HPC, None, "沪宁高速", "昆山市")):
        c.execute("INSERT INTO addresses (geohash, latitude, longitude, provider, status, house_number, road,"
                  " locality, country_code, display_name, looked_up_at) VALUES (?, ?, ?, 'demo', 'found', ?, ?, ?,"
                  " 'cn', ?, ?)", (geohash.encode(lat, lon, 8), lat, lon, number, road, town,
                                   ", ".join(p for p in (road + (number or ""), town, "中国") if p), iso(now)))

    c.commit()
    db.derive_events(1, max_rows=None)        # the demo runs the web alone, so the poller's job is done here
    counts = {t: c.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
              for t in ("trips", "charges", "positions", "trip_positions", "events", "fuel_purchases")}
    print("demo.db seeded at", DB_PATH, counts,
          "| last soc", round(state["soc"], 1), "| last fuel %", round(state["fuel"], 1),
          "| odo", round(state["odo"]))


if __name__ == "__main__":
    main()
