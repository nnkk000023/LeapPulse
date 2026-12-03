"""LeapMotor Mate — web server."""
import mate_api  # explicit independent runtime; no sitecustomize hook
from runtime_paths import prepare_installation
prepare_installation()
import json
import logging
import os
import re
import sys
import threading
import time
from pathlib import Path
from typing import Annotated
from urllib.parse import urlencode

from fastapi import FastAPI, Request, BackgroundTasks, Query
from fastapi.responses import (HTMLResponse, RedirectResponse, JSONResponse, Response, FileResponse,
                               StreamingResponse, PlainTextResponse)
from fastapi.staticfiles import StaticFiles
from fastapi.concurrency import run_in_threadpool

sys.path.insert(0, str(Path(__file__).parent))
import battery_packs
import db_reader
import capability_profile
import command_client
import car_image
import i18n
import ha_client
import geocode
import charger_locator
import mqtt_check
import auth
import security
import update_check
from region import REGION_CN, REGION_INTL, get_region, is_china, normalize_region

MATE_VERSION = "1.0.0"  # bump together with the git tag + Dockerfile + CHANGELOG at release

import diagnostics
import demo
import maintenance
import research
import ec_enrich
import efftemp_trend
import elevation_enrich
import place_lookup

_IS_DEMO = demo.is_demo()
demo.install(command_client, ha_client)   # no-op unless MATE_DEMO is set


def _add_file_log() -> None:
    """Mirror web logs to a small rotating file under the data dir for the Diagnostics card
    (companion to the poller's). Best-effort; never blocks startup."""
    try:
        from logging.handlers import RotatingFileHandler
        root = logging.getLogger()
        # Idempotent. `uvicorn.run("main:app")` (at the bottom of this file) imports this module a SECOND
        # time — as `main`, after it already ran as `__main__` — in the SAME process, so this module-level
        # setup fires twice. Without this guard root would collect two handlers to the same file and EVERY
        # web log line would be written twice (that was riri19's doubled diagnostics).
        for h in root.handlers:
            if isinstance(h, RotatingFileHandler) and getattr(h, "baseFilename", "").endswith(diagnostics.WEB_LOG):
                return
        fh = RotatingFileHandler(str(diagnostics.data_dir() / diagnostics.WEB_LOG),
                                 maxBytes=1_000_000, backupCount=2)
        fh.setFormatter(logging.Formatter(
            "%(asctime)s [%(levelname)s] %(name)s: %(message)s", "%Y-%m-%d %H:%M:%S"))
        root.addHandler(fh)
        root.setLevel(logging.INFO)
    except Exception:  # noqa: BLE001
        pass


_add_file_log()
log = logging.getLogger("mate.web")


def _ensure_schema() -> None:
    """Bring the database up to the schema this process is about to read from.

    The tables are the poller's, and until now the web merely hoped its migrations had run. v3.6.6
    added `charges.gross_kwh`; the web named it in five queries; and every install whose poller had
    not started yet answered **500 on the Charges page and on every trip detail**. Guarding that one
    column fixed that one column — this is what stops the next one, because a reader that depends on
    a schema should guarantee it rather than hope.

    Only the schema: `ensure_schema` was lifted out of Database.__init__ precisely so the eleven data
    repairs beside it stay with the process that owns the data. Best-effort — a database that cannot
    be opened is the poller's problem to report, and the pages that need no new column still work.
    Runs twice per process (uvicorn re-imports this module) and that is fine: every step is
    `IF NOT EXISTS` or `if column not in …`.
    """
    try:
        import pathlib as _pl
        import sqlite3 as _sq
        # `web/` and `poller/` share five module names — main, crypto, geohash, capability_profile,
        # session_share — so the poller's directory may not simply be added to the path: in front,
        # uvicorn re-imports poller/main.py and the web does not boot at all (measured); behind, an
        # import inside the poller would find the web's geohash, which differs by 64 lines. Hence a
        # module that (a) is named nothing the web has and (b) imports nothing itself, on the path
        # only for the length of one import.
        _poller = str(_pl.Path(__file__).resolve().parent.parent / "poller")
        sys.path.insert(0, _poller)
        try:
            import schema as _schema
            import charging_places  # shared pure module; no web/poller name collisions
        finally:
            sys.path.remove(_poller)
        conn = _sq.connect(db_reader.DB_PATH, timeout=15)
        try:
            _schema.ensure_schema(conn)
        finally:
            conn.close()
    except Exception as exc:  # noqa: BLE001 — never let this stop the web from starting
        log.warning("Schema check skipped: %s", exc)


_ensure_schema()


def _repair_manual_charge_timezones() -> None:
    """#181: hand-entered charges were saved as bare wall-clock text while the renderer reads a
    zone-less value as UTC, so every one of them showed pushed forward by the user's whole offset.
    Convert the old rows once, here. Safe to run twice — the repair skips anything that already
    carries a zone — which also covers this module being imported a second time by uvicorn (see
    _add_file_log above)."""
    try:
        n = db_reader.repair_manual_charge_timezones()
        if n:
            log.info("Timezone repair: %d manually entered charge(s) moved to UTC (#181)", n)
    except Exception:  # noqa: BLE001 — never block startup over a repair
        pass


def _repair_merged_charge_pieces() -> None:
    """#258 (@damde): confirming a merged charge used to price only the row that was clicked, so
    every group already confirmed carries the parent's share alone — a 15 kWh home charge reading
    2,00 € instead of 3,00 €. The corrected code cannot reach those on its own: they are confirmed,
    and nothing confirms them again. Put them right once, here, at the rate their own group was
    priced at. Safe to run twice — it selects on the absence it fills."""
    try:
        n = db_reader.repair_merged_charge_pieces()
        if n:
            log.info("Merged-charge repair: %d piece(s) of an already-confirmed group priced (#258)", n)
    except Exception:  # noqa: BLE001 — never block startup over a repair
        pass


def _pin_auto_timezone() -> None:
    """Runs BEFORE the repair below, and the order is the point: the repair refuses to convert while
    the zone is Auto (it will not bake in a guess), so an install left on Auto could never have its
    old hand-entered rows put right. Pinning the resolved zone first gives the repair the answer it
    was waiting for. Safe either way — local_to_utc_iso is a no-op on a value that already carries a
    zone, so rows written after v2.12.1 cannot be shifted twice."""
    try:
        name = db_reader.pin_auto_timezone()
        if name:
            log.info("Time zone was on Automatic and is now recorded as %s — nothing moved, "
                     "but what you type is no longer anchored to an unnamed clock", name)
    except Exception:  # noqa: BLE001 — never block startup over a migration
        pass


def _check_secret_key() -> None:
    """Say at boot, once, if the stored secrets belong to a key we no longer have (#227).

    The poller has warned about this for as long as the encryption has existed; the web did not,
    and the web is the screen. Runs after the schema is ensured and before anything tries to log
    in, so the explanation sits ABOVE the wall of failures it explains rather than under it."""
    try:
        db_reader.check_decryption()
    except Exception:  # noqa: BLE001 — never block startup over a diagnostic
        pass


_check_secret_key()
_pin_auto_timezone()
_repair_manual_charge_timezones()
_repair_merged_charge_pieces()


def _keep_earlier_wallbox_lines() -> None:
    """Once, after the wallbox's readings began to be kept: the lines of the home charges from before, and of the
    ones not confirmed yet, which may be home's, of every car, read from Home Assistant's history while its
    recorder still has them, are kept like the readings since; a charge the history no longer reaches keeps
    nothing. The first charge Home Assistant does not answer for, on any of its readings, ends the sweep
    undone: it and the rest are read on a later start."""
    mapping = ha_client.get_mapping()
    if not (db_reader.get_setting("wallbox_enabled", "0") == "1" and ha_client.is_configured() and mapping.get("power")):
        return                                              # not done: a wallbox mapped later is swept on a later start
    complete = True
    roles = {role: kind for role, kind in db_reader.WALLBOX_SAMPLE_KINDS.items() if mapping.get(role)}
    kept, charges = 0, 0
    for vehicle in db_reader.get_vehicles():
        if not complete:
            break
        with db_reader.vehicle_scope(vehicle["id"]):
            for charge in db_reader.home_or_unconfirmed_charges_without_wallbox_samples():
                times = db_reader.get_charge_power_curve(charge["id"])["times"]
                if not times:
                    continue
                hists = {kind: ha_client.read_history(mapping[role], times[0], times[-1]) for role, kind in roles.items()}
                if any(h is None for h in hists.values()):
                    complete = False
                    break
                n = db_reader.save_wallbox_samples(vehicle["id"], times,
                                                   {kind: ha_client.step_hold(times, h) for kind, h in hists.items() if h})
                kept, charges = kept + n, charges + bool(n)
    if charges:
        log.info("Wallbox lines kept: %d earlier charge(s), %d reading(s) from Home Assistant's history", charges, kept)
    if complete:
        db_reader.set_setting("wallbox_lines_kept", "1")


def _maybe_keep_earlier_wallbox_lines() -> None:
    """Not on the start itself (it reads Home Assistant), and at most once an hour through a stamp in the database,
    so the second import of this module on the same start does not set it off again."""
    try:
        if db_reader.get_setting("wallbox_lines_kept", "0") == "1":
            return
        now = time.time()
        if now - float(db_reader.get_setting("wallbox_lines_keep_at", "0") or 0) < 3600:
            return
        db_reader.set_setting("wallbox_lines_keep_at", str(now))
        threading.Thread(target=_keep_earlier_wallbox_lines, daemon=True).start()
    except Exception as exc:  # noqa: BLE001 — never block startup over a repair; a later start sets it off again
        log.warning("Wallbox lines of earlier charges not kept yet: %s", exc)


_maybe_keep_earlier_wallbox_lines()

try:
    if db_reader.get_setting("leappulse_brand_v1", "") != "1" and db_reader.get_setting("update_checked_at", ""):
        db_reader.set_setting("update_latest", "")
        db_reader.set_setting("leappulse_brand_v1", "1")
except Exception:  # noqa: BLE001
    pass

import brand

app = FastAPI(title="LeapPulse")

# Per-trip EC enrichment runs on a background timer (not only on page renders), so a fresh trip's
# cloud EC is picked up + re-fetched-until-stable even when nobody has the app open.
ec_enrich.start_background()
# Same background timer for per-trip elevation gain/loss + outside temperature (Open-Meteo lookup on
# the GPS track); no-op unless the feature is enabled.
elevation_enrich.start_background()
# …and for the addresses of the places recent trips started and ended at (place_lookup).
place_lookup.start_background()
# …and the consumption-vs-temperature trend each car's MQTT bridge publishes (D#498).
efftemp_trend.start_background()


def _nice(x) -> str:
    """Show a number with at most 2 decimals, stripping trailing zeros
    (e.g. 1.77 → "1.77", 310.027 → "310.03", 48 → "48"), with the decimal separator of the UI
    language — see units.decimal_point for why."""
    if x is None:
        return "—"
    import units as _u
    return _u.decimal_point(f"{float(x):.2f}".rstrip("0").rstrip("."))



def _dec(x, n: int = 1) -> str:
    """A number with EXACTLY `n` decimals, trailing zeros kept, decimal separator per the UI
    language. This is `"%.1f"|format(x)` with the separator rule added and nothing else changed —
    "12.0" stays "12,0" rather than collapsing to "12" the way `nice` would, because these are the
    places that deliberately show a fixed precision (SoC to a tenth, kWh to a tenth or hundredth)."""
    if x is None:
        return "—"
    import units as _u
    return _u.decimal_point(f"{float(x):.{n}f}")



def _money(x) -> str:
    """Format a monetary amount with the configured currency symbol, placement
    and decimal digits. Decimal/thousands separators follow the UI language
    (comma for it/fr/de, dot for en) — no `locale`/`babel` dependency."""
    if x is None:
        return "—"
    cur = db_reader.get_currency()
    # Never show fewer than 2 decimals, even for zero-minor-unit currencies (ISK/JPY/KRW/HUF): dropping
    # to whole units would ROUND the figure on screen, and Mate shows full precision, never a rounded
    # number (Silvio's rule). `dec` stays the true ISO minor-unit count; this is only the display floor.
    s = f"{float(x):,.{max(cur['dec'], 2)}f}"
    if db_reader.get_language() not in ("en", "zh-CN"):
        # swap separators: 1,234.50 -> 1.234,50
        s = s.translate(str.maketrans({",": ".", ".": ","}))
    sym = cur["symbol"]
    # Use an explicit non-breaking space so "20,14 €" never wraps mid-amount.
    return f"{sym}{s}" if cur["pos"] == "before" else f"{s}\u00a0{sym}"



def _price_3(x) -> str:
    """A UNIT price \u2014 \u20ac/L at the pump, \u20ac/kWh at the plug: fixed 3 decimals with the UI-language
    decimal separator (comma for it/fr/de, dot for en), no currency symbol \u2014 the template appends
    ' <sym>/L' or ' <sym>/kWh'. Both are quoted to 3 decimals in the real world (1,858 \u20ac/L,
    0,250 \u20ac/kWh) and `money`'s 2 would flatten 0,250 and 0,199 onto 0,25 and 0,20. Unlike `nice`
    this keeps the decimals, and unlike a bare number it follows `money`'s comma/dot rule."""
    if x is None:
        return "\u2014"
    s = f"{float(x):,.3f}"
    if db_reader.get_language() not in ("en", "zh-CN"):
        s = s.translate(str.maketrans({",": ".", ".": ","}))
    return s



def _localdate(s) -> str:
    """ISO timestamp → date in the UI language's format (e.g. it '10 giu 2026',
    en '10 Jun 2026') instead of the raw ISO '2026-06-10'. Time stays separate."""
    dt = db_reader._local_dt(s)
    return i18n.fmt_day_month_year(db_reader.get_language(), dt) if dt else (s or "")



def _end_time(end, start) -> str:
    """A span's end as "HH:MM", with its day ("04 Jul 00:30") when that is not the start's. Both local ISO."""
    from datetime import datetime
    try:
        day, start_day = datetime.fromisoformat(end).date(), datetime.fromisoformat(start).date()
    except (TypeError, ValueError):     # a time typed in by hand is stored as typed when it is no date
        return end[11:16]
    if day != start_day:
        return f"{i18n.fmt_day_month(db_reader.get_language(), day)} {end[11:16]}"
    return end[11:16]



def _charge_finish(status) -> str | None:
    """When the running charge ends, "HH:MM" local (with its day when not the reading's), or None (D#444).

    The car's minutes left count from when the car MEASURED them, not from now: an old reading would
    otherwise push the end later by its own age. The car's clock (`frame_ts`) when it is not after our
    reading — a frame cannot be measured after we received it — else when Mate read it."""
    from datetime import datetime, timedelta, timezone
    minutes = (status or {}).get("remaining_charge_min")
    if not minutes or minutes <= 0:
        return None
    read = db_reader._local_dt(status.get("recorded_at"))
    if read is None:
        return None
    at = read
    if status.get("frame_ts"):
        try:
            frame = datetime.fromtimestamp(int(status["frame_ts"]) / 1000, timezone.utc)
            if frame <= read:
                at = frame.astimezone(read.tzinfo)
        except (TypeError, ValueError, OverflowError, OSError):
            pass
    end = at + timedelta(minutes=minutes)
    if end.date() != at.date():
        return f"{i18n.fmt_day_month(db_reader.get_language(), end)} {end:%H:%M}"
    return f"{end:%H:%M}"


# Display-time unit conversion (DB stays metric — see units.py). Filters format "<value> <unit>";
# the *_unit() / *_val() globals give a bare unit label or converted number (chart axes / JS data).
import units
def _eff_cls(e) -> str:
    """Efficiency → pill colour class — shared by trip_row.html wherever a trip is rendered
    (day-drawer, search results, merge candidates), not just the old trips.html-local macro."""
    if e is None:
        return ""
    return "eff-good" if e < 18 else "eff-mid" if e < 22 else "eff-bad"


def _range_at_charge_target(range_km, soc):
    """Overview range estimate aimed at the car's charge limit (disc #266, @adoewa). A template GLOBAL,
    like absent_temps below, because status_card.html is rendered by several routes: a per-route value
    would reach one render and vanish from the rest. Reads the current car's REAL limit (the SoC it
    stops at, never a value typed into Mate — see db_reader.configured_charge_limit) and hands
    db_reader the pure extrapolation."""
    vehicle, _ = db_reader.get_vehicle()
    limit = db_reader.configured_charge_limit((vehicle or {}).get("vin") or "")
    return db_reader.range_at_charge_target(range_km, soc, limit)


def _range_estimates(range_km, soc):
    """Dual range estimates for the status card: at charge limit AND at 100%.
    Returns a dict with:
    - limit_est: estimate at the car's charge limit (dict with 'km' and 'pct')
    - full_est: estimate at 100% (dict with 'km' and 'pct' = 100)
    - show_both: boolean — True if limit is < 100 and should be shown separately, False otherwise
    
    Smart logic: if charge_limit is null or 100, show_both is False (avoid redundancy)."""
    if range_km is None or not soc or soc <= 0:
        return None
    
    vehicle, _ = db_reader.get_vehicle()
    limit = db_reader.configured_charge_limit((vehicle or {}).get("vin") or "")
    
    # Always compute the estimate at 100%
    full_est = db_reader.range_at_charge_target(range_km, soc, 100)
    
    # Compute estimate at limit
    limit_est = db_reader.range_at_charge_target(range_km, soc, limit)
    
    # Show both only if limit is set and < 100
    show_both = limit is not None and limit < 100
    
    return {
        "limit_est": limit_est,
        "full_est": full_est,
        "show_both": show_both
    }


app.mount("/static", StaticFiles(directory=str(Path(__file__).parent / "static")), name="static")

from api_v2.router import api_v2_router  # noqa: E402
app.include_router(api_v2_router)

_STATIC_V2_DIR = Path(__file__).parent / "static_v2"
if (_STATIC_V2_DIR / "assets").is_dir():
    app.mount("/v2/assets", StaticFiles(directory=str(_STATIC_V2_DIR / "assets")), name="static_v2_assets")
    app.mount("/assets", StaticFiles(directory=str(_STATIC_V2_DIR / "assets")), name="static_v2_root_assets")


def _ui_mode() -> str:
    return "v2" if (_STATIC_V2_DIR / "index.html").is_file() else "v1"


_V2_ROOT_SPA_PATHS = frozenset({
    "/", "/control", "/journeys", "/energy", "/vehicle", "/settings", "/login", "/setup",
})

_V2_LEGACY_REDIRECTS = {
    "/trips": "/journeys",
    "/map": "/journeys?tab=map",
    "/events": "/journeys?tab=events",
    "/charges": "/energy",
    "/fuel": "/energy?tab=fuel",
    "/costs": "/energy?tab=tariffs",
    "/wallbox": "/energy?tab=wallbox",
    "/battery": "/vehicle?tab=battery",
    "/statistics": "/vehicle?tab=statistics",
    "/report": "/vehicle?tab=statistics",
    "/maintenance": "/vehicle?tab=maintenance",
}

_V2_TRIP_ID_RE = re.compile(r"^/trips/(\d+)$")


def _serve_v2_static_file(rel_path: str) -> Response | None:
    if not rel_path:
        return None
    candidate = (_STATIC_V2_DIR / rel_path).resolve()
    try:
        candidate.relative_to(_STATIC_V2_DIR.resolve())
    except ValueError:
        return Response("forbidden", status_code=403)
    if not candidate.is_file():
        return None
    if rel_path == "sw.js":
        return FileResponse(
            str(candidate),
            media_type="application/javascript",
            headers={
                "Cache-Control": "no-cache, no-store, must-revalidate",
                "Service-Worker-Allowed": "/",
            },
        )
    if rel_path == "manifest.webmanifest":
        return FileResponse(
            str(candidate),
            media_type="application/manifest+json",
            headers={"Cache-Control": "no-cache"},
        )
    return FileResponse(str(candidate))


