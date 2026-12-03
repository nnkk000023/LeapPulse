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

const RouteMapCanvas = React.lazy(() => import('@/components/automotive/RouteMapCanvas'));

interface BootstrapMeta {
  demo: boolean;
  region: 'CN' | 'INTL' | string;
  preferences: {
    units: UnitSystem;
    currency: { symbol?: string; pos?: string; dec?: number };
  };
}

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
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-72 w-full" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      </div>
    );
  }

  const snap = query.data;
  const vehicle = snap?.vehicle ?? null;
  const status = snap?.status ?? null;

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

  return (
    <div className="space-y-6">
      {/* Ambient Header */}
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

      {/* Unified Hero Stage (No excessive card nesting) */}
      <section className="rounded-2xl border border-border-subtle bg-primary p-5 sm:p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-5 lg:pr-6 lg:border-r lg:border-border-subtle">
            <VehicleHeroStage vehicle={vehicle} status={status} />
          </div>

          <div className="lg:col-span-7 flex flex-col justify-between space-y-6">
            <DualEnergyBar
              status={status}
              isReev={Boolean(vehicle?.is_reev)}
              chargeLimit={snap?.charge_limit}
              units={units}
            />

            {/* Precision Telemetry Strip */}
            <div className="pt-4 border-t border-border-subtle grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <div className="text-[11px] text-ink-3 flex items-center gap-1">
                  <Gauge className="w-3 h-3" />
                  {t('odometer')}
                </div>
                <div className="text-sm font-semibold text-ink-1 lp-num mt-0.5">
                  {formatDistance(status?.odometer_km, units, 0)}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-ink-3 flex items-center gap-1">
                  <Thermometer className="w-3 h-3" />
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
                <div className="text-[11px] text-ink-3">{t('battery_temp')}</div>
                <div className="text-sm font-semibold text-ink-1 lp-num mt-0.5">
                  {formatTemp(status?.battery_min_temp, units, 0)}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-ink-3">{t('v2_tyres_summary')}</div>
                <div
                  className={`text-sm font-semibold lp-num mt-0.5 ${
                    tyreAlarms ? 'text-[var(--signal-danger)]' : 'text-ink-1'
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
          </div>
        </div>
      </section>

      {/* Active Charging or V2L Contextual Strip */}
      {(Boolean(status?.charging) || Boolean(snap?.v2l?.active)) && (
        <section className="rounded-2xl border border-amber-500/30 bg-amber-500/6 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-[var(--signal-charge)] flex items-center justify-center">
              <BatteryCharging className="w-5 h-5" />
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
              className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
            >
              {t('v2_nav_energy')} <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>
      )}

      {/* Lower Dual Column: Live Location Map + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <SectionPanel
          className="lg:col-span-6"
          title={
            <span className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-brand" />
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
              className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
            >
              <Compass className="w-3.5 h-3.5" />
              {t('nav_navigation')}
            </Link>
          }
        >
          {snap?.position?.lat != null && snap?.position?.lon != null ? (
            <Suspense fallback={<Skeleton className="h-[260px] w-full" />}>
              <RouteMapCanvas
                region={region}
                carPosition={{ lat: snap.position.lat, lon: snap.position.lon }}
                trackSegments={snap.position.track?.segments}
                heightClassName="h-[260px]"
              />
            </Suspense>
          ) : (
            <div className="h-[260px] flex items-center justify-center rounded-xl bg-subtle text-xs text-ink-3">
              {t('v2_no_gps_fix')}
            </div>
          )}
        </SectionPanel>

        <SectionPanel
          className="lg:col-span-6"
          title={t('v2_recent_activity')}
          action={
            <Link
              to="/journeys"
              className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
            >
              {t('view_all')} <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          }
        >
          <div className="space-y-4">
            {/* Last Charge Summary */}
            {snap?.last_charge ? (
              <div className="rounded-xl bg-subtle p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-amber-500/12 text-[var(--signal-charge)] flex items-center justify-center shrink-0">
                    <Zap className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-ink-3">{t('last_charge')}</div>
                    <div className="text-sm font-semibold text-ink-1 lp-num truncate">
                      +{formatNumber(snap.last_charge.energy_view?.headline_kwh, 1)} kWh ·{' '}
                      {snap.last_charge.charge_type || 'AC'}
                      {snap.last_charge.max_power_kw
                        ? ` (${formatNumber(snap.last_charge.max_power_kw, 1)} kW)`
                        : ''}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-semibold text-ink-1 lp-num">
                    {formatMoney(snap.last_charge.cost, currency)}
                  </div>
                  <div className="text-[11px] text-ink-3 lp-num">
                    {snap.last_charge.start_soc != null && snap.last_charge.end_soc != null
                      ? `${Math.round(snap.last_charge.start_soc)}% → ${Math.round(snap.last_charge.end_soc)}%`
                      : formatDuration(snap.last_charge.duration_min)}
                  </div>
                </div>
              </div>
            ) : null}

            {/* Recent 3 Trips */}
            <div className="divide-y divide-border-subtle">
              {(snap?.recent_trips || []).length > 0 ? (
                snap!.recent_trips.map((tr) => {
                  const places = snap?.trip_places?.[String(tr.id)];
                  return (
                    <div key={tr.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-ink-1 truncate">
                          {places?.start && places?.end
                            ? `${places.start} → ${places.end}`
                            : `${formatDistance(tr.distance_km, units, 1)}`}
                        </div>
                        <div className="text-xs text-ink-3 lp-num mt-0.5">
                          {formatDuration(tr.duration_min)}
                          {tr.start_soc != null && tr.end_soc != null
                            ? ` · ${Math.round(tr.start_soc)}% → ${Math.round(tr.end_soc)}%`
                            : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-sm font-semibold text-ink-1 lp-num">
                          {formatDistance(tr.distance_km, units, 1)}
                        </div>
                        <div className="text-[11px] text-ink-3 lp-num">
                          {tr.efficiency_kwh_100km != null
                            ? `${formatNumber(tr.efficiency_kwh_100km, 1)} kWh/100km`
                            : '—'}
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="py-8 text-center text-xs text-ink-3">{t('v2_no_trips_yet')}</div>
              )}
            </div>
          </div>
        </SectionPanel>
      </div>
    </div>
  );
}
export default CockpitPage;
