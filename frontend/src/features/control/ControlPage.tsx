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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink-1">{t('v2_nav_control')}</h1>
          <p className="text-xs text-ink-3 mt-0.5">
            {data.vehicle?.car_type || 'LeapMotor'}
          </p>
        </div>
        <SegmentedControl value={activeTab} onChange={handleTabChange} options={tabs} />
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
