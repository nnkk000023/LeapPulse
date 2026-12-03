import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { DataCalendar } from '@/components/calendar/DataCalendar';
import { JourneysPage } from '@/features/journeys/JourneysPage';
import { EnergyPage } from '@/features/energy/EnergyPage';
import '@/lib/i18n';

vi.mock('@/lib/apiClient', () => ({
  apiFetch: vi.fn(async (path: string) => {
    if (path.startsWith('/journeys/summary')) {
      return {
        summary: { total_trips: 5, total_km: 120, avg_efficiency_kwh_100km: 14.2, total_energy_kwh: 17 },
        region: 'CN',
        currency: '¥',
        is_reev: false,
        today: '2026-06-15',
      };
    }
    if (path.startsWith('/journeys/calendar/day')) return { trips: [] };
    if (path.startsWith('/journeys/calendar')) {
      return { year: 2026, month: 6, today: '2026-06-15', days: {}, total: {} };
    }
    if (path.startsWith('/energy/summary')) {
      return {
        stats: { total_charges: 3, total_kwh: 65, total_cost: 40, avg_cost_per_kwh: 0.62 },
        ac_dc: { ac_kwh: 40, dc_kwh: 25 },
        is_reev: true,
        wallbox_enabled: true,
        currency: '¥',
        region: 'CN',
        charge_types: {},
        today: '2026-06-15',
      };
    }
    if (path.startsWith('/energy/charges/calendar/day')) return { charges: [] };
    if (path.startsWith('/energy/charges/calendar')) {
      return { year: 2026, month: 6, today: '2026-06-15', days: {}, total: {} };
    }
    return {};
  }),
}));

describe('Phase 3 Journeys & Energy UI', () => {
  it('supports single-day click and Shift+click range selection in DataCalendar', () => {
    const onSelectDay = vi.fn();
    render(
      <DataCalendar
        year={2026}
        month={6}
        today="2026-06-15"
        days={{ '10': { count: 2, primary: '35km', hasData: true } }}
        selectedDay={10}
        onMonthChange={vi.fn()}
        onSelectDay={onSelectDay}
      />,
    );

    fireEvent.click(screen.getByText('12'));
    expect(onSelectDay).toHaveBeenCalledWith(12, null);

    fireEvent.click(screen.getByText('15'), { shiftKey: true });
    expect(onSelectDay).toHaveBeenCalledWith(12, 15);
  });

  it('renders JourneysPage segmented tabs', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <JourneysPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('tab', { name: /Trips|行程记录/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Footprint Map|足迹地图/ })).toBeInTheDocument();
  });

  it('renders EnergyPage conditional REEV and Wallbox tabs', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <EnergyPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/REEV & Fuel|增程与加油/)).toBeInTheDocument();
    expect(screen.getByText(/Wallbox|家充桩/)).toBeInTheDocument();
  });
});
