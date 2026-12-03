import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { SegmentedControl } from '@/design-system/ui';
import { DiagnosticsView } from './components/DiagnosticsView';
import { BatteryHealthView } from './components/BatteryHealthView';
import { StatisticsReportView } from './components/StatisticsReportView';
import { MaintenanceView } from './components/MaintenanceView';

type VehicleTab = 'diagnostics' | 'battery' | 'statistics' | 'maintenance';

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

      {tab === 'diagnostics' && <DiagnosticsView />}
      {tab === 'battery' && <BatteryHealthView />}
      {tab === 'statistics' && <StatisticsReportView />}
      {tab === 'maintenance' && <MaintenanceView />}
    </div>
  );
}

export default VehiclePage;
