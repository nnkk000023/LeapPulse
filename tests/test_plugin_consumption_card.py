"""The car's own two consumptions, from getPlugInLastNweeks100kmEC (beta #11/#22).

Measured by the car rather than worked out here: no nominal pack, no nominal tank, no percentages.
The figures match the official app's "last 6 weeks" screen to the decimal — @pdifeo's C10 REEV
returned 11.1 kWh + 1.6 L where his app showed 11,1 and 1,6, and our own B10 returns 20.0 + 0.0.

⚠️ The endpoint takes NO date range: the request carries the VIN and nothing else, so unlike getEC
it cannot be asked for a month. It answers its own six weeks — which is why the window is printed on
the card, beside monthly tiles that mean something different.
"""
import json
import pathlib

import pytest

jinja2 = pytest.importorskip("jinja2", reason="template render needs jinja2")

ROOT = pathlib.Path(__file__).resolve().parent.parent
MAIN = (ROOT / "web" / "main.py").read_text()












# ── wiring ───────────────────────────────────────────────────────────────────









@pytest.mark.parametrize("lang", ["en", "it", "fr", "de", "nl", "pl", "pt-PT"])
def test_the_labels_exist_in_every_language(lang):
    d = json.loads((ROOT / "web" / "locales" / f"{lang}.json").read_text())["translations"]
    for key in ("plugin_consumption_label", "plugin_consumption_note"):
        assert d.get(key), f"{lang} is missing {key}"
    assert "6" in d["plugin_consumption_label"], f"{lang} lost the window from the label"
