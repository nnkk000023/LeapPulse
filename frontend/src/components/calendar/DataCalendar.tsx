import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export interface CalendarDayCell {
  count?: number;
  primary?: string;
  secondary?: string;
  hasData?: boolean;
}

export interface DataCalendarProps {
  year: number;
  month: number;
  today?: string; // YYYY-MM-DD
  days: Record<string, CalendarDayCell>;
  selectedDay: number | null;
  selectedToDay?: number | null;
  rangeEnabled?: boolean;
  onMonthChange: (year: number, month: number) => void;
  onSelectDay: (day: number, toDay?: number | null) => void;
}

const WEEKDAYS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAYS_ZH = ['一', '二', '三', '四', '五', '六', '日'];

export function DataCalendar({
  year,
  month,
  today,
  days,
  selectedDay,
  selectedToDay = null,
  rangeEnabled = true,
  onMonthChange,
  onSelectDay,
}: DataCalendarProps) {
  const { t, i18n } = useTranslation();
  const [rangeAnchor, setRangeAnchor] = useState<number | null>(null);
  const [rangeMode, setRangeMode] = useState(false);

  const isZh = i18n.language === 'zh-CN';
  const weekdays = isZh ? WEEKDAYS_ZH : WEEKDAYS_EN;

  const firstDayOfMonth = new Date(year, month - 1, 1);
  // JS getDay(): 0=Sun..6=Sat -> Mon=0..Sun=6
  const startOffset = (firstDayOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();

  const cells: Array<number | null> = [];
  for (let i = 0; i < startOffset; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const prevMonth = () => {
    setRangeAnchor(null);
    if (month === 1) onMonthChange(year - 1, 12);
    else onMonthChange(year, month - 1);
  };

  const nextMonth = () => {
    setRangeAnchor(null);
    if (month === 12) onMonthChange(year + 1, 1);
    else onMonthChange(year, month + 1);
  };

  const monthTitle = isZh
    ? `${year}年${month}月`
    : firstDayOfMonth.toLocaleDateString('en-US', { year: 'numeric', month: 'long' });

  const handleCellClick = (day: number, shiftKey: boolean) => {
    if (rangeEnabled && (shiftKey || rangeMode)) {
      const anchor = rangeAnchor ?? selectedDay;
      if (anchor != null && anchor !== day) {
        const from = Math.min(anchor, day);
        const to = Math.max(anchor, day);
        setRangeAnchor(null);
        setRangeMode(false);
        onSelectDay(from, to);
        return;
      }
      setRangeAnchor(day);
      onSelectDay(day, null);
      return;
    }
    setRangeAnchor(day);
    onSelectDay(day, null);
  };

  const activeStart = selectedDay;
  const activeEnd = selectedToDay ?? selectedDay;

  return (
    <div className="rounded-2xl border border-border-subtle bg-primary p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={prevMonth}
            aria-label="Previous month"
            className="p-1.5 rounded-lg border border-border-subtle text-ink-2 hover:text-ink-1 hover:bg-subtle cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-sm font-semibold text-ink-1 min-w-[110px] text-center tabular-nums">
            {monthTitle}
          </span>
          <button
            type="button"
            onClick={nextMonth}
            aria-label="Next month"
            className="p-1.5 rounded-lg border border-border-subtle text-ink-2 hover:text-ink-1 hover:bg-subtle cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {rangeEnabled && (
          <button
            type="button"
            onClick={() => {
              setRangeMode((v) => !v);
              setRangeAnchor(selectedDay);
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              rangeMode
                ? 'bg-brand text-white border-brand'
                : 'bg-subtle text-ink-2 border-border-subtle hover:text-ink-1'
            }`}
          >
            {rangeMode ? t('v2_calendar_range_picking') : t('v2_calendar_range_btn')}
          </button>
        )}
      </div>

      <div className="grid grid-cols-7 gap-1 text-center mb-1">
        {weekdays.map((wd) => (
          <div key={wd} className="text-[11px] font-medium text-ink-3 py-1">
            {wd}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, idx) => {
          if (day == null) {
            return <div key={`empty-${idx}`} className="h-14 rounded-xl" />;
          }
          const info = days[String(day)];
          const hasData = Boolean(info && (info.hasData || (info.count ?? 0) > 0));
          const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          const isToday = today === iso;
          const isInRange =
            activeStart != null &&
            activeEnd != null &&
            day >= activeStart &&
            day <= activeEnd;
          const isEdge = day === activeStart || day === activeEnd;

          return (
            <button
              key={day}
              type="button"
              onClick={(e) => handleCellClick(day, e.shiftKey)}
              className={`h-14 rounded-xl p-1 flex flex-col items-center justify-between border transition-colors cursor-pointer tabular-nums ${
                isEdge
                  ? 'bg-brand text-white border-brand'
                  : isInRange
                    ? 'bg-brand-soft text-brand border-brand/30'
                    : hasData
                      ? 'bg-subtle/70 text-ink-1 border-border-subtle hover:border-brand/50'
                      : 'bg-transparent text-ink-3 border-transparent hover:bg-subtle/50'
              } ${isToday && !isEdge ? 'ring-1 ring-brand/60' : ''}`}
            >
              <div className="w-full flex items-center justify-between px-0.5">
                <span className="text-[11px] font-semibold leading-none">{day}</span>
                {info?.count != null && info.count > 0 && (
                  <span
                    className={`text-[10px] leading-none px-1 py-0.5 rounded-full ${
                      isEdge ? 'bg-white/20 text-white' : 'bg-brand-soft text-brand'
                    }`}
                  >
                    {info.count}
                  </span>
                )}
              </div>
              <div className="w-full text-center overflow-hidden">
                {info?.primary && (
                  <div
                    className={`text-[10px] font-medium truncate leading-tight ${
                      isEdge ? 'text-white' : 'text-ink-1'
                    }`}
                  >
                    {info.primary}
                  </div>
                )}
                {info?.secondary && (
                  <div
                    className={`text-[9px] truncate leading-tight ${
                      isEdge ? 'text-white/85' : 'text-ink-3'
                    }`}
                  >
                    {info.secondary}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
export default DataCalendar;
