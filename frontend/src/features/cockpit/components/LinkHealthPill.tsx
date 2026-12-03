import * as Popover from '@radix-ui/react-popover';
import { useTranslation } from 'react-i18next';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { Button } from '@/design-system/ui';
import { formatRelativeAge } from '@/lib/formatters';
import type { DataLinkInfo } from '../types';

interface LinkHealthPillProps {
  dataLink: DataLinkInfo | null;
  dataAgeS?: number | null;
  demo?: boolean;
  refreshing?: boolean;
  onRefresh: () => void;
}

export function LinkHealthPill({
  dataLink,
  dataAgeS,
  demo = false,
  refreshing = false,
  onRefresh,
}: LinkHealthPillProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'zh-CN' ? 'zh-CN' : 'en';

  const isHealthy = demo || (dataLink?.ok !== false && !dataLink?.stale);
  const dotColor = demo
    ? 'bg-[var(--signal-charge)]'
    : isHealthy
      ? 'bg-[var(--signal-ev)]'
      : 'bg-[var(--signal-danger)]';

  const ageText = dataAgeS != null ? formatRelativeAge(dataAgeS, lang) : '—';

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-border-subtle bg-primary text-xs font-medium text-ink-2 hover:border-border-strong transition-colors cursor-pointer"
        >
          <span className={`w-2 h-2 rounded-full ${dotColor}`} />
          <span>{demo ? 'DEMO' : isHealthy ? t('v2_link_ok') : t('v2_link_warn')}</span>
          <span className="text-ink-3 lp-num">· {ageText}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          className="z-50 w-72 rounded-2xl border border-border-subtle bg-elevated p-4 shadow-[var(--shadow-elevated)] text-xs space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-ink-1 flex items-center gap-1.5">
              {isHealthy ? (
                <Wifi className="w-3.5 h-3.5 text-[var(--signal-ev)]" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-[var(--signal-danger)]" />
              )}
              {t('v2_link_title')}
            </span>
            <span className="text-ink-3 lp-num">{ageText}</span>
          </div>

          {dataLink ? (
            <div className="space-y-1.5 text-ink-2">
              {dataLink.headline && <p className="font-medium text-ink-1">{dataLink.headline}</p>}
              {dataLink.detail && <p className="text-ink-3 leading-relaxed">{dataLink.detail}</p>}
              {dataLink.last_error && (
                <p className="text-[var(--signal-danger)] break-words">{dataLink.last_error}</p>
              )}
            </div>
          ) : (
            <p className="text-ink-3">
              {demo ? t('v2_demo_banner_text') : t('v2_link_passive_desc')}
            </p>
          )}

          <Button
            size="sm"
            variant="secondary"
            className="w-full"
            loading={refreshing}
            onClick={onRefresh}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t('refresh_now')}
          </Button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
