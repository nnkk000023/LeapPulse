import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Compass,
  Download,
  GitMerge,
  Mountain,
  RotateCcw,
  Sparkles,
  Trash2,
  Unlink2,
} from 'lucide-react';
import type { EChartsCoreOption } from 'echarts/core';
import { Badge, Button, ConfirmModal, SectionPanel, Skeleton } from '@/design-system/ui';
import { getRuntime } from '@/lib/runtime';
import { useSimilarTrips, useTripDetail, useTripMutations } from '../useJourneys';

const RouteMapCanvas = React.lazy(() => import('@/components/automotive/RouteMapCanvas'));
const EChartsWrapper = React.lazy(() => import('@/components/charts/EChartsWrapper'));

type MetricKey = 'speed' | 'power' | 'soc' | 'elevation' | 'temp';

export interface TripDetailPanelProps {
  tripId: number;
  onBack?: () => void;
  onDeleted?: () => void;
  onSelectTrip?: (id: number) => void;
}

export function TripDetailPanel({
  tripId,
  onBack,
  onDeleted,
  onSelectTrip,
}: TripDetailPanelProps) {
  const { t } = useTranslation();
  const { data, isLoading } = useTripDetail(tripId);
  const mutations = useTripMutations();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [activeMetrics, setActiveMetrics] = useState<MetricKey[]>(['speed', 'soc']);
  const [note, setNote] = useState('');
  const [driveMode, setDriveMode] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showSimilar, setShowSimilar] = useState(false);

  const similarQuery = useSimilarTrips(tripId, showSimilar);
  const trip = data?.trip;

  useEffect(() => {
    if (!trip) return;
    setNote(trip.note || '');
    setDriveMode(trip.drive_mode || '');
    setHoverIdx(null);
  }, [trip?.id, trip?.note, trip?.drive_mode]);

  const positions = trip?.positions || [];

  const trackSegments = useMemo(() => {
    const pts: Array<[number, number]> = [];
    for (const p of positions) {
      if (p.lat != null && p.lon != null && Math.abs(p.lat) > 0.01 && Math.abs(p.lon) > 0.01) {
        pts.push([p.lat, p.lon]);
      }
    }
    return pts.length > 0 ? [pts] : [];
  }, [positions]);

  const highlightPoint = useMemo<[number, number] | null>(() => {
    if (hoverIdx == null || hoverIdx < 0 || hoverIdx >= positions.length) return null;
    const p = positions[hoverIdx];
    if (p?.lat != null && p?.lon != null) return [p.lat, p.lon];
    return null;
  }, [hoverIdx, positions]);

  const chartOption = useMemo<EChartsCoreOption>(() => {
    const labels = positions.map((p) => {
      if (!p.recorded_at) return '';
      const d = new Date(p.recorded_at);
      return Number.isNaN(d.getTime())
        ? p.recorded_at.slice(11, 16)
        : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    });

    const seriesMeta: Array<{
      key: MetricKey;
      name: string;
      color: string;
      data: Array<number | null>;
    }> = [
      {
        key: 'speed',
        name: t('v2_journeys_metric_speed'),
        color: '#111827',
        data: positions.map((p) => (p.speed != null ? Number(p.speed) : null)),
      },
      {
        key: 'power',
        name: t('v2_journeys_metric_power'),
        color: '#2563EB',
        data: positions.map((p) => (p.power != null ? Number(p.power) : null)),
      },
      {
        key: 'soc',
        name: t('v2_journeys_metric_soc'),
        color: '#0284C7',
        data: positions.map((p) => (p.soc != null ? Number(p.soc) : null)),
      },
      {
        key: 'elevation',
        name: t('v2_journeys_metric_elev'),
        color: '#6B7280',
        data: positions.map((p) => (p.elevation_m != null ? Number(p.elevation_m) : null)),
      },
      {
        key: 'temp',
        name: t('v2_journeys_metric_temp'),
        color: '#D97706',
        data: positions.map((p) => (p.outside_temp != null ? Number(p.outside_temp) : null)),
      },
    ];

    const selected = seriesMeta.filter((s) => activeMetrics.includes(s.key));
    return {
      grid: { left: 40, right: 20, top: 28, bottom: 26 },
      tooltip: { trigger: 'axis' },
      legend: { top: 0, textStyle: { fontSize: 11 } },
      xAxis: { type: 'category', data: labels, boundaryGap: false },
      yAxis: { type: 'value', splitLine: { lineStyle: { opacity: 0.2 } } },
      series: selected.map((s) => ({
        name: s.name,
        type: 'line',
        showSymbol: false,
        smooth: true,
        lineStyle: { width: 2, color: s.color },
        itemStyle: { color: s.color },
        data: s.data,
      })),
    };
  }, [positions, activeMetrics, t]);

  const toggleMetric = (m: MetricKey) => {
    setActiveMetrics((prev) =>
      prev.includes(m) ? (prev.length > 1 ? prev.filter((x) => x !== m) : prev) : [...prev, m],
    );
  };

  if (isLoading || !trip) {
    return (
      <SectionPanel>
        <div className="space-y-4">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-56 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </SectionPanel>
    );
  }

  const { basePath } = getRuntime();
  const gpxHref = `${basePath}${data.gpx_path}`.replace('//', '/');

  return (
    <div className="space-y-4">
      <SectionPanel>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-brand mb-2 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {t('v2_journeys_back_trips')}
              </button>
            )}
            <h2 className="text-base font-semibold text-ink-1 truncate">
              {trip.start_place || t('v2_journeys_unknown_place')} →{' '}
              {trip.end_place || t('v2_journeys_unknown_place')}
            </h2>
            <p className="text-xs text-ink-3 tabular-nums mt-0.5">
              {trip.started_at?.slice(0, 16).replace('T', ' ')}
              {trip.duration_min != null ? ` · ${Math.round(trip.duration_min)} min` : ''}
              {trip.outside_temp_c != null ? ` · ${trip.outside_temp_c.toFixed(1)} °C` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {trip.ec_pending && <Badge tone="charge">{t('v2_journeys_ec_pending')}</Badge>}
            {(trip.merged_count ?? 0) > 0 && (
              <Badge tone="cool">
                {t('v2_journeys_merged')} ({trip.merged_count})
              </Badge>
            )}
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
            <div className="text-[11px] text-ink-3">{t('v2_journeys_distance')}</div>
            <div className="text-lg font-semibold tabular-nums text-ink-1">
              {trip.distance_km != null ? `${trip.distance_km.toFixed(1)} km` : '—'}
            </div>
          </div>
          <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
            <div className="text-[11px] text-ink-3">{t('v2_journeys_efficiency')}</div>
            <div className="text-lg font-semibold tabular-nums text-ink-1">
              {trip.efficiency_kwh_100km != null
                ? `${trip.efficiency_kwh_100km.toFixed(1)} kWh/100`
                : '—'}
            </div>
          </div>
          <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
            <div className="text-[11px] text-ink-3">{t('v2_journeys_soc_delta')}</div>
            <div className="text-lg font-semibold tabular-nums text-ink-1">
              {trip.start_soc != null && trip.end_soc != null
                ? `${Math.round(trip.start_soc)}% → ${Math.round(trip.end_soc)}%`
                : '—'}
            </div>
          </div>
          <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
            <div className="text-[11px] text-ink-3">{t('v2_journeys_energy_used')}</div>
            <div className="text-lg font-semibold tabular-nums text-ink-1">
              {trip.energy_used_kwh != null ? `${trip.energy_used_kwh.toFixed(2)} kWh` : '—'}
            </div>
          </div>
        </div>

        {/* Linked Map + Telemetry Chart */}
        {trackSegments.length > 0 && (
          <div className="mb-4">
            <Suspense fallback={<Skeleton className="h-[240px] w-full" />}>
              <RouteMapCanvas
                region={data.region}
                trackSegments={trackSegments}
                highlightPoint={highlightPoint}
                heightClassName="h-[240px]"
              />
            </Suspense>
          </div>
        )}

        {positions.length > 1 && (
          <div className="mb-4 rounded-xl border border-border-subtle bg-subtle/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="text-xs font-medium text-ink-2">
                {t('v2_journeys_telemetry_chart')}
              </span>
              <div className="flex flex-wrap gap-1">
                {(['speed', 'power', 'soc', 'elevation', 'temp'] as MetricKey[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => toggleMetric(m)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium border cursor-pointer ${
                      activeMetrics.includes(m)
                        ? 'bg-brand text-white border-brand'
                        : 'bg-primary text-ink-3 border-border-subtle hover:text-ink-1'
                    }`}
                  >
                    {t(`v2_journeys_metric_${m === 'elevation' ? 'elev' : m}`)}
                  </button>
                ))}
              </div>
            </div>
            <Suspense fallback={<Skeleton className="h-[220px] w-full" />}>
              <EChartsWrapper
                option={chartOption}
                height={220}
                onAxisPointerMove={(idx) => setHoverIdx(idx)}
              />
            </Suspense>
          </div>
        )}

        {/* Note & Drive Mode Editor */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px_auto] gap-2 mb-4">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('v2_journeys_note_placeholder')}
            className="h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1 focus:outline-none focus:border-brand"
          />
          <input
            type="text"
            value={driveMode}
            onChange={(e) => setDriveMode(e.target.value)}
            placeholder={t('v2_journeys_drive_mode')}
            className="h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1 focus:outline-none focus:border-brand"
          />
          <Button
            size="sm"
            loading={mutations.saveNote.isPending}
            onClick={() =>
              mutations.saveNote.mutate(
                { tripId, note, drive_mode: driveMode || null },
                { onSuccess: () => toast.success(t('v2_saved')) },
              )
            }
          >
            {t('v2_save')}
          </Button>
        </div>

        {/* Actions Bar */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-border-subtle">
          <Button
            size="sm"
            variant="secondary"
            loading={mutations.lookupPlaces.isPending}
            onClick={() =>
              mutations.lookupPlaces.mutate(tripId, {
                onSuccess: () => toast.success(t('v2_journeys_places_updated')),
              })
            }
          >
            <Compass className="w-3.5 h-3.5" />
            {t('v2_journeys_lookup_places')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={mutations.calcElevation.isPending}
            onClick={() =>
              mutations.calcElevation.mutate(tripId, {
                onSuccess: () => toast.success(t('v2_journeys_elev_updated')),
              })
            }
          >
            <Mountain className="w-3.5 h-3.5" />
            {t('v2_journeys_calc_elev')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={mutations.enrichEc.isPending}
            onClick={() =>
              mutations.enrichEc.mutate(tripId, {
                onSuccess: () => toast.success(t('v2_journeys_ec_updated')),
              })
            }
          >
            <Sparkles className="w-3.5 h-3.5" />
            {t('v2_journeys_enrich_ec')}
          </Button>
          {trip.ec_stable ? (
            <Button
              size="sm"
              variant="ghost"
              loading={mutations.revertEc.isPending}
              onClick={() => mutations.revertEc.mutate(tripId)}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t('v2_journeys_revert_ec')}
            </Button>
          ) : null}

          {data.prev_trip_id && (
            <Button
              size="sm"
              variant="secondary"
              loading={mutations.mergeTrips.isPending}
              onClick={() =>
                mutations.mergeTrips.mutate(
                  { parent_id: data.prev_trip_id!, child_id: tripId },
                  { onSuccess: () => onSelectTrip?.(data.prev_trip_id!) },
                )
              }
            >
              <GitMerge className="w-3.5 h-3.5" />
              {t('v2_journeys_merge_prev')}
            </Button>
          )}
          {(trip.merged_count ?? 0) > 0 && (
            <Button
              size="sm"
              variant="secondary"
              loading={mutations.unmergeTrip.isPending}
              onClick={() => mutations.unmergeTrip.mutate(tripId)}
            >
              <Unlink2 className="w-3.5 h-3.5" />
              {t('v2_journeys_unmerge')}
            </Button>
          )}

          <Button size="sm" variant="secondary" onClick={() => setShowSimilar((v) => !v)}>
            {t('v2_journeys_similar_btn')}
          </Button>

          <a
            href={gpxHref}
            download
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-subtle text-ink-2 hover:text-ink-1 border border-border-subtle"
          >
            <Download className="w-3.5 h-3.5" />
            GPX
          </a>

          <Button
            size="sm"
            variant="danger"
            className="ml-auto"
            onClick={() => setShowDeleteConfirm(true)}
          >
            <Trash2 className="w-3.5 h-3.5" />
            {t('v2_delete')}
          </Button>
        </div>

        {showSimilar && (
          <div className="mt-4 pt-3 border-t border-border-subtle">
            <h3 className="text-xs font-semibold text-ink-2 mb-2">
              {t('v2_journeys_similar_title')}
            </h3>
            {similarQuery.isLoading ? (
              <Skeleton className="h-16 w-full" />
            ) : (similarQuery.data?.similar || []).length === 0 ? (
              <p className="text-xs text-ink-3">{t('v2_journeys_similar_empty')}</p>
            ) : (
              <div className="space-y-1.5">
                {similarQuery.data!.similar.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onSelectTrip?.(s.id)}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-subtle hover:bg-brand-soft/40 text-xs cursor-pointer"
                  >
                    <span className="tabular-nums text-ink-1">
                      {s.started_at?.slice(0, 16).replace('T', ' ')}
                    </span>
                    <span className="tabular-nums text-ink-2">
                      {s.distance_km?.toFixed(1)} km ·{' '}
                      {s.efficiency_kwh_100km != null
                        ? `${s.efficiency_kwh_100km.toFixed(1)} kWh/100`
                        : '—'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </SectionPanel>

      <ConfirmModal
        open={showDeleteConfirm}
        onOpenChange={setShowDeleteConfirm}
        title={t('v2_journeys_delete_title')}
        description={t('v2_journeys_delete_desc')}
        confirmLabel={t('v2_delete')}
        danger
        loading={mutations.deleteTrip.isPending}
        onConfirm={() => {
          mutations.deleteTrip.mutate(tripId, {
            onSuccess: () => {
              setShowDeleteConfirm(false);
              toast.success(t('v2_deleted'));
              onDeleted?.();
            },
          });
        }}
      />
    </div>
  );
}
