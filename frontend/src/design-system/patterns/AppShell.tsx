import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  AlertTriangle,
  FlaskConical,
  LayoutDashboard,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  Sun,
  WifiOff,
  Zap,
} from 'lucide-react';
import { apiFetch } from '@/lib/apiClient';
import { setAppLanguage, type SupportedLang } from '@/lib/i18n';
import { getRuntime } from '@/lib/runtime';
import { usePwa } from '@/lib/usePwa';
import { useUiStore, type ThemeMode } from '@/stores/useUiStore';

export interface ShellVehicle {
  id: number;
  vin: string;
  car_type: string;
  year?: number | null;
}

interface NavItem {
  to: string;
  labelKey: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  end?: boolean;
}

const PRIMARY_NAV: NavItem[] = [
  { to: '/', labelKey: 'v2_nav_cockpit', icon: LayoutDashboard, end: true },
  { to: '/control', labelKey: 'v2_nav_control', icon: SlidersHorizontal },
  { to: '/journeys', labelKey: 'v2_nav_journeys', icon: Route },
  { to: '/energy', labelKey: 'v2_nav_energy', icon: Zap },
  { to: '/vehicle', labelKey: 'v2_nav_vehicle', icon: Activity },
];

export interface AppShellProps {
  vehicles?: ShellVehicle[];
  activeVehicleId?: number | null;
  demo?: boolean;
  authEnabled?: boolean;
  authUnprotected?: boolean;
  authWarningDismissed?: boolean;
  unconfiguredVehicles?: string[];
  children: React.ReactNode;
}

