/**
 * Vehicle feature types — aligned to the live /api/v2/vehicle/* shapes
 * (verified 2026-12-03 against the Demo server, C11 REEV / Shanghai).
 *
 * Earlier revisions of these types described shapes the API does not
 * return (maintenance `items`, statistics flat `grouped` rows, battery
 * `health.soh_pct`, vampire `events`, currency as a plain string), so
 * several vehicle views rendered "—" or crashed. Do not "fix" these
 * back to the old shapes without re-checking the live responses.
 * Backend is untouched by this round; the frontend adapts here.
 */

/** Currency as the API returns it: an object { name, symbol, pos, dec }. */
export type CurrencyValue = string | { symbol?: string; name?: string } | null | undefined;

export function currencySymbol(c: CurrencyValue): string {
  if (typeof c === 'string') return c;
  return c?.symbol ?? '¥';
}

export interface TyreReading {
  bar: number | null;
  alarm: number | null;
  status: string | null;
}

export interface TyreDayPoint {
  day: string;
  fl_min?: number | null;
  fl_max?: number | null;
  fr_min?: number | null;
  fr_max?: number | null;
  rl_min?: number | null;
  rl_max?: number | null;
  rr_min?: number | null;
  rr_max?: number | null;
  outside_temp_avg?: number | null;
}

/** Latest vehicle status snapshot (subset of the fields the API returns). */
export interface DiagnosticsStatus {
  latitude?: number | null;
  longitude?: number | null;
  speed_kmh?: number | null;
  odometer_km?: number | null;
  soc?: number | null;
  outside_temp?: number | null;
  inside_temp?: number | null;
  climate_target_temp?: number | null;
  battery_min_temp?: number | null;
  range_km?: number | null;
  gear?: string | null;
  charging?: number | boolean | null;
  is_locked?: number | boolean | null;
  climate_on?: number | boolean | null;
  trunk_open?: number | boolean | null;
  windows_open?: number | boolean | null;
  sunshade_pct?: number | null;
  plug_connected?: number | boolean | null;
  remaining_charge_min?: number | null;
  charge_voltage_v?: number | null;
  charge_current_a?: number | null;
  charge_power_kw?: number | null;
  fan_level?: number | null;
  recirculation?: number | boolean | null;
  climate_mode?: number | null;
  fuel_level_pct?: number | null;
  fuel_range_km?: number | null;
  combined_range_km?: number | null;
  fuel_liters?: number | null;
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
  window_fl_open?: number | boolean | null;
  window_rl_open?: number | boolean | null;
  last_seen?: string | null;
  last_seen_s?: number | null;
  [key: string]: unknown;
}

export interface V2lSummary {
  has_data?: boolean;
  ever_used?: boolean;
  active?: boolean;
  power_w?: number | null;
  energy_wh?: number | null;
  peak_w?: number | null;
  end?: string | null;
  duration?: string | null;
  power_max_w?: number | null;
}

export interface DiagnosticsResponse {
  vehicle: {
    id: number;
    vin: string;
    car_type: string;
    year?: number | null;
    abilities?: number[] | null;
    capacity_kwh?: number | null;
    capacity_nominal_kwh?: number | null;
  } | null;
  status: DiagnosticsStatus;
  tyre_warning: { level?: string; tyres?: string[] } | null;
  tyres: Record<'fl' | 'fr' | 'rl' | 'rr', TyreReading>;
  tyre_history_30d: TyreDayPoint[];
  tyre_history_90d: TyreDayPoint[];
  v2l: V2lSummary | null;
  system_info: Record<string, unknown>;
  db_size_mb: number;
  unit_system: string;
  bundle_path: string;
}

export interface BatteryHealthPoint {
  date: string;
  soh_pct?: number | null;
  kwh?: number | null;
  capacity_kwh?: number | null;
  charge_id?: number;
}

export interface VampireWindow {
  start?: string;
  end?: string;
  hours?: number | null;
  drop_pct?: number | null;
  pct_per_day?: number | null;
  reliable?: boolean;
  low_conf?: string | null;
  ongoing?: boolean;
}

export interface BatteryHealthResponse {
  last_full: { started_at?: string; energy_added_kwh?: number | null; end_soc?: number | null } | null;
  capacity_kwh: number;
  nominal_kwh: number | null;
  health: {
    /** Legacy field: the API currently returns null here. */
    soh_pct?: number | null;
    /** Live headline SoH (latest window estimate). May exceed 100% — see note in BatteryHealthView. */
    latest_soh_pct?: number | null;
    latest_capacity_kwh?: number | null;
    estimated_kwh?: number | null;
    qualifying_charges?: number;
    sample_count?: number;
    points?: BatteryHealthPoint[];
  };
  vampire: {
    /** Legacy field: the API currently returns null here. */
    avg_drop_per_day?: number | null;
    typical_pct_per_day?: number | null;
    windows?: VampireWindow[];
    count?: number;
    measurable_count?: number;
    /** Back-compat alias for older vampire payloads. */
    events?: Array<{
      started_at?: string;
      hours?: number;
      drop_pct?: number;
      drop_per_day?: number;
    }>;
  };
}

