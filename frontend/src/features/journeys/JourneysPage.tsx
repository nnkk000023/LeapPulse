import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { SegmentedControl } from '@/design-system/ui';
import { TripsView } from './components/TripsView';
import { FootprintMapView } from './components/FootprintMapView';
import { EventsTimelineView } from './components/EventsTimelineView';

type JourneysTab = 'trips' | 'map' | 'events';

export function JourneysPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const tab: JourneysTab =
    rawTab === 'map' || rawTab === 'events' ? rawTab : 'trips';

  const setTab = (next: JourneysTab) => {
    setSearchParams(next === 'trips' ? {} : { tab: next }, { replace: true });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink-1">
            {t('v2_nav_journeys')}
          </h1>
          <p className="text-xs text-ink-3 mt-0.5">{t('v2_journeys_subtitle')}</p>
        </div>
        <SegmentedControl
          value={tab}
          onChange={(v) => setTab(v as JourneysTab)}
          options={[
            { value: 'trips', label: t('v2_journeys_tab_trips') },
            { value: 'map', label: t('v2_journeys_tab_map') },
            { value: 'events', label: t('v2_journeys_tab_events') },
          ]}
        />
      </div>

      {tab === 'trips' && <TripsView />}
      {tab === 'map' && <FootprintMapView />}
      {tab === 'events' && <EventsTimelineView />}
    </div>
  );
}

export default JourneysPage;