def _render_v2_index(request: Request, *, mount_prefix: str = "/v2") -> Response:
    index_file = _STATIC_V2_DIR / "index.html"
    if not index_file.is_file():
        return JSONResponse(
            {
                "error": {
                    "code": "FRONTEND_NOT_BUILT",
                    "message": "LeapPulse 2.0 frontend bundle is not built yet. Run `npm run build` in frontend/.",
                }
            },
            status_code=503,
        )
    ingress_prefix = request.headers.get("x-ingress-path", "").rstrip("/")
    is_ingress = security.via_ingress(request.client.host if request.client else None)
    runtime_cfg = {
        "basePath": f"{ingress_prefix}{mount_prefix}",
        "apiBase": f"{ingress_prefix}/api/v2",
        "ingress": is_ingress,
    }
    html = index_file.read_text(encoding="utf-8")
    inject = f"<script>window.__LEAPPULSE__={_script_json(runtime_cfg)};</script>"
    if "</head>" in html:
        html = html.replace("</head>", f"  {inject}\n</head>", 1)
    else:
        html = inject + html
    return HTMLResponse(html, headers={"Cache-Control": "no-cache"})


@app.get("/v2", include_in_schema=False)
@app.get("/v2/{full_path:path}", include_in_schema=False)
async def serve_v2_spa(request: Request, full_path: str = ""):
    static_resp = _serve_v2_static_file(full_path)
    if static_resp is not None:
        return static_resp
    return _render_v2_index(request, mount_prefix="/v2")


def _script_json(value) -> str:
    """JSON to put inside a <script> with |safe: json.dumps leaves "</script>" as it is, so a string
    in the settings could close the script and open another. <, > and & are written as escapes."""
    return json.dumps(value).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")


# ── Setup check middleware ────────────────────────────────────────────────────

@app.middleware("http")
async def setup_check(request: Request, call_next):
    # Security decisions must use the path supplied by ASGI routing. With affected Starlette
    # versions a malformed Host header can alter request.url.path without altering the route.
    path = request.scope.get("path", "")
    # Through Home Assistant's ingress, HA has authenticated the request and frames the panel. Any
    # other request to the add-on came through port 4000 opened by the owner: standalone rules.
    ingress = security.via_ingress(request.client.host if request.client else None)
    # A page on a name of its own, rebound to this Mate, sends that name as both Host and Origin and
    # passes the origin check below. With no password, answer only to home-network names. With a
    # password the session cookie belongs to the real name, and a rebound page never carries it.
    if not ingress and not auth.enabled() and path not in ("/healthz", "/api/v2/health") \
            and not security.host_allowed(request.headers.get("host", "")):
        return Response(security.host_refused(), status_code=403)
    # Cross-site write guard. Ahead of every other gate — including the always-public paths and
    # the auth check — because it protects the install that has NO password, which is the default
    # one. See web/security.py for why an absent origin is allowed and why ingress is exempt.
    if not security.origin_allowed(request.method, path, request.headers, str(request.base_url),
                                   ingress=ingress):
        return Response("cross-site request refused", status_code=403)
    # Always-public: static assets, the liveness probe, and the login page/handler.
    if (
        path.startswith("/static/")
        or path == "/healthz"
        or path == "/api/v2/health"
        or path == "/api/v2/auth/status"
        or path == "/api/v2/auth/login"
        or path == "/api/v2/demo/status"
        or path.startswith("/v2/assets/")
        or path.startswith("/v2/icons/")
        or path in ("/v2/manifest.webmanifest", "/v2/sw.js")
        or (path.startswith("/v2/workbox-") and path.endswith(".js"))
        or path.startswith("/assets/")
        or path.startswith("/icons/")
        or path.startswith("/vehicle/")
        or path in ("/manifest.webmanifest", "/sw.js")
        or (path.startswith("/workbox-") and path.endswith(".js"))
        or path.startswith("/login")
    ):
        if _ui_mode() == "v2" and request.method == "GET" and (
            path in ("/manifest.webmanifest", "/sw.js")
            or path.startswith("/icons/")
            or path.startswith("/vehicle/")
            or (path.startswith("/workbox-") and path.endswith(".js"))
        ):
            static_resp = _serve_v2_static_file(path.lstrip("/"))
            if static_resp is not None:
                return static_resp
        return await call_next(request)
    # Optional standalone auth (no-op as an add-on behind HA ingress). Applies to
    # everything else — including /setup and /api — so nothing is reachable unauthenticated.
    # /v2 SPA shell HTML (and root v2 SPA routes when _ui_mode() == "v2") are allowed to render
    # so React can route client-side to /login, while every protected /api/v2/* endpoint returns 401.
    v2_active = _ui_mode() == "v2"
    if auth.enabled() and not auth.valid(request.cookies.get(auth.COOKIE, "")):
        if path == "/v2" or path.startswith("/v2/") or (
            v2_active and request.method == "GET" and path in _V2_ROOT_SPA_PATHS
        ):
            if v2_active and request.method == "GET" and path in _V2_ROOT_SPA_PATHS:
                return _render_v2_index(request, mount_prefix="")
            return await call_next(request)
        if path.startswith("/api/v2/"):
            return JSONResponse(
                {"error": {"code": "AUTH_REQUIRED", "message": "Authentication required", "retry_after_s": None, "details": None}},
                status_code=401,
            )
        if path.startswith("/api/"):
            return Response("authentication required", status_code=401)
        return RedirectResponse(request.headers.get("x-ingress-path", "") + "/login")
    if v2_active and request.method == "GET":
        ingress_prefix = request.headers.get("x-ingress-path", "").rstrip("/")
        if path in _V2_LEGACY_REDIRECTS:
            return RedirectResponse(f"{ingress_prefix}{_V2_LEGACY_REDIRECTS[path]}", status_code=302)
        if _V2_TRIP_ID_RE.fullmatch(path):
            return RedirectResponse(f"{ingress_prefix}/journeys", status_code=302)
        if path in _V2_ROOT_SPA_PATHS:
            return _render_v2_index(request, mount_prefix="")
    # Setup wizard gate (unchanged).
    if path.startswith("/setup") or path.startswith("/api/") or path == "/v2" or path.startswith("/v2/"):
        return await call_next(request)
    if os.environ.get("LEAPMOTOR_USER"):  # env-var dev mode skips the wizard
        return await call_next(request)
    if not db_reader.is_setup_complete():
        # Honor the HA ingress path so the redirect stays inside the add-on panel
        return RedirectResponse(request.headers.get("x-ingress-path", "") + "/setup")
    # BetaTester consent gate (research build only): one-time acknowledgement before any page.
    if research.research_enabled() and db_reader.get_setting("research_consent", "0") != "1" \
            and not path.startswith("/research/consent"):
        return RedirectResponse(request.headers.get("x-ingress-path", "") + "/research/consent")
    return await call_next(request)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    """Declared AFTER setup_check on purpose: Starlette runs the most recently added middleware
    outermost, so this one wraps the guard above and every response carries the headers —
    including the guard's own 403 and the login page, which are exactly the responses an
    attacker gets to see. The load-bearing header is the anti-framing pair: it closes the
    clickjacking half of the attack, which no origin check can see because that click really
    does happen inside Mate. Skipped as an add-on — HA frames the panel deliberately."""
    resp = await call_next(request)
    if not security.via_ingress(request.client.host if request.client else None):
        for k, v in security.security_headers().items():
            resp.headers.setdefault(k, v)
    return resp


# ── Helpers ──────────────────────────────────────────────────────────────────

def _soc_color(soc: float) -> str:
    if soc >= 50: return "#22c55e"
    if soc >= 20: return "#f59e0b"
    return "#ef4444"

def _driving(pos: dict) -> bool:
    """Active drive = any gear other than Park (so a stop in traffic with gear D
    still reads as driving, not 'Parked'); speed is a fallback if the gear lags."""
    return (pos.get("gear") or "P") != "P" or (pos.get("speed_kmh") or 0) > 1

def _state_color(pos: dict) -> str:
    if pos.get("driving_stale"): return "text-amber-400"
    if pos.get("charging"): return "text-yellow-400"
    if _driving(pos): return "text-blue-400"
    return "text-green-400"

def _opt_float(s: str) -> "float | None":
    """An optional numeric search-filter field, as FastAPI/Pydantic won't: a query param
    typed `float | None = None` only defaults to None when the param is ABSENT, not when
    it's present-but-empty — and an empty number/date input still submits its name with
    an empty VALUE (e.g. `cost_min=`), which FastAPI then 422s trying to parse "" as a
    float. Every optional numeric search filter takes `str` and goes through this instead
    (#175 — an empty advanced-filter field made the whole search request fail silently,
    since htmx doesn't swap in a non-2xx response)."""
    s = (s or "").strip()
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _fmt_dur(minutes) -> str:
    """Readable duration: '10h 19m' from an hour up, '45 min' below, '—' when missing —
    so a long charge reads as hours, not a bare '619 min'."""
    try:
        m = int(round(float(minutes)))
    except (TypeError, ValueError):
        return "—"
    if m < 60:
        return f"{m} min"
    return f"{m // 60}h {m % 60:02d}m"


def _ago(t, seconds) -> str:
    """"How long ago", in the reader's own language. db_reader computes the seconds and can't
    translate them (no request, no locale there), so every "…ago" on screen goes through here.
    Until #178 put an Italian phrase next to it, the Overview's `last seen` was English for
    everyone and nobody noticed it standing alone."""
    if seconds is None:
        return "—"
    s = max(int(seconds), 0)
    if s < 60:
        return t("ago_s").format(n=s)
    if s < 3600:
        return t("ago_m").format(n=s // 60)
    if s < 86400:
        return t("ago_h").format(n=s // 3600)
    return t("ago_d").format(n=s // 86400)


def _last_position(status, t, have=None) -> dict:
    """The Overview map's marker: where the car is, how old that position is (the map card's
    heading says it), and when to ask again — and under it, the route of today's last trip
    (db_reader.get_todays_track).

    `have` is the route key the map has drawn: the map asks all day, so the same route comes back
    without its points (`segments` None) instead of a few kilobytes every poll.

    ONE builder for the page's first paint and for /api/last-position, which the map polls — so the
    marker can only ever move to a position the page itself would have drawn. It reads what the
    poller already stored (get_latest_status: the last real fix when a poll came back without one);
    polling it never reaches Leapmotor's servers. A position is shown only when it is one
    (has_gps_fix): a first poll without a fix stores (0, 0), and there is no earlier fix to fall
    back on.

    `refresh_s` is the poller's DRIVING cadence (Settings ▸ poll_driving), whatever the car is doing
    now. The poller's real schedule depends on state this process cannot see — a parked car about to
    drive and V2L poll at that pace, a boost every 10 s, and a boost can start at any moment — so a
    map that waited out the parked interval could sit ten minutes behind a car already moving. The
    read is local, so asking at the pace the owner chose for a moving car costs Leapmotor nothing.

    The age is the position's own (get_latest_status's position_age_s): its FRAME's, not its row's
    (#232) — a parked car's cloud re-serves one frozen frame, and a fresh row over it once said
    "22 seconds ago" at a marker that had not moved in hours — and, when a poll came back without a
    fix, the age of the fix the map falls back to, not of that poll.

    Always the same keys — lat/lon/ago are None while no position is known — so the page and the
    map never branch on the shape, and the map still learns when to ask again."""
    status = status or {}
    refresh_s = db_reader.poll_seconds(driving=True)
    track = db_reader.get_todays_track()
    if have is not None and track["key"] == have:
        track["segments"] = None
    if not db_reader.has_gps_fix(status.get("latitude"), status.get("longitude")):
        return {"lat": None, "lon": None, "ago": None, "refresh_s": refresh_s, "track": track}
    return {"lat": status["latitude"], "lon": status["longitude"],
            "ago": _ago(t, status.get("position_age_s")),
            "refresh_s": refresh_s, "track": track}




# ── Routes ───────────────────────────────────────────────────────────────────



@app.get("/healthz")
async def healthz():
    """Liveness probe. 200 while awaiting setup or when the poll loop ran recently;
    503 if the poller looks wedged/dead. The threshold is well past the 900s offline
    backoff so a deep-sleeping car never reads as unhealthy."""
    import time as _t
    if _IS_DEMO:
        return JSONResponse({"status": "demo"}, status_code=200)
    if not db_reader.is_setup_complete():
        return JSONResponse({"status": "awaiting_setup"}, status_code=200)
    try:
        ts = float(db_reader.get_setting("last_loop_ts", "0") or 0)
    except (TypeError, ValueError):
        ts = 0.0
    age = _t.time() - ts
    healthy = ts > 0 and age < 1800   # 2x the offline poll interval
    return JSONResponse(
        {"status": "ok" if healthy else "stale",
         "last_poll_age_s": round(age) if ts else None},
        status_code=200 if healthy else 503,
    )










def _page_month(month: str) -> tuple[int, int]:
    """The month a calendar page opens on: `?month=YYYY-MM`, which the page keeps in its address so a reload
    draws the month being looked at, else today's."""
    import re
    m = re.fullmatch(r"([1-9]\d{3})-(\d{1,2})", month)
    if m and 1 <= int(m[2]) <= 12:
        return int(m[1]), int(m[2])
    today = db_reader.today_local()
    return today.year, today.month




def _day_span(year: int, month: int, day: int, to_day: int = 0) -> tuple[int, int]:
    """`day`..`to_day` (0 = just `day`) as first and last, both inside the month."""
    import calendar as calmod
    days_in_month = calmod.monthrange(year, month)[1]
    first, last = sorted(max(1, min(d, days_in_month)) for d in (day, to_day or day))
    return first, last


def _trips_drawer_ctx(lang: str, year: int, month: int, day: int, to_day: int = 0) -> dict:
    """What the day drawer prints for `day`, or for the days from `day` to `to_day`: built here for both
    routes that render the drawer, so they cannot differ."""
    from datetime import date
    from itertools import groupby
    first, last = _day_span(year, month, day, to_day)
    trips = db_reader.get_trips_calendar_day(year, month, first, last)
    ctx = {"trips": trips, "day_totals": db_reader.trips_day_totals(trips),
           "address_credit": db_reader.trip_places(trips)}
    if first == last:
        ctx.update(day=first, day_label=i18n.fmt_day_month_year(lang, date(year, month, first)))
        return ctx
    # One heading over the range, then each day with trips under its own, newest first like the rows.
    ctx["range_label"] = i18n.fmt_day_range(lang, date(year, month, first), date(year, month, last))
    ctx["range_days"] = [
        {"day": d, "label": i18n.fmt_day_month_year(lang, date(year, month, d)),
         "trips": ts, "totals": db_reader.trips_day_totals(ts)}
        for d, ts in ((d, list(g)) for d, g in groupby(trips, key=lambda t: t["_dt"].day))]
    return ctx


def _trips_calendar_ctx(year: int, month: int, open_day: int = 0, open_to: int = 0) -> dict:
    """The Viaggi calendar's context, without a Response around it — so the page can draw the grid
    itself on first paint. Same split as _charges_calendar_ctx, for the same reason (#240)."""
    import calendar as calmod
    from datetime import date
    today = db_reader.today_local()
    year, month = year or today.year, month or today.month
    month = max(1, min(12, month))
    cal = db_reader.get_trips_calendar_month(year, month)
    weeks = []
    for week in calmod.Calendar(firstweekday=0).monthdayscalendar(year, month):
        row = []
        for day in week:
            row.append(None if day == 0 else {
                "day": day, **cal["days"].get(day, {"count": 0, "km": 0.0, "regen": 0.0,
                                                      "cost": 0.0, "avg_eff": None})})
        weeks.append(row)
    prev_year, prev_month = (year - 1, 12) if month == 1 else (year, month - 1)
    next_year, next_month = (year + 1, 1) if month == 12 else (year, month + 1)
    lang = db_reader.get_language()
    ctx = {
        "t": i18n.get_t(lang), "year": year, "month": month, "weeks": weeks, "total": cal["total"],
        "month_label": i18n.fmt_month_year(lang, date(year, month, 1)),
        "weekday_abbrs": i18n.weekday_abbrs(lang),
        "prev_year": prev_year, "prev_month": prev_month,
        "next_year": next_year, "next_month": next_month,
        "today": today, "fmt_dur": _fmt_dur,
        "is_reev": db_reader.is_reev_car(), "research": research.research_enabled(),
        # What this month's totals deliberately leave out. Computed here, inside the calendar's own
        # context, so it is swapped together with the grid when the month buttons are used.
        "offline": db_reader.offline_gaps_summary(year, month),
    }
    if open_day:
        open_day, open_to = _day_span(year, month, open_day, open_to)
    if open_day and any(d in cal["days"] for d in range(open_day, open_to + 1)):
        ctx["open_day"] = open_day     # so the grid can ring the days the drawer is showing
        ctx["open_to"] = open_to
        # The drawer's own endpoint builds the same context, so both paths print the same heading.
        ctx["open_drawer"] = _trips_drawer_ctx(lang, year, month, open_day, open_to)
    return ctx












# The Trips search's filters, by the names the search endpoint and the page's address give them.
_TRIPS_SEARCH_FIELDS = ("q", "drive_mode", "km_min", "km_max", "eff_min", "eff_max",
                        "duration_min", "duration_max", "date_from", "date_to")


def _trips_search_ctx(filters: dict[str, str], year: int, month: int) -> dict | None:
    """The Trips search results' template context for `filters`, by the search endpoint's parameter names,
    or None when no filter is set. km_min/km_max are typed in the user's own distance unit (the form label
    follows dist_unit()) and converted to km here, same as a manually-entered odometer reading —
    search_trips itself is always metric. The numeric fields arrive as strings (see _opt_float) — an empty
    advanced-filter field must never 422 the whole request."""
    q, drive_mode = filters.get("q", ""), filters.get("drive_mode", "")
    date_from, date_to = filters.get("date_from", ""), filters.get("date_to", "")
    n_km_min, n_km_max = _opt_float(filters.get("km_min", "")), _opt_float(filters.get("km_max", ""))
    n_eff_min, n_eff_max = _opt_float(filters.get("eff_min", "")), _opt_float(filters.get("eff_max", ""))
    n_duration_min = _opt_float(filters.get("duration_min", ""))
    n_duration_max = _opt_float(filters.get("duration_max", ""))
    if not any((q.strip(), drive_mode.strip(), n_km_min is not None, n_km_max is not None,
                n_eff_min is not None, n_eff_max is not None, n_duration_min is not None,
                n_duration_max is not None, date_from.strip(), date_to.strip())):
        return None
    search_qs = urlencode([(k, v.strip()) for k, v in filters.items() if v.strip()])
    lang = db_reader.get_language()
    trips = db_reader.search_trips(
        text=q, drive_mode=drive_mode,
        km_min=units.dist_to_km(n_km_min), km_max=units.dist_to_km(n_km_max),
        eff_min=n_eff_min, eff_max=n_eff_max, duration_min=n_duration_min, duration_max=n_duration_max,
        date_from=date_from, date_to=date_to)
    # The same split Ricariche got in #191, which Viaggi never got: a result standing on its own has
    # to say WHICH DAY it was — a hit read "17:52 → 18:15" and nothing more. Set the label here, as
    # every route whose rows stand alone does (the Charges search, the Overview), and let the row print
    # it when it's there. Unconditionally in the row and the calendar's day drawer starts repeating its
    # own heading underneath itself, once per trip — the same reason merging moved INTO the drawer
    # rather than carrying its own dates (#204).
    for t in trips:
        dt = db_reader._local_dt(t.get("started_at"))
        t["date_label"] = i18n.fmt_day_month_year(lang, dt) if dt else None
    today = db_reader.today_local()
    y, m = year or today.year, month or today.month
    return {
        "t": i18n.get_t(lang), "fmt_dur": _fmt_dur,
        "is_reev": db_reader.is_reev_car(), "research": research.research_enabled(),
        "trips": trips, "year": year or today.year, "month": month or today.month,
        "address_credit": db_reader.places_credit(trips),      # search_trips named every trip's places
        # disc #263 — the period's own total (km, fuel, cost) for whatever the filters selected, so a
        # custom billing cycle reads off the results instead of being added up by hand.
        "search_total": db_reader.search_results_total_trips(trips),
        # The search as the page's address has it, and the page's address a result's trip page leads back to:
        # with the month Back to calendar opens, today's unsaid as on the calendar.
        "search_qs": search_qs,
        "back": "trips?" + ("" if (y, m) == (today.year, today.month) else f"month={y}-{m:02d}&") + search_qs,
    }


def _route_svg(points: list[dict], w: int = 84, h: int = 48, pad: int = 6) -> str:
    """Render a downsampled GPS track as a tiny, aspect-correct SVG thumbnail."""
    import math
    if not points or len(points) < 2:
        # Single point / no track → small marker dot, keeps row layout stable.
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}">'
                f'<circle cx="{w/2}" cy="{h/2}" r="3" fill="#e63946"/></svg>')

    lats = [p["latitude"] for p in points]
    lons = [p["longitude"] for p in points]
    lat0 = sum(lats) / len(lats)
    kx = math.cos(math.radians(lat0)) or 1e-6  # lon → lat distance correction

    xs = [lon * kx for lon in lons]
    ys = [-lat for lat in lats]               # flip so north is up
    minx, maxx = min(xs), max(xs)
    miny, maxy = min(ys), max(ys)
    dx, dy = (maxx - minx) or 1e-9, (maxy - miny) or 1e-9
    scale = min((w - 2 * pad) / dx, (h - 2 * pad) / dy)
    ox = (w - dx * scale) / 2
    oy = (h - dy * scale) / 2

    def proj(x, y):
        return (round((x - minx) * scale + ox, 1),
                round((y - miny) * scale + oy, 1))

    pts = [proj(x, y) for x, y in zip(xs, ys)]
    d = "M" + " L".join(f"{px} {py}" for px, py in pts)
    sx, sy = pts[0]
    ex, ey = pts[-1]
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}">'
        f'<path d="{d}" fill="none" stroke="#ffffff" stroke-width="3.5" '
        f'stroke-linecap="round" stroke-linejoin="round" opacity="0.35"/>'
        f'<path d="{d}" fill="none" stroke="#e63946" stroke-width="2" '
        f'stroke-linecap="round" stroke-linejoin="round"/>'
        f'<circle cx="{sx}" cy="{sy}" r="2.6" fill="#22c55e"/>'
        f'<circle cx="{ex}" cy="{ey}" r="2.6" fill="#94a3b8"/>'
        f'</svg>'
    )




