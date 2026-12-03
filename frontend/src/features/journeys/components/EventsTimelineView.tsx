import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, BatteryCharging, Car, Lock, Route as RouteIcon, Shield } from 'lucide-react';
import { Badge, Button, SectionPanel, Skeleton } from '@/design-system/ui';
import { useEventsTimeline } from '../useJourneys';

function eventIcon(group?: string) {
  switch (group) {
    case 'trip':
      return RouteIcon;
    case 'charge':
      return BatteryCharging;
    case 'lock':
      return Lock;
    case 'climate':
      return Activity;
    case 'security':
      return Shield;
    default:
      return Car;
  }
}

export function EventsTimelineView() {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [range, setRange] = useState('3d');
  const [groups, setGroups] = useState<string[]>([]);
  const [part, setPart] = useState(0);

  const query = useEventsTimeline({ q, range, groups, date_from: '', date_to: '', part });
  const ev = query.data?.ev;
  const availableGroups = query.data?.groups || [];
  const availableRanges = query.data?.ranges || ['3d', '7d', '30d', 'all'];

  const toggleGroup = (g: string) => {
    setPart(0);
    setGroups((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
  };

  return (
    <div className="space-y-4">
      <SectionPanel className="!p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setPart(0);
              setQ(e.target.value);
            }}
            placeholder={t('v2_journeys_events_search')}
            className="flex-1 min-w-[200px] h-9 px-3 rounded-xl bg-subtle border border-border-subtle text-sm text-ink-1 focus:outline-none focus:border-brand"
          />
          <div className="flex items-center gap-1">
            {availableRanges.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setPart(0);
                  setRange(r);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                  range === r
                    ? 'bg-brand text-white border-brand'
                    : 'bg-subtle text-ink-2 border-border-subtle hover:text-ink-1'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {availableGroups.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {availableGroups.map((g) => {
              const active = groups.includes(g);
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => toggleGroup(g)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer ${
                    active
                      ? 'bg-brand-soft text-brand border-brand/40'
                      : 'bg-subtle text-ink-3 border-border-subtle hover:text-ink-1'
                  }`}
                >
                  {g}
                </button>
              );
            })}
          </div>
        )}
      </SectionPanel>

      {query.isLoading ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : !ev || ev.days.length === 0 ? (
        <SectionPanel>
          <div className="py-12 text-center text-sm text-ink-3">
            {t('v2_journeys_events_empty')}
          </div>
        </SectionPanel>
      ) : (
        <div className="space-y-4">
          {ev.days.map((day) => (
            <SectionPanel key={day.date} title={day.label}>
              <div className="divide-y divide-border-subtle">
                {day.items.map((item, idx) => {
                  const Icon = eventIcon(item.group);
                  return (
                    <div
                      key={`${day.date}-${item.id ?? idx}`}
                      className="py-2.5 flex items-start gap-3"
                    >
                      <div className="w-8 h-8 rounded-xl bg-subtle border border-border-subtle flex items-center justify-center text-brand shrink-0 mt-0.5">
                        <Icon className="w-4 h-4" strokeWidth={1.75} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-ink-1 truncate">
                            {item.title || item.kind || 'Event'}
                          </span>
                          <span className="text-xs text-ink-3 tabular-nums shrink-0">
                            {item.time_label || item.recorded_at?.slice(11, 16) || ''}
                          </span>
                        </div>
                        {item.detail && (
                          <p className="text-xs text-ink-3 mt-0.5">{item.detail}</p>
                        )}
                      </div>
                      {item.group && <Badge tone="neutral">{item.group}</Badge>}
                    </div>
                  );
                })}
              </div>
            </SectionPanel>
          ))}

          {ev.more && (
            <div className="flex justify-center">
              <Button variant="secondary" onClick={() => setPart((p) => p + 1)}>
                {t('v2_load_more')}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
