import React from 'react';
import { cn } from '@/lib/cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  rightAdornment?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, hint, rightAdornment, id, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id || generatedId;
    return (
      <div className="space-y-1.5">
        {label && (
          <label htmlFor={inputId} className="block text-xs font-medium text-ink-2">
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          <input
            ref={ref}
            id={inputId}
            className={cn(
              'w-full h-10 px-3 rounded-xl bg-subtle border text-sm text-ink-1 placeholder:text-ink-3',
              'transition-colors focus:outline-none focus:bg-primary',
              error
                ? 'border-[var(--signal-danger)] focus:border-[var(--signal-danger)]'
                : 'border-border-subtle focus:border-brand',
              rightAdornment ? 'pr-10' : '',
              className,
            )}
            {...props}
          />
          {rightAdornment && (
            <div className="absolute right-2.5 flex items-center text-ink-3">{rightAdornment}</div>
          )}
        </div>
        {error ? (
          <p className="text-xs text-[var(--signal-danger)]">{error}</p>
        ) : hint ? (
          <p className="text-xs text-ink-3">{hint}</p>
        ) : null}
      </div>
    );
  },
);
Input.displayName = 'Input';