def _nice_scale(lo: float, hi: float, min_span: float = 4.0) -> tuple[float, float]:
    """The scale the big chart gives a band (`niceScale` in band-chart.js): a round step, four of them
    from a round floor under `lo` to above `hi`, never narrower than `min_span`."""
    import math
    if hi - lo < min_span:
        mid = (lo + hi) / 2
        lo, hi = mid - min_span / 2, mid + min_span / 2
    mag = 10 ** math.floor(math.log10((hi - lo) / 4))
    for m in (1, 2, 2.5, 3, 4, 5, 10, 20):
        step = m * mag
        if step % 1:
            continue
        a = math.floor(lo / step) * step
        if a + 4 * step >= hi:
            return a, a + 4 * step
    return lo, hi


def _curve_runs(times: list, values: list) -> list[list[tuple[float, float]]]:
    """(instant, value) runs of a series, broken where the chart breaks its line: at a reading the poll
    did not carry (None, never a 0) and at a gap wider than three typical steps, the typical step being
    the median spacing (`spread` in band-chart.js). A finished charge's curve holds only the samples
    with current flowing, so a pause arrives as such a gap, not as 0 kW. A lone reading is a run of one:
    it draws no line but holds the time axis and the scale, as on the big chart."""
    from datetime import datetime
    from itertools import pairwise
    secs = []
    for t in times:
        try:
            secs.append(datetime.fromisoformat(t).timestamp())
        except (TypeError, ValueError):
            secs.append(None)
    deltas = sorted(b - a for a, b in pairwise(secs) if a is not None and b is not None and b > a)
    step = deltas[len(deltas) // 2] if deltas else 0
    runs, run, prev = [], [], None
    for t, v in zip(secs, values):
        gap = step > 0 and prev is not None and t is not None and t - prev > step * 3
        if t is None or v is None or gap:
            if run:
                runs.append(run)
            run = []
        if t is not None and v is not None:
            run.append((t, float(v)))
        prev = t if t is not None else prev
    if run:
        runs.append(run)
    return runs


def _curve_svg(curve: dict, w: int = 84, h: int = 64) -> str:
    """The thumbnail of a charge's curve: power above SoC on one time axis, on the big chart's scales
    (band-chart.js). A pixel column keeps its first, lowest, highest and last sample, so a one-sample
    dip survives; a pause is a hole in both lines, no samples a dashed baseline in both."""
    fh, gap, pad = (h - 4) // 2, 4, 4
    frames = [(0, fh), (fh + gap, fh)]
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}">']
    for top, height in frames:
        out.append(f'<rect x="0.5" y="{top + 0.5}" width="{w - 1}" height="{height - 1}" rx="6" '
                   f'fill="#0a1424" stroke="#1a2438"/>')
    series = [(_curve_runs(curve.get("times") or [], curve.get("power") or []), "#fbbf24", frames[0], "power"),
              (_curve_runs(curve.get("times") or [], curve.get("soc") or []), "#22c55e", frames[1], "soc")]
    instants = [t for runs, *_ in series for run in runs for t, _ in run]
    t0, t1 = (min(instants), max(instants)) if instants else (0.0, 0.0)
    span = (t1 - t0) or 1.0

    def x_of(t):
        return pad + (t - t0) / span * (w - 2 * pad)

    def columns(run):
        cols = {}
        for t, v in run:
            cols.setdefault(int(x_of(t)), []).append((t, v))
        pts = []
        for _, c in sorted(cols.items()):
            pts.extend(sorted({c[0], min(c, key=lambda p: p[1]), max(c, key=lambda p: p[1]), c[-1]}))
        return pts

    for runs, colour, (top, height), kind in series:
        if not runs:
            y = top + height / 2
            out.append(f'<path d="M{pad} {y} L{w - pad} {y}" fill="none" stroke="#334155" '
                       f'stroke-width="1.5" stroke-dasharray="3 3"/>')
            continue
        values = [v for run in runs for _, v in run]
        if kind == "power":
            lo, hi = _nice_scale(0.0, max(max(values), 4.0))
        else:
            lo, hi = _nice_scale(min(values), max(values))
            if hi > 100:
                lo, hi = 100 - (hi - lo), 100
        rng = (hi - lo) or 1.0
        drawn = [[(round(x_of(t), 1), round(top + pad + (1 - (v - lo) / rng) * (height - 2 * pad), 1))
                  for t, v in columns(run)] for run in runs]
        out.append(_curve_unit(kind, colour, top, height, w, [p for pts in drawn for p in pts]))
        for pts in (pts for pts in drawn if len(pts) > 1):
            d = "M" + " L".join(f"{x} {y}" for x, y in pts)
            out.append(f'<path d="{d}" fill="none" stroke="{colour}" stroke-width="2" '
                       f'stroke-linecap="round" stroke-linejoin="round"/>')
    out.append("</svg>")
    return "".join(out)


def _curve_unit(kind: str, colour: str, top: float, height: float, w: int, pts: list) -> str:
    """A frame's unit in the first corner (top left, top right, bottom right, bottom left) its line
    crosses least, so the label rarely sits under the line."""
    text, width = ("kW", 11) if kind == "power" else ("%", 7)
    corners = [(6, top + 10, "start"), (w - 6, top + 10, "end"),
               (w - 6, top + height - 4, "end"), (6, top + height - 4, "start")]

    def crossed(corner):
        x, y, anchor = corner
        x0 = x if anchor == "start" else x - width
        return sum(x0 - 2 <= px <= x0 + width + 2 and y - 9 <= py <= y + 2 for px, py in pts)

    x, y, anchor = min(corners, key=crossed)
    return (f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-family="system-ui,sans-serif" font-size="8" '
            f'font-weight="600" fill="{colour}" fill-opacity="0.8">{text}</text>')






def _trip_place_lines(trip: dict) -> dict:
    """What partials/trip_place_lines.html needs: a line for each end with a GPS fix, named or not (none
    without any fix), and whether to credit OpenStreetMap."""
    address_credit = db_reader.trip_places([trip])
    place_ends = [{"end": end, "label": trip[f"{end}_place"], "charging": trip[f"{end}_place_charging"],
                   "fix": db_reader.has_gps_fix(trip.get(f"{end}_lat"), trip.get(f"{end}_lon"))}
                  for end in ("start", "end")]
    return {"place_ends": place_ends if any(p["fix"] for p in place_ends) else [], "address_credit": address_credit}




























def _retarget_charges_calendar(request: Request, charge_id: int, station: str,
                               year: int = 0, month: int = 0, day: int = 0, to_day: int = 0):
    """After a merge/unmerge, redraw the month grid + day drawer in place instead of reloading the
    whole page — the reload used to drop the day/scroll the owner had open in Charges (they'd land
    back at the top and have to find their place again). The drawer that offered the button says
    which days it had open (`year`/`month`/`day`/`to_day`), and they open again while the charge
    falls among them, so a range stays a range. A merged charge begins where its first piece began,
    which may be the evening before, out of those days: then, and without them, the day the charge
    falls on opens, in its own month, so it is on show. `None` when the charge can't be dated (should
    not happen for a row that was just written) or the caller wasn't in the calendar view to begin
    with (search results don't carry a #charges-calendar-month to redraw)."""
    d = db_reader.get_charge_local_date(charge_id)
    if not d:
        return None
    if (year, month) != (d.year, d.month) or not min(day, to_day or day) <= d.day <= max(day, to_day or day):
        year, month, day, to_day = d.year, d.month, d.day, 0
    resp = _render_charges_calendar(request, year, month, station, day, to_day)
    resp.headers["HX-Retarget"] = "#charges-calendar-month"
    resp.headers["HX-Reswap"] = "outerHTML"
    resp.headers["HX-Trigger-After-Settle"] = json.dumps({"chargeOpen": charge_id})   # its row, opened (charges.html)
    return resp










def _charges_calendar_ctx(year: int, month: int, station: str, open_day: int = 0, open_to: int = 0) -> dict:
    """The Ricariche calendar's context, WITHOUT a Response around it.

    Split out so the Charges page can draw the grid itself on first paint instead of shipping an
    empty box and an htmx request. That box was the whole of #240: htmx swaps nothing when a
    request fails, so one 500 left a "…" on screen with no error, no retry and no way back —
    above a banner announcing a charge to confirm. Drawn server-side there is always a calendar,
    whatever happens to the request afterwards. → _render_charges_calendar for the htmx side.
    """
    import calendar as calmod
    from datetime import date
    today = db_reader.today_local()
    year, month = year or today.year, month or today.month
    month = max(1, min(12, month))
    cal = db_reader.get_charges_calendar_month(year, month, station=station or None)
    weeks = []
    for week in calmod.Calendar(firstweekday=0).monthdayscalendar(year, month):
        row = []
        for day in week:
            row.append(None if day == 0 else {
                "day": day, **cal["days"].get(day, {"count": 0, "kwh": 0.0, "cost": 0.0, "has_cost": False})})
        weeks.append(row)
    prev_year, prev_month = (year - 1, 12) if month == 1 else (year, month - 1)
    next_year, next_month = (year + 1, 1) if month == 12 else (year, month + 1)
    lang = db_reader.get_language()
    ctx = {
        "t": i18n.get_t(lang), "year": year, "month": month, "weeks": weeks, "total": cal["total"],
        "undated": cal["undated"],      # #451: a charge whose date cannot be read, beside any month
        "month_label": i18n.fmt_month_year(lang, date(year, month, 1)),
        "weekday_abbrs": i18n.weekday_abbrs(lang),
        "prev_year": prev_year, "prev_month": prev_month,
        "next_year": next_year, "next_month": next_month,
        "today": today, "station": station,
        "charge_types": db_reader.charge_types_localised(), "fmt_dur": _fmt_dur,
        # 🔴 Not optional, and not only for the drawer below: with `open_day` this response
        # renders charge_card.html INLINE (grid + day together, see the open_day branch), and
        # that card prints `currency.symbol`. Without this the whole calendar was a 500 — and
        # htmx swaps nothing on a 500, so the page kept its "…" placeholder and never came back.
        # base.html re-adds open_day from the remembered day on every request for that month, so
        # it stayed broken across reloads. (#240, found by Silvio pressing Refresh.)
        "currency": db_reader.get_currency(),
    }
    if open_day:
        open_day, open_to = _day_span(year, month, open_day, open_to)
    if open_day and any(d in cal["days"] for d in range(open_day, open_to + 1)):
        ctx["open_day"] = open_day     # so the grid can ring the days the drawer is showing
        ctx["open_to"] = open_to
        # The drawer's own endpoint builds the same context, so both paths print the same heading.
        ctx["open_drawer"] = _charges_drawer_ctx(lang, year, month, open_day, open_to, station)
    return ctx


def _drawer_query(year: int, month: int, day: int, to_day: int = 0) -> str:
    """The drawer's days as query parameters a merge or split carries back, so the redraw keeps the
    same days open; '' outside a drawer (search results reload the page instead)."""
    if not (year and month and day):
        return ""
    return f"&year={year}&month={month}&day={day}" + (f"&to_day={to_day}" if to_day else "")


def _charges_drawer_ctx(lang: str, year: int, month: int, day: int, to_day: int = 0, station: str = "") -> dict:
    """What the day drawer prints for `day`, or for the days from `day` to `to_day`: built here for both
    routes that render the drawer, so they cannot differ. `drawer_q` is the drawer's own span, which
    its cards hand to a merge or split so the redraw keeps the same days open."""
    from datetime import date
    from itertools import groupby
    first, last = _day_span(year, month, day, to_day)
    charges = db_reader.get_charges_calendar_day(year, month, first, station=station or None, to_day=last)
    ctx = {"charges": charges, "day_totals": db_reader.charges_totals(charges),
           "drawer_q": _drawer_query(year, month, first, last if last != first else 0)}
    if first == last:
        ctx.update(day=first, day_label=i18n.fmt_day_month_year(lang, date(year, month, first)))
        return ctx
    # One heading over the range, then each day with charges under its own, newest first like the cards.
    ctx["range_label"] = i18n.fmt_day_range(lang, date(year, month, first), date(year, month, last))
    ctx["range_days"] = [
        {"day": d, "label": i18n.fmt_day_month_year(lang, date(year, month, d)),
         "charges": cs, "totals": db_reader.charges_totals(cs)}
        for d, cs in ((d, list(g)) for d, g in groupby(charges, key=lambda c: c["_dt"].day))]
    return ctx






def _fuel_calendar_ctx(year: int, month: int, open_day: int = 0) -> dict:
    """The Rifornimenti Month view (beta #14 @gm27271). Same shape as the Charges one above — same
    week grid, same prev/next/today nav, same day drawer — because it IS the same view over a
    different table, and a second way of laying out a month would drift from the first. Split from
    its Response for the same reason as _charges_calendar_ctx (#240)."""
    import calendar as calmod
    from datetime import date
    today = db_reader.today_local()
    year, month = year or today.year, month or today.month
    month = max(1, min(12, month))
    cal = db_reader.get_fuel_calendar_month(year, month)
    empty = {"count": 0, "liters": 0.0, "cost": 0.0, "has_cost": False}
    weeks = []
    for week in calmod.Calendar(firstweekday=0).monthdayscalendar(year, month):
        weeks.append([None if day == 0 else {"day": day, **cal["days"].get(day, empty)} for day in week])
    prev_year, prev_month = (year - 1, 12) if month == 1 else (year, month - 1)
    next_year, next_month = (year + 1, 1) if month == 12 else (year, month + 1)
    lang = db_reader.get_language()
    ctx = {
        "t": i18n.get_t(lang), "year": year, "month": month, "weeks": weeks, "total": cal["total"],
        "month_label": i18n.fmt_month_year(lang, date(year, month, 1)),
        "weekday_abbrs": i18n.weekday_abbrs(lang),
        "prev_year": prev_year, "prev_month": prev_month,
        "next_year": next_year, "next_month": next_month,
        "today": today, "currency": db_reader.get_currency(),
    }
    if open_day and open_day in cal["days"]:
        ctx["open_day"] = open_day     # so the grid can ring the day the drawer is showing
        ctx["open_day_fuel"] = db_reader.get_fuel_calendar_day(year, month, open_day)
        ctx["open_day_label"] = i18n.fmt_day_month_year(lang, date(year, month, open_day))
    return ctx


























# Sample REEV signals (from gm27271's real C10 REEV) for the research-only /reev?demo preview.
# 3261=3259+3260 and 3258=3256+3257 hold (the confirmed range arithmetic).
_REEV_DEMO_SIGNALS = {
    "3235": "96.2",   # fuel level %
    "3259": "796",    # fuel range (display)      3256 max
    "3256": "830",    # fuel range (rated/max)
    "3260": "54",     # EV range (display)        3257 max
    "3257": "147",    # EV range (rated/max, ~WLTP)
    "3261": "850",    # combined range (display)  = 796 + 54
    "3258": "977",    # combined range (rated/max) = 830 + 147
    "3262": "1",      # range mode
}




