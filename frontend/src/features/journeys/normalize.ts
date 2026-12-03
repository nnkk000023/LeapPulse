import type {
  ChargingStationMarker,
  FootprintMapResponse,
  FrequentPlaceMarker,
  TripDetailResponse,
  TripPositionPoint,
} from './types';

/**
 * Adapters between the v2 API's actual wire shapes and the frontend's
 * declared types. The journeys endpoints predate the 3.0 frontend types
 * and were never aligned (the same class of drift that broke the
 * vehicle page in round 4):
 *
 * - GET /journeys/map → track is a list of trips; each trip is a list
 *   of chunks `{ points: [[lat, lon], …], gap }` — NOT the flat
 *   point arrays the types claimed. Feeding those chunk objects into
 *   the map produced [undefined, undefined] coordinates and Leaflet
 *   threw "Invalid LatLng object", white-screening the page.
 * - stations / places use `latitude` / `longitude` (stations also use
 *   a string `key`, not a numeric `id`).
 * - GET /journeys/trips/{id} → positions use `latitude` / `longitude`
 *   / `speed_kmh` / `power_kw` / `outside_temp_c`, not the
 *   `lat` / `lon` / `speed` / `power` the detail panel reads.
 *
 * Everything below is defensive: unknown point forms are dropped, never
 * passed through, so one bad point can no longer crash a map.
 */

type RawPoint =
  | [number, number]
  | { lat?: number | null; lon?: number | null }
  | { latitude?: number | null; longitude?: number | null };

interface RawTrackChunk {
  points?: RawPoint[];
  gap?: boolean;
}

function toPair(pt: RawPoint): [number, number] | null {
  let lat: unknown;
  let lon: unknown;
  if (Array.isArray(pt)) {
    [lat, lon] = pt;
  } else if (pt && typeof pt === 'object') {
    const p = pt as { lat?: unknown; lon?: unknown; latitude?: unknown; longitude?: unknown };
    lat = p.lat ?? p.latitude;
    lon = p.lon ?? p.longitude;
  }
  if (typeof lat !== 'number' || typeof lon !== 'number') return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return [lat, lon];
}

function chunkPoints(chunk: RawTrackChunk | RawPoint[]): Array<[number, number]> {
  const rawPts: RawPoint[] = Array.isArray(chunk) ? chunk : (chunk.points ?? []);
  const out: Array<[number, number]> = [];
  for (const pt of rawPts) {
    const pair = toPair(pt);
    if (pair) out.push(pair);
  }
  return out;
}

/** Raw track (trips → chunks) → flat list of drawable polyline segments. */
export function normalizeTrack(raw: unknown): Array<Array<[number, number]>> {
  if (!Array.isArray(raw)) return [];
  const segments: Array<Array<[number, number]>> = [];
  for (const trip of raw) {
    if (!Array.isArray(trip)) continue;
    for (const chunk of trip as Array<RawTrackChunk | RawPoint[]>) {
      const pts = chunkPoints(chunk);
      if (pts.length >= 2) segments.push(pts);
    }
  }
  return segments;
}

interface RawStation {
  id?: number | string;
  key?: string;
  name?: string | null;
  lat?: number | null;
  lon?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  sessions?: number;
  kwh?: number;
  cost?: number | null;
  cost_fmt?: string | null;
  recent?: ChargingStationMarker['recent'];
}

interface RawPlace {
  name?: string | null;
  lat?: number | null;
  lon?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  visits?: number;
}

interface RawFootprintMap extends Omit<FootprintMapResponse, 'track' | 'stations' | 'places'> {
  track: unknown;
  stations?: RawStation[];
  places?: RawPlace[];
}

export function normalizeFootprintMap(rawResponse: FootprintMapResponse): FootprintMapResponse {
  // The wire shape differs from the declared type (see header comment);
  // reinterpret the payload as the raw shape before adapting it.
  const raw = rawResponse as unknown as RawFootprintMap;
  const stations: ChargingStationMarker[] = (raw.stations ?? []).map((s) => ({
    id: s.id ?? s.key,
    name: s.name ?? null,
    lat: (s.lat ?? s.latitude) as number,
    lon: (s.lon ?? s.longitude) as number,
    sessions: s.sessions,
    kwh: s.kwh,
    cost: s.cost ?? null,
    cost_fmt: s.cost_fmt ?? null,
    recent: s.recent,
  }));
  const places: FrequentPlaceMarker[] = (raw.places ?? []).map((p) => ({
    name: p.name ?? null,
    lat: (p.lat ?? p.latitude) as number,
    lon: (p.lon ?? p.longitude) as number,
    visits: p.visits,
  }));
  return {
    ...raw,
    track: normalizeTrack(raw.track),
    stations,
    places,
    car_position: raw.car_position ?? { lat: null, lon: null },
  };
}

interface RawPosition {
  recorded_at?: string;
  latitude?: number | null;
  longitude?: number | null;
  lat?: number | null;
  lon?: number | null;
  speed_kmh?: number | null;
  speed?: number | null;
  power_kw?: number | null;
  power?: number | null;
  soc?: number | null;
  elevation_m?: number | null;
  outside_temp_c?: number | null;
  outside_temp?: number | null;
}

export function normalizeTripPositions(raw: RawPosition[] | undefined): TripPositionPoint[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((p) => ({
    recorded_at: p.recorded_at,
    lat: p.lat ?? p.latitude ?? null,
    lon: p.lon ?? p.longitude ?? null,
    speed: p.speed ?? p.speed_kmh ?? null,
    power: p.power ?? p.power_kw ?? null,
    soc: p.soc ?? null,
    elevation_m: p.elevation_m ?? null,
    outside_temp: p.outside_temp ?? p.outside_temp_c ?? null,
  }));
}

export function normalizeTripDetail(raw: TripDetailResponse): TripDetailResponse {
  if (!raw?.trip) return raw;
  return {
    ...raw,
    trip: {
      ...raw.trip,
      positions: normalizeTripPositions(
        raw.trip.positions as unknown as RawPosition[] | undefined,
      ),
    },
  };
}
