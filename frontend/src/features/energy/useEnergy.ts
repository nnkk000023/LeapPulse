import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/apiClient';
import { denormalizeTariffBands, normalizeTariffs } from './normalize';
import type {
  ChargeCurveResponse,
  ChargeItem,
  ChargesCalendarResponse,
  EnergySummaryResponse,
  ReevResponse,
  TariffsResponse,
  TouBand,
  WallboxResponse,
} from './types';

export function useEnergySummary() {
  return useQuery({
    queryKey: ['v2', 'energy', 'summary'],
    queryFn: () => apiFetch<EnergySummaryResponse>('/energy/summary'),
  });
}

export function useChargesCalendar(year: number, month: number, enabled = true) {
  return useQuery({
    queryKey: ['v2', 'energy', 'charges', 'calendar', year, month],
    queryFn: () =>
      apiFetch<ChargesCalendarResponse>(`/energy/charges/calendar?year=${year}&month=${month}`),
    enabled,
  });
}

export function useChargesCalendarDay(
  year: number,
  month: number,
  day: number | null,
  toDay: number | null,
  enabled = true,
) {
  return useQuery({
    queryKey: ['v2', 'energy', 'charges', 'calendar', 'day', year, month, day, toDay],
    queryFn: () => {
      const p = new URLSearchParams({
        year: String(year),
        month: String(month),
        day: String(day),
      });
      if (toDay != null) p.set('to_day', String(toDay));
      return apiFetch<{ charges: ChargeItem[] }>(`/energy/charges/calendar/day?${p.toString()}`);
    },
    enabled: enabled && day != null,
  });
}

export function useSearchCharges(
  filters: { text: string; charge_type: string; date_from: string; date_to: string },
  enabled = true,
) {
  return useQuery({
    queryKey: ['v2', 'energy', 'charges', 'search', filters],
    queryFn: () => {
      const p = new URLSearchParams();
      if (filters.text) p.set('text', filters.text);
      if (filters.charge_type) p.set('charge_type', filters.charge_type);
      if (filters.date_from) p.set('date_from', filters.date_from);
      if (filters.date_to) p.set('date_to', filters.date_to);
      return apiFetch<{ charges: ChargeItem[]; total: number }>(
        `/energy/charges?${p.toString()}`,
      );
    },
    enabled,
  });
}

export function useChargeCurve(chargeId: number | null) {
  return useQuery({
    queryKey: ['v2', 'energy', 'charges', chargeId, 'curve'],
    queryFn: () => apiFetch<ChargeCurveResponse>(`/energy/charges/${chargeId}/curve`),
    enabled: chargeId != null,
  });
}

export function useChargeMutations() {
  const qc = useQueryClient();
  const inv = () => qc.invalidateQueries({ queryKey: ['v2', 'energy'] });

  const patchCharge = useMutation({
    mutationFn: (vars: { chargeId: number; body: Record<string, unknown> }) =>
      apiFetch(`/energy/charges/${vars.chargeId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vars.body),
      }),
    onSuccess: inv,
  });

  const addManual = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiFetch('/energy/charges/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess: inv,
  });

  const deleteCharge = useMutation({
    mutationFn: (chargeId: number) =>
      apiFetch(`/energy/charges/${chargeId}`, { method: 'DELETE' }),
    onSuccess: inv,
  });

  const importCsv = useMutation({
    mutationFn: (csvText: string) =>
      apiFetch<{ added: number; filled: number; skipped: number; errors: string[] }>(
        '/energy/charges/import',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ csv_text: csvText }),
        },
      ),
    onSuccess: inv,
  });

  return { patchCharge, addManual, deleteCharge, importCsv };
}

export function useReevData(enabled = true) {
  return useQuery({
    queryKey: ['v2', 'energy', 'reev'],
    queryFn: () => apiFetch<ReevResponse>('/energy/reev'),
    enabled,
  });
}

export function useFuelCalendar(year: number, month: number, enabled = true) {
  return useQuery({
    queryKey: ['v2', 'energy', 'fuel', 'calendar', year, month],
    queryFn: () =>
      apiFetch<{
        year: number;
        month: number;
        today: string;
        days: Record<string, { count?: number; liters?: number; cost?: number }>;
      }>(`/energy/fuel/calendar?year=${year}&month=${month}`),
    enabled,
  });
}

export function useFuelMutations() {
  const qc = useQueryClient();
  const inv = () => qc.invalidateQueries({ queryKey: ['v2', 'energy'] });

  const addPurchase = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiFetch('/energy/fuel/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess: inv,
  });

  const deletePurchase = useMutation({
    mutationFn: (id: number) =>
      apiFetch(`/energy/fuel/purchases/${id}`, { method: 'DELETE' }),
    onSuccess: inv,
  });

  const confirmDetected = useMutation({
    mutationFn: (vars: { id: number; body: Record<string, unknown> }) =>
      apiFetch(`/energy/fuel/detected/${vars.id}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vars.body),
      }),
    onSuccess: inv,
  });

  const dismissDetected = useMutation({
    mutationFn: (id: number) =>
      apiFetch(`/energy/fuel/detected/${id}/dismiss`, { method: 'POST' }),
    onSuccess: inv,
  });

  return { addPurchase, deletePurchase, confirmDetected, dismissDetected };
}

export function useTariffs(enabled = true) {
  return useQuery({
    queryKey: ['v2', 'energy', 'tariffs'],
    queryFn: async () => normalizeTariffs(await apiFetch<TariffsResponse>('/energy/tariffs')),
    enabled,
  });
}

export function useTariffMutations() {
  const qc = useQueryClient();
  const inv = () => qc.invalidateQueries({ queryKey: ['v2', 'energy', 'tariffs'] });

  const savePrices = useMutation({
    mutationFn: (body: Record<string, number>) =>
      apiFetch('/energy/tariffs/prices', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess: inv,
  });

  const saveModes = useMutation({
    mutationFn: (modes: Record<string, string>) =>
      apiFetch('/energy/tariffs/modes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modes }),
      }),
    onSuccess: inv,
  });

  const saveTou = useMutation({
    mutationFn: (vars: { method: string; bands: TouBand[] }) =>
      apiFetch('/energy/tariffs/tou', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: vars.method,
          bands: denormalizeTariffBands(vars.bands),
        }),
      }),
    onSuccess: inv,
  });

  const savePlace = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiFetch('/energy/tariffs/places', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess: inv,
  });

  return { savePrices, saveModes, saveTou, savePlace };
}

export function useWallbox(enabled = true) {
  return useQuery({
    queryKey: ['v2', 'energy', 'wallbox'],
    queryFn: () => apiFetch<WallboxResponse>('/energy/wallbox'),
    enabled,
  });
}

export function useWallboxCalendar(year: number, month: number, enabled = true) {
  return useQuery({
    queryKey: ['v2', 'energy', 'wallbox', 'calendar', year, month],
    queryFn: () =>
      apiFetch<{
        year: number;
        month: number;
        today: string;
        days: Record<string, { count?: number; ac?: number; dc?: number; eff?: number | null }>;
      }>(`/energy/wallbox/calendar?year=${year}&month=${month}`),
    enabled,
  });
}

export function useWallboxMutations() {
  const qc = useQueryClient();
  const setMaxCurrent = useMutation({
    mutationFn: (max_current: number) =>
      apiFetch('/energy/wallbox/max-current', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ max_current }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['v2', 'energy', 'wallbox'] }),
  });
  return { setMaxCurrent };
}
