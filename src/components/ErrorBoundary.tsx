import React, { Component } from 'react';
import type { ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** A node, or a function of the error; when it returns nothing the default screen is shown. */
  fallback?: ReactNode | ((error: Error) => ReactNode);
}

interface State {
  hasError: boolean;
  error?: Error;
}

class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Error Boundary caught an error:', error, errorInfo);

    if (import.meta.env.PROD) {
      // Send to an error tracking service in production.
    }
  }

  render() {
    if (this.state.hasError) {
      const { fallback } = this.props;
      const custom = typeof fallback === 'function'
        ? (this.state.error ? fallback(this.state.error) : null)
        : fallback;
      if (custom) {
        return custom;
      }

      return (
        <div className="flex min-h-screen items-center justify-center px-4 text-[var(--text)]">
          <div className="w-full max-w-md p-8 text-center">
            <h2 className="font-display text-2xl font-semibold">
              문제가 발생했습니다
            </h2>

            <p className="mt-3 text-sm text-[var(--text-muted)]">
              예상치 못한 오류가 발생했습니다. 잠시 후 다시 시도하거나 페이지를 새로고침해 주세요.
            </p>

            {import.meta.env.DEV && this.state.error && (
              <details className="mt-6 text-left">
                <summary className="cursor-pointer text-xs text-[var(--text-muted)]">
                  개발자 정보
                </summary>
                <pre className="mt-3 max-h-40 overflow-auto rounded bg-[var(--surface-muted)] p-3 text-xs text-[var(--text)]">
                  {this.state.error.stack}
                </pre>
              </details>
            )}

            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <button
                onClick={() => window.location.reload()}
                className="min-h-11 flex-1 rounded border border-[color:var(--border-strong)] px-4 text-sm font-semibold text-[var(--text)]"
              >
                페이지 새로고침
              </button>
              <button
                onClick={() => window.history.back()}
                className="min-h-11 flex-1 rounded px-4 text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                이전 페이지
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
