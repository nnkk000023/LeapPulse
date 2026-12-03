import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { AppShell } from '@/design-system/patterns/AppShell';
import { loadCockpitSnapshot, saveCockpitSnapshot } from '@/lib/offlineSnapshot';
import { shouldRegisterServiceWorker } from '@/lib/usePwa';
import '@/lib/i18n';

function Bomb(): null {
  throw new Error('boom-test');
}

describe('Phase 5 PWA, Offline & ErrorBoundary', () => {
  it('saves and loads cockpit snapshots offline', async () => {
    await saveCockpitSnapshot('veh-1', { soc: 88, range_km: 310 });
    const loaded = await loadCockpitSnapshot<{ soc: number; range_km: number }>('veh-1');
    expect(loaded).not.toBeNull();
    expect(loaded?.data.soc).toBe(88);
    expect(loaded?.data.range_km).toBe(310);
  });

  it('disables service worker registration under HA Ingress', () => {
    expect(shouldRegisterServiceWorker(true, true)).toBe(false);
    expect(shouldRegisterServiceWorker(false, true)).toBe(true);
    expect(shouldRegisterServiceWorker(false, false)).toBe(false);
  });

  it('renders ErrorBoundary fallback when child throws', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );
    expect(screen.getByText(/Something went wrong|界面渲染出现异常/)).toBeInTheDocument();
    expect(screen.getByText('boom-test')).toBeInTheDocument();
    spy.mockRestore();
  });

  it('shows offline banner in AppShell when browser goes offline', async () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AppShell>
            <div>Body</div>
          </AppShell>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });

    expect(
      await screen.findByText(/Offline mode|当前处于离线状态/),
    ).toBeInTheDocument();
  });
});
