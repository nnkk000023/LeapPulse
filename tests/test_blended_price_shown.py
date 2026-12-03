"""The blended €/kWh has to be VISIBLE — GitHub #200.

The rate behind a trip's cost was computed from the day per-trip cost shipped (a80da79, #18):
`get_trip_detail` sets `cost_per_kwh` on the line beside `cost`, and no template ever printed it.
Nothing failed and nothing looked wrong — the € was right — so the only way to check where the
figure came from was to redo the arithmetic by hand, which is exactly what @riri19 asked about.

Hence tests that assert the *rendering*, not the arithmetic: the maths already has
test_trip_cost_wac.py, and the maths was never the part that went missing.

The battery card is rendered from TWO routes — the Overview page and `/api/status-card`, which
swaps it back in on the live refresh — so a value passed by only one of them would show up and
then disappear a few seconds later. That is pinned here too.
"""
import pathlib
import re

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
LANGS = ("en", "it", "fr", "de", "pl", "pt-PT", "nl")


def _read(rel):
    return (WEB / rel).read_text(encoding="utf-8")






# ── A rate of zero is a rate (#218, the free-charging end of it) ─────────────────
# An owner who charges only from his own roof has a blend of exactly 0.0. Jinja treats that as
# false, so both surfaces went blank — the trip cost printed "—" ("we don't know") to the one
# person who knows for certain, and the battery card said nothing at all. Truthiness is the bug.







@pytest.mark.parametrize("lang", LANGS)
def test_every_language_has_the_label_and_its_explanation(lang):
    import json
    t = json.loads(_read(f"locales/{lang}.json"))["translations"]
    for key in ("blended_price", "blended_price_help"):
        assert key in t and t[key].strip(), f"{lang}.json is missing {key}"


def test_the_help_text_says_what_moves_the_number():
    """The explanation earns its place only if it carries the non-obvious half.

    That charging moves the rate is guessable; that DRIVING does not is the part nobody derives
    on their own, and it is the whole reason a trip taken after 300 km costs the same per kWh as
    one taken right after the charge.
    """
    import json
    en = json.loads(_read("locales/en.json"))["translations"]["blended_price_help"]
    assert "driving" in en.lower(), "the help must state that driving does not move the rate"
    assert "weighted average" in en.lower(), "the help must name the model it uses"


