import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { ChargesView } from '@/features/energy/components/ChargesView';
import { ReevFuelView } from '@/features/energy/components/ReevFuelView';
import { TariffsPlacesView } from '@/features/energy/components/TariffsPlacesView';
import {
  denormalizeTariffBands,
  normalizeTariffBands,
} from '@/features/energy/normalize';
import type { EnergySummaryResponse, ReevResponse, TariffsResponse } from '@/features/energy/types';
import '@/lib/i18n';

/**
 * Regression tests for the 3.0.1 energy data-layer fixes. Payloads
 * are the REAL demo-mode API responses (trimmed): nested stats /
 * ac_dc shapes, currency as an object, reev summary with total_l /
 * engine_km, and wire-format TOU bands.
 */
const SUMMARY = {
  stats: {
    session_count: 7,
    battery_kwh: 131.32,
    total_kwh: 145.38,
    total_cost: 85.87,
    avg_price: 0.591,
    peak_power_kw: 110.0,
    total_count: 7,
  },
  ac_dc: { ac: { count: 6, kwh: 140.64 }, dc: { count: 1, kwh: 4.74 }, total: 7, home_kwh: 140.64 },
  is_reev: true,
  wallbox_enabled: true,
  currency: { name: 'Chinese Yuan', symbol: '¥', pos: 'before', dec: 2 },
  region: 'CN',
  charge_types: {},
  today: '2026-12-03',
} as unknown as EnergySummaryResponse;

const REEV = {
  is_reev: true,
  summary: {
    engine_trips: 2,
    total_l: 7.4,
    engine_km: 182.0,
    avg_l_100km: 0.8,
    engine_l_100km: 4.1,
    total_cost: 58.09,
  },
  purchases: [
    {
      id: 2,
      ts: '2026-12-01T15:12:03+00:00',
      liters: 3.9,
      price_per_l: 7.85,
      total_cost: 30.61,
      fuel_before_pct: 80.2,
      note: '中石化 · 上海',
    },
  ],
  detected: [],
  currency: { name: 'Chinese Yuan', symbol: '¥', pos: 'before', dec: 2 },
} as unknown as ReevResponse;

const TARIFFS = {
  prices: { price_home_kwh: 0.55, price_ac_kwh: 1.2, price_fast_kwh: 1.6, price_hpc_kwh: 1.8 },
  cost_config: {
    mode: 'tou',
    modes: { HOME: 'tou', AC: 'tou', FAST: 'tou', HPC: 'tou' },
    method: 'split',
    bands: [
      { start: '07:00', end: '23:00', prices: { HOME: 0.55, AC: 1.2, FAST: 1.6, HPC: 1.8 }, days: [] },
    ],
  },
  charge_types: {},
  currency: { name: 'Chinese Yuan', symbol: '¥', pos: 'before', dec: 2 },
  places: { charging_places: [], charging_place_totals: [], charging_place_vehicle_id: 1 },
} as unknown as TariffsResponse;

vi.mock('@/lib/apiClient', () => ({
  apiFetch: vi.fn(async (path: string) => {
    if (path.startsWith('/energy/reev')) return REEV;
    if (path.startsWith('/energy/tariffs')) return TARIFFS;
    if (path.startsWith('/energy/fuel/calendar')) {
      return { year: 2026, month: 12, today: '2026-12-03', days: {}, total: {} };
    }
    if (path.startsWith('/energy/charges/calendar')) {
      return { year: 2026, month: 12, today: '2026-12-03', days: {}, total: {} };
    }
    if (path.startsWith('/energy/charges')) return { charges: [], total: 0 };
    return {};
  }),
}));

function wrap(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}

describe('energy views with the real API shapes (3.0.1)', () => {
  it('ChargesView shows real KPIs and a currency symbol, never [object Object]', async () => {
    const { container } = wrap(<ChargesView summary={SUMMARY} />);
    expect(await screen.findByText('¥85.87')).toBeInTheDocument();
    expect(screen.getByText('¥0.59')).toBeInTheDocument();
    expect(screen.getByText('145.4 kWh')).toBeInTheDocument();
    expect(screen.getByText('AC: 141 kWh')).toBeInTheDocument();
    expect(screen.getByText('DC: 5 kWh')).toBeInTheDocument();
    expect(container.textContent).not.toContain('[object Object]');
  });

  it('ReevFuelView shows engine distance, total litres and fuel spend', async () => {
    const { container } = wrap(<ReevFuelView today="2026-12-03" />);
    expect(await screen.findByText('182 km')).toBeInTheDocument();
    expect(screen.getByText('7.4 L')).toBeInTheDocument();
    expect(screen.getByText('¥58.09')).toBeInTheDocument();
    expect(container.textContent).not.toContain('[object Object]');
  });

  it('TariffsPlacesView renders the wire TOU band as hours + HOME rate', async () => {
    const { container } = wrap(<TariffsPlacesView />);
    const bandBar = await screen.findByTitle(/07:00|7:00/);
    expect(bandBar).toBeTruthy();
    expect(container.textContent).not.toContain('[object Object]');
    expect(container.textContent).not.toContain('NaN');
  });
});

describe('TOU band adapter round-trip (3.0.1)', () => {
  it('normalizes wire bands and denormalizes back without losing per-type prices', () => {
    const bands = normalizeTariffBands(TARIFFS.cost_config.bands);
    expect(bands).toHaveLength(1);
    expect(bands[0]).toMatchObject({ start_hour: 7, end_hour: 23, rate: 0.55 });
    const back = denormalizeTariffBands(bands);
    expect(back[0].start).toBe('07:00');
    expect(back[0].end).toBe('23:00');
    expect(back[0].prices).toEqual({ HOME: 0.55, AC: 1.2, FAST: 1.6, HPC: 1.8 });
  });
});
