import React from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import i18n from '@/lib/i18n';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected render error' };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-[60dvh] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-border-subtle bg-primary p-6 text-center space-y-4">
          <div className="w-11 h-11 rounded-2xl bg-rose-500/12 text-[var(--signal-danger)] mx-auto flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-ink-1">
              {i18n.t('v2_error_boundary_title')}
            </h2>
            <p className="text-xs text-ink-3">{i18n.t('v2_error_boundary_desc')}</p>
            {this.state.message && (
              <p className="text-[11px] font-mono text-ink-3 pt-1 break-all">
                {this.state.message}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand text-white text-sm font-medium cursor-pointer hover:opacity-90"
          >
            <RotateCw className="w-4 h-4" />
            {i18n.t('v2_error_boundary_reload')}
          </button>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
