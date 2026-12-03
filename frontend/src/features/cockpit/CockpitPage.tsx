import React, { Suspense } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  BatteryCharging,
  Compass,
  Gauge,
  MapPin,
  RefreshCw,
  Thermometer,
  Zap,
} from 'lucide-react';
import { Badge, Button, SectionPanel, Skeleton } from '@/design-system/ui';
import { apiFetch } from '@/lib/apiClient';
import {
  formatDistance,
  formatDuration,
  formatMoney,
  formatNumber,
  formatPressure,
  formatRelativeAge,
  formatTemp,
  type UnitSystem,
} from '@/lib/formatters';
import { useCockpit } from './useCockpit';
import { DualEnergyBar } from './components/DualEnergyBar';
import { LinkHealthPill } from './components/LinkHealthPill';
import { VehicleHeroStage } from './components/VehicleHeroStage';
import { WeatherStage } from './components/WeatherStage';
import { PeriodStats } from './components/PeriodStats';
import { RecentTripCards } from './components/RecentTripCards';

const RouteMapCanvas = React.lazy(() => import('@/components/automotive/RouteMapCanvas'));

interface BootstrapMeta {
  demo: boolean;
  region: 'CN' | 'INTL' | string;
  preferences: {
    units: UnitSystem;
    currency: { symbol?: string; pos?: string; dec?: number };
  };
}

/**
 * Overview (总览) — LeapPulse 3.0 sample room for the 「清晰账本」 design language.
 *
 * Layout, top → bottom (data-led, control secondary):
 *   1. Weather stage (~40% of the first screen): draggable vehicle,
 *      dynamic weather background, translucent EV/fuel/range bar.
 *   2. Period statistics: week / month / year / total, same calibre as
 *      the Journeys page (aggregated from /journeys/trips).
 *   3. Recent trip cards (schematic trajectory, places, distance, energy).
 *   4. Ledger detail row: energy detail (DualEnergyBar + telemetry),
 *      last position map, last charge.
 *   5. Quick controls (compact dock) — control stays secondary.
 */
