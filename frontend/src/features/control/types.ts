export interface ComfortRow {
  icon: 'seat_heat' | 'seat_vent' | 'mirror' | 'steering';
  accent: 'heat' | 'vent';
  label_key: string;
  value: number;
  on: boolean;
  control: 'slider' | 'steering' | 'toggle' | null;
  skey: string;
  func?: 'heat' | 'vent';
  position?: 'driver' | 'copilot';
  cmd_on?: string;
  cmd_off?: string;
  remote?: boolean;
}

export interface ControlStateResponse {
  vehicle: {
    id: number;
    vin: string;
    car_type: string;
    year?: number | null;
    abilities?: number[] | null;
  } | null;
  status: {
    is_locked?: number | boolean | null;
    trunk_open?: number | boolean | null;
    windows_open?: number | boolean | null;
    sunshade_pct?: number | null;
    climate_on?: number | boolean | null;
    climate_cooling?: number | boolean | null;
    climate_heating?: number | boolean | null;
    climate_defrost?: number | boolean | null;
    climate_mode?: number | null;
    climate_target_temp?: number | null;
    fan_level?: number | null;
    recirculation?: number | boolean | null;
    inside_temp?: number | null;
    latitude?: number | null;
    longitude?: number | null;
  };
  comfort: ComfortRow[];
  windows: {
    pct: number;
    stops: number[];
  };
  fan_top: number;
  charge_limit: number | null;
  simple_charge_scheduler: boolean;
  prepare_car_shown: boolean;
  commands_allowed: Record<string, boolean>;
  cooldown_remaining_s: number;
  driving: boolean;
  driving_locked: string[];
}
