export interface CockpitVehicle {
  id: number;
  vin: string;
  vin_masked: string;
  car_type: string;
  year?: number | null;
  is_reev: boolean;
  capacity_kwh?: number | null;
  capacity_nominal_kwh?: number | null;
  abilities?: number[] | null;
  has_picture: boolean;
}

export interface CockpitStatus {
  soc?: number | null;
  range_km?: number | null;
  odometer_km?: number | null;
  speed_kmh?: number | null;
  gear?: string | null;
  charging?: number | boolean | null;
  plug_connected?: number | boolean | null;
  charge_power_kw?: number | null;
  charge_voltage_v?: number | null;
  charge_current_a?: number | null;
  remaining_charge_min?: number | null;
  is_locked?: number | boolean | null;
  climate_on?: number | boolean | null;
  climate_cooling?: number | boolean | null;
  climate_heating?: number | boolean | null;
  climate_defrost?: number | boolean | null;
  climate_mode?: number | null;
  climate_target_temp?: number | null;
  inside_temp?: number | null;
  outside_temp?: number | null;
  battery_min_temp?: number | null;
  trunk_open?: number | boolean | null;
  windows_open?: number | boolean | null;
  sunshade_pct?: number | null;
  ready?: number | boolean | null;
  security_active?: number | boolean | null;
  fuel_level_pct?: number | null;
  fuel_liters?: number | null;
  fuel_range_km?: number | null;
  combined_range_km?: number | null;
  tire_fl_bar?: number | null;
  tire_fr_bar?: number | null;
  tire_rl_bar?: number | null;
  tire_rr_bar?: number | null;
  tire_fl_alarm?: number | null;
  tire_fr_alarm?: number | null;
  tire_rl_alarm?: number | null;
  tire_rr_alarm?: number | null;
  door_driver_open?: number | boolean | null;
  door_passenger_open?: number | boolean | null;
  door_rear_left_open?: number | boolean | null;
  door_rear_right_open?: number | boolean | null;
  data_age_s?: number | null;
  position_age_s?: number | null;
  state: 'driving' | 'charging' | 'stale' | 'parked';
  driving: boolean;
  driving_stale: boolean;
}

export interface DataLinkInfo {
  ok?: boolean;
  cloud_ok?: boolean;
  car_ok?: boolean;
  stale?: boolean;
  headline?: string;
  detail?: string;
  frame_age_s?: number | null;
  poll_age_s?: number | null;
  last_error?: string | null;
}

export interface CockpitSnapshot {
  vehicle: CockpitVehicle | null;
  status: CockpitStatus | null;
  charge_limit: number | null;
  charge_schedule_window: { enabled?: boolean; start?: string; end?: string } | null;
  v2l: {
    active?: boolean;
    power_kw?: number | null;
    energy_kwh?: number | null;
  } | null;
  data_link: DataLinkInfo | null;
  position: {
    lat: number | null;
    lon: number | null;
    position_age_s?: number | null;
    refresh_s: number;
    track?: { key?: string; segments?: Array<Array<[number, number]>> } | null;
  };
  last_charge: {
    id: number;
    started_at?: string;
    start_soc?: number | null;
    end_soc?: number | null;
    duration_min?: number | null;
    charge_type?: string | null;
    max_power_kw?: number | null;
    cost?: number | null;
    location_name?: string | null;
    energy_view?: {
      headline?: string;
      headline_kwh?: number | null;
      battery_kwh?: number | null;
      wallbox_eff?: number | null;
    };
  } | null;
  recent_trips: Array<{
    id: number;
    started_at?: string;
    distance_km?: number | null;
    duration_min?: number | null;
    efficiency_kwh_100km?: number | null;
    start_soc?: number | null;
    end_soc?: number | null;
  }>;
  trip_places?: Record<string, { start?: string; end?: string }>;
}
