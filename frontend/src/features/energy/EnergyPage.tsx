import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { SegmentedControl, Skeleton } from '@/design-system/ui';
import { useEnergySummary } from './useEnergy';
import { ChargesView } from './components/ChargesView';
import { EnergyLedgerView } from './components/EnergyLedgerView';
import { ReevFuelView } from './components/ReevFuelView';
import { TariffsPlacesView } from './components/TariffsPlacesView';
import { WallboxView } from './components/WallboxView';

type EnergyTab = 'ledger' | 'charges' | 'fuel' | 'tariffs' | 'wallbox';

export function EnergyPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const summaryQuery = useEnergySummary();

  if (summaryQuery.isLoading || !summaryQuery.data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  const summary = summaryQuery.data;
  const rawTab = searchParams.get('tab');
  // LeapPulse 3.0: the unified energy ledger (charges + fuel in one book)
  // is the default view; the specialised views stay one tap away.
  const tab: EnergyTab =
    rawTab === 'fuel' && summary.is_reev
      ? 'fuel'
      : rawTab === 'tariffs'
        ? 'tariffs'
        : rawTab === 'wallbox' && summary.wallbox_enabled
          ? 'wallbox'
          : rawTab === 'charges'
            ? 'charges'
            : 'ledger';

  const setTab = (next: EnergyTab) => {
    setSearchParams(next === 'ledger' ? {} : { tab: next }, { replace: true });
  };

  const options: Array<{ value: EnergyTab; label: string }> = [
    { value: 'ledger', label: t('lp3_energy_tab_ledger') },
    { value: 'charges', label: t('v2_energy_tab_charges') },
    ...(summary.is_reev ? [{ value: 'fuel' as const, label: t('v2_energy_tab_fuel') }] : []),
    { value: 'tariffs', label: t('v2_energy_tab_tariffs') },
    ...(summary.wallbox_enabled
      ? [{ value: 'wallbox' as const, label: t('v2_energy_tab_wallbox') }]
      : []),
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink-1">
            {t('v2_nav_energy')}
          </h1>
          <p className="text-xs text-ink-3 mt-0.5">{t('v2_energy_subtitle')}</p>
        </div>
        <SegmentedControl
          value={tab}
          onChange={(v) => setTab(v as EnergyTab)}
          options={options}
        />
      </div>

      {tab === 'ledger' && <EnergyLedgerView summary={summary} />}
      {tab === 'charges' && <ChargesView summary={summary} />}
      {tab === 'fuel' && summary.is_reev && <ReevFuelView today={summary.today} />}
      {tab === 'tariffs' && <TariffsPlacesView />}
      {tab === 'wallbox' && summary.wallbox_enabled && <WallboxView today={summary.today} />}
    </div>
  );
}

export default EnergyPage;
