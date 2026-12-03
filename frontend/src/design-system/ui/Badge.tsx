import React from 'react';
import { cn } from '@/lib/cn';

export type BadgeTone = 'neutral' | 'brand' | 'ev' | 'charge' | 'fuel' | 'cool' | 'danger';

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-subtle text-ink-2 border-border-subtle',
  brand: 'bg-brand-soft text-brand border-transparent',
  ev: 'bg-emerald-500/12 text-[var(--signal-ev)] border-transparent',
  charge: 'bg-amber-500/14 text-[var(--signal-charge)] border-transparent',
  fuel: 'bg-orange-500/12 text-[var(--signal-fuel)] border-transparent',
  cool: 'bg-sky-500/12 text-[var(--signal-cool)] border-transparent',
  danger: 'bg-rose-500/12 text-[var(--signal-danger)] border-transparent',
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

export function Badge({ tone = 'neutral', className, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap',
        TONE_CLASSES[tone],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
