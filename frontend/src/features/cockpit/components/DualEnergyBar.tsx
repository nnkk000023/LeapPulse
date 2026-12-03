import { useTranslation } from 'react-i18next';
import { BatteryCharging, Fuel, Zap } from 'lucide-react';
import { convertDist, distUnit, formatNumber, type UnitSystem } from '@/lib/formatters';
import type { CockpitStatus } from '../types';

interface DualEnergyBarProps {
  status: CockpitStatus | null;
  isReev: boolean;
  chargeLimit?: number | null;
  units: UnitSystem;
}

export function DualEnergyBar({ status, isReev, chargeLimit, units }: DualEnergyBarProps) {
  const { t } = useTranslation();

  const soc = status?.soc ?? null;
  const evRange = convertDist(status?.range_km, units);
  const fuelPct = status?.fuel_level_pct ?? null;
  const fuelLiters = status?.fuel_liters ?? null;
  const fuelRange = convertDist(status?.fuel_range_km, units);
  const combinedRange = convertDist(status?.combined_range_km, units);
  const unitLabel = distUnit(units);

  const socFillColor =
    soc == null
      ? 'bg-border-strong'
      : soc >= 50
        ? 'bg-[var(--signal-ev)]'
        : soc >= 20
          ? 'bg-[var(--signal-charge)]'
          : 'bg-[var(--signal-danger)]';

  const charging = Boolean(status?.charging);

  return (
    <div className="space-y-5">
      {/* Primary Energy Readout */}
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-ink-3 flex items-center gap-1.5 mb-1">
            {charging ? (
              <BatteryCharging className="w-3.5 h-3.5 text-[var(--signal-charge)]" />
            ) : (
              <Zap className="w-3.5 h-3.5 text-[var(--signal-ev)]" />
            )}
            <span>{t('v2_battery_soc')}</span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[44px] leading-none font-bold tracking-tight text-ink-1 lp-num">
              {soc != null ? formatNumber(soc, 1) : '—'}
            </span>
            <span className="text-lg font-semibold text-ink-3">%</span>
          </div>
        </div>

        <div className="text-right">
          <div className="text-xs font-medium text-ink-3 mb-1">
            {isReev && combinedRange != null ? t('v2_combined_range') : t('v2_ev_range')}
          </div>
          <div className="flex items-baseline justify-end gap-1">
            <span className="text-3xl leading-none font-bold tracking-tight text-ink-1 lp-num">
              {isReev && combinedRange != null
                ? formatNumber(combinedRange, 0)
                : formatNumber(evRange, 0)}
            </span>
            <span className="text-sm font-medium text-ink-3">{unitLabel}</span>
          </div>
          {isReev && combinedRange != null && (
            <div className="text-xs text-ink-3 mt-1 lp-num">
              {t('v2_ev_short')} {formatNumber(evRange, 0)} {unitLabel}
            </div>
          )}
        </div>
      </div>

      {/* EV Progress Track + Charge Limit Marker */}
      <div className="space-y-1.5">
        <div className="relative h-2.5 w-full rounded-full bg-subtle overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${socFillColor}`}
            style={{ width: `${Math.max(0, Math.min(100, soc ?? 0))}%` }}
          />
          {chargeLimit != null && chargeLimit >= 50 && chargeLimit <= 100 && (
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-ink-1/70"
              style={{ left: `${chargeLimit}%` }}
              title={`${t('charge_limit')}: ${chargeLimit}%`}
            />
          )}
        </div>
        {chargeLimit != null && (
          <div className="flex justify-between text-[11px] text-ink-3 lp-num">
            <span>0%</span>
            <span>
              {t('v2_charge_limit_short')} {chargeLimit}%
            </span>
          </div>
        )}
      </div>

      {/* REEV Secondary Fuel Track */}
      {isReev && (fuelPct != null || fuelRange != null) && (
        <div className="pt-3 border-t border-border-subtle space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-ink-2 flex items-center gap-1.5">
              <Fuel className="w-3.5 h-3.5 text-[var(--signal-fuel)]" />
              {t('v2_fuel_tank')}
            </span>
            <span className="text-ink-1 font-semibold lp-num">
              {fuelPct != null ? `${formatNumber(fuelPct, 0)}%` : '—'}
              {fuelLiters != null ? ` · ${formatNumber(fuelLiters, 1)} L` : ''}
              {fuelRange != null ? ` · ${formatNumber(fuelRange, 0)} ${unitLabel}` : ''}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-subtle overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--signal-fuel)] transition-all duration-500"
              style={{ width: `${Math.max(0, Math.min(100, fuelPct ?? 0))}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
