export interface TripSummaryStats {
  total_trips?: number;
  total_km?: number;
  avg_efficiency_kwh_100km?: number | null;
  total_energy_kwh?: number | null;
  total_fuel_l?: number | null;
  total_cost?: number | null;
}

export interface JourneysSummaryResponse {
  summary: TripSummaryStats;
  region: 'CN' | 'INTL' | string;
  currency: string;
  is_reev: boolean;
  today: string;
}

export interface TripListItem {
  id: number;
  started_at: string;
  ended_at?: string | null;
  distance_km?: number | null;
  duration_min?: number | null;
  energy_used_kwh?: number | null;
  efficiency_kwh_100km?: number | null;
  start_soc?: number | null;
  end_soc?: number | null;
  start_lat?: number | null;
  start_lon?: number | null;
  end_lat?: number | null;
  end_lon?: number | null;
  start_place?: string | null;
  end_place?: string | null;
  drive_mode?: string | null;
  one_pedal?: number | null;
  note?: string | null;
  merged_count?: number;
  /** Electric cost line, as the list endpoint returns it: the trip's
   *  energy priced from the battery's paid stock / blended rate (an
   *  allocation, not a metered payment). The DETAIL endpoint additionally
   *  returns it summed with fuel_cost as `cost_total`; the list does not,
   *  so the frontend sums the two lines itself — same formula as
   *  db_reader.get_trip_detail. */
  cost?: number | null;
  /** Fuel cost line (REEV engine trips): litres × the tank's blended
   *  price at trip start. Null until a refuel has been logged. */
  fuel_cost?: number | null;
  cost_total?: number | null;
  fuel_used_l?: number | null;
  ec_stable?: number | null;
  ec_pending?: boolean;
  elevation_gain_m?: number | null;
  elevation_loss_m?: number | null;
  outside_temp_c?: number | null;
}

export interface TripPositionPoint {
  recorded_at?: string;
  lat?: number | null;
  lon?: number | null;
  speed?: number | null;
  power?: number | null;
  soc?: number | null;
  elevation_m?: number | null;
  outside_temp?: number | null;
}

export interface TripDetail extends TripListItem {
  positions?: TripPositionPoint[];
  charges?: Array<{
    id: number;
    started_at?: string;
    energy_added_kwh?: number | null;
    cost?: number | null;
    cost_fmt?: string | null;
    location_type?: string | null;
  }>;
  weather_summary?: string | null;
  avg_speed_kmh?: number | null;
  max_speed_kmh?: number | null;
}

export interface TripDetailResponse {
  trip: TripDetail;
  prev_trip_id: number | null;
  next_trip_id: number | null;
  region: 'CN' | 'INTL' | string;
  currency: string;
  gpx_path: string;
}

export interface TripsCalendarResponse {
  year: number;
  month: number;
  today: string;
  days: Record<
    string,
    {
      count?: number;
      distance_km?: number;
      regen_kwh?: number;
      cost?: number | null;
    }
  >;
  total: {
    count?: number;
    distance_km?: number;
    cost?: number | null;
  };
}

export interface ChargingStationMarker {
  /** Numeric id on some backends; the map endpoint keys stations by a
   *  "lat,lon" string instead (see normalize.ts). */
  id?: number | string;
  name?: string | null;
  lat: number;
  lon: number;
  sessions?: number;
  kwh?: number;
  cost?: number | null;
  cost_fmt?: string | null;
  recent?: Array<{
    id: number;
    started_at?: string;
    energy_added_kwh?: number | null;
    cost?: number | null;
    cost_fmt?: string | null;
  }>;
}

export interface FrequentPlaceMarker {
  name?: string | null;
  lat: number;
  lon: number;
  visits?: number;
}

export interface FootprintMapResponse {
  region: 'CN' | 'INTL' | string;
  currency: string;
  track: Array<Array<{ lat: number; lon: number } | [number, number]>>;
  stations: ChargingStationMarker[];
  places: FrequentPlaceMarker[];
  car_position: { lat: number | null; lon: number | null };
  trips_shown: number;
  stations_top_n: number;
  min_sessions: number;
}

export interface EventItem {
  id?: string | number;
  kind?: string;
  group?: string;
  title?: string;
  detail?: string;
  time_label?: string;
  recorded_at?: string;
  trip_id?: number | null;
  charge_id?: number | null;
}

export interface EventsResponse {
  ev: {
    days: Array<{
      date: string;
      label: string;
      items: EventItem[];
    }>;
    count: number;
    part: number;
    more?: boolean;
    version?: string;
  };
  groups: string[];
  ranges: string[];
  default_range: string;
}