export function AppShell({
  vehicles = [],
  activeVehicleId = null,
  demo = false,
  authEnabled = false,
  authUnprotected = false,
  authWarningDismissed = false,
  unconfiguredVehicles = [],
  children,
}: AppShellProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { themeMode, setThemeMode, sidebarCollapsed, toggleSidebar, sseStatus, setActiveVehicleId } =
    useUiStore();
  const { isOnline, updateAvailable, canInstall, applyUpdate, promptInstall } = usePwa();
  const [exitingDemo, setExitingDemo] = useState(false);

  const currentLang: SupportedLang = i18n.language === 'zh-CN' ? 'zh-CN' : 'en';
  const activeVehicle = vehicles.find((v) => v.id === activeVehicleId) || vehicles[0];
  const vehicleLabel = activeVehicle
    ? `${activeVehicle.car_type}${activeVehicle.year ? ` ${activeVehicle.year}` : ''}`
    : undefined;

  const toggleLang = async () => {
    const next: SupportedLang = currentLang === 'zh-CN' ? 'en' : 'zh-CN';
    setAppLanguage(next);
    try {
      await apiFetch('/preferences/language', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: next }),
      });
    } catch {
      // keep local preference even if offline
    }
  };

  const cycleTheme = () => {
    const next: ThemeMode =
      themeMode === 'light' ? 'dark' : themeMode === 'dark' ? 'system' : 'light';
    setThemeMode(next);
  };

  const handleVehicleChange = async (vin: string) => {
    try {
      const res = await apiFetch<{ active_vehicle_id: number | null }>('/vehicles/select', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vin }),
      });
      setActiveVehicleId(res.active_vehicle_id);
      await queryClient.invalidateQueries({ queryKey: ['v2'] });
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } finally {
      await queryClient.invalidateQueries({ queryKey: ['v2', 'auth'] });
      navigate('/login', { replace: true });
    }
  };

  const handleDismissAuthWarn = async () => {
    try {
      await apiFetch('/auth/dismiss-warning', { method: 'POST' });
      await queryClient.invalidateQueries({ queryKey: ['v2', 'bootstrap'] });
    } catch {
      // ignore
    }
  };

  const handleExitDemo = async () => {
    setExitingDemo(true);
    try {
      await apiFetch('/demo/disable', { method: 'POST' });
      const { basePath } = getRuntime();
      let tries = 0;
      const poll = async () => {
        tries += 1;
        try {
          const st = await apiFetch<{ demo: boolean }>('/demo/status');
          if (!st.demo || tries > 60) {
            window.location.href = `${basePath}/`;
            return;
          }
        } catch {
          // restarting
        }
        if (tries <= 60) window.setTimeout(poll, 1000);
      };
      window.setTimeout(poll, 1200);
    } catch {
      setExitingDemo(false);
    }
  };

  const sseDotColor =
    sseStatus === 'connected'
      ? 'bg-[var(--signal-ev)]'
      : sseStatus === 'connecting'
        ? 'bg-[var(--signal-charge)]'
        : 'bg-ink-3';
  const sseTitle =
    sseStatus === 'connected'
      ? t('v2_sse_connected')
      : sseStatus === 'connecting'
        ? t('v2_sse_connecting')
        : t('v2_sse_fallback');

  return (
    <div className="min-h-dvh flex flex-col md:flex-row bg-canvas text-ink-1">
      {exitingDemo && (
        <div className="fixed inset-0 z-50 bg-canvas/95 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center">
          <Loader2 className="w-8 h-8 animate-spin text-brand mb-3" />
          <p className="text-sm font-medium text-ink-1">{t('v2_setup_restarting')}</p>
        </div>
      )}

      {/* Desktop Left Navigation Rail */}
      <aside
        className={`hidden md:flex flex-col shrink-0 sticky top-0 h-dvh border-r border-border-subtle bg-primary transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[228px]'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-border-subtle">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-brand flex items-center justify-center text-white shrink-0">
              <Zap className="w-4 h-4" strokeWidth={2.2} />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-semibold tracking-tight truncate">
                    {t('v2_brand_name')}
                  </span>
                  <span className={`w-2 h-2 rounded-full shrink-0 ${sseDotColor}`} title={sseTitle} />
                </div>
                <div className="text-[11px] text-ink-3 truncate">
                  {vehicleLabel || t('v2_brand_sub')}
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={toggleSidebar}
            title={sidebarCollapsed ? t('v2_expand_sidebar') : t('v2_collapse_sidebar')}
            className="p-1.5 rounded-lg text-ink-3 hover:text-ink-1 hover:bg-subtle transition-colors cursor-pointer"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" strokeWidth={1.75} />
            ) : (
              <PanelLeftClose className="w-4 h-4" strokeWidth={1.75} />
            )}
          </button>
        </div>

        {!sidebarCollapsed && vehicles.length > 1 && (
          <div className="px-3 pt-3">
            <select
              aria-label="Select vehicle"
              value={activeVehicle?.vin || ''}
              onChange={(e) => void handleVehicleChange(e.target.value)}
              className="w-full h-9 px-2.5 rounded-xl bg-subtle border border-border-subtle text-xs font-medium text-ink-1 focus:outline-none focus:border-brand"
            >
              {vehicles.map((v) => (
                <option key={v.id} value={v.vin}>
                  {v.car_type} {v.year || ''} (…{v.vin.slice(-4)})
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Main">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-brand-soft text-brand font-semibold'
                      : 'text-ink-3 hover:text-ink-1 hover:bg-subtle'
                  } ${sidebarCollapsed ? 'justify-center px-0' : ''}`
                }
                title={sidebarCollapsed ? t(item.labelKey) : undefined}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={1.75} />
                {!sidebarCollapsed && <span className="truncate">{t(item.labelKey)}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-border-subtle space-y-2">
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-brand-soft text-brand font-semibold'
                  : 'text-ink-3 hover:text-ink-1 hover:bg-subtle'
              } ${sidebarCollapsed ? 'justify-center px-0' : ''}`
            }
            title={sidebarCollapsed ? t('v2_nav_settings') : undefined}
          >
            <Settings className="w-[18px] h-[18px] shrink-0" strokeWidth={1.75} />
            {!sidebarCollapsed && <span className="truncate">{t('v2_nav_settings')}</span>}
          </NavLink>

          {canInstall && !sidebarCollapsed && (
            <button
              type="button"
              onClick={() => void promptInstall()}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium text-brand bg-brand-soft/60 hover:bg-brand-soft transition-colors cursor-pointer"
            >
              <Smartphone className="w-[18px] h-[18px] shrink-0" strokeWidth={1.75} />
              <span className="truncate">{t('v2_pwa_install_btn')}</span>
            </button>
          )}

          {authEnabled && (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium text-ink-3 hover:text-ink-1 hover:bg-subtle transition-colors cursor-pointer ${
                sidebarCollapsed ? 'justify-center px-0' : ''
              }`}
              title={t('logout')}
            >
              <LogOut className="w-[18px] h-[18px] shrink-0" strokeWidth={1.75} />
              {!sidebarCollapsed && <span className="truncate">{t('logout')}</span>}
            </button>
          )}

          {!sidebarCollapsed ? (
            <div className="flex items-center gap-1.5">
              <div className="flex-1 grid grid-cols-3 gap-0.5 p-0.5 rounded-xl bg-subtle border border-border-subtle">
                {(['light', 'dark', 'system'] as ThemeMode[]).map((mode) => {
                  const Icon = mode === 'light' ? Sun : mode === 'dark' ? Moon : Monitor;
                  const active = themeMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setThemeMode(mode)}
                      className={`flex items-center justify-center py-1.5 rounded-lg transition-colors cursor-pointer ${
                        active ? 'bg-primary text-brand shadow-xs' : 'text-ink-3 hover:text-ink-1'
                      }`}
                      aria-label={mode}
                    >
                      <Icon className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => void toggleLang()}
                title={t('v2_lang_switch')}
                className="px-2.5 py-1.5 rounded-xl bg-subtle border border-border-subtle text-xs font-medium text-ink-2 hover:text-ink-1 cursor-pointer"
              >
                {currentLang === 'zh-CN' ? 'EN' : '中'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={cycleTheme}
              className="w-full flex items-center justify-center py-2 rounded-xl text-ink-3 hover:text-ink-1 hover:bg-subtle cursor-pointer"
              aria-label="Toggle theme"
            >
              {themeMode === 'dark' ? (
                <Moon className="w-4 h-4" strokeWidth={1.75} />
              ) : (
                <Sun className="w-4 h-4" strokeWidth={1.75} />
              )}
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-30 h-14 px-4 flex items-center justify-between border-b border-border-subtle bg-primary/90 backdrop-blur-md">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-brand flex items-center justify-center text-white shrink-0">
            <Zap className="w-3.5 h-3.5" strokeWidth={2.2} />
          </div>
          {vehicles.length > 1 ? (
            <select
              aria-label="Select vehicle"
              value={activeVehicle?.vin || ''}
              onChange={(e) => void handleVehicleChange(e.target.value)}
              className="text-sm font-semibold bg-transparent text-ink-1 focus:outline-none truncate max-w-[150px]"
            >
              {vehicles.map((v) => (
                <option key={v.id} value={v.vin}>
                  {v.car_type} {v.year || ''}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-sm font-semibold tracking-tight truncate">
              {vehicleLabel || t('v2_brand_name')}
            </span>
          )}
          <span className={`w-2 h-2 rounded-full shrink-0 ${sseDotColor}`} title={sseTitle} />
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void toggleLang()}
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-ink-2 hover:bg-subtle cursor-pointer"
          >
            {currentLang === 'zh-CN' ? 'EN' : '中'}
          </button>
          <button
            type="button"
            onClick={cycleTheme}
            className="p-2 rounded-lg text-ink-3 hover:text-ink-1 hover:bg-subtle cursor-pointer"
            aria-label="Toggle theme"
          >
            {themeMode === 'dark' ? (
              <Moon className="w-4 h-4" strokeWidth={1.75} />
            ) : (
              <Sun className="w-4 h-4" strokeWidth={1.75} />
            )}
          </button>
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `p-2 rounded-lg transition-colors ${
                isActive ? 'text-brand bg-brand-soft' : 'text-ink-3 hover:text-ink-1 hover:bg-subtle'
              }`
            }
            aria-label={t('v2_nav_settings')}
          >
            <Settings className="w-4 h-4" strokeWidth={1.75} />
          </NavLink>
        </div>
      </header>

      {/* Main Content Area + Restraint Banners */}
      <main className="flex-1 min-w-0 pb-20 md:pb-8">
        {!isOnline && (
          <div className="border-b border-slate-500/25 bg-slate-500/10 px-4 py-2 flex items-center justify-center gap-2 text-xs font-medium text-ink-2">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>{t('v2_pwa_offline_banner')}</span>
          </div>
        )}

        {updateAvailable && (
          <div className="border-b border-brand/25 bg-brand-soft/50 px-4 py-2 flex flex-wrap items-center justify-center gap-3 text-xs">
            <span className="font-medium text-ink-1">{t('v2_pwa_update_banner')}</span>
            <button
              type="button"
              onClick={applyUpdate}
              className="px-2.5 py-1 rounded-lg bg-brand text-white font-medium cursor-pointer"
            >
              {t('v2_pwa_reload')}
            </button>
          </div>
        )}

        {demo && (
          <div className="border-b border-amber-500/25 bg-amber-500/10 px-4 py-2 flex flex-wrap items-center justify-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--signal-charge)]">
              <FlaskConical className="w-3.5 h-3.5" />
              {t('v2_demo_banner_text')}
            </span>
            <button
              type="button"
              onClick={() => void handleExitDemo()}
              className="px-2.5 py-1 rounded-lg bg-ink-1 text-canvas font-medium cursor-pointer hover:opacity-90"
            >
              {t('v2_demo_exit_btn')}
            </button>
          </div>
        )}

        {authUnprotected && !authWarningDismissed && !demo && (
          <div className="border-b border-rose-500/25 bg-rose-500/10 px-4 py-2 flex flex-wrap items-center justify-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--signal-danger)]">
              <ShieldAlert className="w-3.5 h-3.5" />
              {t('v2_auth_warn_text')}
            </span>
            <Link
              to="/settings"
              className="px-2.5 py-1 rounded-lg bg-[var(--signal-danger)] text-white font-medium"
            >
              {t('v2_auth_warn_cta')}
            </Link>
            <button
              type="button"
              onClick={() => void handleDismissAuthWarn()}
              className="text-ink-3 hover:text-ink-1 underline cursor-pointer"
            >
              {t('v2_auth_warn_dismiss')}
            </button>
          </div>
        )}

        {unconfiguredVehicles.length > 0 && !demo && (
          <div className="border-b border-amber-500/25 bg-amber-500/10 px-4 py-2 flex flex-wrap items-center justify-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--signal-charge)]">
              <AlertTriangle className="w-3.5 h-3.5" />
              {t('v2_unconfigured_text')} ({unconfiguredVehicles.join(', ')})
            </span>
            <Link
              to="/setup"
              className="px-2.5 py-1 rounded-lg bg-brand text-white font-medium"
            >
              {t('v2_unconfigured_cta')}
            </Link>
          </div>
        )}

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">{children}</div>
      </main>

      {/* Mobile Fixed 5-Tab Bottom Bar */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-border-subtle bg-primary/95 backdrop-blur-md safe-bottom"
        aria-label="Mobile Navigation"
      >
        <div className="grid grid-cols-5 h-15 px-1">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                    isActive ? 'text-brand' : 'text-ink-3'
                  }`
                }
              >
                <Icon className="w-5 h-5" strokeWidth={1.75} />
                <span className="truncate max-w-full px-1">{t(item.labelKey)}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
