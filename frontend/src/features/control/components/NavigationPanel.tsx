import React, { Suspense, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Compass, MapPin, Search, Send, Zap } from 'lucide-react';
import { Button, Input, SectionPanel, Skeleton } from '@/design-system/ui';
import { ApiError, apiFetch } from '@/lib/apiClient';
import type { MapMarkerPoint } from '@/components/automotive/RouteMapCanvas';
import { useUiStore } from '@/stores/useUiStore';

const RouteMapCanvas = React.lazy(() => import('@/components/automotive/RouteMapCanvas'));

interface SelectedDest {
  lat: number;
  lon: number;
  name: string;
  address: string;
}

export function NavigationPanel({
  carPosition,
}: {
  carPosition?: { lat: number | null; lon: number | null };
}) {
  const { t } = useTranslation();
  const activeVehicleId = useUiStore((s) => s.activeVehicleId);
  const [addressQuery, setAddressQuery] = useState('');
  const [chargerFilter, setChargerFilter] = useState('');
  const [selected, setSelected] = useState<SelectedDest | null>(null);
  const [chargers, setChargers] = useState<MapMarkerPoint[]>([]);

  const bootstrap = useQuery({
    queryKey: ['v2', 'bootstrap'],
    queryFn: () => apiFetch<{ region: string }>('/bootstrap'),
  });

  const geocodeMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ lat: number; lon: number; display_name?: string; name?: string }>(
        `/control/nav/geocode?address=${encodeURIComponent(addressQuery.trim())}`,
        { vehicleId: activeVehicleId },
      ),
    onSuccess: (res) => {
      setSelected({
        lat: res.lat,
        lon: res.lon,
        name: res.name || addressQuery.trim(),
        address: res.display_name || addressQuery.trim(),
      });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('v2_not_found')),
  });

  const chargersMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        stations: Array<{ id?: string | number; lat: number; lon: number; name?: string; operator?: string }>;
      }>(
        `/control/nav/chargers?radius=5000&q=${encodeURIComponent(chargerFilter.trim())}`,
        { vehicleId: activeVehicleId },
      ),
    onSuccess: (res) => {
      const pts: MapMarkerPoint[] = (res.stations || []).map((st, idx) => ({
        id: String(st.id || idx),
        lat: st.lat,
        lon: st.lon,
        label: st.name || 'Charging Station',
        sublabel: st.operator,
        kind: 'charger',
      }));
      setChargers(pts);
      if (pts.length === 0) toast.info(t('v2_no_chargers_nearby'));
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('v2_cmd_failed')),
  });

  const sendMutation = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error('No destination');
      return apiFetch('/control/nav/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(selected),
        vehicleId: activeVehicleId,
      });
    },
    onSuccess: () => toast.success(t('nav_sent')),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('v2_cmd_failed')),
  });

  const markers: MapMarkerPoint[] = [
    ...chargers.map((c) => ({
      ...c,
      selected: selected?.lat === c.lat && selected?.lon === c.lon,
    })),
    ...(selected
      ? [
          {
            id: 'selected-dest',
            lat: selected.lat,
            lon: selected.lon,
            label: selected.name,
            kind: 'destination' as const,
            selected: true,
          },
        ]
      : []),
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <SectionPanel
        className="lg:col-span-5"
        title={
          <span className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-brand" />
            {t('nav_navigation')}
          </span>
        }
      >
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (addressQuery.trim()) geocodeMutation.mutate();
            }}
            className="flex gap-2 items-end"
          >
            <div className="flex-1">
              <Input
                label={t('v2_nav_search_label')}
                placeholder={t('v2_nav_search_placeholder')}
                value={addressQuery}
                onChange={(e) => setAddressQuery(e.target.value)}
              />
            </div>
            <Button type="submit" loading={geocodeMutation.isPending}>
              <Search className="w-4 h-4" />
            </Button>
          </form>

          <div className="flex gap-2 items-end pt-2 border-t border-border-subtle">
            <div className="flex-1">
              <Input
                label={t('v2_nav_nearby_chargers')}
                placeholder="Tesla / TELD / StarCharge..."
                value={chargerFilter}
                onChange={(e) => setChargerFilter(e.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              loading={chargersMutation.isPending}
              onClick={() => chargersMutation.mutate()}
            >
              <Zap className="w-4 h-4" />
            </Button>
          </div>

          {selected && (
            <div className="rounded-xl bg-subtle p-3.5 space-y-3">
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-[var(--signal-fuel)] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-ink-1 truncate">{selected.name}</div>
                  <div className="text-xs text-ink-3 break-words">{selected.address}</div>
                </div>
              </div>
              <Button
                className="w-full"
                loading={sendMutation.isPending}
                onClick={() => sendMutation.mutate()}
              >
                <Send className="w-4 h-4" />
                {t('v2_nav_send_btn')}
              </Button>
            </div>
          )}
        </div>
      </SectionPanel>

      <div className="lg:col-span-7">
        <Suspense fallback={<Skeleton className="h-[380px] w-full" />}>
          <RouteMapCanvas
            region={bootstrap.data?.region || 'CN'}
            carPosition={carPosition}
            markers={markers}
            heightClassName="h-[380px]"
            onSelectMarker={(m) =>
              setSelected({
                lat: m.lat,
                lon: m.lon,
                name: m.label || 'Selected Point',
                address: m.sublabel || m.label || '',
              })
            }
          />
        </Suspense>
      </div>
    </div>
  );
}
