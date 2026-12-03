import React from 'react';
import { cn } from '@/lib/cn';

export interface SectionPanelProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

export function SectionPanel({
  title,
  subtitle,
  action,
  className,
  bodyClassName,
  children,
}: SectionPanelProps) {
  return (
    <section className={cn('rounded-2xl border border-border-subtle bg-primary', className)}>
      {(title || action) && (
        <header className="px-5 py-4 border-b border-border-subtle flex items-center justify-between gap-3">
          <div className="min-w-0">
            {title && <h2 className="text-base font-semibold text-ink-1 truncate">{title}</h2>}
            {subtitle && <p className="text-xs text-ink-3 mt-0.5">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>
      )}
      <div className={cn('p-5', bodyClassName)}>{children}</div>
    </section>
  );
}
