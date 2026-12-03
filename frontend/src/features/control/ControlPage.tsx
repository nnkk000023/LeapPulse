import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SegmentedControl, Skeleton, type SegmentOption } from '@/design-system/ui';
import { useControl } from './useControl';
import { LiveControlDeck } from './components/LiveControlDeck';
import { PrepareCarPanel } from './components/PrepareCarPanel';
import { SchedulesPanel } from './components/SchedulesPanel';
import { NavigationPanel } from './components/NavigationPanel';

type ControlTab = 'live' | 'prepare' | 'schedules' | 'navigation';

export function ControlPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { stateQuery } = useControl();

  const rawTab = (searchParams.get('tab') as ControlTab) || 'live';
  const data = stateQuery.data;

  const tabs: SegmentOption<ControlTab>[] = [
    { value: 'live', label: t('nav_commands') },
    ...(data?.prepare_car_shown !== false
      ? [{ value: 'prepare' as const, label: t('nav_prepare_car') }]
      : []),
    { value: 'schedules', label: t('nav_scheduling') },
    { value: 'navigation', label: t('nav_navigation') },
  ];

  const activeTab: ControlTab = tabs.some((tb) => tb.value === rawTab) ? rawTab : 'live';

  const handleTabChange = (next: ControlTab) => {
    if (next === 'live') {
      setSearchParams({});
    } else {
      setSearchParams({ tab: next });
    }
  };

  if (stateQuery.isLoading || !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-72" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Skeleton className="h-80" />
          <Skeleton className="h-80" />
        </div>
      </div>
    );
  }

  const charging = data.status.charging === 1 || data.status.charging === true;
  const locked = data.status.is_locked !== 0 && data.status.is_locked !== false;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink-1">{t('v2_nav_control')}</h1>
          <p className="text-xs text-ink-3 mt-0.5">
            {data.vehicle?.car_type || 'LeapMotor'}
            {data.vehicle?.year ? ` · ${data.vehicle.year}` : ''}
          </p>
        </div>
        <SegmentedControl value={activeTab} onChange={handleTabChange} options={tabs} />
      </div>

      {/* Ledger status strip: what the car is doing right now (live state). */}
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
            locked ? 'bg-brand-soft text-brand border-transparent' : 'bg-subtle text-ink-2 border-border-subtle'
          }`}
        >
          {locked ? t('locked') : t('unlocked')}
        </span>
        {charging && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border bg-ev-soft text-ev border-transparent">
            {t('lp3_control_charging_now')}
            {typeof data.status.charge_power_kw === 'number'
              ? ` · ${data.status.charge_power_kw.toFixed(2)} kW`
              : ''}
          </span>
        )}
        {typeof data.status.soc === 'number' && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border bg-ev-soft text-ev border-transparent lp-num">
            {t('lp3_vehicle_soc')} {Math.round(data.status.soc)}%
          </span>
        )}
        {data.driving && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border bg-sky-500/12 text-[var(--signal-cool)] border-transparent">
            {t('v2_driving_lock_hint')}
          </span>
        )}
      </div>

      {activeTab === 'live' && <LiveControlDeck data={data} />}
      {activeTab === 'prepare' && <PrepareCarPanel />}
      {activeTab === 'schedules' && (
        <SchedulesPanel simpleChargeScheduler={data.simple_charge_scheduler} />
      )}
      {activeTab === 'navigation' && (
        <NavigationPanel
          carPosition={{
            lat: data.status.latitude ?? null,
            lon: data.status.longitude ?? null,
          }}
        />
      )}
    </div>
  );
}
export default ControlPage;
