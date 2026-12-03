export interface EnergySummaryResponse {
  stats: {
    total_charges?: number;
    total_kwh?: number;
    total_cost?: number | null;
    avg_cost_per_kwh?: number | null;
    avg_kwh?: number | null;
  };
  ac_dc: {
    ac_count?: number;
    dc_count?: number;
    ac_kwh?: number;
    dc_kwh?: number;
    home_kwh?: number;
  };
  is_reev: boolean;
  wallbox_enabled: boolean;
  currency: string;
  region: 'CN' | 'INTL' | string;
  charge_types: Record<string, string>;
  today: string;
}

export interface ChargeItem {
  id: number;
  started_at: string;
  ended_at?: string | null;
  energy_added_kwh?: number | null;
  duration_min?: number | null;
  max_power_kw?: number | null;
  gross_kwh?: number | null;
  solar_kwh?: number | null;
  ac_energy_kwh?: number | null;
  cost?: number | null;
  free?: number | boolean | null;
  location_type?: string | null;
  charge_type?: string | null;
  start_soc?: number | null;
  end_soc?: number | null;
  odometer_km?: number | null;
  address?: string | null;
  station_name?: string | null;
  charging_place_name?: string | null;
  note?: string | null;
  is_manual?: number | boolean | null;
  merged_count?: number;
}

export interface ChargeCurveResponse {
  charge_id: number;
  times: number[];
  power: Array<number | null>;
  soc: Array<number | null>;
  battery_temp: Array<number | null>;
  outside_temp: Array<number | null>;
  remaining_min: Array<number | null>;
  wb_power?: Array<number | null> | null;
  facts?: {
    battery_temp?: [number, number] | null;
    outside_temp?: [number, number] | null;
    avg_kw?: number | null;
  };
}

export interface ChargesCalendarResponse {
  year: number;
  month: number;
  today: string;
  days: Record<
    string,
    {
      count?: number;
      kwh?: number;
      cost?: number | null;
      has_cost?: boolean;
    }
  >;
  total: {
    count?: number;
    kwh?: number;
    cost?: number | null;
  };
}

export interface FuelPurchase {
  id: number;
  ts: string;
  liters: number;
  price_per_l?: number | null;
  total_cost?: number | null;
  note?: string | null;
  fuel_before_pct?: number | null;
}

export interface FuelDetected {
  id: number;
  ts: string;
  delta_pct?: number | null;
  est_liters?: number | null;
  fuel_before_pct?: number | null;
  fuel_after_pct?: number | null;
}

export interface ReevResponse {
  is_reev: boolean;
  summary: {
    ev_pct?: number | null;
    ev_km?: number | null;
    fuel_km?: number | null;
    total_liters?: number | null;
    total_cost?: number | null;
    avg_l_100km?: number | null;
  } | null;
  purchases: FuelPurchase[];
  detected: FuelDetected[];
  currency: string;
}

export interface TouBand {
  label?: string;
  start_hour: number;
  end_hour: number;
  rate: number;
  days?: string;
}

export interface ChargingPlace {
  id: number;
  vehicle_id: number;
  name: string;
  latitude: number;
  longitude: number;
  radius_m: number;
  rate: number;
  charge_type: string;
  enabled: number;
}

export interface TariffsResponse {
  prices: {
    price_home_kwh?: number;
    price_ac_kwh?: number;
    price_fast_kwh?: number;
    price_hpc_kwh?: number;
  };
  cost_config: {
    mode: string;
    modes: Record<string, string>;
    method: string;
    bands: TouBand[];
  };
  charge_types: Record<string, string>;
  currency: string;
  places: {
    charging_places: ChargingPlace[];
    charging_place_totals: Array<{ name: string; sessions: number; cost: number | null }>;
    charging_place_vehicle_id: number | null;
  };
}

export interface WallboxResponse {
  enabled: boolean;
  configured: boolean;
  live: {
    power_w?: number | null;
    power_kw?: number | null;
    current_a?: number | null;
    voltage_v?: number | null;
    energy_kwh?: number | null;
    cost?: number | null;
    state?: string | null;
  } | null;
  max_current: {
    value: number;
    min: number;
    max: number;
    step: number;
    unit: string;
  } | null;
  car_plugged: boolean;
  car_model: string;
  totals: {
    ac?: number | null;
    dc?: number | null;
    eff?: number | null;
  };
  sessions_tree: Array<{
    label: string;
    ac?: number | null;
    dc?: number | null;
    eff?: number | null;
    months: Record<
      string,
      {
        label: string;
        ac?: number | null;
        dc?: number | null;
        eff?: number | null;
      }
    >;
  }>;
  currency: string;
}