export interface StatisticsMonth {
  label: string;
  trip_count?: number;
  total_km?: number;
  total_regen_kwh?: number;
  total_fuel_l?: number;
  total_kwh?: number;
  avg_efficiency?: number | null;
}

export interface StatisticsResponse {
  grouped: Array<{
    label: string;
    months: Record<string, StatisticsMonth>;
    trip_count?: number;
    total_km?: number;
    total_regen_kwh?: number;
    total_fuel_l?: number;
    total_kwh?: number;
  }>;
  totals: {
    trip_count?: number;
    total_km?: number;
    total_kwh_used?: number;
    total_drive_min?: number;
    avg_efficiency?: number | null;
    best_efficiency?: number | null;
    total_regen_kwh?: number;
    charge_count?: number;
    total_kwh_battery?: number;
    total_cost?: number | null;
    total_kwh_charged?: number;
    v2l_total_kwh?: number | null;
    cost100?: {
      total_100km?: number | null;
      elec_100km?: number | null;
      fuel_100km?: number | null;
      per_100km?: number | null;
    } | null;
    reev_fuel?: {
      engine_trips?: number;
      total_l?: number | null;
      engine_km?: number | null;
      avg_l_100km?: number | null;
      engine_l_100km?: number | null;
      total_cost?: number | null;
    } | null;
    reev_total?: {
      total_km?: number;
      total_kwh?: number;
      total_fuel_l?: number | null;
    } | null;
    reev_breakeven?: { breakeven_kwh_price?: number | null } | null;
  };
  efftemp: {
    points?: Array<{ t?: number | null; e?: number | null; km?: number | null; ts?: string }>;
    bins?: Array<{ lo?: number; hi?: number; mean?: number | null; n?: number }>;
    trend?: number | null;
    line?: number | null;
    fuel_points?: Array<{ t?: number | null; e?: number | null }>;
  } | Array<{ temp_c?: number | null; efficiency_kwh_100km?: number | null }>;
  is_reev: boolean;
  currency: CurrencyValue;
}

export interface MonthlyReportCur {
  trip_count?: number;
  total_km?: number;
  total_kwh_used?: number;
  regen_kwh?: number;
  drive_min?: number;
  avg_efficiency?: number | null;
  charge_count?: number;
  charge_kwh?: number;
  charge_cost?: number | null;
  refuel_count?: number;
  refuel_l?: number;
  refuel_cost?: number | null;
  elec_cost_driven?: number | null;
  fuel_l_burned?: number;
  fuel_cost_burned?: number | null;
  fuel_engine_km?: number;
}

export interface MonthlyReportResponse {
  report: {
    month: string;
    has_data: boolean;
    month_empty?: boolean;
    label?: string;
    prev_month?: string | null;
    next_month?: string | null;
    months?: Array<{ key: string; label: string }>;
    cur?: MonthlyReportCur;
    prev?: MonthlyReportCur;
    deltas?: {
      km?: { diff?: number; pct?: number };
      kwh_used?: { diff?: number; pct?: number };
      cost?: { diff?: number; pct?: number };
      charge_kwh?: { diff?: number; pct?: number };
      efficiency?: { diff?: number; pct?: number };
    };
    daily?: Array<{ day: number; km?: number; cost?: number }>;
    // Legacy flat fields (older report shape) — kept optional, not relied on.
    distance_km?: number;
    trips?: number;
    charges?: number;
    energy_added_kwh?: number;
    cost?: number | null;
    avg_efficiency?: number | null;
  };
  track: Array<Array<[number, number] | { lat: number; lon: number }>>;
  region: 'CN' | 'INTL' | string;
  currency: CurrencyValue;
}

export interface MaintenanceRow {
  service_type: string;
  label: string;
  category?: string;
  /** Emoji string supplied by the backend (e.g. "🔧"). Never render it —
   *  the ledger maps category/service_type to a linear lucide icon instead. */
  icon?: string;
  status?: string;
  priority?: string;
  next_text?: string;
  interval_text?: string;
  last_text?: string;
  from_log?: boolean;
  last_cost?: number | null;
  last_date?: string | null;
  km_pct?: number | null;
  time_pct?: number | null;
}

export interface MaintenanceResponse {
  maint: {
    has_pack?: boolean;
    verified?: boolean;
    car_type?: string;
    summary?: { overdue?: number; soon?: number; ok?: number; total?: number };
    rows: MaintenanceRow[];
    attention?: string[];
    baseline_date?: string | null;
    baseline_km_input?: number | null;
    current_km_disp?: string | null;
    current_km_input?: number | null;
    dist_unit?: string;
  };
  tyres: {
    summer_km?: number | null;
    winter_km?: number | null;
    summer_prior_km?: number | null;
    winter_prior_km?: number | null;
  } | null;
  registry: Array<{
    id: number;
    kind: string;
    kind_label?: string;
    date: string;
    km?: number | null;
    cost?: number | null;
    note?: string | null;
  }>;
  event_kinds: string[];
  dist_unit: string;
  currency: CurrencyValue;
  today: string;
}
