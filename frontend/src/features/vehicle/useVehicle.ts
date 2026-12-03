import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/apiClient';
import type {
  BatteryHealthResponse,
  DiagnosticsResponse,
  MaintenanceResponse,
  MonthlyReportResponse,
  StatisticsResponse,
} from './types';

export function useDiagnostics(enabled = true) {
  return useQuery({
    queryKey: ['v2', 'vehicle', 'diagnostics'],
    queryFn: () => apiFetch<DiagnosticsResponse>('/vehicle/diagnostics'),
    enabled,
  });
}

export function useDiagnosticsLogs(which: 'poller' | 'web', enabled = true) {
  return useQuery({
    queryKey: ['v2', 'vehicle', 'logs', which],
    queryFn: () =>
      apiFetch<{ which: string; content: string }>(
        `/vehicle/diagnostics/logs?which=${which}&lines=150`,
      ),
    enabled,
  });
}

export function useMissedChargesScan() {
  const qc = useQueryClient();
  const scan = useMutation({
    mutationFn: () =>
      apiFetch<{
        candidates: Array<{
          started_at: string;
          start_soc: number;
          end_soc: number;
          energy_kwh: number;
        }>;
      }>('/vehicle/diagnostics/missed-charges'),
  });
  const apply = useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean; created: number }>('/vehicle/diagnostics/missed-charges', {
        method: 'POST',
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['v2'] }),
  });
  return { scan, apply };
}

export function useBatteryHealth(enabled = true) {
  return useQuery({
    queryKey: ['v2', 'vehicle', 'battery'],
    queryFn: () => apiFetch<BatteryHealthResponse>('/vehicle/battery'),
    enabled,
  });
}

export function useStatistics(enabled = true) {
  return useQuery({
    queryKey: ['v2', 'vehicle', 'statistics'],
    queryFn: () => apiFetch<StatisticsResponse>('/vehicle/statistics'),
    enabled,
  });
}

export function useMonthlyReport(month: string, enabled = true) {
  return useQuery({
    queryKey: ['v2', 'vehicle', 'report', month],
    queryFn: () =>
      apiFetch<MonthlyReportResponse>(
        month ? `/vehicle/report?month=${encodeURIComponent(month)}` : '/vehicle/report',
      ),
    enabled,
  });
}

export function useMaintenance(enabled = true) {
  return useQuery({
    queryKey: ['v2', 'vehicle', 'maintenance'],
    queryFn: () => apiFetch<MaintenanceResponse>('/vehicle/maintenance'),
    enabled,
  });
}

export function useMaintenanceMutations() {
  const qc = useQueryClient();
  const onSuccess = (data: MaintenanceResponse) => {
    qc.setQueryData(['v2', 'vehicle', 'maintenance'], data);
  };

  const logService = useMutation({
    mutationFn: (body: {
      service_type: string;
      date: string;
      km?: number | null;
      cost?: number | null;
      note?: string;
    }) =>
      apiFetch<MaintenanceResponse>('/vehicle/maintenance/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess,
  });

  const unlogService = useMutation({
    mutationFn: (service_type: string) =>
      apiFetch<MaintenanceResponse>('/vehicle/maintenance/unlog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ service_type }),
      }),
    onSuccess,
  });

  const addEvent = useMutation({
    mutationFn: (body: {
      kind: string;
      date: string;
      km?: number | null;
      cost?: number | null;
      note?: string;
    }) =>
      apiFetch<MaintenanceResponse>('/vehicle/maintenance/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess,
  });

  const deleteEvent = useMutation({
    mutationFn: (eventId: number) =>
      apiFetch<MaintenanceResponse>(`/vehicle/maintenance/event/${eventId}`, {
        method: 'DELETE',
      }),
    onSuccess,
  });

  const setBaseline = useMutation({
    mutationFn: (body: { date: string; km?: number | null }) =>
      apiFetch<MaintenanceResponse>('/vehicle/maintenance/baseline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess,
  });

  const setTyrePrior = useMutation({
    mutationFn: (body: { winter?: number | null; summer?: number | null }) =>
      apiFetch<MaintenanceResponse>('/vehicle/maintenance/tyre-prior', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    onSuccess,
  });

  return { logService, unlogService, addEvent, deleteEvent, setBaseline, setTyrePrior };
}
