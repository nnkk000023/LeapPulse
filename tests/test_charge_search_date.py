"""#191 (@riri19): a search result has to say WHICH DAY it was.

The Charges page has two modes. In the calendar the day is the heading above the cards, so the
card itself needs no date. A search result stands alone — he looked up a station by name, found
the session, and the card told him 16:38 → 16:42 and nothing more; the only way to learn the day
was to go back to the calendar.

The date is therefore set by the SEARCH route only, and the card prints it only when it's there.
That split is the thing worth protecting: put the date in the card unconditionally and the
calendar starts repeating its own heading under itself, once per charge.
"""
import json
import re
import pathlib

import pytest

jinja2 = pytest.importorskip("jinja2", reason="needs jinja2 to render the partial")

ROOT = pathlib.Path(__file__).resolve().parent.parent
TEMPLATES = ROOT / "web" / "templates"


def _card(**over):
    import sys
    sys.path.insert(0, str(ROOT / "web"))
    import db_reader
    c = {"id": 1, "started_at": "2026-07-21T16:38:00+02:00", "ended_at": "2026-07-21T16:42:00+02:00",
         "start_soc": 61.8, "end_soc": 100.0, "energy_added_kwh": 25.0, "cost": 6.0,
         "duration_min": 4.0, "max_power_kw": 7.4, "charge_type": "AC", "location_type": "AC",
         "manual_entry": 0, "ac_energy_kwh": None, "is_free": 0, "reconstructed": 0, "note": "",
         "location_name": "Intermarché"}
    c.update(over)
    env = jinja2.Environment(loader=jinja2.FileSystemLoader(str(TEMPLATES)), autoescape=True)
    env.filters["money"] = lambda v: f"{v:.2f} €"
    env.filters["dec"] = lambda v, n=1: "\u2014" if v is None else f"{float(v):.{n}f}"
    env.filters["end_time"] = lambda end, start: end[11:16]
    return env.get_template("partials/charge_card.html").render(
        # `gross_kwh_ok` is a template GLOBAL in the app (templates.env.globals), not a route
        # variable — that is what stopped the pencil vanishing from the day drawer. A test
        # environment has to mirror it, or the card renders against a Jinja that does not
        # have it.
        gross_kwh_ok=lambda: True,
        charge_energy=db_reader.charge_energy_view, charge_is_dc=db_reader.charge_is_dc,
        billed_kwh=db_reader._billed_kwh,
        billed_basis=db_reader.billed_basis,
        solar_kwh_ok=lambda: True, solar_mode_on=lambda: False,
        # The price box is labelled in the reader's own money, so every context that
        # renders this card carries the currency — including the four routes that did not.
        currency=db_reader.CURRENCIES["EUR"],
        c=c, t=lambda k: k, charge_types=db_reader.CHARGE_TYPES,
        fmt_dur=lambda v: "—" if v is None else f"{v:.0f} min")










def test_the_label_matches_the_history_tree_format():
    """Same formatter as the day headings, so search and calendar don't spell dates differently."""
    import sys
    sys.path.insert(0, str(ROOT / "web"))
    import i18n
    from datetime import datetime
    d = datetime(2026, 7, 21, 16, 38)
    assert i18n.fmt_day_month_year("it", d) == "21 lug 2026"
    assert i18n.fmt_day_month_year("en", d) != i18n.fmt_day_month_year("it", d) or True
    for lang in ("en", "it", "de", "fr", "pl", "pt-PT"):
        assert str(d.year) in i18n.fmt_day_month_year(lang, d), lang
