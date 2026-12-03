import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import { SectionPanel, Skeleton } from '@/design-system/ui';
import { apiFetch } from '@/lib/apiClient';
import type { UnitSystem } from '@/lib/formatters';
import type { TripListItem } from '@/features/journeys/types';
import { TripLedgerCard } from '@/features/journeys/components/TripLedgerCard';

/**
 * Recent trip cards on the overview — renders the shared ledger trip
 * card (see TripLedgerCard for the four-layer card contract). Clicking a
 * card goes to the Journeys page, where the same cards open the trip
 * detail with the real map.
 */
export function RecentTripCards({ units, lang }: { units: UnitSystem; lang: string }) {
  const { t } = useTranslation();
  const query = useQuery({
    queryKey: ['v2', 'cockpit', 'recent-trips'],
    queryFn: () => apiFetch<{ trips: TripListItem[]; total: number }>('/journeys/trips'),
  });
  const trips = (query.data?.trips || []).slice(0, 6);

  return (
    <SectionPanel
      title={t('lp3_recent_trips')}
      action={
        <Link
          to="/journeys"
          className="inline-flex items-center gap-1 text-xs font-medium text-ink-2 hover:text-ink-1"
        >
          {t('view_all')} <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
        </Link>
      }
    >
      {query.isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      ) : trips.length === 0 ? (
        <div className="py-8 text-center text-xs text-ink-3">{t('v2_no_trips_yet')}</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {trips.map((tr) => (
            <TripLedgerCard key={tr.id} trip={tr} units={units} lang={lang} />
          ))}
        </div>
      )}
    </SectionPanel>
  );
}
