import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { MapPin, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, SectionPanel, Skeleton } from '@/design-system/ui';
import { currencySymbol } from '@/lib/currency';
import { useTariffMutations, useTariffs } from '../useEnergy';
import type { TouBand } from '../types';

const BAND_COLORS = ['#2563EB', '#0284C7', '#16A34A', '#D97706', '#6B7280'];

export function TariffsPlacesView() {
  const { t } = useTranslation();
  const query = useTariffs(true);
  const mutations = useTariffMutations();

  const [prices, setPrices] = useState({
    price_home_kwh: '',
    price_ac_kwh: '',
    price_fast_kwh: '',
    price_hpc_kwh: '',
  });
  const [modes, setModes] = useState<Record<string, string>>({});
  const [touMethod, setTouMethod] = useState('split');
  const [bands, setBands] = useState<TouBand[]>([]);

  const [showPlaceForm, setShowPlaceForm] = useState(false);
  const [placeForm, setPlaceForm] = useState({
    name: '',
    latitude: '',
    longitude: '',
    radius_m: '150',
    rate: '0.6',
    charge_type: 'HOME',
    enabled: true,
  });

  useEffect(() => {
    if (!query.data) return;
    setPrices({
      price_home_kwh: String(query.data.prices.price_home_kwh ?? ''),
      price_ac_kwh: String(query.data.prices.price_ac_kwh ?? ''),
      price_fast_kwh: String(query.data.prices.price_fast_kwh ?? ''),
      price_hpc_kwh: String(query.data.prices.price_hpc_kwh ?? ''),
    });
    setModes(query.data.cost_config.modes || {});
    setTouMethod(query.data.cost_config.method || 'split');
    setBands(query.data.cost_config.bands || []);
  }, [query.data]);

  if (query.isLoading || !query.data) {
    return <Skeleton className="h-64 w-full rounded-2xl" />;
  }

  const { places } = query.data;
  const currency = currencySymbol(query.data.currency);

  return (
    <div className="space-y-4">
      {/* Base Rates */}
      <SectionPanel
        title={t('v2_energy_base_rates')}
        action={
          <Button
            size="sm"
            loading={mutations.savePrices.isPending}
            onClick={() => {
              const payload: Record<string, number> = {};
              for (const [k, v] of Object.entries(prices)) {
                if (v !== '') payload[k] = Number(v);
              }
              mutations.savePrices.mutate(payload, {
                onSuccess: () => toast.success(t('v2_saved')),
              });
            }}
          >
            {t('v2_save')}
          </Button>
        }
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {(
            [
              ['price_home_kwh', 'HOME'],
              ['price_ac_kwh', 'AC'],
              ['price_fast_kwh', 'FAST'],
              ['price_hpc_kwh', 'HPC'],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="space-y-1">
              <label className="text-xs font-medium text-ink-2">
                {label} ({currency}/kWh)
              </label>
              <input
                type="number"
                step="0.001"
                value={prices[key]}
                onChange={(e) => setPrices((p) => ({ ...p, [key]: e.target.value }))}
                className="w-full h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm tabular-nums text-ink-1"
              />
            </div>
          ))}
        </div>
      </SectionPanel>

      {/* Pricing Modes + Visual 24h TOU Bar */}
      <SectionPanel
        title={t('v2_energy_tou_title')}
        action={
          <Button
            size="sm"
            loading={mutations.saveTou.isPending}
            onClick={() => {
              mutations.saveModes.mutate(modes);
              mutations.saveTou.mutate(
                { method: touMethod, bands },
                { onSuccess: () => toast.success(t('v2_saved')) },
              );
            }}
          >
            {t('v2_save')}
          </Button>
        }
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          {['HOME', 'AC', 'FAST', 'HPC'].map((tp) => (
            <div key={tp} className="space-y-1">
              <label className="text-xs font-medium text-ink-2">{tp}</label>
              <select
                value={modes[tp] || 'flat'}
                onChange={(e) => setModes((m) => ({ ...m, [tp]: e.target.value }))}
                className="w-full h-9 px-2.5 rounded-xl bg-subtle border border-border-subtle text-xs text-ink-1"
              >
                <option value="flat">{t('v2_energy_mode_flat')}</option>
                <option value="tou">{t('v2_energy_mode_tou')}</option>
                <option value="dynamic">{t('v2_energy_mode_dynamic')}</option>
              </select>
            </div>
          ))}
        </div>

        {/* 24h Visual Bar */}
        <div className="mb-4">
          <div className="flex justify-between text-[10px] text-ink-3 tabular-nums mb-1">
            <span>00:00</span>
            <span>06:00</span>
            <span>12:00</span>
            <span>18:00</span>
            <span>24:00</span>
          </div>
          <div className="relative h-6 rounded-xl bg-subtle border border-border-subtle overflow-hidden">
            {bands.map((b, idx) => {
              const left = Math.max(0, Math.min(24, b.start_hour)) / 24;
              const width = Math.max(0, Math.min(24, b.end_hour) - Math.max(0, b.start_hour)) / 24;
              return (
                <div
                  key={idx}
                  title={`${b.label || `Band ${idx + 1}`}: ${b.start_hour}:00-${b.end_hour}:00 (${currency}${b.rate})`}
                  style={{
                    left: `${left * 100}%`,
                    width: `${width * 100}%`,
                    backgroundColor: BAND_COLORS[idx % BAND_COLORS.length],
                  }}
                  className="absolute inset-y-0 opacity-85 flex items-center justify-center text-[10px] font-medium text-white truncate px-1"
                >
                  {b.label || `${currency}${b.rate}`}
                </div>
              );
            })}
          </div>
        </div>

        {/* Editable TOU Bands */}
        <div className="space-y-2">
          {bands.map((b, idx) => (
            <div key={idx} className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-center">
              <input
                type="text"
                value={b.label || ''}
                onChange={(e) =>
                  setBands((prev) =>
                    prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                  )
                }
                placeholder={t('v2_energy_tou_label')}
                className="h-8 px-2.5 rounded-lg bg-subtle border border-border-subtle text-xs text-ink-1"
              />
              <input
                type="number"
                min={0}
                max={24}
                value={b.start_hour}
                onChange={(e) =>
                  setBands((prev) =>
                    prev.map((x, i) =>
                      i === idx ? { ...x, start_hour: Number(e.target.value) } : x,
                    ),
                  )
                }
                className="h-8 px-2.5 rounded-lg bg-subtle border border-border-subtle text-xs text-ink-1"
              />
              <input
                type="number"
                min={0}
                max={24}
                value={b.end_hour}
                onChange={(e) =>
                  setBands((prev) =>
                    prev.map((x, i) =>
                      i === idx ? { ...x, end_hour: Number(e.target.value) } : x,
                    ),
                  )
                }
                className="h-8 px-2.5 rounded-lg bg-subtle border border-border-subtle text-xs text-ink-1"
              />
              <input
                type="number"
                step="0.001"
                value={b.rate}
                onChange={(e) =>
                  setBands((prev) =>
                    prev.map((x, i) => (i === idx ? { ...x, rate: Number(e.target.value) } : x)),
                  )
                }
                className="h-8 px-2.5 rounded-lg bg-subtle border border-border-subtle text-xs text-ink-1"
              />
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setBands((prev) => prev.filter((_, i) => i !== idx))}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))}
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setBands((prev) => [
                ...prev,
                { label: 'Off-peak', start_hour: 22, end_hour: 24, rate: 0.35 },
              ])
            }
          >
            <Plus className="w-3.5 h-3.5" />
            {t('v2_energy_tou_add_band')}
          </Button>
        </div>
      </SectionPanel>

      {/* Charging Places */}
      <SectionPanel
        title={t('v2_energy_places_title')}
        action={
          <Button size="sm" variant="secondary" onClick={() => setShowPlaceForm((v) => !v)}>
            <Plus className="w-3.5 h-3.5" />
            {t('v2_energy_places_add')}
          </Button>
        }
      >
        {showPlaceForm && (
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 mb-4 p-3 rounded-xl bg-subtle border border-border-subtle">
            <input
              type="text"
              placeholder={t('v2_energy_place_name')}
              value={placeForm.name}
              onChange={(e) => setPlaceForm((f) => ({ ...f, name: e.target.value }))}
              className="col-span-2 h-8 px-2 rounded-lg bg-primary border border-border-subtle text-xs text-ink-1"
            />
            <input
              type="number"
              step="0.00001"
              placeholder="Lat"
              value={placeForm.latitude}
              onChange={(e) => setPlaceForm((f) => ({ ...f, latitude: e.target.value }))}
              className="h-8 px-2 rounded-lg bg-primary border border-border-subtle text-xs text-ink-1"
            />
            <input
              type="number"
              step="0.00001"
              placeholder="Lon"
              value={placeForm.longitude}
              onChange={(e) => setPlaceForm((f) => ({ ...f, longitude: e.target.value }))}
              className="h-8 px-2 rounded-lg bg-primary border border-border-subtle text-xs text-ink-1"
            />
            <input
              type="number"
              step="0.01"
              placeholder={`${currency}/kWh`}
              value={placeForm.rate}
              onChange={(e) => setPlaceForm((f) => ({ ...f, rate: e.target.value }))}
              className="h-8 px-2 rounded-lg bg-primary border border-border-subtle text-xs text-ink-1"
            />
            <Button
              size="sm"
              loading={mutations.savePlace.isPending}
              onClick={() => {
                mutations.savePlace.mutate(
                  {
                    ...placeForm,
                    vehicle_id: places.charging_place_vehicle_id,
                  },
                  {
                    onSuccess: () => {
                      toast.success(t('v2_saved'));
                      setShowPlaceForm(false);
                    },
                    onError: (err) => toast.error(err.message),
                  },
                );
              }}
            >
              {t('v2_save')}
            </Button>
          </div>
        )}

        {places.charging_places.length === 0 ? (
          <div className="py-8 text-center text-xs text-ink-3">{t('v2_energy_places_empty')}</div>
        ) : (
          <div className="divide-y divide-border-subtle">
            {places.charging_places.map((pl) => (
              <div key={pl.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <MapPin className="w-4 h-4 text-brand shrink-0" />
                  <div>
                    <div className="text-sm font-medium text-ink-1">{pl.name}</div>
                    <div className="text-xs text-ink-3 tabular-nums">
                      {pl.charge_type} · {currency}
                      {pl.rate.toFixed(2)}/kWh · {pl.radius_m}m
                    </div>
                  </div>
                </div>
                <Badge tone={pl.enabled ? 'ev' : 'neutral'}>
                  {pl.enabled ? t('v2_enabled') : t('v2_disabled')}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </SectionPanel>
    </div>
  );
}
