import React, { Suspense, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, Route as RouteIcon, Zap } from 'lucide-react';
import type { MapMarkerPoint } from '@/components/automotive/RouteMapCanvas';
import { SectionPanel, Skeleton } from '@/design-system/ui';
import { useFootprintMap } from '../useJourneys';
import type { ChargingStationMarker } from '../types';

const RouteMapCanvas = React.lazy(() => import('@/components/automotive/RouteMapCanvas'));

export function FootprintMapView() {
  const { t } = useTranslation();
  const [maxTrips, setMaxTrips] = useState(0);
  const [topN, setTopN] = useState(15);
  const [showRoutes, setShowRoutes] = useState(true);
  const [showStations, setShowStations] = useState(true);
  const [showPlaces, setShowPlaces] = useState(true);
  const [selectedStation, setSelectedStation] = useState<ChargingStationMarker | null>(null);

  const mapQuery = useFootprintMap({ maxTrips, topN, minSessions: 1 });
  const data = mapQuery.data;

  const trackSegments = useMemo(() => {
    if (!showRoutes || !data?.track) return [];
    return data.track.map((seg) =>
      seg.map((pt): [number, number] =>
        Array.isArray(pt) ? [pt[0], pt[1]] : [pt.lat, pt.lon],
      ),
    );
  }, [showRoutes, data?.track]);

  const markers = useMemo<MapMarkerPoint[]>(() => {
    const list: MapMarkerPoint[] = [];
    if (showStations && data?.stations) {
      data.stations.forEach((s, idx) => {
        if (s.lat == null || s.lon == null) return;
        list.push({
          id: `station-${s.id ?? idx}`,
          lat: s.lat,
          lon: s.lon,
          label: s.name || t('v2_journeys_station'),
          sublabel: `${s.sessions ?? 0} · ${s.kwh != null ? `${s.kwh.toFixed(1)} kWh` : ''}`,
          kind: 'charger',
          selected: selectedStation?.name === s.name && selectedStation?.lat === s.lat,
        });
      });
    }
    if (showPlaces && data?.places) {
      data.places.forEach((p, idx) => {
        if (p.lat == null || p.lon == null) return;
        list.push({
          id: `place-${idx}`,
          lat: p.lat,
          lon: p.lon,
          label: p.name || t('v2_journeys_frequent_place'),
          sublabel: p.visits != null ? `${p.visits}x` : undefined,
          kind: 'place',
        });
      });
    }
    return list;
  }, [showStations, showPlaces, data?.stations, data?.places, selectedStation, t]);

  if (mapQuery.isLoading || !data) {
    return <Skeleton className="h-[520px] w-full rounded-2xl" />;
  }

  return (
    <div className="space-y-4">
      <SectionPanel className="!p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowRoutes((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                showRoutes
                  ? 'bg-brand text-white border-brand'
                  : 'bg-subtle text-ink-2 border-border-subtle'
              }`}
            >
              <RouteIcon className="w-3.5 h-3.5" />
              {t('v2_journeys_layer_routes')}
            </button>
            <button
              type="button"
              onClick={() => setShowStations((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                showStations
                  ? 'bg-brand text-white border-brand'
                  : 'bg-subtle text-ink-2 border-border-subtle'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              {t('v2_journeys_layer_stations')} ({data.stations.length})
            </button>
            <button
              type="button"
              onClick={() => setShowPlaces((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
                showPlaces
                  ? 'bg-brand text-white border-brand'
                  : 'bg-subtle text-ink-2 border-border-subtle'
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              {t('v2_journeys_layer_places')} ({data.places.length})
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs text-ink-2">
            <label className="inline-flex items-center gap-1.5">
              <span>{t('v2_journeys_map_trips_limit')}</span>
              <select
                value={maxTrips}
                onChange={(e) => setMaxTrips(Number(e.target.value))}
                className="h-8 px-2 rounded-lg bg-subtle border border-border-subtle text-ink-1"
              >
                <option value={0}>{t('v2_all')}</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-1.5">
              <span>{t('v2_journeys_map_stations_limit')}</span>
              <select
                value={topN}
                onChange={(e) => setTopN(Number(e.target.value))}
                className="h-8 px-2 rounded-lg bg-subtle border border-border-subtle text-ink-1"
              >
                <option value={15}>15</option>
                <option value={30}>30</option>
                <option value={0}>{t('v2_all')}</option>
              </select>
            </label>
          </div>
        </div>
      </SectionPanel>

      <Suspense fallback={<Skeleton className="h-[540px] w-full rounded-2xl" />}>
        <RouteMapCanvas
          region={data.region}
          carPosition={data.car_position}
          trackSegments={trackSegments}
          markers={markers}
          heightClassName="h-[500px] md:h-[600px]"
          onSelectMarker={(m) => {
            if (m.kind === 'charger') {
              const found = data.stations.find((s) => s.lat === m.lat && s.lon === m.lon);
              if (found) setSelectedStation(found);
            }
          }}
        />
      </Suspense>

      {selectedStation && (
        <SectionPanel title={selectedStation.name || t('v2_journeys_station')}>
          <div className="flex flex-wrap items-center gap-4 text-xs text-ink-2 tabular-nums">
            <span>
              {t('v2_journeys_sessions')}: <strong>{selectedStation.sessions ?? 0}</strong>
            </span>
            <span>
              {t('v2_energy_kwh')}:{' '}
              <strong>
                {selectedStation.kwh != null ? `${selectedStation.kwh.toFixed(1)} kWh` : '—'}
              </strong>
            </span>
            {selectedStation.cost_fmt && (
              <span>
                {t('v2_energy_cost')}: <strong>{selectedStation.cost_fmt}</strong>
              </span>
            )}
          </div>
        </SectionPanel>
      )}
    </div>
  );
}
