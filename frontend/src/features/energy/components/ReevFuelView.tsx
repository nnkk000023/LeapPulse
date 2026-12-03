import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Check, Fuel, Plus, Trash2, X } from 'lucide-react';
import { DataCalendar, type CalendarDayCell } from '@/components/calendar/DataCalendar';
import { Badge, Button, SectionPanel, Skeleton } from '@/design-system/ui';
import { currencySymbol } from '@/lib/currency';
import { useFuelCalendar, useFuelMutations, useReevData } from '../useEnergy';

export function ReevFuelView({ today }: { today: string }) {
  const { t } = useTranslation();
  const reevQuery = useReevData(true);
  const mutations = useFuelMutations();

  const [initY, initM] = today.split('-').map((n) => Number(n) || 1);
  const [calYear, setCalYear] = useState(initY);
  const [calMonth, setCalMonth] = useState(initM);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  const calQuery = useFuelCalendar(calYear, calMonth, true);

  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    ts: `${today}T12:00`,
    liters: '',
    price_per_l: '',
    total_cost: '',
    note: '',
  });

  const calDays = useMemo(() => {
    const out: Record<string, CalendarDayCell> = {};
    for (const [k, v] of Object.entries(calQuery.data?.days || {})) {
      out[k] = {
        count: v.count,
        primary: v.liters != null ? `${v.liters.toFixed(1)}L` : undefined,
        hasData: (v.count ?? 0) > 0,
      };
    }
    return out;
  }, [calQuery.data?.days]);

  if (reevQuery.isLoading || !reevQuery.data) {
    return <Skeleton className="h-64 w-full rounded-2xl" />;
  }

  const { summary, purchases, detected } = reevQuery.data;
  const currency = currencySymbol(reevQuery.data.currency);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('lp3_reev_engine_km')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {summary?.engine_km != null ? `${summary.engine_km.toFixed(0)} km` : '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_energy_reev_total_liters')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {summary?.total_l != null ? `${summary.total_l.toFixed(1)} L` : '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_energy_reev_total_cost')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {summary?.total_cost != null ? `${currency}${summary.total_cost.toFixed(2)}` : '—'}
          </div>
        </SectionPanel>
        <SectionPanel className="!p-4">
          <div className="text-xs text-ink-3">{t('v2_energy_reev_avg_l100')}</div>
          <div className="text-2xl font-semibold tabular-nums text-ink-1 mt-1">
            {summary?.avg_l_100km != null ? `${summary.avg_l_100km.toFixed(1)} L/100` : '—'}
          </div>
        </SectionPanel>
      </div>

      {detected.length > 0 && (
        <SectionPanel title={t('v2_energy_fuel_detected')}>
          <div className="space-y-2">
            {detected.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25"
              >
                <div className="text-xs text-ink-1 tabular-nums">
                  <span className="font-semibold">{d.ts?.slice(0, 16).replace('T', ' ')}</span>
                  {d.est_liters != null ? ` · ~${d.est_liters.toFixed(1)} L` : ''}
                  {d.delta_pct != null ? ` (+${d.delta_pct.toFixed(0)}%)` : ''}
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    onClick={() =>
                      mutations.confirmDetected.mutate(
                        { id: d.id, body: { liters: d.est_liters ?? undefined } },
                        { onSuccess: () => toast.success(t('v2_saved')) },
                      )
                    }
                  >
                    <Check className="w-3.5 h-3.5" />
                    {t('v2_confirm')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => mutations.dismissDetected.mutate(d.id)}
                  >
                    <X className="w-3.5 h-3.5" />
                    {t('v2_dismiss')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </SectionPanel>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-4 items-start">
        <DataCalendar
          year={calYear}
          month={calMonth}
          today={calQuery.data?.today || today}
          days={calDays}
          selectedDay={selectedDay}
          rangeEnabled={false}
          onMonthChange={(y, m) => {
            setCalYear(y);
            setCalMonth(m);
            setSelectedDay(null);
          }}
          onSelectDay={(d) => setSelectedDay(d)}
        />

        <SectionPanel
          title={t('v2_energy_fuel_ledger')}
          action={
            <Button size="sm" variant="secondary" onClick={() => setShowAdd((v) => !v)}>
              <Plus className="w-3.5 h-3.5" />
              {t('v2_energy_add_fuel')}
            </Button>
          }
        >
          {showAdd && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-4 p-3 rounded-xl bg-subtle border border-border-subtle">
              <input
                type="datetime-local"
                value={form.ts}
                onChange={(e) => setForm((f) => ({ ...f, ts: e.target.value }))}
                className="col-span-2 h-8 px-2 rounded-lg bg-primary border border-border-subtle text-xs text-ink-1"
              />
              <input
                type="number"
                step="0.1"
                placeholder="L *"
                value={form.liters}
                onChange={(e) => setForm((f) => ({ ...f, liters: e.target.value }))}
                className="h-8 px-2 rounded-lg bg-primary border border-border-subtle text-xs text-ink-1"
              />
              <input
                type="number"
                step="0.01"
                placeholder={`${t('v2_energy_cost')} (${currency})`}
                value={form.total_cost}
                onChange={(e) => setForm((f) => ({ ...f, total_cost: e.target.value }))}
                className="h-8 px-2 rounded-lg bg-primary border border-border-subtle text-xs text-ink-1"
              />
              <Button
                size="sm"
                loading={mutations.addPurchase.isPending}
                onClick={() => {
                  if (!form.liters) return;
                  mutations.addPurchase.mutate(
                    {
                      ts: form.ts,
                      liters: Number(form.liters),
                      total_cost: form.total_cost ? Number(form.total_cost) : null,
                      note: form.note || null,
                    },
                    {
                      onSuccess: () => {
                        toast.success(t('v2_saved'));
                        setShowAdd(false);
                        setForm((f) => ({ ...f, liters: '', total_cost: '', note: '' }));
                      },
                    },
                  );
                }}
              >
                {t('v2_save')}
              </Button>
            </div>
          )}

          {purchases.length === 0 ? (
            <div className="py-10 text-center text-xs text-ink-3">{t('v2_energy_no_fuel')}</div>
          ) : (
            <div className="divide-y divide-border-subtle">
              {purchases.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-subtle flex items-center justify-center text-brand shrink-0">
                      <Fuel className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-ink-1 tabular-nums">
                        {p.liters.toFixed(1)} L
                        {p.total_cost != null ? ` · ${currency}${p.total_cost.toFixed(2)}` : ''}
                      </div>
                      <div className="text-xs text-ink-3 tabular-nums truncate">
                        {p.ts?.slice(0, 16).replace('T', ' ')}
                        {p.note ? ` · ${p.note}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {p.price_per_l != null && (
                      <Badge tone="neutral">
                        {currency}
                        {p.price_per_l.toFixed(2)}/L
                      </Badge>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        mutations.deletePurchase.mutate(p.id, {
                          onSuccess: () => toast.success(t('v2_deleted')),
                        })
                      }
                      className="p-1.5 rounded-lg text-ink-3 hover:text-[var(--signal-danger)] cursor-pointer"
                      aria-label={t('v2_delete')}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionPanel>
      </div>
    </div>
  );
}
