export interface TyreReading {
  bar: number | null;
  alarm: number | null;
  status: string;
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

export interface DiagnosticsResponse {
  vehicle: { id: number; vin: string; car_type: string; year?: number | null } | null;
  status: Record<string, unknown>;
  tyre_warning: { level?: string; tyres?: string[] } | null;
  tyres: Record<'fl' | 'fr' | 'rl' | 'rr', TyreReading>;
  tyre_history_30d: TyreDayPoint[];
  tyre_history_90d: TyreDayPoint[];
  v2l: { sessions?: number; total_kwh?: number | null } | null;
  system_info: Record<string, unknown>;
  db_size_mb: number;
  unit_system: string;
  bundle_path: string;
}

export interface BatteryHealthResponse {
  last_full: { started_at?: string; energy_added_kwh?: number | null; end_soc?: number | null } | null;
  capacity_kwh: number;
  nominal_kwh: number | null;
  health: {
    soh_pct?: number | null;
    estimated_kwh?: number | null;
    qualifying_charges?: number;
    points?: Array<{ date: string; soh_pct?: number | null; kwh?: number | null }>;
  };
  vampire: {
    avg_drop_per_day?: number | null;
    total_events?: number;
    events?: Array<{
      started_at?: string;
      hours?: number;
      drop_pct?: number;
      drop_per_day?: number;
    }>;
  };
}

export interface StatisticsResponse {
  grouped: Array<{
    label: string;
    month?: string;
    trips?: number;
    distance_km?: number;
    energy_kwh?: number;
    efficiency_kwh_100km?: number | null;
    cost?: number | null;
  }>;
  totals: {
    total_km?: number;
    total_trips?: number;
    total_kwh?: number;
    avg_efficiency?: number | null;
    v2l_total_kwh?: number | null;
    cost100?: { per_100km?: number | null } | null;
    reev_breakeven?: { breakeven_kwh_price?: number | null } | null;
    reev_fuel?: { total_liters?: number | null; avg_l_100km?: number | null } | null;
  };
  efftemp: Array<{
    temp_c?: number | null;
    efficiency_kwh_100km?: number | null;
  }>;
  is_reev: boolean;
  currency: string;
}

export interface MonthlyReportResponse {
  report: {
    month: string;
    has_data: boolean;
    distance_km?: number;
    trips?: number;
    charges?: number;
    energy_added_kwh?: number;
    cost?: number | null;
    avg_efficiency?: number | null;
  };
  track: Array<Array<[number, number] | { lat: number; lon: number }>>;
  region: 'CN' | 'INTL' | string;
  currency: string;
}

export interface MaintenanceResponse {
  maint: {
    baseline_date?: string | null;
    baseline_km?: number | null;
    items: Array<{
      key: string;
      label: string;
      pct?: number;
      remaining_km?: number | null;
      remaining_days?: number | null;
      due?: boolean;
      last_date?: string | null;
    }>;
  };
  tyres: {
    summer_km?: number;
    winter_km?: number;
    summer_prior_km?: number;
    winter_prior_km?: number;
  };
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
  currency: string;
  today: string;
}
