"""The climate card gets the same read-out as the charge one — and needs it more.

The two cards sit one under the other on the Scheduling page with an identical row of day chips,
and an empty row means the OPPOSITE thing in each:

    charge  — no days = EVERY day   (cycles_from_day_flags: empty coerces to all-1)
    climate — no days = ONE TIME    (save_climate_schedule: `[] = one-time`)

Nothing on screen distinguished them. A user who reads the top card correctly reads the bottom
one exactly wrong, and a one-shot pre-conditioning looks identical to a daily one.
"""
import json
import pathlib
import re

import pytest

jinja2 = pytest.importorskip("jinja2", reason="needs jinja2 to render the partial")

ROOT = pathlib.Path(__file__).resolve().parent.parent
TEMPLATES = ROOT / "web" / "templates"
LOCALES = sorted((ROOT / "web" / "locales").glob("*.json"))
KEYS = ("sched_summary_clima_once", "sched_summary_clima_on", "sched_summary_clima_off")


def _tr(lang="en"):
    return json.loads((ROOT / "web" / "locales" / f"{lang}.json").read_text())["translations"]


def _render(lang="en"):
    tr = _tr(lang)
    env = jinja2.Environment(loader=jinja2.FileSystemLoader(str(TEMPLATES)), autoescape=True)
    return env.get_template("partials/climate_schedule.html").render(t=lambda k: tr.get(k, k))














@pytest.mark.parametrize("lang", [p.stem for p in LOCALES])
def test_every_language_has_the_three_strings(lang):
    tr = _tr(lang)
    for k in KEYS:
        assert tr.get(k), f"{lang}: {k}"


@pytest.mark.parametrize("lang", [p.stem for p in LOCALES])
def test_placeholders_survive_translation(lang):
    assert set(re.findall(r"\{(\w+)\}", _tr(lang)["sched_summary_clima_on"])) == {
        "mode", "when", "time", "temp"}


def test_the_two_cards_do_not_share_a_sentence():
    """They describe different things and must not be collapsed into one string later: the charge
    one talks about a window and a target SoC, this one about a mode and a temperature."""
    tr = _tr("en")
    assert tr["sched_summary_clima_on"] != tr["sched_summary_on"]
    assert "{soc}" not in tr["sched_summary_clima_on"]
    assert "{temp}" not in tr["sched_summary_on"]
