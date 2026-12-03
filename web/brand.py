"""Central brand identity, hub navigation metadata, and AGPL-3.0 attribution for LeapPulse."""
from __future__ import annotations

import os
from typing import Callable

APP_NAME = "LeapPulse"
APP_NAME_ZH = "零脉"
APP_TAGLINE = "零脉智联 · 私有新能源数字座舱"
LICENSE_NAME = "GNU AGPL-3.0"
DEFAULT_REPO_URL = "https://github.com/nnkk000023/LeapPulse"

UPSTREAM_CREDITS = (
    {
        "name": "ProtossBlaster/leapmotor-mate",
        "url": "https://github.com/ProtossBlaster/leapmotor-mate",
        "license": "AGPL-3.0",
        "role_key": "about_credit_mate",
        "role_fallback": "Core telemetry recorder, analytics & remote control engine",
    },
    {
        "name": "MiRaToo/ha-leapmotor-cn",
        "url": "https://github.com/MiRaToo/ha-leapmotor-cn",
        "license": "AGPL-3.0",
        "role_key": "about_credit_hacn",
        "role_fallback": "Mainland China Leapmotor cloud protocol & crypto reference",
    },
    {
        "name": "MiRaToo/LeapMore",
        "url": "https://github.com/MiRaToo/LeapMore",
        "license": "GPL-3.0",
        "role_key": "about_credit_leapmore",
        "role_fallback": "China model battery specifications & UX inspiration",
    },
)

PAGE_TO_HUB = {
    "overview": "overview",
    "commands": "control",
    "prepare_car": "control",
    "scheduling": "control",
    "navigation": "control",
    "trips": "journeys",
    "trip_detail": "journeys",
    "trip_similar": "journeys",
    "map": "journeys",
    "events": "journeys",
    "charges": "energy",
    "reev": "energy",
    "fuel": "energy",
    "costs": "energy",
    "wallbox": "energy",
    "vehicle": "insights",
    "statistics": "insights",
    "report": "insights",
    "battery": "insights",
    "maintenance": "insights",
    "settings": "settings",
}


def get_repo_url(get_setting: Callable[[str, str], str] | None = None) -> str:
    env_url = os.environ.get("LEAPPULSE_REPO_URL", "").strip()
    if env_url:
        return env_url
    if get_setting is not None:
        try:
            saved = (get_setting("project_repo_url", "") or "").strip()
            if saved:
                return saved
        except Exception:  # noqa: BLE001
            pass
    return DEFAULT_REPO_URL


def hub_for_page(page: str | None) -> str:
    return PAGE_TO_HUB.get(page or "overview", "overview")
