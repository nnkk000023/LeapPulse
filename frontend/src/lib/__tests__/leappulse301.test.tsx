import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { FootprintMapView } from '@/features/journeys/components/FootprintMapView';
import {
  normalizeFootprintMap,
  normalizeTrack,
  normalizeTripPositions,
} from '@/features/journeys/normalize';
import type { FootprintMapResponse } from '@/features/journeys/types';
import { LayeredCar2D } from '@/features/cockpit/components/LayeredCar2D';
import { WeatherStage } from '@/features/cockpit/components/WeatherStage';
import '@/lib/i18n';

/**
 * Regression tests for the 3.0.1 fixes. The map payload below is the
 * REAL response of GET /api/v2/journeys/map in demo mode (trimmed to
 * two trips) — its chunked `{points, gap}` track shape and
 * latitude/longitude station fields are what crashed the footprint
 * page and emptied the trip-detail map before the adapters landed.
 */
const RAW_MAP_PAYLOAD = {
  region: 'CN',
  currency: '¥',
  track: [
    [
      {
        points: [
          [31.2304, 121.4737],
          [31.24376, 121.48585],
          [31.318, 121.56],
        ],
        gap: false,
      },
    ],
    [
      {
        points: [
          [31.318, 121.56],
          [31.2304, 121.4737],
        ],
        gap: true,
      },
      { points: [[31.2, 121.4]], gap: false },
    ],
  ],
  stations: [
    {
      key: '31.315,120.950',
      latitude: 31.315,
      longitude: 120.95,
      name: '沪宁高速 · 阳澄湖服务区 HPC',
      sessions: 1,
      kwh: 4.74,
      cost: 8.53,
      cost_fmt: '¥8.53',
      recent: [],
    },
  ],
  places: [{ latitude: 31.2304, longitude: 121.4737, visits: 62 }],
  car_position: { lat: null, lon: null },
  trips_shown: 0,
  stations_top_n: 15,
  min_sessions: 1,
} as unknown as FootprintMapResponse;

const captured = vi.hoisted(() => ({ mapProps: null as Record<string, unknown> | null }));

vi.mock('@/components/automotive/RouteMapCanvas', () => ({
  default: (props: Record<string, unknown>) => {
    captured.mapProps = props;
    return <div data-testid="route-map" />;
  },
}));

vi.mock('@/lib/apiClient', () => ({
  apiFetch: vi.fn(async (path: string) => {
    if (path.startsWith('/journeys/map')) return RAW_MAP_PAYLOAD;
    return {};
  }),
}));

describe('journeys API adapters (3.0.1)', () => {
  it('converts chunked {points, gap} track into finite [lat, lon] segments', () => {
    const segments = normalizeTrack(RAW_MAP_PAYLOAD.track);
    // 2 drawable chunks (the single-point chunk is dropped, never crashes)
    expect(segments).toHaveLength(2);
    expect(segments[0]).toEqual([
      [31.2304, 121.4737],
      [31.24376, 121.48585],
      [31.318, 121.56],
    ]);
    for (const seg of segments) {
      for (const [lat, lon] of seg) {
        expect(Number.isFinite(lat)).toBe(true);
        expect(Number.isFinite(lon)).toBe(true);
      }
    }
  });

  it('drops malformed points instead of passing undefined coordinates through', () => {
    const segments = normalizeTrack([
      [{ points: [[31.2, 121.4], { lat: undefined, lon: undefined }, [null, null], [31.3, 121.5]], gap: false }],
    ]);
    expect(segments).toEqual([
      [
        [31.2, 121.4],
        [31.3, 121.5],
      ],
    ]);
  });

  it('maps latitude/longitude stations and places onto lat/lon', () => {
    const out = normalizeFootprintMap(RAW_MAP_PAYLOAD);
    expect(out.stations[0].lat).toBe(31.315);
    expect(out.stations[0].lon).toBe(120.95);
    expect(out.stations[0].id).toBe('31.315,120.950');
    expect(out.places[0].lat).toBe(31.2304);
    expect(out.places[0].lon).toBe(121.4737);
  });

  it('maps trip positions latitude/longitude/speed_kmh/power_kw onto the panel fields', () => {
    const out = normalizeTripPositions([
      {
        recorded_at: '2026-11-03T08:13:31+00:00',
        latitude: 31.24376,
        longitude: 121.48585,
        speed_kmh: 25.0,
        power_kw: -3.5,
        soc: 77.2,
        elevation_m: null,
        outside_temp_c: 10.0,
      },
    ]);
    expect(out[0]).toMatchObject({
      lat: 31.24376,
      lon: 121.48585,
      speed: 25.0,
      power: -3.5,
      soc: 77.2,
      outside_temp: 10.0,
    });
  });
});

describe('FootprintMapView with the real API shape (3.0.1)', () => {
  it('renders without crashing and hands the map only finite coordinates', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <FootprintMapView />
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('route-map')).toBeInTheDocument();
    const segments = captured.mapProps?.trackSegments as Array<Array<[number, number]>>;
    expect(segments).toHaveLength(2);
    for (const seg of segments) {
      for (const [lat, lon] of seg) {
        expect(Number.isFinite(lat)).toBe(true);
        expect(Number.isFinite(lon)).toBe(true);
      }
    }
    const markers = captured.mapProps?.markers as Array<{ lat: number; lon: number }>;
    // station + place markers survive adaptation (previously both were dropped)
    expect(markers).toHaveLength(2);
    expect(markers[0]).toMatchObject({ lat: 31.315, lon: 120.95 });
  });
});

describe('Weather stage (3.0.1)', () => {
  it('masks the paint tint with an explicit alpha mask (no translucent rectangle)', () => {
    const { container } = render(
      <LayeredCar2D view="hero" angle={32} condition="sunny" alt="C11" />,
    );
    const base = container.querySelector('img');
    expect(base?.getAttribute('src')).toContain('hero_3q_transparent.webp');
    const tint = container.querySelector<HTMLElement>('div[style*="mask-image"]');
    expect(tint).not.toBeNull();
    expect(tint?.style.getPropertyValue('mask-mode')).toBe('alpha');
  });

  it('renders the ground platform + contact shadow and a working rain layer', async () => {
    const { container } = render(
      <WeatherStage
        vehicle={{
          id: 1,
          vin: 'LFZDEMO',
          vin_masked: 'LFZ…DEMO',
          car_type: 'C11',
          year: 2024,
          is_reev: true,
          has_picture: false,
        }}
        status={{
          state: 'parked',
          driving: false,
          driving_stale: false,
          soc: 64,
          range_km: 192,
          fuel_level_pct: 88,
          fuel_range_km: 801,
          combined_range_km: 993,
          outside_temp: 10,
        }}
        units="metric"
      />,
    );
    // Ground: road platform ellipse + blurred contact shadow under the car
    expect(container.querySelectorAll('div[style*="radial-gradient"], .bg-\\[radial-gradient')).toBeTruthy();
    const groundDivs = Array.from(container.querySelectorAll('div')).filter((d) =>
      (d.getAttribute('class') || '').includes('radial-gradient'),
    );
    expect(groundDivs.length).toBeGreaterThanOrEqual(2);
    // Car image present (layered assets, not the fallback silhouette)
    expect(container.querySelector('img')?.getAttribute('src')).toContain('hero_3q');
    // Switch to rain: the rain layer mounts
    const tabs = screen.getAllByRole('tab');
    fireEvent.click(tabs[1]);
    await waitFor(() => {
      expect(container.querySelector('.lp-rain-layer')).not.toBeNull();
    });
  });
});