export function CockpitPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'zh-CN' ? 'zh-CN' : 'en';
  const { query, refreshMutation } = useCockpit();

  const bootstrap = useQuery({
    queryKey: ['v2', 'bootstrap'],
    queryFn: () => apiFetch<BootstrapMeta>('/bootstrap'),
  });

  const units: UnitSystem = bootstrap.data?.preferences?.units || 'metric';
  const currency = bootstrap.data?.preferences?.currency;
  const region = bootstrap.data?.region || 'CN';
  const demo = Boolean(bootstrap.data?.demo);

  if (query.isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-[380px] w-full" />
        <Skeleton className="h-36 w-full" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      </div>
    );
  }

  const snap = query.data;
  const vehicle = snap?.vehicle ?? null;
  const status = snap?.status ?? null;
  const isReev = Boolean(vehicle?.is_reev);

  const stateBadgeTone =
    status?.state === 'charging'
      ? 'charge'
      : status?.state === 'driving'
        ? 'cool'
        : status?.state === 'stale'
          ? 'danger'
          : 'ev';
  const stateText =
    status?.state === 'charging'
      ? t('state_charging')
      : status?.state === 'driving'
        ? t('state_driving')
        : status?.state === 'stale'
          ? t('state_stale')
          : t('state_parked');

  const tyreAlarms = [
    status?.tire_fl_alarm,
    status?.tire_fr_alarm,
    status?.tire_rl_alarm,
    status?.tire_rr_alarm,
  ].some((a) => a === 1);

  const tyrePressures = [
    status?.tire_fl_bar,
    status?.tire_fr_bar,
    status?.tire_rl_bar,
    status?.tire_rr_bar,
  ].filter((v): v is number => v != null);

  const positionLabel =
    snap?.position?.lat != null && snap?.position?.lon != null
      ? `${snap.position.lat.toFixed(4)}, ${snap.position.lon.toFixed(4)}`
      : null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-ink-1 truncate">
            {vehicle ? `${vehicle.car_type}${vehicle.year ? ` ${vehicle.year}` : ''}` : 'LeapPulse'}
          </h1>
          <Badge tone={stateBadgeTone}>{stateText}</Badge>
        </div>

        <div className="flex items-center gap-2">
          <LinkHealthPill
            dataLink={snap?.data_link ?? null}
            dataAgeS={status?.data_age_s}
            demo={demo}
            refreshing={refreshMutation.isPending}
            onRefresh={() => refreshMutation.mutate()}
          />
          <Button
            size="sm"
            variant="secondary"
            loading={refreshMutation.isPending}
            onClick={() => refreshMutation.mutate()}
            title={t('refresh_now')}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('refresh_now')}</span>
          </Button>
        </div>
      </div>

      {/* 1 — Weather stage */}
      <WeatherStage vehicle={vehicle} status={status} units={units} positionLabel={positionLabel} />

      {/* 2 — Period statistics (week / month / year / total) */}
      <PeriodStats units={units} isReev={isReev} currencySymbol={currency?.symbol} />

      {/* 3 — Recent trip cards */}
      <RecentTripCards units={units} lang={lang} />

      {/* Active charging strip (kept from 2.0, ledger colours) */}
      {(Boolean(status?.charging) || Boolean(snap?.v2l?.active)) && (
        <section className="rounded-[var(--lp-radius-md)] border border-border-subtle bg-primary shadow-[var(--lp-shadow-card)] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[var(--lp-radius-sm)] bg-ev-soft text-ev flex items-center justify-center">
              <BatteryCharging className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div>
              <div className="text-sm font-semibold text-ink-1">
                {snap?.v2l?.active ? t('v2_v2l_active') : t('state_charging')}
              </div>
              <div className="text-xs text-ink-3 lp-num mt-0.5">
                {snap?.v2l?.active
                  ? `${formatNumber(snap.v2l.power_kw, 2)} kW · ${formatNumber(snap.v2l.energy_kwh, 2)} kWh`
                  : `${formatNumber(status?.charge_power_kw, 1)} kW · ${formatNumber(status?.charge_current_a, 0)} A · ${formatNumber(status?.charge_voltage_v, 0)} V`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {status?.remaining_charge_min ? (
              <div className="text-right">
                <div className="text-[11px] text-ink-3">{t('v2_time_remaining')}</div>
                <div className="text-sm font-semibold text-ink-1 lp-num">
                  {formatDuration(status.remaining_charge_min)}
                </div>
              </div>
            ) : null}
            <Link
              to="/energy"
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-2 hover:text-ink-1"
            >
              {t('v2_nav_energy')} <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
            </Link>
          </div>
        </section>
      )}

      {/* 4 — Ledger detail row: energy detail / position / last charge */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <SectionPanel className="lg:col-span-4" title={t('v2_battery_soc')}>
          <DualEnergyBar status={status} isReev={isReev} chargeLimit={snap?.charge_limit} units={units} />
          <div className="pt-4 mt-4 border-t border-border-subtle grid grid-cols-3 gap-3">
            <div>
              <div className="text-[11px] text-ink-3 flex items-center gap-1">
                <Gauge className="w-3 h-3" strokeWidth={1.75} />
                {t('odometer')}
              </div>
              <div className="text-sm font-semibold text-ink-1 lp-num mt-0.5">
                {formatDistance(status?.odometer_km, units, 0)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-ink-3 flex items-center gap-1">
                <Thermometer className="w-3 h-3" strokeWidth={1.75} />
                {t('inside_temp')}
              </div>
              <div className="text-sm font-semibold text-ink-1 lp-num mt-0.5">
                {formatTemp(status?.inside_temp, units, 0)}
                {status?.outside_temp != null && (
                  <span className="text-xs font-normal text-ink-3">
                    {' '}
                    / {formatTemp(status.outside_temp, units, 0)}
                  </span>
                )}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-ink-3">{t('v2_tyres_summary')}</div>
              <div
                className={`text-sm font-semibold lp-num mt-0.5 ${
                  tyreAlarms ? 'text-[var(--ledger-danger)]' : 'text-ink-1'
                }`}
              >
                {tyreAlarms
                  ? t('v2_tyre_alarm')
                  : tyrePressures.length > 0
                    ? formatPressure(Math.min(...tyrePressures), units)
                    : '—'}
              </div>
            </div>
          </div>
        </SectionPanel>

        <SectionPanel
          className="lg:col-span-5"
          title={
            <span className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-ev" strokeWidth={1.75} />
              {t('last_position')}
            </span>
          }
          subtitle={
            snap?.position?.position_age_s != null
              ? formatRelativeAge(snap.position.position_age_s, lang)
              : undefined
          }
          action={
            <Link
              to="/control?tab=navigation"
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-2 hover:text-ink-1"
            >
              <Compass className="w-3.5 h-3.5" strokeWidth={1.75} />
              {t('nav_navigation')}
            </Link>
          }
        >
          {snap?.position?.lat != null && snap?.position?.lon != null ? (
            <Suspense fallback={<Skeleton className="h-[240px] w-full" />}>
              <RouteMapCanvas
                region={region}
                carPosition={{ lat: snap.position.lat, lon: snap.position.lon }}
                trackSegments={snap.position.track?.segments}
                heightClassName="h-[240px]"
              />
            </Suspense>
          ) : (
            <div className="h-[240px] flex items-center justify-center rounded-[var(--lp-radius-sm)] bg-subtle text-xs text-ink-3">
              {t('v2_no_gps_fix')}
            </div>
          )}
        </SectionPanel>

        <SectionPanel
          className="lg:col-span-3"
          title={t('last_charge')}
          action={
            <Link
              to="/energy"
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-2 hover:text-ink-1"
            >
              {t('v2_nav_energy')} <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
            </Link>
          }
        >
          {snap?.last_charge ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-[var(--lp-radius-sm)] bg-ev-soft text-ev flex items-center justify-center shrink-0">
                  <Zap className="w-4 h-4" strokeWidth={1.75} />
                </div>
                <div className="text-sm font-semibold text-ink-1 lp-num">
                  +{formatNumber(snap.last_charge.energy_view?.headline_kwh, 1)} kWh
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-ink-3">{t('v2_time_remaining')}</div>
                  <div className="font-semibold text-ink-1 lp-num mt-0.5">
                    {formatDuration(snap.last_charge.duration_min)}
                  </div>
                </div>
                <div>
                  <div className="text-ink-3">{t('last_charge')}</div>
                  <div className="font-semibold text-ink-1 lp-num mt-0.5">
                    {formatMoney(snap.last_charge.cost, currency)}
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-ink-3 lp-num">
                {snap.last_charge.charge_type || 'AC'}
                {snap.last_charge.max_power_kw
                  ? ` · ${formatNumber(snap.last_charge.max_power_kw, 1)} kW`
                  : ''}
                {snap.last_charge.start_soc != null && snap.last_charge.end_soc != null
                  ? ` · ${Math.round(snap.last_charge.start_soc)}% → ${Math.round(snap.last_charge.end_soc)}%`
                  : ''}
              </div>
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-ink-3">—</div>
          )}
        </SectionPanel>
      </div>

      {/* 5 — Quick controls (secondary by design) */}
      <SectionPanel title={t('lp3_quick_control')}>
        <VehicleHeroStage vehicle={vehicle} status={status} compact />
      </SectionPanel>
    </div>
  );
}
export default CockpitPage;
