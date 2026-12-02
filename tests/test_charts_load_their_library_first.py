"""A page that draws a chart must load Chart.js BEFORE the code that calls it (beta #38, @michapr).

His "Consumption vs outside temperature" card came out blank in v3.14.19: the caption underneath it
printed the trend line — so the server had the points and the fit — while the canvas stayed empty and
the console said nothing. The card had been added at the TOP of statistics.html, and the page loads
`chart.umd.min.js` further down, next to the monthly charts. When the card's inline script ran, the
library did not exist yet, and its own guard (`typeof Chart === 'undefined'`) returned in silence.
The four charts below the include drew normally, which is exactly what he reported: *this* one is empty.

The suite could not see it: every test here renders the template or reads the context, and both were
correct. What was wrong was the ORDER in which the browser executes what we render — so this test reads
the templates as text and checks that order, the one thing an assertion on the output cannot catch."""
import pathlib
import re

TEMPLATES = pathlib.Path(__file__).resolve().parent.parent / "web" / "templates"
LIBS = ("echarts.min.js", "leappulse-charts.js", "band-chart.js")


def _pages_that_draw():
    """Every template that constructs an ECharts chart, with its text."""
    return [(p, p.read_text(encoding="utf-8"))
            for p in sorted(TEMPLATES.rglob("*.html"))
            if "LeapPulseCharts." in p.read_text(encoding="utf-8")
            or "mateBandChart(" in p.read_text(encoding="utf-8")]


def test_at_least_one_page_draws_charts():
    assert _pages_that_draw(), "no template calls LeapPulseCharts or mateBandChart — has the library changed?"


def test_every_chart_page_loads_the_library_before_using_it():
    base_html = (TEMPLATES / "base.html").read_text(encoding="utf-8")
    content_pos = base_html.find("{% block content %}")
    assert content_pos != -1
    for lib in LIBS:
        pos = base_html.find(lib)
        assert pos != -1, f"base.html must load {lib}"
        assert pos < content_pos, f"base.html must load {lib} before {{% block content %}}"
