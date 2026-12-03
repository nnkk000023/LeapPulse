import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { BatteryCharging, Lock, LockOpen } from 'lucide-react';
import { Badge, SectionPanel, SegmentedControl } from '@/design-system/ui';
import { DiagnosticsView } from './components/DiagnosticsView';
import { BatteryHealthView } from './components/BatteryHealthView';
import { StatisticsReportView } from './components/StatisticsReportView';
import { MaintenanceView } from './components/MaintenanceView';
import { useDiagnostics } from './useVehicle';

type VehicleTab = 'diagnostics' | 'battery' | 'statistics' | 'maintenance';

function fmtNum(v: number | null | undefined, digits = 0): string {
  if (v == null || Number.isNaN(v)) return '—';
  return v.toLocaleString('zh-CN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/**
 * Ledger header strip: the car's live state as one account row.
 * All values come from /vehicle/diagnostics `status` (same snapshot as
 * the cockpit); nothing here is derived or invented. Fields the API
 * returns as null (e.g. tyre pressures) are shown as "未上报", never "—"
 * alone, and are covered in the Diagnostics tab, not here.
 */
function VehicleLedgerHeader() {
  const { t } = useTranslation();
  const query = useDiagnostics(true);
  const s = query.data?.status;
  const vehicle = query.data?.vehicle;

  if (query.isLoading || !s) return null;

  const soc = typeof s.soc === 'number' ? s.soc : null;
  const fuel = typeof s.fuel_level_pct === 'number' ? s.fuel_level_pct : null;
  const charging = s.charging === 1 || s.charging === true;
  const locked = s.is_locked !== 0 && s.is_locked !== false && s.is_locked != null;

  const cells: Array<{ label: string; value: string; tone: 'ev' | 'fuel' | 'ink' }> = [
    {
      label: t('lp3_vehicle_soc'),
      value: soc != null ? `${fmtNum(soc)}%` : t('lp3_vehicle_not_reported'),
      tone: 'ev',
    },
    {
      label: t('lp3_vehicle_fuel'),
      value:
        fuel != null
          ? `${fmtNum(fuel)}% · ${fmtNum(s.fuel_liters, 1)} L`
          : t('lp3_vehicle_not_reported'),
      tone: 'fuel',
    },
    {
      label: t('lp3_vehicle_combined_range'),
      value: `${fmtNum(s.combined_range_km)} km`,
      tone: 'ink',
    },
    {
      label: t('lp3_vehicle_odometer'),
      value: `${fmtNum(s.odometer_km)} km`,
      tone: 'ink',
    },
    {
      label: t('lp3_vehicle_inside_temp'),
      value: s.inside_temp != null ? `${fmtNum(s.inside_temp, 1)}°C` : t('lp3_vehicle_not_reported'),
      tone: 'ink',
    },
  ];

  return (
    <SectionPanel className="!p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-sm font-semibold text-ink-1">
          {vehicle?.car_type || 'C11'}
          {vehicle?.year ? ` ${vehicle.year}` : ''}
        </span>
        <Badge tone={locked ? 'brand' : 'neutral'}>
          {locked ? (
            <>
              <Lock className="w-3 h-3" /> {t('locked')}
            </>
          ) : (
            <>
              <LockOpen className="w-3 h-3" /> {t('unlocked')}
            </>
          )}
        </Badge>
        {charging && (
          <Badge tone="ev">
            <BatteryCharging className="w-3 h-3" />
            {t('lp3_vehicle_charging_now')}
            {typeof s.charge_power_kw === 'number'
              ? ` · ${s.charge_power_kw.toFixed(2)} kW`
              : ''}
            {typeof s.remaining_charge_min === 'number'
              ? ` · ${t('lp3_vehicle_remaining_min', { min: Math.round(s.remaining_charge_min) })}`
              : ''}
          </Badge>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-4">
        {cells.map((c) => (
          <div key={c.label}>
            <div className="text-[11px] text-ink-3">{c.label}</div>
            <div
              className={`text-xl font-semibold tabular-nums mt-0.5 ${
                c.tone === 'ev' ? 'text-ev' : c.tone === 'fuel' ? 'text-fuel' : 'text-ink-1'
              }`}
            >
              {c.value}
            </div>
          </div>
        ))}
      </div>
    </SectionPanel>
  );
}

export function VehiclePage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const tab: VehicleTab =
    rawTab === 'battery' || rawTab === 'statistics' || rawTab === 'maintenance'
      ? rawTab
      : 'diagnostics';

  const setTab = (next: VehicleTab) => {
    setSearchParams(next === 'diagnostics' ? {} : { tab: next }, { replace: true });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink-1">
            {t('v2_nav_vehicle')}
          </h1>
          <p className="text-xs text-ink-3 mt-0.5">{t('v2_vehicle_subtitle')}</p>
        </div>
        <SegmentedControl
          value={tab}
          onChange={(v) => setTab(v as VehicleTab)}
          options={[
            { value: 'diagnostics', label: t('v2_vehicle_tab_diag') },
            { value: 'battery', label: t('v2_vehicle_tab_battery') },
            { value: 'statistics', label: t('v2_vehicle_tab_stats') },
            { value: 'maintenance', label: t('v2_vehicle_tab_maint') },
          ]}
        />
      </div>

      <VehicleLedgerHeader />

      {tab === 'diagnostics' && <DiagnosticsView />}
      {tab === 'battery' && <BatteryHealthView />}
      {tab === 'statistics' && <StatisticsReportView />}
      {tab === 'maintenance' && <MaintenanceView />}
    </div>
  );
}

export default VehiclePage;
