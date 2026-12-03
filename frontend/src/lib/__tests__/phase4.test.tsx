import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { VehiclePage } from '@/features/vehicle/VehiclePage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import '@/lib/i18n';

vi.mock('@/lib/apiClient', () => ({
  apiFetch: vi.fn(async (path: string) => {
    if (path.startsWith('/vehicle/diagnostics/logs')) {
      return { which: 'poller', content: 'ok log line' };
    }
    if (path.startsWith('/vehicle/diagnostics')) {
      return {
        vehicle: { id: 1, vin: 'LFP0001', car_type: 'C10', year: 2025 },
        status: {},
        tyre_warning: null,
        tyres: {
          fl: { bar: 2.5, alarm: 0, status: 'ok' },
          fr: { bar: 2.5, alarm: 0, status: 'ok' },
          rl: { bar: 2.5, alarm: 0, status: 'ok' },
          rr: { bar: 2.5, alarm: 0, status: 'ok' },
        },
        tyre_history_30d: [],
        tyre_history_90d: [],
        v2l: { sessions: 0, total_kwh: 0 },
        system_info: {},
        db_size_mb: 1.2,
        unit_system: 'metric',
        bundle_path: '/api/diagnostics/bundle',
      };
    }
    if (path === '/settings') {
      return {
        account: { region: 'CN', account_user: '13800138000', env_login: false, demo: false, cn_auth_status: null },
        vehicle: {
          vehicle: { id: 1, vin: 'LFP0001', car_type: 'C10', year: 2025 },
          vehicles: [],
          capacity_kwh: 69.9,
          capacity_nominal: 69.9,
          superseded_pack: null,
          is_reev: false,
          default_drive_mode: '',
          default_one_pedal: '',
        },
        integrations: {
          mqtt: { enabled: false, broker: '', port: '1883', user: '', pass_set: false, prefix: 'leapmotor', tls: false, tls_insecure: false, discovery: true, collision: null },
          wallbox: { enabled: false, ha_url: '', ha_has_token: false, ha_supervisor: false, auto_home: false, keywords: '', configured: false },
          abrp: { enabled: false, token_set: false, cars_without_token: [] },
        },
        preferences: {
          language: 'en',
          currency_code: 'CNY',
          currencies: { CNY: { symbol: '¥' }, EUR: { symbol: '€' } },
          unit_system: 'metric',
          timezone: 'Asia/Shanghai',
          timezones: { Asia: [['Asia/Shanghai', 'Shanghai']] },
          positions_retention_days: '0',
          charge_reconstruct_min_pct: '2.0',
          vampire_min_drop_pct: '0.2',
          vampire_min_hours: '1',
          charge_dc_min_kw: '11',
          db_size_mb: 1.2,
          audit_log: [],
          db_export_path: '/api/export/database',
        },
        security: { auth_enabled: false, env_password_wins: false, warning_dismissed: false },
      };
    }
    return { ok: true };
  }),
}));

describe('Phase 4 Vehicle & Settings UI', () => {
  it('renders VehiclePage segmented tabs', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <VehiclePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('tab', { name: /Diagnostics|诊断与胎压/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Maintenance|维保手册/ })).toBeInTheDocument();
  });

  it('renders SettingsPage 5 categories and switches to Security', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <SettingsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const secBtns = await screen.findAllByText(/Security & Access|安全与密码/);
    expect(secBtns.length).toBeGreaterThan(0);
    fireEvent.click(secBtns[0]);
    expect(await screen.findByText(/Web Access Password|Web 访问密码/)).toBeInTheDocument();
  });
});
