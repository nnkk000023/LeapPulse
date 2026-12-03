"""Per-vehicle capability profile (web wrapper over shared.capability_common)."""
from __future__ import annotations

import os as _os
import sys as _sys
from pathlib import Path as _Path
from typing import Callable, Optional

_root = str(_Path(__file__).resolve().parent.parent)
if _root not in _sys.path:
    _sys.path.append(_root)

from shared.capability_common import (  # noqa: E402, F401
    CHARGE_SCHEDULE_WEEKLY_ABILITY,
    COMMAND_ABILITY,
    COMMAND_FEATURE,
    FEATURES,
    MODEL_ABSENT,
    _WINDOW_PAIRS,
    _active_region,
    _cn_window_pairs,
    _default_get_setting,
    _default_set_setting,
    _is_meaningful,
    _key,
    ability_supported,
    battery_range_km,
    charge_schedule_advanced,
    has_soc_reading,
    is_core,
    is_shown,
    kind,
    load,
    model_hidden,
    parse_abilities,
    save,
    seed_from_signals,
    set_verdict,
    verdict,
    window_open_states,
)


def command_shown(vin: str, command_key: str, get_setting: Optional[Callable] = None,
                  *, abilities=None, car_type: str = "") -> bool:
    """Should a UI/MQTT command button named `command_key` be exposed?"""
    if _os.environ.get("MATE_DEMO", "").lower() not in ("1", "true"):
        if car_type and model_hidden(car_type, COMMAND_FEATURE.get(command_key, command_key)):
            return False
        from ui_command_access import command_allowed
        return command_allowed(vin, command_key, get_setting or _default_get_setting())
    if not ability_supported(command_key, abilities):
        return False
    feat = COMMAND_FEATURE.get(command_key)
    return True if feat is None else is_shown(vin, feat, get_setting, car_type=car_type)
