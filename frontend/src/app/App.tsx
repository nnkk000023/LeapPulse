import React, { Suspense, useEffect } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { Loader2 } from 'lucide-react';
import { AppShell, type ShellVehicle } from '@/design-system/patterns/AppShell';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { apiFetch } from '@/lib/apiClient';
import { setAppLanguage } from '@/lib/i18n';
import { getRuntime } from '@/lib/runtime';
import { useLiveStream } from '@/lib/useLiveStream';
import { useUiStore } from '@/stores/useUiStore';

const LoginPage = React.lazy(() => import('@/features/auth/LoginPage'));
const SetupWizardPage = React.lazy(() => import('@/features/setup/SetupWizardPage'));
const CockpitPage = React.lazy(() => import('@/features/cockpit/CockpitPage'));
const ControlPage = React.lazy(() => import('@/features/control/ControlPage'));
const JourneysPage = React.lazy(() => import('@/features/journeys/JourneysPage'));
const EnergyPage = React.lazy(() => import('@/features/energy/EnergyPage'));
const VehiclePage = React.lazy(() => import('@/features/vehicle/VehiclePage'));
const SettingsPage = React.lazy(() => import('@/features/settings/SettingsPage'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: 1,
      refetchOnWindowFocus: true,
    },
  },
});

interface AuthStatusResponse {
  enabled: boolean;
  authenticated: boolean;
  unprotected: boolean;
  env_password_wins: boolean;
  ingress: boolean;
}

interface BootstrapResponse {
  demo: boolean;
  setup_complete: boolean;
  auth: {
    enabled: boolean;
    unprotected: boolean;
    warning_dismissed: boolean;
  };
  preferences: {
    language: 'zh-CN' | 'en';
  };
  vehicles: ShellVehicle[];
  active_vehicle_id: number | null;
  unconfigured_vehicles: string[];
}

function FullscreenSpinner() {
  return (
    <div className="min-h-dvh flex items-center justify-center bg-canvas text-ink-3">
      <Loader2 className="w-7 h-7 animate-spin text-brand" />
    </div>
  );
}

function AuthenticatedShell() {
  const setActiveVehicleId = useUiStore((s) => s.setActiveVehicleId);

  const bootstrap = useQuery({
    queryKey: ['v2', 'bootstrap'],
    queryFn: () => apiFetch<BootstrapResponse>('/bootstrap'),
  });

  useEffect(() => {
    if (!bootstrap.data) return;
    setActiveVehicleId(bootstrap.data.active_vehicle_id);
    try {
      if (!localStorage.getItem('leappulse-lang')) {
        setAppLanguage(bootstrap.data.preferences.language);
      }
    } catch {
      // ignore
    }
  }, [bootstrap.data, setActiveVehicleId]);

  const liveEnabled = Boolean(
    bootstrap.data && (bootstrap.data.setup_complete || bootstrap.data.demo),
  );
  useLiveStream(liveEnabled);

  if (bootstrap.isLoading) {
    return <FullscreenSpinner />;
  }

  if (bootstrap.data && !bootstrap.data.setup_complete && !bootstrap.data.demo) {
    return <Navigate to="/setup" replace />;
  }

  const data = bootstrap.data;

  return (
    <AppShell
      vehicles={data?.vehicles}
      activeVehicleId={data?.active_vehicle_id}
      demo={data?.demo}
      authEnabled={data?.auth.enabled}
      authUnprotected={data?.auth.unprotected}
      authWarningDismissed={data?.auth.warning_dismissed}
      unconfiguredVehicles={data?.unconfigured_vehicles}
    >
      <ErrorBoundary>
        <Routes>
          <Route path="/" element={<CockpitPage />} />
          <Route path="/control" element={<ControlPage />} />
          <Route path="/journeys" element={<JourneysPage />} />
          <Route path="/energy" element={<EnergyPage />} />
          <Route path="/vehicle" element={<VehiclePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ErrorBoundary>
    </AppShell>
  );
}

function RootRouter() {
  const authQuery = useQuery({
    queryKey: ['v2', 'auth', 'status'],
    queryFn: () => apiFetch<AuthStatusResponse>('/auth/status'),
  });

  if (authQuery.isLoading) {
    return <FullscreenSpinner />;
  }

  const authed = !authQuery.data?.enabled || authQuery.data?.authenticated;

  return (
    <Suspense fallback={<FullscreenSpinner />}>
      <Routes>
        <Route
          path="/login"
          element={authed ? <Navigate to="/" replace /> : <LoginPage />}
        />
        <Route
          path="/setup"
          element={authed ? <SetupWizardPage /> : <Navigate to="/login" replace />}
        />
        <Route
          path="/*"
          element={authed ? <AuthenticatedShell /> : <Navigate to="/login" replace />}
        />
      </Routes>
    </Suspense>
  );
}

export function App() {
  const { basePath } = getRuntime();
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={basePath || '/'}>
        <RootRouter />
      </BrowserRouter>
      <Toaster position="top-center" richColors />
    </QueryClientProvider>
  );
}
export default App;
