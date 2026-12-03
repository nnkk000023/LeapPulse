import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/apiClient';
import { normalizeFootprintMap, normalizeTripDetail } from './normalize';
import type {
  EventsResponse,
  FootprintMapResponse,
  JourneysSummaryResponse,
  TripDetailResponse,
  TripListItem,
  TripsCalendarResponse,
} from './types';

export function useJourneysSummary() {
  return useQuery({
    queryKey: ['v2', 'journeys', 'summary'],
    queryFn: () => apiFetch<JourneysSummaryResponse>('/journeys/summary'),
  });
}

export function useTripsCalendar(year: number, month: number, enabled = true) {
  return useQuery({
    queryKey: ['v2', 'journeys', 'calendar', year, month],
    queryFn: () =>
      apiFetch<TripsCalendarResponse>(`/journeys/calendar?year=${year}&month=${month}`),
    enabled,
  });
}

export function useTripsCalendarDay(
  year: number,
  month: number,
  day: number | null,
  toDay: number | null,
  enabled = true,
) {
  return useQuery({
    queryKey: ['v2', 'journeys', 'calendar', 'day', year, month, day, toDay],
    queryFn: () => {
      const params = new URLSearchParams({
        year: String(year),
        month: String(month),
        day: String(day),
      });
      if (toDay != null) params.set('to_day', String(toDay));
      return apiFetch<{ trips: TripListItem[] }>(`/journeys/calendar/day?${params.toString()}`);
    },
    enabled: enabled && day != null,
  });
}

export function useSearchTrips(
  filters: {
    text: string;
    date_from: string;
    date_to: string;
    km_min: string;
    km_max: string;
    drive_mode: string;
  },
  enabled = true,
) {
  return useQuery({
    queryKey: ['v2', 'journeys', 'search', filters],
    queryFn: () => {
      const p = new URLSearchParams();
      if (filters.text) p.set('text', filters.text);
      if (filters.date_from) p.set('date_from', filters.date_from);
      if (filters.date_to) p.set('date_to', filters.date_to);
      if (filters.km_min) p.set('km_min', filters.km_min);
      if (filters.km_max) p.set('km_max', filters.km_max);
      if (filters.drive_mode) p.set('drive_mode', filters.drive_mode);
      return apiFetch<{ trips: TripListItem[]; total: number }>(
        `/journeys/trips?${p.toString()}`,
      );
    },
    enabled,
  });
}

export function useTripDetail(tripId: number | null) {
  return useQuery({
    queryKey: ['v2', 'journeys', 'trip', tripId],
    queryFn: async () =>
      normalizeTripDetail(await apiFetch<TripDetailResponse>(`/journeys/trips/${tripId}`)),
    enabled: tripId != null,
  });
}

export function useSimilarTrips(tripId: number | null, enabled = false) {
  return useQuery({
    queryKey: ['v2', 'journeys', 'trip', tripId, 'similar'],
    queryFn: () =>
      apiFetch<{ trip_id: number; similar: TripListItem[] }>(
        `/journeys/trips/${tripId}/similar`,
      ),
    enabled: enabled && tripId != null,
  });
}

export function useFootprintMap(
  opts: { maxTrips: number; topN: number; minSessions: number },
  enabled = true,
) {
  return useQuery({
    queryKey: ['v2', 'journeys', 'map', opts],
    queryFn: async () =>
      normalizeFootprintMap(
        await apiFetch<FootprintMapResponse>(
          `/journeys/map?max_trips=${opts.maxTrips}&top_n=${opts.topN}&min_sessions=${opts.minSessions}`,
        ),
      ),
    enabled,
  });
}

export function useEventsTimeline(
  params: {
    q: string;
    range: string;
    groups: string[];
    date_from: string;
    date_to: string;
    part: number;
  },
  enabled = true,
) {
  return useQuery({
    queryKey: ['v2', 'journeys', 'events', params],
    queryFn: () => {
      const sp = new URLSearchParams();
      if (params.q) sp.set('q', params.q);
      if (params.range) sp.set('range', params.range);
      if (params.date_from) sp.set('date_from', params.date_from);
      if (params.date_to) sp.set('date_to', params.date_to);
      sp.set('f', '1');
      for (const g of params.groups) sp.append('group', g);
      if (params.part > 0) sp.set('part', String(params.part));
      return apiFetch<EventsResponse>(`/journeys/events?${sp.toString()}`);
    },
    enabled,
  });
}

export function useTripMutations() {
  const qc = useQueryClient();
  const invalidateAll = () => qc.invalidateQueries({ queryKey: ['v2', 'journeys'] });

  const saveNote = useMutation({
    mutationFn: (vars: {
      tripId: number;
      note: string;
      drive_mode?: string | null;
      one_pedal?: number | null;
    }) =>
      apiFetch(`/journeys/trips/${vars.tripId}/note`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          note: vars.note,
          drive_mode: vars.drive_mode ?? null,
          one_pedal: vars.one_pedal ?? null,
        }),
      }),
    onSuccess: invalidateAll,
  });

  const deleteTrip = useMutation({
    mutationFn: (tripId: number) =>
      apiFetch(`/journeys/trips/${tripId}`, { method: 'DELETE' }),
    onSuccess: invalidateAll,
  });

  const mergeTrips = useMutation({
    mutationFn: (vars: { parent_id: number; child_id: number }) =>
      apiFetch('/journeys/trips/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vars),
      }),
    onSuccess: invalidateAll,
  });

  const unmergeTrip = useMutation({
    mutationFn: (parent_id: number) =>
      apiFetch('/journeys/trips/unmerge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parent_id }),
      }),
    onSuccess: invalidateAll,
  });

  const enrichEc = useMutation({
    mutationFn: (tripId: number) =>
      apiFetch(`/journeys/trips/${tripId}/enrich-ec`, { method: 'POST' }),
    onSuccess: invalidateAll,
  });

  const revertEc = useMutation({
    mutationFn: (tripId: number) =>
      apiFetch(`/journeys/trips/${tripId}/revert-ec`, { method: 'POST' }),
    onSuccess: invalidateAll,
  });

  const calcElevation = useMutation({
    mutationFn: (tripId: number) =>
      apiFetch(`/journeys/trips/${tripId}/calc-elevation`, { method: 'POST' }),
    onSuccess: invalidateAll,
  });

  const lookupPlaces = useMutation({
    mutationFn: (tripId: number) =>
      apiFetch(`/journeys/trips/${tripId}/lookup-places`, { method: 'POST' }),
    onSuccess: invalidateAll,
  });

  return {
    saveNote,
    deleteTrip,
    mergeTrips,
    unmergeTrip,
    enrichEc,
    revertEc,
    calcElevation,
    lookupPlaces,
  };
}
