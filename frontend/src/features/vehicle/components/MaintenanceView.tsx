import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Plus, Trash2, Wrench } from 'lucide-react';
import { Badge, Button, SectionPanel, Skeleton } from '@/design-system/ui';
import { useMaintenance, useMaintenanceMutations } from '../useVehicle';

export function MaintenanceView() {
  const { t } = useTranslation();
  const query = useMaintenance(true);
  const mutations = useMaintenanceMutations();

  const [baseDate, setBaseDate] = useState('');
  const [baseKm, setBaseKm] = useState('');
  const [evForm, setEvForm] = useState({
    kind: 'other',
    date: '',
    km: '',
    cost: '',
    note: '',
  });

  if (query.isLoading || !query.data) {
    return <Skeleton className="h-64 w-full rounded-2xl" />;
  }

  const { maint, tyres, registry, event_kinds, dist_unit, currency, today } = query.data;

  return (
    <div className="space-y-4">
      {/* Service Packs */}
      <SectionPanel title={t('v2_vehicle_service_packs')}>
        <div className="space-y-3">
          {maint.items.map((item) => {
            const pct = Math.min(100, Math.max(0, item.pct ?? 0));
            return (
              <div
                key={item.key}
                className="rounded-xl bg-subtle border border-border-subtle p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-brand" />
                    <span className="text-sm font-medium text-ink-1">{item.label}</span>
                    {item.due && <Badge tone="charge">{t('v2_vehicle_due')}</Badge>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        mutations.logService.mutate(
                          { service_type: item.key, date: today },
                          { onSuccess: () => toast.success(t('v2_saved')) },
                        )
                      }
                    >
                      {t('v2_vehicle_mark_done')}
                    </Button>
                    {item.last_date && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          mutations.unlogService.mutate(item.key, {
                            onSuccess: () => toast.success(t('v2_saved')),
                          })
                        }
                      >
                        {t('v2_vehicle_unlog')}
                      </Button>
                    )}
                  </div>
                </div>
                <div className="h-1.5 rounded-full bg-primary overflow-hidden">
                  <div
                    className={`h-full rounded-full ${item.due ? 'bg-[var(--signal-charge)]' : 'bg-brand'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-ink-3 tabular-nums">
                  <span>
                    {item.remaining_km != null
                      ? `${Math.round(item.remaining_km)} ${dist_unit}`
                      : ''}
                  </span>
                  <span>
                    {item.remaining_days != null ? `${item.remaining_days} d` : ''}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </SectionPanel>

      {/* Delivery Baseline & Tyre Totals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionPanel title={t('v2_vehicle_baseline')}>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={baseDate || maint.baseline_date || ''}
              onChange={(e) => setBaseDate(e.target.value)}
              className="h-9 px-2.5 rounded-xl bg-subtle border border-border-subtle text-xs text-ink-1"
            />
            <input
              type="number"
              placeholder={`${dist_unit}`}
              value={baseKm}
              onChange={(e) => setBaseKm(e.target.value)}
              className="w-28 h-9 px-2.5 rounded-xl bg-subtle border border-border-subtle text-xs text-ink-1"
            />
            <Button
              size="sm"
              loading={mutations.setBaseline.isPending}
              onClick={() =>
                mutations.setBaseline.mutate(
                  {
                    date: baseDate || maint.baseline_date || today,
                    km: baseKm ? Number(baseKm) : null,
                  },
                  { onSuccess: () => toast.success(t('v2_saved')) },
                )
              }
            >
              {t('v2_save')}
            </Button>
          </div>
        </SectionPanel>

        <SectionPanel title={t('v2_vehicle_tyre_sets')}>
          <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
            <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
              <div className="text-ink-3">{t('v2_vehicle_summer_tyres')}</div>
              <div className="text-base font-semibold text-ink-1 mt-0.5">
                {tyres.summer_km != null ? `${Math.round(tyres.summer_km)} ${dist_unit}` : '—'}
              </div>
            </div>
            <div className="rounded-xl bg-subtle p-3 border border-border-subtle">
              <div className="text-ink-3">{t('v2_vehicle_winter_tyres')}</div>
              <div className="text-base font-semibold text-ink-1 mt-0.5">
                {tyres.winter_km != null ? `${Math.round(tyres.winter_km)} ${dist_unit}` : '—'}
              </div>
            </div>
          </div>
        </SectionPanel>
      </div>

      {/* Maintenance Logbook */}
      <SectionPanel title={t('v2_vehicle_logbook')}>
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 mb-4 p-3 rounded-xl bg-subtle border border-border-subtle">
          <select
            value={evForm.kind || event_kinds[0] || 'other'}
            onChange={(e) => setEvForm((f) => ({ ...f, kind: e.target.value }))}
            className="h-8 px-2 rounded-lg bg-primary border border-border-subtle text-xs text-ink-1"
          >
            {event_kinds.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={evForm.date || today}
            onChange={(e) => setEvForm((f) => ({ ...f, date: e.target.value }))}
            className="h-8 px-2 rounded-lg bg-primary border border-border-subtle text-xs text-ink-1"
          />
          <input
            type="number"
            placeholder={dist_unit}
            value={evForm.km}
            onChange={(e) => setEvForm((f) => ({ ...f, km: e.target.value }))}
            className="h-8 px-2 rounded-lg bg-primary border border-border-subtle text-xs text-ink-1"
          />
          <input
            type="number"
            step="0.01"
            placeholder={currency}
            value={evForm.cost}
            onChange={(e) => setEvForm((f) => ({ ...f, cost: e.target.value }))}
            className="h-8 px-2 rounded-lg bg-primary border border-border-subtle text-xs text-ink-1"
          />
          <input
            type="text"
            placeholder={t('v2_journeys_note_placeholder')}
            value={evForm.note}
            onChange={(e) => setEvForm((f) => ({ ...f, note: e.target.value }))}
            className="h-8 px-2 rounded-lg bg-primary border border-border-subtle text-xs text-ink-1"
          />
          <Button
            size="sm"
            loading={mutations.addEvent.isPending}
            onClick={() =>
              mutations.addEvent.mutate(
                {
                  kind: evForm.kind || event_kinds[0] || 'other',
                  date: evForm.date || today,
                  km: evForm.km ? Number(evForm.km) : null,
                  cost: evForm.cost ? Number(evForm.cost) : null,
                  note: evForm.note,
                },
                {
                  onSuccess: () => {
                    toast.success(t('v2_saved'));
                    setEvForm((f) => ({ ...f, km: '', cost: '', note: '' }));
                  },
                },
              )
            }
          >
            <Plus className="w-3.5 h-3.5" />
            {t('v2_save')}
          </Button>
        </div>

        {registry.length === 0 ? (
          <p className="text-xs text-ink-3 text-center py-6">{t('v2_vehicle_logbook_empty')}</p>
        ) : (
          <div className="divide-y divide-border-subtle">
            {registry.map((ev) => (
              <div key={ev.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-semibold text-ink-1">{ev.kind_label || ev.kind}</span>
                  <span className="text-ink-3 ml-2 tabular-nums">
                    {ev.date}
                    {ev.km != null ? ` · ${Math.round(ev.km)} ${dist_unit}` : ''}
                    {ev.cost != null ? ` · ${currency}${ev.cost.toFixed(2)}` : ''}
                  </span>
                  {ev.note && <div className="text-ink-3 mt-0.5">{ev.note}</div>}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    mutations.deleteEvent.mutate(ev.id, {
                      onSuccess: () => toast.success(t('v2_deleted')),
                    })
                  }
                  className="p-1.5 rounded-lg text-ink-3 hover:text-[var(--signal-danger)] cursor-pointer"
                  aria-label={t('v2_delete')}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </SectionPanel>
    </div>
  );
}