def _logbook_list_html() -> str:
    """Render the logbook entries (newest first) as the HTMX-swapped list."""
    import datetime as _dt
    notes = db_reader.get_logbook()
    if not notes:
        return '<div class="text-xs text-slate-500">—</div>'
    out = []
    for n in notes:
        ts = _dt.datetime.fromtimestamp(n["ts"] / 1000).strftime("%Y-%m-%d %H:%M")
        note = (n["note"] or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        out.append(f'<div class="flex gap-2 text-xs border-b border-slate-800 py-1.5">'
                   f'<span class="text-slate-500 font-mono flex-shrink-0">{ts}</span>'
                   f'<span class="text-slate-200">{note}</span></div>')
    return "".join(out)




# Which trip columns the research bundle may carry. An allow-list on purpose — see research_export.
# Grouped by the question each group answers, because that is the only defence against it growing
# into "everything except the coordinates" one convenient column at a time.
_RESEARCH_TRIP_FIELDS = (
    # identity & shape
    "id", "started_at", "ended_at", "distance_km", "duration_min", "merged_into_id", "reconstructed",
    # the battery, both ways of measuring it — the whole range-extender argument in four columns
    "start_soc", "end_soc", "ec_kwh", "ec_driving", "ec_ac", "ec_other", "ec_tried", "ec_stable",
    "efficiency_kwh_100km", "efficiency_soc", "regen_kwh",
    # the tank, both ways of measuring it: the car's own millilitre counter and the percentage gauge
    "fuel_start_pct", "fuel_end_pct", "fuel_start_l", "fuel_end_l",
    # what Mate MADE of the two above — the numbers actually printed on the trip
    "engine_ran", "engine_km", "fuel_used_l", "fuel_l_100km",
    # ⚠️ `fuel_cost` and NOT `cost`: the electric one is added later, by _localized_trips, which the
    # calendar goes through and this export does not. Allow-listing it would have shipped a column
    # that is blank on every row — and a blank cost column reads as "this drive cost nothing".
    "reev_elec_kwh", "reev_elec_kwh_100km", "fuel_cost",
    # conditions, which is what a consumption that looks wrong usually turns out to be
    "drive_mode", "one_pedal", "outside_temp_start_c", "outside_temp_end_c",
    "elevation_gain_m", "elevation_loss_m",
)

# The refuels — the table a REEV cost question is made of, and the one the bundle never carried
# (beta #36). Allow-listed, like the trips: `note` is deliberately OUT (free text a tester may put a
# place-name into). Beyond the amounts, two columns earn their place — `vehicle_id`, because a
# refuel scoped to a different car than the trips is exactly what zeroes a per-vehicle fuel sum, and
# `created_at`, because a purchase entered AFTER the drive it belongs to is the other way the €/L at
# trip-time comes out empty.
_RESEARCH_FUEL_FIELDS = (
    "id", "vehicle_id", "ts", "liters", "price_per_l", "total_cost", "fuel_before_pct", "created_at",
)


_research_export_lock = threading.Lock()




def _research_export_worker():
    # The worker owns the lock until it REALLY finishes, including after a client disconnect.
    # Repeated clicks/tabs must not queue several expensive cloud probes and archives.
    if not _research_export_lock.acquire(blocking=False):
        return Response(status_code=409, headers={"Retry-After": "5"})
    started = time.perf_counter()
    try:
        # The UI can now switch cars while this worker runs. Keep every scoped read (and
        # the command client's target) on the original car, without changing the sidebar.
        previous = getattr(db_reader._read_vehicle_scope, "vehicle_id", None)
        db_reader._read_vehicle_scope.vehicle_id = (db_reader._current_vehicle_id(),)
        try:
            return _build_research_export()
        finally:
            db_reader._read_vehicle_scope.vehicle_id = previous
    finally:
        log.info("Research export total_seconds=%.3f", time.perf_counter() - started)
        _research_export_lock.release()


def _build_research_export():
    """BetaTester only: build an ENCRYPTED bundle (redacted raw-signal history + logbook + trips)
    for the tester to attach to a beta issue. GPS is stripped; the bundle is sealed to our public
    key so only the maintainer's private key can open it."""
    if not research.research_enabled():
        return Response(status_code=404)
    import csv, io, json, time, zipfile
    timings = {}
    checkpoint = time.perf_counter()

    def mark(stage):
        nonlocal checkpoint
        now = time.perf_counter()
        timings[stage] = round(now - checkpoint, 3)
        log.info("Research export stage=%s seconds=%.3f", stage, now - checkpoint)
        checkpoint = now

    rows = research.redact_signal_rows(db_reader.get_raw_signal_rows())
    logbook = db_reader.get_logbook(limit=1000000)
    mark("signals_and_logbook")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        s = io.StringIO(); w = csv.writer(s)
        w.writerow(["ts_ms", "sig_key", "value"]); w.writerows(rows)
        z.writestr("raw_signals_log.csv", s.getvalue())
        s = io.StringIO(); w = csv.writer(s)
        # The note is free text a tester types, and this file is the one they send US: same
        # neutralisation as the exports, for the same reason (see _csv_safe).
        w.writerow(["ts_ms", "note"]); w.writerows([(n["ts"], _csv_safe(n["note"])) for n in logbook])
        z.writestr("logbook.csv", s.getvalue())
        # The trips themselves — the one thing this bundle could never answer. Raw signals say what
        # the car sent; they do not say what Mate MADE of it, and every open range-extender question
        # is about the second (which trips got a getEC reading at all, whether the tank counter and
        # the tank percentage agree, whether ΔSoC and getEC tell the same story on a drive the
        # generator ran through). Without it we were reduced to reasoning from our own BEV.
        #
        # An ALLOW-list, not a "drop the coordinates" list: `get_trips` is SELECT *, so a column
        # added next month would ride out of here on its own. Nothing about WHERE anyone drove
        # leaves the machine — no coordinates, no geohashes, no addresses — and the columns that do
        # are the ones an energy question is made of.
        trips = db_reader.get_trips(limit=1_000_000)
        s = io.StringIO(); w = csv.DictWriter(s, fieldnames=_RESEARCH_TRIP_FIELDS, extrasaction="ignore")
        w.writeheader()
        w.writerows(trips)
        z.writestr("trips.csv", s.getvalue())
        mark("signal_archive_and_trips")
        # The refuels behind the fuel numbers on those trips — beta #36. The cost card recomputes the
        # petrol cost from these rows, and the bundle used to leave them out, so a card reading €0 of
        # fuel could not be told apart from a card that simply never saw a refuel. Oldest first.
        fuels = db_reader.research_fuel_purchases()
        s = io.StringIO(); w = csv.DictWriter(s, fieldnames=_RESEARCH_FUEL_FIELDS, extrasaction="ignore")
        w.writeheader()
        w.writerows(fuels)
        z.writestr("fuel_purchases.csv", s.getvalue())
        # The cloud's OWN per-trip records, as the history worker staged them. Since 4.5.3 every
        # install stages these, range-extender accounts included, and each row carries
        # `driveReevOil` — the fuel that drive burned according to the car's cloud. The bundle
        # carried the AGGREGATE probes (getEC, the weekly rank, mileage/energy/detail) and never
        # these, so the field sat in the tester's database and could not be read: whether a REEV
        # populates it, and in litres or millilitres, is still unmeasured. Columns and order come
        # from db_reader.RESEARCH_CLOUD_TRIP_FIELDS — one list, so a column cannot drift out.
        cloud_trips = db_reader.research_cloud_trip_records()
        s = io.StringIO()
        w = csv.DictWriter(s, fieldnames=db_reader.RESEARCH_CLOUD_TRIP_FIELDS, extrasaction="ignore")
        w.writeheader()
        w.writerows(cloud_trips)
        z.writestr("cloud_trip_records.csv", s.getvalue())
        # What each PAGE made of those same trips — beta #35/#36. Three pages print three kWh/100km
        # for one month (Statistics AVERAGES the per-trip ratios; Trips divides getEC by its own km;
        # the Report divides getEC by ALL km), and the cost card can drop the fuel. The raw trips are
        # above; this is each page's OWN computed output, per month, so the divergence and its inputs
        # (energy, km, trip count, the cost breakdown) sit in the pack instead of being reproduced off
        # a screenshot. Best-effort per part: one card that will not compute must not cost the rest.
        _pages: dict = {"note": "each page's own monthly figures — compare kwh_100km across them"}
        try:
            # The Statistics PAGE's own function (year→month→day, avg_efficiency built from
            # efficiency_kwh_100km) — NOT get_monthly_stats, which nothing renders.
            _pages["statistics_page"] = db_reader.get_stats_grouped()
        except Exception:  # noqa: BLE001
            _pages["statistics_page"] = None
        _tc: dict = {}
        try:
            for _yr in (_pages.get("statistics_page") or []):
                for _mkey in (_yr.get("months") or {}):
                    try:
                        _y, _mo = (int(x) for x in str(_mkey).split("-")[:2])
                        _tc[_mkey] = db_reader.get_trips_calendar_month(_y, _mo).get("total")
                    except Exception:  # noqa: BLE001
                        pass
        except Exception:  # noqa: BLE001
            pass
        _pages["trips_page"] = _tc
        try:
            _pages["monthly_report"] = db_reader._collect_monthly_buckets()
        except Exception:  # noqa: BLE001
            _pages["monthly_report"] = None
        try:
            _rf = ((db_reader.reev_total_consumption() or {}).get("total_fuel_l")
                   if db_reader.is_reev_car() else None)
            _pages["cost_card"] = db_reader.cost_per_100km(_rf)
        except Exception:  # noqa: BLE001
            _pages["cost_card"] = None
        z.writestr("page_stats.json", json.dumps(_pages, indent=2, default=str))
        mark("fuel_and_page_statistics")
        # Cloud consumption probe: UNMAPPED raw responses (getEC 24h/7d + 6-week rank), so a REEV's
        # fuel/L-100km field surfaces even though the BEV mapping ignores it. Best-effort: a cloud
        # hiccup must not fail the export.
        cloud = None
        try:
            cloud = command_client.get_consumption_probe_raw()
        except Exception:  # noqa: BLE001
            cloud = None
        if cloud:
            import re as _re
            cp = json.dumps(cloud, indent=2, ensure_ascii=False)
            cp = _re.sub(r"LFZ[A-Z0-9]{12,}", "<VIN>", cp)  # defensive: responses carry no VIN, but scrub anyway
            z.writestr("cloud_probes.json", cp)
        mark("cloud_probes")
        # The charges, and what the behaviour settings are set to — both lifted from the
        # diagnostics bundle, which already writes them redacted (no coordinates, no location name,
        # no free text) and has a test holding that promise.
        #
        # They were missing and it cost us twice. @pdifeo's beta #30 opens with "Ricarica e poi
        # ritorno alla base" and his bundle carried 96,987 signal rows, 98 trips and not one charge
        # — the half of the day he wrote about first. And beta #29 (@michapr) was ENTIRELY about a
        # charge recorded as two: answering it meant asking him for a second, different file.
        # The settings for the same reason a day later: #250 turned out to be ten lines of them (a
        # 13.5 A detection floor on a car charging at 13), and without them we would have hunted a
        # defect that was not there.
        #
        # Cheap by any measure: 20-40 charge rows over a fortnight, against a raw-signal log that is
        # 98% of the payload.
        try:
            z.writestr("charges.txt", diagnostics._charges_section())
        except Exception:  # noqa: BLE001 — a bundle must never fail on one section
            pass
        try:
            z.writestr("settings.txt", diagnostics._advanced_settings_section())
        except Exception:  # noqa: BLE001
            pass
        # And then the WHOLE diagnostics report, because picking sections in advance decides which
        # questions a tester is allowed to have answered — and we got that call wrong a third time.
        #
        # Beta #13 (@ebagnoli, 21/08/26): he was told his "Auto-assign Home" was off. It is not in
        # this bundle at all — `settings.txt` is the ten behaviour settings; the wallbox block lives
        # in _cost_wallbox_section(), which only the diagnostics bundle carries. So the claim was
        # INFERRED from his charge rows and published to him as a reading. He corrected us.
        #
        # The two blocks above were each lifted across after costing us exactly this, one at a time.
        # The report is a few hundred KB of text against a raw-signal log that is 98% of the payload,
        # it is redacted and public-shareable by build_bundle's own contract (VIN masked, GPS
        # stripped, no free text), and this bundle is sealed to our key on top of that. There is no
        # reason left to send anything less than all of it.
        try:
            try:
                _fresh = command_client.get_fresh_signals()
            except Exception:  # noqa: BLE001 — the car may be asleep; the rest of the report stands
                _fresh = None
            z.writestr("diagnostics.txt", diagnostics.build_bundle(MATE_VERSION, signals=_fresh))
        except Exception:  # noqa: BLE001
            pass
        mark("diagnostics")
        try:
            _charge_count = len(db_reader.get_charges(limit=1_000_000))
        except Exception:  # noqa: BLE001
            _charge_count = None
        z.writestr("meta.json", json.dumps({
            "mate_version": MATE_VERSION,
            "charges": _charge_count,
            "car_type": (db_reader.get_vehicle()[0] or {}).get("car_type"),
            "is_reev": "1" if db_reader.is_reev_car() else "0",
            "signal_rows": len(rows), "logbook_notes": len(logbook),
            "cloud_probes": bool(cloud),
            "redacted_signals": sorted(research.REDACT_SIGNALS),
            # Said here so the answer to "how much of this history has a getEC reading" is in the
            # bundle rather than something we work out and then have to be believed about.
            "trips": len(trips),
            "trips_with_ec_kwh": sum(1 for t in trips if t.get("ec_kwh") is not None),
            "trip_fields": list(_RESEARCH_TRIP_FIELDS),
            "fuel_purchases": len(fuels),
            "fuel_fields": list(_RESEARCH_FUEL_FIELDS),
            "stage_seconds": timings,
        }, indent=2))
    encrypted = research.encrypt_bundle(buf.getvalue())
    mark("archive_and_encryption")
    fname = f"mate-beta-bundle-{int(time.time())}.matebeta"
    return Response(encrypted, media_type="application/octet-stream",
                    headers={"Content-Disposition": f'attachment; filename="{fname}"'})






def _fuel_blocked() -> bool:
    """Capability gate, mirroring reev_page: a car with no tank must never reach fuel data, on any
    build. Applied to the page AND the nine write endpoints — a gate on the page alone would leave
    the POSTs open. The BetaTester build was the second half of this test until 4.7.0; it came off
    when the litres were calibrated against a drive the owner can read in the official app."""
    return not db_reader.is_reev_car()


def _fuel_local_to_utc(ts_str: str) -> str:
    """A <input type=datetime-local> value ('YYYY-MM-DDTHH:MM', naive LOCAL) → UTC ISO for storage, so
    a refuel sits on the same UTC timeline as trips/positions (the WAC orders by it). Blank/garbage → now."""
    from datetime import datetime, timezone
    try:
        dt = datetime.fromisoformat(ts_str)
    except (ValueError, TypeError):
        return datetime.now(timezone.utc).isoformat()
    if dt.tzinfo is None:
        _tz = db_reader._local_tz()
        dt = dt.replace(tzinfo=_tz) if _tz else dt.astimezone()
    return dt.astimezone(timezone.utc).isoformat()


def _fuel_ctx(request: Request, month: str = ""):
    """Shared context for the Rifornimenti page + its HTMX partials: the refuel log and the live tank
    state (level from the car's fuel %, blended €/L from the fuel WAC)."""
    from datetime import datetime, timezone
    vehicle, _ = db_reader.get_vehicle()
    vid = vehicle["id"] if vehicle else None
    # Look for refuels the car's own gauge already recorded (beta #14 @gm27271). Incremental after
    # the first pass, so this costs nothing on a page that is opened often; the first pass is the
    # expensive one and it is also the valuable one — it finds the fills from before the feature.
    db_reader.scan_fuel_refuels(vid)
    detected = db_reader.list_fuel_detected(vid)
    for d in detected:
        for key, src in (("ts_local", "ts"), ("ts_from_local", "ts_from")):
            _ld = db_reader._local_dt(d.get(src))
            d[key] = _ld.strftime("%d/%m/%Y %H:%M") if _ld else (d.get(src) or "")
    purchases = db_reader.list_fuel_purchases()
    for p in purchases:                       # localise the timestamp for display (DB is UTC)
        _ld = db_reader._local_dt(p.get("ts"))
        p["ts_local"] = _ld.strftime("%d/%m/%Y %H:%M") if _ld else (p.get("ts") or "")
    fuel_pct = db_reader.latest_fuel_pct(vid)
    # Litres the car counted itself (3263) when it reports them; otherwise the tank % against the
    # model's capacity — which is where a C10 used to read 5 % high off a 50 L assumption.
    liters = db_reader.latest_fuel_liters(vid)
    if liters is None and fuel_pct is not None:
        liters = fuel_pct / 100.0 * db_reader.reev_tank_l()
    liters = round(liters, 1) if liters is not None else None
    blend = db_reader.fuel_blended_price_at(vid, datetime.now(timezone.utc).isoformat()) if vid is not None else None
    tank = {"fuel_pct": fuel_pct, "liters": liters,
            "eur_per_l": round(blend, 3) if blend else None,
            "value": round(liters * blend, 2) if (liters and blend) else None}
    now_local = datetime.now(timezone.utc).astimezone(db_reader._local_tz()).strftime("%Y-%m-%dT%H:%M")
    cal_year, cal_month = _page_month(month)
    return _ctx(page="fuel", vehicle=vehicle, purchases=purchases, tank=tank, now_local=now_local,
                detected=detected, cal_year=cal_year, cal_month=cal_month,
                # drawn, not fetched — see _charges_calendar_ctx (#240). The page still redraws
                # it on `fuelChanged`, which is what refreshes it after an entry is added or deleted.
                calendar_html=_fuel_calendar_html(cal_year, cal_month))




















def _maint_ctx(request: Request, error: str = ""):
    """Shared context for the maintenance page + its HTMX partial responses."""
    from datetime import date
    vehicle, _ = db_reader.get_vehicle()
    lang = db_reader.get_language()
    status = db_reader.get_latest_status() or {}
    vid = (vehicle or {}).get("id")
    if vid is not None:
        maintenance.convert_tyre_days(vid, date.today())   # 5.0.0's two fixed days → entries, once
    data = maintenance.compute(vehicle, status.get("odometer_km"), lang)
    return _ctx(page="maintenance", vehicle=vehicle, maint=data,
                tyres=maintenance.tyre_view(vid, lang), registry=maintenance.events_view(vid, lang),
                event_kinds=maintenance.EVENT_KINDS, registry_error=error,
                dist_unit=units.dist_unit(units.get_unit_system()),
                m=maintenance.chrome(lang), today=date.today().isoformat())






def _form_number(raw) -> "float | None":
    """A number typed in a form, comma or dot as the decimal mark; blank or not a number → None."""
    raw = (raw or "").strip().replace(",", ".")
    try:
        return float(raw) if raw else None
    except ValueError:
        return None














# The pages a "←" may lead back to, by the path of the address the page passed as `back`, and what the
# link reads. Nothing else is taken, so the parameter cannot lead out of Mate.
_BACK_PAGES = (
    (re.compile(r"events"), "back_events"),
    (re.compile(r"\."), "back_overview"),
    (re.compile(r"trips/[0-9]+"), "back_to_trip"),
    (re.compile(r"trips/[0-9]+/similar"), "back_similar"),
    (re.compile(r"map"), "back_map"),
    (re.compile(r"trips"), "back_trips"),
)


def _back_link(back: str) -> dict | None:
    """Where the page's "←" leads when the page it was opened from passed its own address as `back`: that
    address, under the page's label. None for an address that is not one of the pages above."""
    path = re.split(r"[?#]", back, maxsplit=1)[0]
    label = next((label for page, label in _BACK_PAGES if page.fullmatch(path)), None)
    return {"href": back, "label": label} if label else None


def _events_ctx(flt, request: Request, part: int = 0, version: str | None = None) -> dict:
    """What events.html and its list partials render: the `part` of the list for `flt`, the
    filter's state so the pills and fields show what the URL asked for, and the list's own URL,
    without the part, for its links and for loading the next part."""
    lang = db_reader.get_language()
    query = urlencode([(k, v) for k, v in request.query_params.multi_items() if k not in ("part", "v")])
    return {"flt": flt, "back": "events" + (f"?{query}" if query else ""), "query": query,
            "part_query": f"{query}&" if query else "",
            "ev": db_reader.get_events_grouped(flt, i18n.get_t(lang), lang, part=part, asked=version),
            "groups": db_reader.EVENT_GROUPS, "group_icons": db_reader.EVENT_GROUP_ICONS,
            "group_colors": db_reader.EVENT_GROUP_COLORS, "group_of": db_reader.EVENT_GROUP_OF,
            "icons": db_reader.EVENT_ICONS, "ranges": db_reader.EVENT_RANGES,
            "default_range": db_reader.EVENTS_DEFAULT_RANGE, "fmt_dur": _fmt_dur}






# Comfort tiles to display: (comfort_state key, capability feature that gates it, i18n label, icon).
# Seats are shown per-side (driver/passenger), mirrors per-side (left/right); gating is at the
# feature level (e.g. both seat-heat tiles hide together if seat_heat is broken on this car).
_COMFORT_ROWS = (
    # (comfort_state key, gating feature, i18n label, icon kind, accent)
    ("seat_heat_driver",     "seat_heat",     "comfort_seat_heat_driver",     "seat_heat", "heat"),
    ("seat_heat_passenger",  "seat_heat",     "comfort_seat_heat_passenger",  "seat_heat", "heat"),
    ("seat_vent_driver",     "seat_vent",     "comfort_seat_vent_driver",     "seat_vent", "vent"),
    ("seat_vent_passenger",  "seat_vent",     "comfort_seat_vent_passenger",  "seat_vent", "vent"),
    ("mirror_heat_left",     "mirror_heat",   "comfort_mirror_heat_left",     "mirror",    "heat"),
    ("mirror_heat_right",    "mirror_heat",   "comfort_mirror_heat_right",     "mirror",    "heat"),
    ("steering_heat",        "steering_heat", "comfort_steering_heat",        "steering",  "heat"),  # last → mirrors stay paired on mobile
)

# Comfort rows controllable as a simple on/off toggle (mirrors — no level on the car).
# skey -> (gating command feature, on-command key, off-command key). Both mirror tiles share the
# single mirror command. Seats and the steering wheel are handled separately (level sliders).
_COMFORT_TOGGLE = {
    "mirror_heat_left":  ("mirror_heat_cmd",   "mirror_heat_on",   "mirror_heat_off"),
    "mirror_heat_right": ("mirror_heat_cmd",   "mirror_heat_on",   "mirror_heat_off"),
}


def _comfort_rows(vin, car_type=""):
    """Read-only comfort STATE sensors for the Commands page. The poller writes the live
    values to settings as `comfort_state_<vin>`; we show only the ones not confirmed broken
    on this car (the remote command may be broken even when the state sensor works), and drop
    what this model physically lacks (e.g. T03 has no ventilated seats — MODEL_ABSENT)."""
    if not vin:
        return []
    raw = db_reader.get_setting(f"comfort_state_{vin.lower()}", "")
    try:
        state = json.loads(raw) if raw else {}
    except ValueError:
        state = {}
    rows = []
    for skey, feat, label_key, icon, accent in _COMFORT_ROWS:
        if not capability_profile.is_shown(vin, feat, car_type=car_type):
            continue
        v = int(state.get(skey) or 0)
        row = {"icon": icon, "accent": accent, "label_key": label_key, "value": v,
               "on": v > 0, "control": None, "skey": skey}
        # Seats → level slider (0–3); steering/mirror → on/off toggle. Gated by the command capability.
        if skey.startswith("seat_"):
            _, func, side = skey.split("_", 2)        # func: heat|vent, side: driver|passenger
            if capability_profile.is_shown(vin, f"seat_{func}_cmd", car_type=car_type):
                row.update(control="slider", func=func,
                           position=("driver" if side == "driver" else "copilot"))
        elif skey == "steering_heat":
            # 1816 on a B10 from software 3.41.30: 0 off, 1 level I, 2 level II, 3 level II switched on remotely.
            row.update(value=min(v, 2), remote=(v == 3))
            if capability_profile.is_shown(vin, "steering_heat_cmd", car_type=car_type):
                row.update(control="steering", cmd_on="steering_heat_on", cmd_off="steering_heat_off")
        elif skey in _COMFORT_TOGGLE:
            cfeat, cmd_on, cmd_off = _COMFORT_TOGGLE[skey]
            if capability_profile.is_shown(vin, cfeat, car_type=car_type):
                row.update(control="toggle", cmd_on=cmd_on, cmd_off=cmd_off)
        rows.append(row)
    return rows


# Optimistic comfort state: comfort_state is otherwise only written at poll time (~30 s), so the
# cmd-grid auto-refresh (5–15 s after a command) re-rendered comfort controls with the OLD value,
# making them appear to "revert". After a web comfort command we merge the expected sensor values
# so the refresh shows the action immediately; the next poll overwrites with the real values.
_COMFORT_CMD_OPTIMISTIC = {
    "steering_heat_on":  {"steering_heat": 3},   # what 1816 reads after a remote "on" (see _comfort_rows)
    "steering_heat_off": {"steering_heat": 0},
    "mirror_heat_on":    {"mirror_heat_left": 1, "mirror_heat_right": 1},
    "mirror_heat_off":   {"mirror_heat_left": 0, "mirror_heat_right": 0},
}


def _optimistic_comfort(vin, updates):
    if not vin or not updates:
        return
    key = f"comfort_state_{vin.lower()}"
    try:
        cur = json.loads(db_reader.get_setting(key, "") or "{}")
    except ValueError:
        cur = {}
    cur.update(updates)
    db_reader.set_setting(key, json.dumps(cur, separators=(",", ":")))


def _wins_pct() -> int:
    """Last commanded window position % (the slider reflects what was SET, not open/closed — the
    B10 can't report its real window position)."""
    try:
        return max(0, min(int(db_reader.get_setting("windows_cmd_pct", "0") or 0), 100))
    except (TypeError, ValueError):
        return 0


# The %-stops a car actually ACTUATES. The B10 ignores everything except these (empirically
# 0/2/5/10 native = 0/20/50/100% — #62), so its slider snaps to 4 discrete stops; continuous
# models (T03) get the full 0–100 range. Add a model here as its valid stops are confirmed on-car.
# C10 = "exactly like the B10" (kerniger / leapmotor-ha disc. #47: native 5 → ~50%, 50/100 ignored);
# B05 shares the B10 platform → same discrete steps. Mirroring the B10 stops keeps their sliders on
# the values that move the windows — a continuous slider would let them pick an ignored native (e.g. 3).
_WINDOWS_STOPS = {"B10": [0, 20, 50, 100], "C10": [0, 20, 50, 100], "B05": [0, 20, 50, 100]}
def _wins_stops() -> list:
    vehicle, _ = db_reader.get_vehicle()
    ct = ((vehicle or {}).get("car_type") or "").upper()
    return _WINDOWS_STOPS.get(ct, list(range(0, 101)))
def _wins_idx(stops, pct) -> int:
    """Slider index of the stop nearest the last commanded %."""
    return min(range(len(stops)), key=lambda i: abs(stops[i] - pct)) if stops else 0
def _wins_ctx() -> dict:
    stops = _wins_stops()
    pct = _wins_pct()
    return {"wins_pct": pct, "wins_stops": stops, "wins_idx": _wins_idx(stops, pct)}




def _parse_vehicle_status(sig: dict, vin: str | None = None, cmd_pct: int | None = None) -> dict:
    """Parse tyres / doors / windows / temps from a fresh signal dict (live, not DB). `vin` gates
    the per-car window-% fallback against its capability profile (#62). `cmd_pct` = the last
    position WE commanded — used as the window-opening % on cars whose % sensor is dead (B10), shown
    only for windows the open/closed flag confirms open."""
    def f(k):
        try: return float(sig.get(k)) if sig.get(k) is not None else None
        except (TypeError, ValueError): return None
    def i(k):
        try: return int(float(sig.get(k))) if sig.get(k) is not None else None
        except (TypeError, ValueError): return None
    def bar(k):
        v = f(k)
        return (round(v, 2) if 0 < v < 10 else round(v / 100.0, 2)) if v is not None else None
    def is_open(k):
        v = i(k); return None if v is None else (v != 0)
    # The open/closed flags (1693-1696) work on the B10 but are DEAD on the T03 (stay 0 even when
    # open); the position % (3727/3728/1879/1880) is the opposite — live on the T03, dead/garbage on
    # the B10 (#62). Fall back to the % ONLY where it isn't a known-broken sensor for this car (per
    # the capability profile), otherwise the B10's dead-but-noisy % false-positives every window.
    active_region = get_region(db_reader.DB_PATH)
    use_pct = bool(vin) and capability_profile.is_shown(vin, "windows_pct")
    # Per-window open via the shared flag-OR-position-% helper (#62), returning [FL, FR, RL, RR].
    # The Overview tile, Commands grid and command-confirm now use the same helper, so they agree.
    win = capability_profile.window_open_states(sig, use_pct, region=active_region)
    def win_pct(state_k, pct_k):
        # Real sensor where trusted (T03); else fall back to the last commanded % — but only for a
        # window the flag reports OPEN (any non-zero flag; the B10 reports 2 when open, see
        # window_open_states), so a shut window (flag 0) never shows a stale number.
        if use_pct:
            return i(pct_k)
        return cmd_pct if (cmd_pct and (i(state_k) or 0) != 0) else None
    return {
        # Wheel→signal mapping corrected from a TWO-B10 vs official-app cross-check (GitHub #32:
        # the UK reporter's car + Silvio's IT car, both showing 280 kPa at the rear-right):
        # pressures map ascending 2646=FL/2653=FR/2660=RL/2667=RR (the order older third-party docs gave was
        # wrong). The alarm flags do NOT move with them: the old SDK, leapmotor-ha and ioBroker all
        # pair them as 2641=FL/2648=FR/2655=RL/2662=RR; that check did not cover them (no alarm was on).
        "tyres": {
            "fl": {"bar": bar("2646"), "low": i("2641") == 1},
            "fr": {"bar": bar("2653"), "low": i("2648") == 1},
            "rl": {"bar": bar("2660"), "low": i("2655") == 1},
            "rr": {"bar": bar("2667"), "low": i("2662") == 1},
        },
        "doors": {
            "driver":     is_open("1277"), "passenger": is_open("1278"),
            "rear_left":  is_open("1279"), "rear_right": is_open("1280"),
            "trunk":      is_open("1281"),
        },
        "windows": {
            "fl": win[0], "fr": win[1],
            "rl": win[2], "rr": win[3],
            # Opening % per window: the real sensor on the T03, the last commanded position on the
            # B10 (its sensor is dead) — shown only for windows the flag confirms open.
            "fl_pct": win_pct("1693", "644" if active_region == REGION_CN else "3727"),
            "fr_pct": win_pct("1694", "865" if active_region == REGION_CN else "3728"),
            "rl_pct": win_pct("1695", "645" if active_region == REGION_CN else "1879"),
            "rr_pct": win_pct("1696", "866" if active_region == REGION_CN else "1880"),
            "sunshade": is_open("1724"), "sunshade_pct": i("1724"),
        },
        "temps": {"battery": f("1182"), "cabin": f("1349")},  # no ambient-temp signal exists
        # Climate panel — signals validated on-car 2026-06-20: base mode 3713 (0 auto/1 cool/3 heat/
        # 4 vent), fan level 1941 (acAirVolume, up to the car's top speed; holds last level when off),
        # recirculation 1943.
        "climate": {
            "on": is_open("1938"),
            "mode": {0: "auto", 1: "cool", 3: "heat", 4: "vent"}.get(i("3713")),
            "fan": (i("1941") or None),
            "recirc": (i("1943") == 1) if i("1943") is not None else None,
            "target": f("2183"),
        },
    }
























def _mqtt_collision():
    """What the poller recorded the last time it heard another Mate on our topic prefix, or None.

    Kept as a setting rather than passed in memory because the two live in different processes: the
    poller is the one holding the broker connection, the web layer is the one with a page to say it
    on. Stale entries clear themselves — the poller rewrites this only while it is still hearing the
    other install, and it stops being shown once that install is gone or has moved off."""
    from datetime import datetime, timezone   # module-scope import: this file has none
    raw = db_reader.get_setting("mqtt_collision", "")
    if not raw or db_reader.get_setting("mqtt_enabled", "0") != "1":
        return None
    try:
        out = json.loads(raw)
    except (ValueError, TypeError):
        return None
    # Only while it is still true: the poller stamps every sighting, and one older than a few poll
    # cycles means nobody is colliding with us any more.
    try:
        seen = datetime.fromisoformat(out.get("at", ""))
        if (datetime.now(timezone.utc) - seen).total_seconds() > 3600:
            return None
    except (ValueError, TypeError):
        return None
    return out














def _ha_test_html() -> str:
    """Small inline status snippet for the HA connection test.

    htmx swaps this into Settings on every load once a token is saved, and it carries text that
    came back from whatever answers at the configured URL — so that text is escaped, always. A
    raw page here once replaced the whole Settings view with HA's own shell (#294)."""
    from html import escape as _esc
    if os.environ.get("SUPERVISOR_TOKEN"):
        src = "Supervisor (add-on)"
    else:
        src = "URL + token"
    res = ha_client.test_connection()
    if res.get("ok"):
        return (f'<span style="color:#22c55e;font-size:13px">✓ Connected via {src}'
                f' — {_esc(str(res.get("message", "API running")))}</span>')
    err = res.get("error", "unknown")
    if err == "not_configured":
        return '<span style="color:#64748b;font-size:13px">Enter the HA URL and token, then test</span>'
    return f'<span style="color:#f87171;font-size:13px">✗ {_esc(str(err))}</span>'
























# ── Wallbox saved profiles ───────────────────────────────────────────────────

def _get_wallbox_profiles() -> list:
    raw = db_reader.get_setting("wallbox_profiles", "[]")
    try:
        profiles = json.loads(raw)
        if not isinstance(profiles, list):
            return []
        return profiles
    except (ValueError, TypeError):
        return []


def _set_wallbox_profiles(profiles: list) -> None:
    db_reader.set_setting("wallbox_profiles", json.dumps(profiles, separators=(",", ":")))












def _wallbox_sessions_grouped() -> list:
    """Charges-with-power nested year → month → day, each session carrying the
    AC-vs-DC kWh comparison; node totals + efficiency rolled up."""
    from collections import OrderedDict
    lang = db_reader.get_language()
    years: "OrderedDict" = OrderedDict()
    # ⚠️ `_wallbox_home_charges_raw`, not `charges_with_power`: the latter carries no
    # `ac_energy_kwh` at all and stops at the newest 30, which made a "history" tree quietly
    # partial. Same source as the calendar and the tiles, so the whole page speaks with one voice.
    rows = db_reader._wallbox_home_charges_raw()
    for r in rows:
        dt = db_reader._local_dt(r["started_at"])
        if dt is None:
            continue
        # From the stored columns. This used to be one Home Assistant history fetch per session —
        # for every session in the whole history, on every open of this list (#229).
        sess = {"id": r["id"], "time": dt.strftime("%H:%M"),
                **db_reader.wallbox_session_energy(r)}
        yr, mo, day = dt.strftime("%Y"), i18n.fmt_month_year(lang, dt), i18n.fmt_day_month_year(lang, dt)
        Y = years.setdefault(yr, {"label": yr, "_rows": [], "months": OrderedDict()})
        M = Y["months"].setdefault(mo, {"label": mo, "_rows": [], "days": OrderedDict()})
        D = M["days"].setdefault(day, {"label": day, "_rows": [], "sessions": []})
        D["sessions"].append(sess)
        for node in (Y, M, D):
            node["_rows"].append(r)

    # Rolled up through the SAME helper as everything else, so a charge missing its meter figure is
    # skipped on both sides of the ratio here too — it used to add its battery kWh alone.
    def _seal(n):
        n.update({k: v for k, v in db_reader.wallbox_ac_dc_totals(n.pop("_rows")).items()
                  if k in ("ac", "dc", "eff")})
    trees = list(years.values())
    for Y in trees:
        for M in Y["months"].values():
            for D in M["days"].values():
                _seal(D)
            _seal(M)
        _seal(Y)
    return trees




def _wallbox_day_sessions(year: int, month: int, day: int) -> list:
    """A day's sessions with their AC/DC comparison — straight off the stored columns.

    It used to fetch Home Assistant's history for each session on every click and integrate the
    power sensor, while the meter's own kWh sat on the charge row (#229). Same numbers as the tiles
    and the month strip on the same page now, which they were not before."""
    return db_reader.get_wallbox_calendar_day(year, month, day)


def _wallbox_calendar_ctx(year: int, month: int, open_day: int = 0) -> dict:
    """Wallbox 'calendar' Month view — day totals from the ALREADY-STORED charge columns; the day
    drawer computes each session's precise AC/DC comparison lazily on click (see
    wallbox_calendar_day below), so opening the page never fires a Home Assistant history request
    per session like the old full accordion did. Split from its Response so the page can draw the
    grid on first paint (#240)."""
    import calendar as calmod
    from datetime import date
    today = db_reader.today_local()
    year, month = year or today.year, month or today.month
    month = max(1, min(12, month))
    cal = db_reader.get_wallbox_calendar_month(year, month)
    weeks = []
    for week in calmod.Calendar(firstweekday=0).monthdayscalendar(year, month):
        row = []
        for day in week:
            row.append(None if day == 0 else {
                "day": day, **cal["days"].get(day, {"count": 0, "ac": 0.0, "dc": 0.0, "eff": None})})
        weeks.append(row)
    prev_year, prev_month = (year - 1, 12) if month == 1 else (year, month - 1)
    next_year, next_month = (year + 1, 1) if month == 12 else (year, month + 1)
    lang = db_reader.get_language()
    ctx = {
        "t": i18n.get_t(lang), "year": year, "month": month, "weeks": weeks, "total": cal["total"],
        "month_label": i18n.fmt_month_year(lang, date(year, month, 1)),
        "weekday_abbrs": i18n.weekday_abbrs(lang),
        "prev_year": prev_year, "prev_month": prev_month,
        "next_year": next_year, "next_month": next_month,
        "today": today,
    }
    if open_day and open_day in cal["days"]:
        ctx["open_day"] = open_day     # so the grid can ring the day the drawer is showing
        ctx["open_day_sessions"] = _wallbox_day_sessions(year, month, open_day)
        ctx["open_day_label"] = i18n.fmt_day_month_year(lang, date(year, month, open_day))
    return ctx












def _wallbox_totals() -> dict:
    """Lifetime AC delivered vs DC into battery, from the columns the poller stored.

    Until #229 this integrated the wallbox POWER sensor's Home Assistant history for every session
    on every page load — code from 3 June, when `ac_energy_kwh` did not exist and that was the only
    way to know the wall's kWh. The column arrived on 9 June and nobody moved these tiles onto it,
    so from 26 July (when the calendar below was built on the column) the same page answered twice:
    @Wartopia saw 141.5 % on top and 92.5 % underneath, with seven perfectly sane charges.

    Same helper as the calendar now, so the two cannot disagree again. No cloud call, no HA call —
    the number was written down when the energy flowed.
    """
    return db_reader.wallbox_ac_dc_totals(db_reader._wallbox_home_charges_raw())






# ── Charge type update (HTMX) ────────────────────────────────────────────────























def _wallbox_overlay(curve: dict, home: bool) -> list | None:
    """Wallbox power as Mate kept it, held onto the car curve's timestamps,
    so it overlays the car's DC power on the same axis. None when none was kept.
    Only a charge at home gets the overlay — on a public/away charge the home wallbox
    is irrelevant (and could even be charging another car); the caller says which it is."""
    times = curve.get("times") or []
    wallbox_on = db_reader.get_setting("wallbox_enabled", "0") == "1"
    if not wallbox_on or not times or not home:
        return None
    hist = db_reader.wallbox_power_samples(times[0], times[-1])
    if not hist:
        return None
    out = ha_client.step_hold(times, hist)
    return out if any(v is not None for v in out) else None


def _typed_charge_payload(form) -> tuple[dict | None, str | None]:
    """The fields a TYPED-IN charge is made of, read once for both forms that write one — the "add a
    past charge" form and the #188 edit form. Returns (payload, None), or (None, the key of the message
    that says why not): two callers, one answer on what a comma decimal, a blank cost or an
    out-of-range SoC mean, so the pair can't drift.

    The wall clock is anchored here too: a time the user typed means nothing until it's tied to a
    zone, and everything the DB holds is UTC (#181)."""
    def _num(name):
        raw = str(form.get(name, "") or "").strip().replace(",", ".")
        try:
            return float(raw) if raw else None
        except ValueError:
            return None

    def _soc(name):
        v = _num(name)
        return v if (v is not None and 0 <= v <= 100) else None

    date = (form.get("date") or "").strip()
    time_ = (form.get("time") or "").strip() or "12:00"        # noon default → no day-shift on display
    energy = _num("energy") or 0.0
    if not date or energy <= 0:
        return None, "manual_charge_required"

    end_date = (form.get("end_date") or "").strip()
    end_time = (form.get("end_time") or "").strip()
    start_text = f"{date}T{time_}:00"
    end_text = f"{end_date or date}T{end_time or time_}:00" if (end_date or end_time) else None
    # #451 (@ebagnoli): a browser's date box takes a year of five digits, and 72026-03-20 was stored as
    # typed — local_to_utc_iso hands back what it cannot read — and then sorted after every real date,
    # the Overview's last charge for good. A date that cannot be read is refused, as the CSV import does.
    from datetime import datetime
    for text in (start_text, end_text):
        if text is None:
            continue
        try:
            datetime.fromisoformat(text)
        except ValueError:
            return None, "manual_charge_bad_date"
    ended_at = db_reader.local_to_utc_iso(end_text) if end_text else None

    started_at = db_reader.local_to_utc_iso(start_text)
    # An end before the start is a typo, not a negative charge: drop it rather than store a span
    # that would come back as a negative duration everywhere it's summed.
    if ended_at and ended_at <= started_at:
        ended_at = None
    # #237 — the car's total distance at that charge, typed in the reader's OWN unit and stored in
    # km like every distance in the database. It is the only way kilometres can ever reach a charge
    # from before Mate was installed: no poll of it was ever made, and nothing here can invent them.
    odo = _num("odometer")
    return {
        "started_at": started_at,
        "ended_at": ended_at,
        "energy_kwh": energy,
        "cost": _num("cost"),
        "charge_type": (form.get("charge_type") or "AC").strip().upper(),
        "start_soc": _soc("start_soc"),
        "end_soc": _soc("end_soc"),
        "odometer_km": units.dist_to_km(odo) if odo and odo > 0 else None,
    }, None








@app.get("/api/charges/import-template.csv")
async def charges_import_template():
    """The empty, self-documenting CSV the user fills in and re-imports (idea from #111)."""
    import charge_import
    return Response(
        charge_import.TEMPLATE,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="leapmotor-mate-charges-template.csv"'},
    )






def _charge_facts(curve: dict) -> dict:
    """The line above a charge's chart, from the chart's own readings: the battery's temperature at the
    first and the last reading, the outside temperature's lowest and highest, and the average of the power
    readings, weighted by time, along the stretches the chart draws its power line (a merged charge's over
    all its pieces): energy and time come from the same readings, so neither a pause nor a stretch without
    readings counts."""
    from itertools import pairwise
    battery = [v for v in curve.get("battery_temp") or [] if v is not None]
    outside = [v for v in curve.get("outside_temp") or [] if v is not None]
    runs = _curve_runs(curve.get("times") or [], [p or None for p in curve.get("power") or []])
    steps = [step for run in runs for step in pairwise(run)]
    secs = sum(b[0] - a[0] for a, b in steps)
    kw_secs = sum((b[0] - a[0]) * (a[1] + b[1]) / 2 for a, b in steps)
    return {"battery_temp": (battery[0], battery[-1]) if battery else None,
            "outside_temp": (min(outside), max(outside)) if outside else None,
            "avg_kw": kw_secs / secs if secs > 0 else None}
























def _key_test_html(label: str, ok: bool, reason: "str | None", t) -> str:
    if ok:
        return f'<span style="color:#22c55e;font-size:13px">🟢 {label}: {t("charger_locator_key_ok")}</span>'
    msg = t("charger_locator_key_invalid") if reason == "invalid_key" else t("charger_locator_key_error")
    return f'<span style="color:#ef4444;font-size:13px">🔴 {label}: {msg}</span>'














def _csv_response(rows: list, filename: str) -> Response:
    """Rows can carry different key sets — e.g. get_trips()'s "segment_ids" only appears on
    merged trips — and csv.DictWriter crashes (500) the moment a later row has a key the
    FIRST row's fieldnames didn't cover. Union every row's keys instead, in first-seen
    order, and drop list/dict-typed values (segment_ids is internal merge bookkeeping, not
    something a CSV export needs — and would otherwise show as a raw Python repr).

    "Droppable" is decided over EVERY row before any column is chosen, because a key can be a list
    on one row and a scalar on another. Judging it row by row would let the scalar occurrence admit
    the column and the list occurrence then print as `[2, 3]` — the raw repr this exists to avoid,
    reappearing through the same door the crash came from."""
    import csv, io
    buf = io.StringIO()
    if rows:
        drop = {k for r in rows for k, v in r.items() if isinstance(v, (list, dict))}
        fieldnames = []
        for r in rows:
            for k in r:
                if k not in fieldnames and k not in drop:
                    fieldnames.append(k)
        clean_rows = [{k: _csv_safe(v) for k, v in r.items() if k in fieldnames} for r in rows]
        w = csv.DictWriter(buf, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(clean_rows)
    return Response(buf.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})


def _csv_safe(v):
    """Neutralise a spreadsheet formula in a TEXT cell, leaving everything else untouched.

    A cell beginning `=`, `+`, `-` or `@` is a formula to Excel, LibreOffice and Sheets, so opening
    an export can run what the text says. Not merely the owner's own notes: `location_name` comes
    from OpenStreetMap and Open Charge Map, which anybody can edit, and an export is exactly the
    file that gets mailed to somebody else when a charge looks wrong.

    Strings only. A numeric column may legitimately start with a minus, and prefixing that would
    turn a number into text in every spreadsheet that opens it — trading a rare attack for a
    certain defect. The apostrophe is the standard neutralisation: the text itself survives intact
    and displays unchanged, it just stops being executable."""
    return f"'{v}" if isinstance(v, str) and v[:1] in ("=", "+", "-", "@") else v


@app.get("/api/export/trips.csv")
async def export_trips_csv():
    trips = db_reader.get_trips(limit=1_000_000)
    db_reader.trip_places(trips)                     # start_place, end_place: the note no longer holds them
    for t in trips:
        for key in ("search_text", "start_place_osm", "end_place_osm", "start_place_charging", "end_place_charging"):
            t.pop(key, None)
    return _csv_response(trips, "leapmotor-mate-trips.csv")


@app.get("/api/export/charges.csv")
async def export_charges_csv():
    charges = db_reader.get_charges(limit=1_000_000)
    db_reader.charge_places(charges)                 # place as its card names it; the address, also beside a station
    for c in charges:
        for key in ("search_text", "place_osm", "place_charging", "address_osm", "gps_fix", "address_found"):
            c.pop(key, None)
    return _csv_response(charges, "leapmotor-mate-charges.csv")


@app.get("/trips/{trip_id}/route.gpx")
async def export_trip_gpx(trip_id: int):
    import xml.sax.saxutils as su
    pts = db_reader.get_trip_track(trip_id)
    trip = db_reader.get_trip_detail(trip_id)
    name = su.escape(f"Leapmotor trip {trip_id}" + (f" — {trip['started_at'][:16]}" if trip and trip.get('started_at') else ""))
    seg = "".join(
        f'<trkpt lat="{p["latitude"]}" lon="{p["longitude"]}">'
        + (f'<time>{p["recorded_at"]}</time>' if p.get("recorded_at") else "")
        + (f'<extensions><speed>{p["speed_kmh"]}</speed></extensions>' if p.get("speed_kmh") is not None else "")
        + '</trkpt>'
        for p in pts
    )
    gpx = ('<?xml version="1.0" encoding="UTF-8"?>'
           '<gpx version="1.1" creator="Leapmotor Mate" xmlns="http://www.topografix.com/GPX/1/1">'
           f'<trk><name>{name}</name><trkseg>{seg}</trkseg></trk></gpx>')
    return Response(gpx, media_type="application/gpx+xml",
                    headers={"Content-Disposition": f'attachment; filename="leapmotor-trip-{trip_id}.gpx"'})


@app.get("/api/export/database")
async def export_database():
    """Download the SQLite database as a gzip-compressed backup (`leapmotor_mate.db.gz`, disc #264) —
    streamed in chunks so a large DB never lands in memory whole, and served as application/gzip WITHOUT
    Content-Encoding so the browser saves the .gz as-is instead of silently inflating it. Restore
    accepts both this and a raw .db. NB: encrypted credentials need the matching /data/secret.key to be
    usable on another install."""
    try:
        db_reader.checkpoint()
    except Exception:  # noqa: BLE001
        pass
    return StreamingResponse(
        db_reader.gzip_db_stream(),
        media_type="application/gzip",
        headers={"Content-Disposition": "attachment; filename=leapmotor_mate.db.gz"})








# Every collapsible card on the Settings accordion. Used both to build the initial
# open/collapsed map and as the allowlist for the ui-state save endpoint.
_UI_CARD_KEYS = {"cloud_import", "locale", "vehicle", "battery", "polling", "charge_detect", "trips", "advanced",
                 "abrp", "geocoder", "charger_locator", "wallbox", "mqtt",
                 "database", "export", "diagnostics"}

# Settings sections flagged "new in a recent release": the section shows a NEW badge on its header
# until the user OPENS it (card_seen_<key>=1, badge never returns — so a new feature isn't missed if
# buried in the changelog). Maintenance: add a section's key here when you SHIP that new section,
# then drop it a release or two later. Empty = no section is "new" right now (the mechanism is idle).
_NEW_SETTINGS_SECTIONS: set[str] = {"trips"}   # #119: trip drive-mode / One-Pedal defaults


def _card_open(key: str, default: bool) -> bool:
    """Open/collapsed state of a settings card: the user's last saved choice if any,
    otherwise `default`. Stored server-side so it survives reloads and is the same on
    every device/browser."""
    saved = db_reader.get_setting(f"ui_{key}_open", "")
    return saved == "1" if saved in ("0", "1") else default










def _status_dot(color: str, label: str) -> HTMLResponse:
    """A small coloured status dot + label for an integration summary header —
    same visual language as the Wallbox connection badge."""
    return HTMLResponse(
        f'<span class="inline-flex items-center gap-1.5 text-xs text-{color}-400">'
        f'<span class="w-2 h-2 rounded-full bg-{color}-400"></span>{label}</span>')






























# ── HTMX partial ─────────────────────────────────────────────────────────────





def _charging_chart() -> dict | None:
    """The chart of the charge in progress: None while the car is not charging or it has one reading."""
    # The car's word, as the charging status panel reads it: an open row alone is not a charge.
    status = db_reader.get_latest_status()
    if not (status and status.get("charging")):
        return None
    ch = db_reader.open_charge()
    if not ch:
        return None
    curve = db_reader.get_charge_power_curve(ch["id"])
    if len(curve["power"]) < 2:
        return None
    socs = [s for s in curve["soc"] if s is not None]
    # At home while it runs: a type set at its start (a place recognised by GPS, or the
    # always-at-home setting) decides; untyped, the wallbox delivering power to the plugged-in car does.
    if ch["location_type"]:
        home = ch["location_type"] == "HOME"
    else:
        home = bool(status.get("plug_connected")) and (ha_client.get_live().get("power_kw") or 0) > 0
    return dict(ch, cid=ch["id"], soc_now=socs[-1] if socs else None, wb_power=_wallbox_overlay(curve, home),
                **_live_age(status), **curve)


def _live_age(status: dict) -> dict:
    """What a card of a session in progress says in place of LIVE (partials/_live_badge.html): the age of the
    last reading once the car is out of touch, and whether the frame lags the row, so the cloud can be named."""
    # Out of touch: the frame lags the row (the cloud re-serving an old frame), or the rows stopped.
    if status.get("data_age"):
        age_s = status["data_age_s"]
    else:
        age_s = status["last_seen_s"] if (status.get("last_seen_s") or 0) >= db_reader.DATA_AGE_STALE_S else None
    return {"data_age_s": age_s, "frame_lags": bool(status.get("data_age"))}




def _trip_live_chart() -> dict | None:
    """The trip in progress and what its card says, or None while none runs; the card shows once it has two readings."""
    trip = db_reader.open_trip()
    if not trip:
        return None
    status = db_reader.get_latest_status() or {}
    socs = [p["soc"] for p in trip["points"] if p["soc"] is not None]
    # The odometer reads whole kilometres; a missing reading is stored as 0.
    odo, start = status.get("odometer_km"), trip["start_odometer_km"]
    km = odo - start if odo and start and odo >= start else None
    return dict(trip, soc_now=socs[-1] if socs else None, distance_km=km, **_live_age(status))
















def _charge_window() -> str:
    """"HH:MM – HH:MM" for the car's enabled charge window, else "" (#173). Read from the settings
    the poller caches — never a cloud call, so it costs nothing on a page that redraws every 30 s.
    Both times must be present and differ: a 00:00–00:00 window is the cloud's way of saying
    "nothing set", and showing it would be worse than showing nothing."""
    try:
        w = db_reader.get_charge_schedule_window()   # the SELECTED car's plan (#186)
        if not w["enabled"]:
            return ""
        start, end = w["start"], w["end"]
    except Exception:  # noqa: BLE001 — a decoration must never take the page down
        return ""
    if not start or not end or start == end:
        return ""
    return f"{start} – {end}"








def _diag_pre(text: str, label: str) -> HTMLResponse:
    """An HTMX fragment: a scrollable monospace block of `text` with a Copy button. The copy logic
    lives in a `diagCopy(btn)` JS helper on the settings page — NOT an inline onclick — so we never
    have to escape quotes into the attribute (an earlier inline version broke the HTML)."""
    import html as _html
    t = i18n.get_t(db_reader.get_language())
    return HTMLResponse(
        f'<div data-diag class="mt-3">'
        f'<div class="flex items-center justify-between mb-1">'
        f'<span class="text-[11px] text-slate-500 font-mono">{_html.escape(label)}</span>'
        f'<button type="button" data-copied="{_html.escape(t("diag_copied"))}" onclick="diagCopy(this)" '
        f'class="text-[11px] border border-slate-600 text-slate-300 rounded px-2 py-1 hover:border-brand">'
        f'{_html.escape(t("diag_copy"))}</button>'
        f'</div>'
        f'<pre class="bg-slate-900 border border-slate-700 rounded-lg p-3 text-[11px] text-slate-300 '
        f'font-mono max-h-96 overflow-auto whitespace-pre-wrap break-words">{_html.escape(text)}</pre>'
        f'</div>')






@app.get("/api/diagnostics/bundle")
async def diagnostics_bundle(parts: str = "info,poller,web,signals"):
    """Redacted snapshot as a downloadable .txt the user can attach to a GitHub issue. `parts`
    (comma-separated: info, poller, web, signals) selects which sections to include — chosen via
    the card's checkboxes. VIN/credentials are masked and the raw signals have their GPS
    coordinates stripped → the whole bundle is safe to share publicly. When 'signals' is selected
    we do one live fetch (same as the Refresh button) so the dump reflects the car's current state."""
    sel = [p.strip() for p in parts.split(",") if p.strip()]
    signals = vin = None
    if "signals" in sel:
        import asyncio
        # One car for the read and for the sign it is read with: the picker can move while the
        # cloud answers (#338).
        vin = (db_reader.get_vehicle()[0] or {}).get("vin")
        signals = await asyncio.get_event_loop().run_in_executor(
            None, lambda: command_client.get_fresh_signals(vin))
    body = diagnostics.build_bundle(MATE_VERSION, parts=sel, signals=signals, vin=vin)
    # The bundle is now days of logs; ship it zipped (plain text → ~10× smaller) so it stays a small
    # attachment on a GitHub issue. One entry, same redaction already applied to `body`.
    import io, zipfile
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("leapmotor-mate-diagnostics.txt", body)
    return Response(content=buf.getvalue(), media_type="application/zip",
                    headers={"Content-Disposition": "attachment; filename=leapmotor-mate-diagnostics.zip"})


def _missed_charges_preview_html(t, cands: list[dict]) -> str:
    """Render the missed-charge scan result: a list of what WOULD be added + a confirm
    button, or a 'nothing found' note. Dates shown in local time."""
    import html as _html
    if not cands:
        return f'<div class="text-xs text-slate-400 mt-2">{_html.escape(t("missed_none"))}</div>'
    rows = []
    for c in cands:
        day = db_reader._local_iso(c["started_at"])[:16].replace("T", " ")
        rows.append(
            f'<li class="flex items-center justify-between gap-2 py-1 border-b border-slate-800">'
            f'<span class="text-slate-300">{_html.escape(day)}</span>'
            f'<span class="text-slate-400">{c["start_soc"]:.0f}% → {c["end_soc"]:.0f}% '
            f'· <span class="text-brand">{c["energy_kwh"]:.1f} kWh</span></span></li>')
    btn = (f'<button hx-post="api/diagnostics/missed-charges" hx-target="#missed-result" hx-swap="innerHTML" '
           f'hx-on::after-request="if(event.detail.successful)setTimeout(function(){{location.reload()}},800)" '
           f'class="mt-3 bg-brand text-white text-sm font-semibold rounded-lg px-4 py-2">'
           f'{_html.escape(t("missed_add").format(n=len(cands)))}</button>')
    return (f'<div class="mt-2 text-xs"><div class="text-slate-400 mb-1">{_html.escape(t("missed_found").format(n=len(cands)))}</div>'
            f'<ul class="space-y-0.5">{"".join(rows)}</ul>{btn}</div>')






# ── Command routes ────────────────────────────────────────────────────────────

_COMMANDS = {
    "lock":              command_client.lock,
    "unlock":            command_client.unlock,
    "open_trunk":        command_client.open_trunk,
    "close_trunk":       command_client.close_trunk,
    "find_car":          command_client.find_car,
    "ac_on":             command_client.ac_on,
    "ac_off":            command_client.ac_off,
    "quick_cool":        command_client.quick_cool,
    "quick_heat":        command_client.quick_heat,
    "quick_vent":        command_client.quick_vent,
    "windshield_defrost":command_client.windshield_defrost,
    "recirc_toggle":     command_client.recirc_toggle,
    "open_windows":      command_client.open_windows,
    "close_windows":     command_client.close_windows,
    "battery_preheat":   command_client.battery_preheat,
    "open_sunshade":     command_client.open_sunshade,
    "close_sunshade":    command_client.close_sunshade,
    # Surfaced on the Charges page (charge-limit card) + MQTT; B10-confirmed actuating.
    "unlock_charger":    command_client.unlock_charger,
    # Surfaced as comfort toggles (Commands page) + MQTT buttons; work on the B10 via
    # the kerniger payloads (since 1.11.4).
    "steering_heat_on":  command_client.steering_heat_on,
    "steering_heat_off": command_client.steering_heat_off,
    "mirror_heat_on":    command_client.mirror_heat_on,
    "mirror_heat_off":   command_client.mirror_heat_off,
    "seat_heat_driver_on":  command_client.seat_heat_driver_on,
    "seat_heat_driver_off": command_client.seat_heat_driver_off,
    "seat_vent_driver_on":  command_client.seat_vent_driver_on,
    "seat_vent_driver_off": command_client.seat_vent_driver_off,
    # Staged but NOT surfaced in any UI — the B10 accepts these yet doesn't actuate
    # them (like the old A/C-off). Kept wired so they can be exposed instantly if a
    # future cloud / vehicle update makes them work.
    "battery_preheat_off": command_client.battery_preheat_off,
    "sentry_on":         command_client.sentry_on,
    "sentry_off":        command_client.sentry_off,
}

















# Defaults + safe ranges for the Advanced tunables. The reconstruction floor is
# clamped to >=1.0 on purpose: below that, normal SoC sensor noise / BMS recalibration
# while parked would invent phantom charges.
_ADVANCED_DEFAULTS = {
    "charge_reconstruct_min_pct": (2.0, 1.0, 10.0),
    "vampire_min_drop_pct":       (0.2, 0.1, 2.0),
    "vampire_min_hours":          (1.0, 1.0, 12.0),
    "charge_dc_min_kw":           (11.0, 11.0, 32.0),
    "soh_temp_min_c":             (15.0, 0.0, 25.0),
}






_BOOST_DEFAULT_S = 300   # 5 min — covers the "got in the car → started driving" window


@app.api_route("/api/boost", methods=["GET", "POST"])
async def boost(seconds: int = _BOOST_DEFAULT_S):
    """Trigger fast (10s) polling for a window, so the poller catches a trip start that
    would otherwise be missed during deep sleep. Meant to be called when you get in the
    car (e.g. an iPhone Bluetooth shortcut, relayed by HA on the LAN — Mate stays local).
    It can't tell which car you got into, so every car is sped up (db_reader.boost_every_car)."""
    seconds = max(30, min(int(seconds or _BOOST_DEFAULT_S), 1800))
    db_reader.boost_every_car(seconds)
    return {"status": "boost on", "seconds": seconds}




def _car_slot(cache: dict) -> dict:
    """Il posto di QUESTA auto dentro una cache a slot lungo (6 h).

    `_energy_cache`, `_rank_cache` e `_cum_cache` tenevano un `data` solo per tutto l'account: la
    rastrellata della #253 ha messo l'auto davanti alle nove chiavi di `_period_cache` e non ha
    raccolto queste tre, che stanno venti righe più sotto e hanno una forma diversa. Il danno è lo
    stesso — apri le Statistiche della C10, passi alla T03 e leggi i chilowattora e i chilometri di
    tutta la vita della C10 sotto il nome della T03 — ma dura **sei ore** invece di trenta minuti.

    Stessa chiave di `_pcache_key`, così l'auto la nomina un posto solo.
    → [[feedback-gate-a-feature-find-every-copy]]"""
    return cache.setdefault(_pcache_key("slot"), {"data": None, "ts": 0.0})


_energy_cache: dict = {}




_rank_cache: dict = {}




_cum_cache: dict = {}




_period_cache: dict = {}


def _pcache_key(key: str) -> str:
    """The period cache is one dict for four endpoints and nine key shapes — and not one of those
    shapes named the car.

    `"plugin6w"` was literally a constant; the others carry only a date, a range or a timestamp. So
    on a two-car account, looking at the C10's Statistics filled `p:day:2026-08-18`, and switching
    to the T03 within the thirty-minute TTL served the C10's kilowatt-hours under the T03's name.

    🔑 v3.14.3 is what made this bite. Before it every cloud read answered for the FIRST car on the
    account whatever the picker said, so a shared cache was wrong but uniform; once the read started
    following the picker, the shared key began mixing the two. The source was fixed and nobody asked
    where the results were being put — the same shape as the car-image memo fixed in v3.14.1, one
    module over. A test now forbids reaching the cache without going through here.
    """
    return f"{(db_reader._selected_vin() or '-').lower()}|{key}"




def _enrich_eb_with_trip_totals(eb: "dict | None", begin_ts: int, end_ts: int,
                                battery_only: bool = False) -> "dict | None":
    """Add local distance/duration/average-kWh-per-100km to a getEC breakdown, computed from
    trips in the SAME window — mirrors the car's own "since last charge" screen (Distanza/Durata/
    Media shown next to the same Guida/AC/Altro split). No-op when the cloud gave no answer; a
    total of 0.0 is an answer, and goes through the same check against Mate's own trips.

    Guard (GitHub #105): the cloud getEC total covers the car's WHOLE life, Mate's trips table
    only starts at install. A window that begins before the first recorded trip would pair
    all-of-the-car's energy with a fraction of its distance → a nonsense average (177.7 kWh/100km
    in the report). For such windows the split is returned WITHOUT distance/duration/average;
    `trips_since` carries the first-trip date so the template can say why. 1 day of slack keeps
    the Trips-page all-time card (window begins at the first trip's local midnight) enriched."""
    if not eb:
        return eb
    first_ts = db_reader.get_first_trip_ts()
    if first_ts is not None and begin_ts < first_ts - 86400:
        from datetime import datetime
        d = datetime.fromtimestamp(first_ts, tz=db_reader._local_tz())
        return {**eb, "trips_since": d.strftime("%d/%m/%Y")}
    tot = db_reader.get_trip_totals_between(begin_ts, end_ts)
    dist_km = tot.get("distance_km") or 0
    eb = {**eb, "distance_km": dist_km, "duration_min": tot.get("duration_min") or 0}
    # The average divides by the kilometres the ENERGY speaks for, not by every kilometre driven
    # (beta #40 @michapr). getEC covers only the trips the cloud saw: on his two months, 992 km of
    # 1172, so 106.20 kWh came out as 9.1 kWh/100 km — BELOW both of the months it averages, which
    # divide by their own covered distance and say so ("over 395 km of 416"). His bundle also
    # settles the obvious worry about mixing sources: the cloud's window total is exactly the sum of
    # the months' getEC, so only the denominator ever differed.
    #
    # Falls back to the whole distance when nothing carries a cloud figure: dividing by zero prints
    # nothing at all, and a card with a distance and no average is worse than one whose average is
    # the only basis available.
    #
    # ⚠️ On a RANGE-EXTENDER neither of those is the right pair, and the card said so out loud for a
    # day: getEC measures the energy that LEAVES THE BATTERY, never what the generator sends past
    # the pack to the wheels. A mixed trip therefore HAS a getEC figure — it lands inside `ec_km`
    # — while an engine moved most of it. Measured on three owners' bundles, the trips with the
    # generator running read 4.8 (@michapr) and 6.5 (@pdifeo) kWh/100 km against 14.3 and 16.1 on
    # the same cars without it; no car does 4.8. Diluted, this card printed 10.7 over 992 km where
    # Statistics printed 14.3 over 625 — two numbers for one month, 33 % apart, and the same
    # complaint @michapr has now made three times (beta #11, #24, #41). So the STATISTICS card
    # divides Mate's OWN battery-only pair, exactly as the rest of that page does: `energy_kwh`
    # over `eff_km`, the trips carrying an efficiency, which Mate blanks for every generator trip.
    #
    # ⚠️ ONLY when the caller asks (`battery_only`, the Statistics route). v3.15.4 put that pair on
    # every copy of this card for a day, and on the Trips page it sat under a month strip that
    # divides by the getEC kilometres (beta #24 → #40, @michapr's own design: "the Trips page should
    # focus solely on the recorded trips") — 14.1 over 252 km printed above 10.1 over 395, two
    # numbers under one word on one page (beta #41, 02/09). The Trips and Report copies stay on the
    # beta #40 basis, the one their own strips and tiles use. `avg_kwh100_basis` tells the template
    # which wording is true for the figure it is printing. A full-electric car carries an
    # efficiency on every trip, so both pairs agree there.
    #
    # ⚠️ And the pair is the MEASURED one: `efficiency_kwh_100km` is written from ΔSoC at trip end
    # and only overwritten by the cloud's getEC when it arrives, so the plain pair carries an
    # estimate for every trip the cloud missed — the card would call that "measured" (beta #43
    # @michapr). When nothing here was measured the branch is simply not taken and the getEC/
    # distance basis below answers, with its own wording, rather than a battery-only claim about
    # numbers the cloud never saw.
    #
    # ⚠️ And the energy divided is the one THOSE kilometres carry, not the window's (#303
    # @arzthilfe). beta #40 moved the denominator to `ec_km` while the numerator stayed the cloud's
    # total for the whole window — an endpoint that answers on DATES and knows nothing about Mate's
    # trips. The two agreed on his bundle (the window total was exactly the sum of his months'
    # getEC) and part ways as soon as coverage thins: a trip keeps its kilometres in `distance_km`
    # but carries no `ec_kwh` when it started before the feature's cutoff, missed the 6-hour
    # re-fetch window, was never reached by the 4-trips-per-sweep batch, or had its reading refused
    # as implausible (`get_trips_needing_ec`, `ec_enrich._ec_implausible`). His C10: 30.3 kWh over
    # the 54 km of 156 that carried a figure — 56.1 kWh/100 km printed for a car doing 20.3, beside
    # a Distance of 156 km. The error scales as 1/coverage with no ceiling: on this same code, 100
    # trips with 2 covered print 900.0.
    # So the pair is `SUM(ec_kwh)` over `ec_km`, one set of trips above and below the line — what
    # the month and day strips have always divided (`_totals_seal`). Where coverage is whole the
    # two numerators are the same number, so beta #40 still reads 10.7.
    ec_km = tot.get("ec_km") or 0
    ec_kwh = tot.get("ec_kwh_sum") or 0
    eff_km = tot.get("measured_eff_km") or 0
    if battery_only and db_reader.is_reev_car() and eff_km > 0:
        eb["avg_kwh100"] = round(tot["measured_energy_kwh"] / eff_km * 100, 1)
        eb["avg_kwh100_km"] = eff_km
        eb["avg_kwh100_basis"] = "battery"
    else:
        # ONE guard: `ec_km` and `ec_kwh` are summed under the SAME predicate (a getEC figure, a 0.0
        # the battery vouches for included), so a covered distance always comes with the energy the
        # cloud gave for it. A second `ec_kwh > 0` here said nothing — a mutation removing it
        # survived every test, which is how a guard announces it has no behaviour of its own.
        basis_kwh, basis_km = (ec_kwh, ec_km) if ec_km > 0 else (eb["total_kwh"], dist_km)
        if basis_km > 0:
            eb["avg_kwh100"] = round(basis_kwh / basis_km * 100, 1)
            eb["avg_kwh100_km"] = basis_km
            eb["avg_kwh100_basis"] = "getec"
    # The petrol half of the SAME window (@michapr, beta #11). getPlugIn gives both energies
    # measured by the car but only over its own six weeks; a period the reader picked has to be
    # answered from the trips. L/100 km over the generator-on distance, not the whole window —
    # spreading the litres across electric kilometres prints a figure no REEV owner recognises.
    _f = db_reader.get_fuel_totals_between(begin_ts, end_ts)
    if _f.get("fuel_l"):
        eb["fuel_l"] = _f["fuel_l"]
        eb["fuel_engine_km"] = _f["engine_km"]
        # Over the window's WHOLE distance, the basis the car itself uses (getPlugIn's oc100km) —
        # the same figure sits a card above, and two different denominators under one label is how
        # a correct number gets reported as a bug (@michapr, beta #23).
        if dist_km > 0:
            eb["fuel_l_100km"] = round(_f["fuel_l"] / dist_km * 100, 1)
    return db_reader.flag_short_cloud_total(eb, tot, dist_km)




def _clamp_begin_to_first_trip(begin_ts: int) -> int:
    """#121 — align a getEC window's start to the first-ever recorded trip. The cloud getEC covers
    days before Mate was installed (the car reports to the cloud on its own), but Mate's trips don't,
    so a calendar window that begins before the first trip (a fresh install mid-month) paired
    full-window energy with partial trip distance and the average got blanked ("—"). Clamping the
    start makes cloud energy and trip distance span the SAME period, so the real getEC average shows.
    No-op once the first trip predates the window (max keeps the given start) — so an established
    user's normal month is untouched."""
    first_ts = db_reader.get_first_trip_ts()
    return max(begin_ts, first_ts) if first_ts is not None else begin_ts






def _report_month_bounds(month: str, now: "datetime") -> "tuple[int, int]":
    """[begin_ts, end_ts] (epoch seconds) for a 'YYYY-MM' report month: begin = the 1st at
    00:00 local; end = "now" while the month is still in progress (so the getEC total grows
    day by day), or the month's last moment once it's closed. `now` must be tz-aware in the
    same local tz as `month` is interpreted in."""
    import calendar
    from datetime import datetime
    y, mo = int(month[:4]), int(month[5:7])
    b = datetime(y, mo, 1, tzinfo=now.tzinfo)
    last_day = calendar.monthrange(y, mo)[1]
    month_end = datetime(y, mo, last_day, 23, 59, 59, tzinfo=now.tzinfo)
    e = min(now, month_end)
    return int(b.timestamp()), int(e.timestamp())




def _car_picture_cache_path() -> str:
    db_path = os.environ.get("DB_PATH", "leapmotor_mate.db")
    return os.path.join(os.path.dirname(os.path.abspath(db_path)), "car_picture.png")


def _car_picture_pkg_path() -> str:
    """The layer package of the SELECTED car. The cloud serves it per VIN, so the cache has to be
    per VIN too: one `car_picture_pkg.zip` for the whole install meant two cars overwrote each
    other's package on every switch, and the Overview showed whichever had been fetched last
    (@cookingeek, the first install with two real cars). Falls back to the shared name when no car
    is known yet, which is also every single-car install's old file — nothing re-downloads for
    people with one Leapmotor."""
    db_path = os.environ.get("DB_PATH", "leapmotor_mate.db")
    vin = _selected_vin_for_assets()
    name = f"car_picture_pkg_{vin}.zip" if vin else "car_picture_pkg.zip"
    return os.path.join(os.path.dirname(os.path.abspath(db_path)), name)


def _selected_vin_for_assets() -> str:
    """Lowercased VIN of the car in the picker, or "" — and "" also when there is only one car, so
    a single-car install keeps using the files it already has on disk."""
    try:
        cars = db_reader.get_vehicles()
        if len(cars) < 2:
            return ""
        v, _ = db_reader.get_vehicle()
        return ((v or {}).get("vin") or "").strip().lower()
    except Exception:
        return ""


# Composed images memoised by body-state signature so a 30s hero refresh on an unchanged state
# doesn't recomposite. Cleared when the package is re-downloaded.
_car_image_memo: dict = {}
# The hero <img> carries a ?v=<state> token, so each distinct state is a distinct URL → a state
# change is a fresh fetch while an unchanged state is served from the browser cache (no re-download
# on every 30s hero refresh).
_CAR_IMG_CACHE = {"Cache-Control": "max-age=300"}

# Re-download the car-picture package once after each (re)start — so a colour changed on the car since
# it was first cached gets picked up (#143: the cloud has the new colour, but Mate had cached the old
# render forever, refreshing only on a manual ?refresh=1). Cheap: at most one cloud fetch per boot, and
# it keeps showing the cached image if the cloud is unreachable at that moment. Mate updates often, so
# "once per (re)start" refreshes the image regularly without any timer or continuous polling.
_car_pic_boot_refresh = True

# Back-off after a FAILED package download. The `os.path.exists(pkg_path)` short-circuit below can
# only save a cloud call once a package has been cached at least once — so on an install where the
# download has never succeeded, every single request went back to the cloud: two attempts, each
# resetting the session, on every 30s hero refresh (a failed fetch answers 404, which the browser
# doesn't cache, so it asks again). On an account the cloud is refusing, that is a login storm, and
# the cloud answers a login storm with the `code 39` throttle — @arnolds77 (#177) logged 42 session
# resets and 35 refusals in 45 minutes. The image is decoration; it must never hammer the account
# the rest of Mate depends on. A manual ?refresh=1 always goes now — that's the user asking.
_CAR_PIC_RETRY_S = 600.0
_car_pic_retry_after = 0.0


def _download_car_picture_package(pkg_path: str) -> bytes | None:
    """The package fresh from the cloud, written over the copy on disk; None when the cloud gave none."""
    pkg = command_client.get_car_picture_package()
    if pkg:
        try:
            with open(pkg_path + ".tmp", "wb") as f:
                f.write(pkg)
            os.replace(pkg_path + ".tmp", pkg_path)     # a request reading it meanwhile gets a whole file
        except OSError:
            pass
        _car_image_memo.clear()
        car_image.clear_cache()
    return pkg


@app.get("/api/car-picture")
async def car_picture(refresh: int = 0, still: int = 0):
    """Serve the owner's vehicle image — composed LIVE from the per-vehicle layer package to reflect
    the current state (charge cable, charging animation, trunk), like the official app. The package
    ZIP is cached to disk; a manual ?refresh=1 OR the first request after each restart re-downloads it,
    so a colour changed on the car gets picked up (#143) — the latter alongside, when there is a copy to
    show. Falls back to the cached package, then its static render, then the legacy PNG, on any
    problem — so the Overview never breaks. ?still=1 leaves out the charging animation, which takes
    seconds to compose, so the page has a picture meanwhile."""
    global _car_pic_boot_refresh, _car_pic_retry_after
    import asyncio
    pkg_path = _car_picture_pkg_path()
    if _car_pic_boot_refresh and not refresh and os.path.exists(pkg_path):
        # With a package on disk the boot refresh runs alongside: the picture shows now, a new colour on a later load.
        _car_pic_boot_refresh = False
        asyncio.get_event_loop().run_in_executor(None, _download_car_picture_package, pkg_path)
    # Re-download from the cloud on a manual ?refresh=1, OR once after each (re)start (#143 — the car's
    # colour may have changed since the package was first cached). Every other request serves the disk
    # cache, so this is NOT a continuous refresh: at most one cloud fetch per boot.
    want_fresh = bool(refresh) or _car_pic_boot_refresh
    pkg = None
    if not want_fresh and os.path.exists(pkg_path):
        try:
            with open(pkg_path, "rb") as f:
                pkg = f.read()
        except OSError:
            pkg = None
    if pkg is None:
        fresh_pkg = None
        if refresh or time.monotonic() >= _car_pic_retry_after:      # see _CAR_PIC_RETRY_S above
            fresh_pkg = await asyncio.get_event_loop().run_in_executor(None, _download_car_picture_package, pkg_path)
            _car_pic_retry_after = 0.0 if fresh_pkg else time.monotonic() + _CAR_PIC_RETRY_S
        if want_fresh:
            # Attempted the once-per-boot refresh (success or not) → don't re-poll a down cloud on
            # every request; the next real chance is the next restart (or a manual ?refresh=1).
            _car_pic_boot_refresh = False
        if fresh_pkg:
            pkg = fresh_pkg
        elif want_fresh and os.path.exists(pkg_path):
            # Forced/boot refresh but the cloud is unreachable → keep the cached image, don't go blank.
            try:
                with open(pkg_path, "rb") as f:
                    pkg = f.read()
            except OSError:
                pkg = None
    if not pkg:
        legacy = _car_picture_cache_path()
        if os.path.exists(legacy):
            return FileResponse(legacy, media_type="image/png")
        return Response(status_code=404)

    status = db_reader.get_latest_status() or {}
    if still and status.get("charging"):
        status = {**status, "charging": False, "cable_connected": True}    # the cable without its animation
    # The VIN is part of the key, not decoration: two cars parked with everything shut share a body
    # state, so a memo keyed on the state alone served the second car the first one's picture.
    # The package is in it too: a picture composed from the old one while a new one arrives must not stay.
    sig = (_selected_vin_for_assets(), len(pkg), hash(pkg)) + tuple(bool(status.get(k)) for k in (
        "cable_connected", "charging", "trunk_open",
        "door_driver_open", "door_passenger_open", "door_rear_left_open", "door_rear_right_open",
        "window_fl_open", "window_rl_open"))
    if not refresh and sig in _car_image_memo:
        body, mime = _car_image_memo[sig]
        return Response(content=body, media_type=mime, headers=_CAR_IMG_CACHE)
    try:
        body, mime = await asyncio.get_event_loop().run_in_executor(None, car_image.compose, pkg, status)
        _car_image_memo[sig] = (body, mime)
        return Response(content=body, media_type=mime, headers=_CAR_IMG_CACHE)
    except Exception as e:
        log.warning("Live car image compose failed (%s) — using the static render", e)
        static = car_image.static_image(pkg)
        if static:
            return Response(content=static, media_type="image/png")
        legacy = _car_picture_cache_path()
        if os.path.exists(legacy):
            return FileResponse(legacy, media_type="image/png")
        return Response(status_code=404)


def _simple_charge_scheduler() -> bool:
    """Whether the car has the simple charge scheduler (a start time and a target: the T03). Its
    declared abilities decide, as they decide which form the Charges page shows (#146, #380); a car
    that declared none is not taken for one."""
    veh, _ = db_reader.get_vehicle()
    return not capability_profile.charge_schedule_advanced(
        capability_profile.parse_abilities((veh or {}).get("abilities")))




# ── Scheduling (native B10: charge cmd 190, climate cmd 171) ───────────────────








# ── One-touch prepare-car (cmd 360 immediate / 361 schedule) ─────────────────────────────────
def _parse_prepare_form(form) -> dict:
    """Build the prepare-car bundle (datacontent) from form fields. Off dimensions are omitted."""
    ac_mode = (form.get("ac_mode") or "off").strip()
    ac_preset = ac_mode if ac_mode in command_client.CLIMATE_PRESETS else None
    try:
        ac_temp = int(form.get("ac_temperature") or 25)
    except (ValueError, TypeError):
        ac_temp = 25
    seats = {s: (form.get("seat_" + s) or "off") for s in ("driver", "copilot", "left_rear", "right_rear")}
    seats = {k: (v if v in ("off", "heat", "vent") else "off") for k, v in seats.items()}
    steering = (form.get("steering") or "") in ("1", "on", "true", "True")
    mirror = (form.get("mirror") or "") in ("1", "on", "true", "True")
    dest = None
    dlat, dlon = (form.get("dest_lat") or "").strip(), (form.get("dest_lon") or "").strip()
    if dlat and dlon:
        try:
            float(dlat); float(dlon)
            dest = {"lat": dlat, "lon": dlon, "address": (form.get("dest_address") or "").strip(),
                    "name": (form.get("dest_name") or "").strip(), "key": ""}
        except (ValueError, TypeError):
            dest = None
    return command_client.build_prepare_bundle(
        ac_preset=ac_preset, ac_temperature=ac_temp, seats=seats,
        steering=steering, mirror=mirror, dest=dest)














_OPTIMISTIC = {
    "lock":          {"is_locked": 1},
    "unlock":        {"is_locked": 0},
    "open_trunk":    {"trunk_open": 1},
    "close_trunk":   {"trunk_open": 0},
    # All four windows move together (cmd 230 is global), so the optimistic count is 4 open / 0
    # closed — the Overview "Finestrini aperti N" badge flips with the state instead of lagging.
    "open_windows":  {"windows_open": 1, "windows_open_count": 4, "window_fl_open": 1, "window_rl_open": 1},
    "close_windows": {"windows_open": 0, "windows_open_count": 0, "window_fl_open": 0, "window_rl_open": 0},
    "open_sunshade": {"sunshade_pct": 100},
    "close_sunshade":{"sunshade_pct": 0},
}

# Climate tiles: a tile that's ON is turned off by sending ac_switch (best-effort —
# the B10 doesn't honour a real A/C-off via the API); a tile that's OFF sends its own
# mode command.
# Direction is decided from the real signal state. NO optimistic overlay — climate
# state is read from signals (2669 cool / 2681 heat / 1945 defrost / 1938 on), so the
# UI never shows a fake value. Frontend is unchanged; this is backend logic only.
_CLIMATE_TILES = {
    "ac_on":              "climate_on",
    "quick_cool":         "climate_cooling",
    "quick_heat":         "climate_heating",
    "quick_vent":         "climate_venting",
    "windshield_defrost": "climate_defrost",
}


def _windows_open_now(sig: dict) -> bool:
    """Any window open, by the same flag-OR-position-% rule the Vehicle page uses (#62) — so the
    post-command verification of open/close_windows confirms on the T03 (whose open/closed flags
    stay 0 even when open) instead of timing out and wiping the optimistic state."""
    vehicle, _ = db_reader.get_vehicle()
    vin = (vehicle or {}).get("vin")
    return any(capability_profile.window_open_states(
        sig, bool(vin) and capability_profile.is_shown(vin, "windows_pct")))


_FIELD_CHECK = {
    "is_locked":       lambda sig: int(sig.get("1298") or 0) == 1,
    "trunk_open":      lambda sig: int(sig.get("1281") or 0) != 0,
    "windows_open":    _windows_open_now,
    "sunshade_pct":    lambda sig: int(sig.get("1724") or 0),   # 1724 = shade opening % (0 = closed)
    "climate_on":      lambda sig: int(sig.get("1938") or 0) == 1,
    "climate_cooling": lambda sig: int(sig.get("2669") or 0) == 2,
    "climate_heating": lambda sig: int(sig.get("2681") or 0) == 2,
    "climate_defrost": lambda sig: int(sig.get("1945") or 0) == 2,
}

# Commands that trigger slow physical movement — UI shows ⏳ until confirmed
_SLOW_COMMANDS = {"open_sunshade", "close_sunshade", "open_trunk", "close_trunk"}


# Monotonic counter bumped for every accepted command. A post-command verification
# captures the epoch it was started for and stands down if a newer command supersedes
# it — so command #1's eventual timeout can never clear command #2's optimistic overlay
# (GitHub #34).
_command_epoch = 0


def _cmd_error_html(msg: str) -> str:
    """HTML for a FAILED command. A 'timeout_car' (cloud accepted the command but the car
    didn't confirm in time = weak coverage / standby) and a cloud-unreachable error are shown
    as AMBER notices — it's the car or the network, not a Mate bug — while genuine errors stay
    red. data-warn keeps the message visible (no grid refetch)."""
    t = i18n.get_t(db_reader.get_language())
    outcome = command_client._classify_outcome(False, msg)
    if outcome == "timeout_car":
        return f'<span data-warn="1" style="color:#fbbf24">⏱️ {t("cmd_timeout_car")}</span>'
    if outcome == "cloud_unreachable":
        return f'<span data-warn="1" style="color:#fbbf24">📡 {t("cmd_cloud_unreach")}</span>'
    # The message is the cloud's answer or an exception's text, and htmx puts this into the page:
    # escaped, it is shown as written and never run.
    from html import escape as _esc
    return f'<span style="color:#ef4444">✗ {_esc(str(msg))}</span>'


def _command_confirmed(expected: dict, signals: dict) -> bool:
    """True when the live signals match every expected field (empty expected → True). A flag matches
    as on/off; a level (the sunshade's percent) only once it reaches the value asked for."""
    for field, want in expected.items():
        checker = _FIELD_CHECK.get(field)
        if checker is None:
            continue
        got = checker(signals)
        if (bool(got) != bool(want)) if isinstance(got, bool) else got != want:
            return False
    return True


def _post_command_refresh(expected: dict, epoch: int, delay: int = 3, deadline_s: int = 30,
                          vin: str | None = None):
    """Verify a command against the car, polling until it confirms or we give up.

    The Leapmotor cloud often hasn't ingested the new state a few seconds after a
    command (it reflects what the car last uploaded, not what we just asked for), so a
    single early sample would wrongly "un-confirm" a command that actually worked — and,
    worse, persist that stale sample as the newest row, poisoning every later refetch
    until the cloud catches up. That was the real cause of GitHub #34 (tiles staying
    stale, 2nd/3rd tap "fixing" it). Instead we keep the optimistic overlay alive and
    retry until the cloud agrees, only persisting a sample once it confirms — or, on
    timeout, accept reality (the command most likely didn't take).

    `vin` is the car the command went to: every read and every write here is that car's, wherever
    the picker goes in the meantime (#338).
    """
    start = time.time()
    time.sleep(delay)
    while True:
        if _command_epoch != epoch:          # a newer command owns the state now
            return
        signals = command_client.get_fresh_signals(vin)
        if signals and _command_confirmed(expected, signals):
            db_reader.save_fresh_signals(signals, vin)     # truth matches the expectation
            return
        if time.time() - start >= deadline_s:
            # Gave up waiting: show reality rather than a stuck optimistic overlay.
            if _command_epoch == epoch:
                db_reader.clear_optimistic_status()
                if signals:
                    db_reader.save_fresh_signals(signals, vin)
            return
        db_reader.extend_optimistic_status()  # keep the overlay alive across the wait
        time.sleep(4)


# Commands the car refuses while in motion (the official app shows the same notice) —
# mapped to the i18n key for the per-control warning. These are locked out at speed for
# safety; firing them just bounces off the car, and their signals are unreliable while
# moving — so we intercept the press and show the warning instead of sending it. Climate
# and comfort controls are NOT here: they work fine while driving.
_DRIVE_LOCKED = {
    "open_sunshade": "sunshade_moving", "close_sunshade": "sunshade_moving",
    "open_trunk":    "trunk_moving",    "close_trunk":    "trunk_moving",
    "open_windows":  "windows_moving",  "close_windows":  "windows_moving",
    "lock":          "lock_moving",     "unlock":         "lock_moving",
}


def _blocked_while_driving(name: str, status: dict, t) -> "str | None":
    """Warning text if this command can't run because the car is moving, else None."""
    key = _DRIVE_LOCKED.get(name)
    if key and _driving(status or {}):
        return t(key)
    return None


_CMD_COOLDOWN_S = 10     # match the HA integration's remote-action cooldown
_last_command_at = 0.0


def _wants_json(request: Request) -> bool:
    """A caller that sends `Accept: application/json` gets structured JSON back from the command
    endpoint instead of the HTML fragment the web UI (HTMX) uses — so a script, an iOS Shortcut, a
    smartwatch HTTP button or a Home Assistant `rest_command` can fire a command and parse the
    result. (Idea from irek's fork branch `fix/json-api-response`.)"""
    return "application/json" in request.headers.get("accept", "")


def _cmd_response(request: Request, *, html: str, payload: dict, status: int = 200):
    """Content-negotiated command result: JSON when the client asked for it, else the HTML
    fragment the browser uses — same status code either way."""
    return JSONResponse(payload, status_code=status)


@app.post("/api/command/{name}")
async def run_command(name: str, request: Request, background_tasks: BackgroundTasks):
    fn = _COMMANDS.get(name)
    if not fn:
        return _cmd_response(request, status=400,
                             html='<span style="color:#ef4444">Unknown command</span>',
                             payload={"ok": False, "error": "unknown_command"})

    # Ability gate (defence in depth, mirrors the hidden button): refuse a command the car doesn't
    # declare it can do — e.g. unlock-charge-cable on a T03, which never declares code 48 (#142) —
    # instead of bouncing a no-op off the car. Every command looks the vehicle up: the cloud's own
    # per-vehicle data decides what is shown and what is sent. None abilities → allowed.
    _veh, _ = db_reader.get_vehicle()
    if not capability_profile.command_shown(
            (_veh or {}).get("vin", ""), name,
            abilities=capability_profile.parse_abilities((_veh or {}).get("abilities")),
            car_type=(_veh or {}).get("car_type", "")):
        _msg = {"it": "Non supportato su questo modello", "fr": "Non pris en charge sur ce modèle",
                "de": "Von diesem Modell nicht unterstützt"}.get(
                    db_reader.get_language(), "Not supported on this model")
        return _cmd_response(request, status=400,
                             payload={"ok": False, "error": _msg, "unsupported": True},
                             html=f'<span data-warn="1" style="color:#fbbf24">⚠️ {_msg}</span>')

    # The car locks some controls (sunshade, trunk, windows, lock) while moving —
    # intercept the press and show the same notice the official app does, instead of
    # bouncing it off the car. data-warn tells the Commands page to leave the message
    # up (no grid refetch).
    warn = _blocked_while_driving(name, db_reader.get_latest_status() or {},
                                  i18n.get_t(db_reader.get_language()))
    if warn:
        return _cmd_response(request, payload={"ok": False, "error": warn, "blocked": True},
                             html=f'<span data-warn="1" style="color:#fbbf24">⚠️ {warn}</span>')

    # Remote-action cooldown (like the HA integration's 10s): don't fire commands too
    # close together — the previous one may still be completing on the car.
    global _last_command_at
    import time
    remaining = _CMD_COOLDOWN_S - (time.time() - _last_command_at)
    if remaining > 0:
        wait = int(remaining) + 1
        # Say explicitly the command did NOT go through. A bare "Wait Ns" reads as "it's queued, it'll
        # fire in Ns" — the opposite of what happened (the cooldown blocked it; the previous command may
        # still be completing on the car). "Not sent — retry in Ns" makes the rejection unambiguous.
        _cooldown_msg = {"it": "Non inviato — riprova tra {n}s",
                         "fr": "Non envoyé — réessayez dans {n}s",
                         "de": "Nicht gesendet — in {n}s erneut"}
        msg = _cooldown_msg.get(db_reader.get_language(), "Not sent — retry in {n}s").format(n=wait)
        # data-warn → the front-end leaves the notice up (and does NOT refresh the card, which would
        # wipe it in a flash and make the user think the command was sent).
        return _cmd_response(request,
                             payload={"ok": False, "error": msg, "cooldown": True, "retry_in": wait},
                             html=f'<span data-warn="1" data-cooldown="1" style="color:#fbbf24">⏳ {msg}</span>')
    _last_command_at = time.time()
    # Boost the poller so the car's REAL state is re-polled within a few seconds (not up to 30s).
    # We no longer fake an optimistic state, so the UI must catch up to reality quickly.
    db_reader.boost_selected_car(60)
    global _command_epoch
    _command_epoch += 1
    epoch = _command_epoch

    # Climate: decide direction from the real state. The master A/C tile that's on →
    # ac_off (ac_switch operate=off — real full-off, drives 1938→0, B10-confirmed);
    # a mode tile that's on → ac_switch toggle (stops that mode); a tile that's off →
    # its own command. No optimistic overlay, but we DO verify the real signal flips.
    overrides = dict(_OPTIMISTIC.get(name) or {})
    expected = dict(overrides)                  # what the post-command check waits for
    field = _CLIMATE_TILES.get(name)
    if field:
        cur = db_reader.get_latest_status() or {}
        if name == "ac_on":
            # "A/C AUTO" counts as ON only when the car is REALLY in AUTO (mode 0). From OFF or from a
            # manual mode (cool/heat/vent), pressing it ENGAGES auto (ac_on) — it must not "turn off".
            turning_off = bool(cur.get("climate_on")) and cur.get("climate_mode") == 0 and not cur.get("climate_defrost")
        elif name in ("quick_cool", "quick_heat"):
            # Cool/Heat tiles light from the MODE (3713=1/3) to match the sliders; the off-press must use
            # the SAME basis, or a lit tile (mode on but compressor idle → cooling/heating signal 0)
            # wouldn't flip off — it would re-send the mode instead.
            _want = 1 if name == "quick_cool" else 3
            turning_off = bool(cur.get("climate_on")) and cur.get("climate_mode") == _want and not cur.get("climate_defrost")
        else:
            turning_off = bool(cur.get(field))
        if turning_off:                         # currently on → turn EVERYTHING off (full A/C off)
            # ANY climate tile, when on, is switched fully OFF — same behaviour as the A/C AUTO off,
            # NEVER fall back to AUTO. ac_off = ac_switch operate=off (drives 1938→0, B10-confirmed).
            fn = command_client.ac_off
        expected = {field: (not turning_off)}   # verify the tile actually flipped
        overrides = {}                          # never fake climate state in the DB

    if _IS_DEMO:
        # Demo mode: reflect the command in the demo's own state (reusing the
        # optimistic overlay) and skip the cloud entirely — keeps the demo interactive.
        if expected:
            db_reader.write_optimistic_status(expected)
        if name in _COMFORT_CMD_OPTIMISTIC:
            _veh, _ = db_reader.get_vehicle()
            _optimistic_comfort(_veh.get("vin") if _veh else None, _COMFORT_CMD_OPTIMISTIC[name])
        return _cmd_response(request, payload={"ok": True, "status": "done"},
                             html='<span data-ok="1" style="color:#22c55e">✓ Done</span>')

    import asyncio
    ok, msg = await asyncio.get_event_loop().run_in_executor(None, fn)
    if ok:
        # No optimistic overlay: the UI shows ONLY the real signal state, never a faked "done" before the
        # car actually reports it (avoids "Mate says closed, the car is open"). The post-command verify
        # loop + the boost above bring the real state in within a few seconds.
        if name in ("open_windows", "close_windows"):   # keep the slider's last-commanded % (shown only
            db_reader.set_setting("windows_cmd_pct", "20" if name == "open_windows" else "0")  # for a really-open window)
        # Climate commands take several seconds to reflect in signals → show the
        # spinner and refresh from real signals after a delay (like slow commands).
        slow = name in _SLOW_COMMANDS or field is not None
        refresh_delay = 2
        background_tasks.add_task(_post_command_refresh, expected, epoch, refresh_delay,
                                  vin=(_veh or {}).get("vin"))
        if "cloud accepted" in msg.lower():
            from html import escape
            message = i18n.get_t(db_reader.get_language())("command_accepted_unconfirmed")
            return _cmd_response(request,
                payload={"ok": True, "status": "accepted_unconfirmed", "message": message},
                html='<span data-warn="1" data-accepted="1" style="color:#fbbf24">' + escape(message) + '</span>')
        if slow:
            return _cmd_response(request, payload={"ok": True, "status": "pending"},
                html='<span data-slow="1" style="color:#60a5fa;display:inline-flex;align-items:center;gap:4px"><svg style="animation:spin 1s linear infinite;width:14px;height:14px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg></span><style>@keyframes spin{to{transform:rotate(360deg)}}</style>')
        return _cmd_response(request, payload={"ok": True, "status": "done"},
                             html='<span data-ok="1" style="color:#22c55e">✓ Done</span>')
    # The cloud is the authority on what a model has. A refusal with code 40 means this car
    # has not got this command, so stop offering it — the button would fail every time.
    refusal = command_client.last_cloud_refusal()
    if refusal:
        import ui_command_access
        refused_vin, code = refusal
        ui_command_access.remember_refusal(
            refused_vin, ui_command_access.account_username(db_reader.get_setting),
            name, code, get_setting=db_reader.get_setting, set_setting=db_reader.set_setting)
    return _cmd_response(request, payload={"ok": False, "error": msg},
                         html=_cmd_error_html(msg))


# ── Battery options — European models only (verified specs) ──────────────────
# The packs themselves live in battery_packs.py — a plain table, importable without fastapi,
# so the minimal CI environment can protect the figures (see
# tests/test_the_wizard_hint_matches_the_packs_mate_uses.py).
_EU_BATTERY_MAP = battery_packs.EU_BATTERY_MAP


def battery_options_for_build(region: str | None = None) -> dict[str, list[dict]]:
    """The wizard's battery list — every pack, range-extenders included."""
    return battery_packs.battery_map_for_region(region)


# ── Setup wizard ─────────────────────────────────────────────────────────────



def _restart_container() -> None:
    """Ask run.sh to relaunch Mate by exiting with the agreed RELAUNCH code (42). run.sh
    re-exec's itself in-process (re-reading the demo flag), so this works even with NO
    container restart policy — standalone `docker run` / Docker Desktop "Run" don't set one
    (with a policy / HA add-on it still relaunches cleanly). The poller uses the same code on
    an account switch (poller/main.py). Delayed briefly so the HTTP response reaches the browser."""
    threading.Timer(1.2, lambda: os._exit(42)).start()






@app.get("/api/demo/status")
async def demo_status():
    """Current mode of THIS process. The browser polls it after enable/disable to know the
    container has come back in the target mode — robust regardless of how fast the restart is
    (polling for an up/down transition can miss a sub-second restart)."""
    return JSONResponse({"demo": _IS_DEMO})




@app.get("/api/setup/cert-status")
async def cert_status_api(region: str = ""):
    """Whether the application material is in place, so the wizard can go to the account step."""
    if normalize_region(region) == REGION_CN or is_china(db_reader.DB_PATH):
        return JSONResponse({"present": True, "state": "china_ready", "manual_upload_required": False})
    from setup_readiness import readiness
    from runtime_paths import paths
    return JSONResponse(readiness(command_client.cert_dir(), parameters_directory=paths().data / 'api-v2-private'))














def apply_setup_vehicles(cars: list[dict]) -> int:
    """Save the wizard's answers for EVERY car it found. Returns how many were configured.

    One car is not a special case here, it is a list of one — which is the point: the wizard used to
    write a single pack and a single PIN, so on a two-car account the second car was left to the
    poller, which gives it its MODEL's default. For a C10 that default is the RWD, so an AWD ran 20%
    out and a REEV 2.4 times out, and nobody was ever asked. The pack is not derivable — the cloud
    says only "C10" — which is why the wizard shows a list, per car.

    Each car takes away its own pack, its own range-extender answer and its own PIN, and is marked
    as configured: that mark is what later separates a car a human has seen from one that walked in
    on its own and took a default."""
    done = 0
    for car in cars:
        vin = (car.get("vin") or "").strip()
        if not vin:
            continue
        key = vin.lower()
        car_type = (car.get("car_type") or "").strip().upper()
        if car_type:
            db_reader.upsert_vehicle(vin, car_type)
        try:
            kwh = float(car.get("battery") or 0)
        except (TypeError, ValueError):
            kwh = 0.0
        if kwh > 0:
            db_reader.set_vehicle_capacity(vin, kwh)
        pin = (car.get("pin") or "").strip()
        if pin:
            db_reader.set_operate_pin(pin, vin)
        db_reader.set_setting(f"is_reev_{key}",
                              "1" if str(car.get("is_reev")) in ("1", "on", "true") else "0")
        db_reader.set_setting(f"vehicle_setup_done_{key}", "1")
        done += 1
    return done




def _web_listen_host() -> str:
    """Desktop is local-only; containers must remain reachable through their port mapping."""
    return "127.0.0.1" if os.environ.get("MATE_DESKTOP") == "1" else "0.0.0.0"


# The Supervisor proxies Ingress over a pooled aiohttp client that reuses an idle connection for 15 s;
# uvicorn's default drops one after 5 s, and a request landing on that mark met a closing socket: 502,
# command lost. The server has to outlive the client's pool.
_KEEP_ALIVE_S = 30

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("WEB_PORT", 4000))
    uvicorn.run("main:app", host=_web_listen_host(), port=port, reload=False, timeout_keep_alive=_KEEP_ALIVE_S)
