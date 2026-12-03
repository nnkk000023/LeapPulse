import React from 'react';
import { cn } from '@/lib/cn';

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-subtle', className)} />;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-12 px-4 flex flex-col items-center justify-center text-center">
      {icon && (
        <div className="w-11 h-11 rounded-2xl bg-subtle flex items-center justify-center text-ink-3 mb-3">
          {icon}
        </div>
      )}
      <h3 className="text-sm font-semibold text-ink-1">{title}</h3>
      {description && <p className="text-xs text-ink-3 mt-1 max-w-sm">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
