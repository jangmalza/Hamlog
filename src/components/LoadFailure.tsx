import { hasPrerenderedPage } from '../utils/prerenderState';

interface LoadFailureProps {
  title?: string;
  /** 'page' stands in for a whole page; 'inline' sits inside one that is already showing. */
  layout?: 'page' | 'inline';
}

const CAUSE = '사이트가 방금 업데이트되었거나 네트워크 연결이 불안정할 수 있습니다.';
const reload = () => window.location.reload();

/** Shown when a part of the app could not be downloaded even after an automatic reload. */
const LoadFailure = ({ title = '화면을 불러오지 못했습니다', layout = 'page' }: LoadFailureProps) => {
  // The server-rendered page is still on screen and readable, so it must stay visible.
  if (layout === 'page' && hasPrerenderedPage()) {
    const bar = (
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p>페이지의 일부 기능을 불러오지 못했습니다. 본문은 그대로 읽을 수 있습니다.</p>
        <button
          type="button"
          onClick={reload}
          className="min-h-11 rounded-lg border border-[color:var(--border)] px-4 font-semibold"
        >
          새로고침
        </button>
      </div>
    );
    const barBox = 'border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-sm';
    return (
      <>
        {/* Reserves the bar's height after the page so the bar never hides its last lines. */}
        <div aria-hidden="true" className={`invisible ${barBox}`}>{bar}</div>
        <div
          role="alert"
          data-testid="load-failure"
          className={`fixed inset-x-0 bottom-0 z-50 border-[color:var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-[0_-4px_16px_rgb(0_0_0/0.08)] ${barBox}`}
        >
          {bar}
        </div>
      </>
    );
  }

  if (layout === 'inline') {
    return (
      <div
        role="alert"
        data-testid="load-failure"
        className="rounded-lg border border-[color:var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--text)]"
      >
        <p className="font-semibold">{title}</p>
        <p className="mt-1 text-[var(--text-muted)]">{CAUSE} 새로고침해도 계속되면 잠시 후 다시 시도해 주세요.</p>
        <button
          type="button"
          onClick={reload}
          className="mt-3 min-h-11 rounded-lg border border-[color:var(--border)] px-4 font-semibold"
        >
          새로고침
        </button>
      </div>
    );
  }

  return (
    <main
      data-testid="load-failure"
      className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-4 text-[var(--text)]"
    >
      <section
        role="alert"
        className="w-full max-w-md rounded-3xl border border-[color:var(--border)] bg-[var(--surface)] p-8 text-center"
      >
        <h1 className="font-display text-2xl font-semibold">{title}</h1>
        <p className="mt-3 text-sm leading-7 text-[var(--text-muted)]">
          {CAUSE} 새로고침해도 계속되면 잠시 후 다시 시도해 주세요.
        </p>
        <button
          type="button"
          onClick={reload}
          className="mt-6 min-h-11 rounded-full bg-[var(--accent)] px-6 text-sm font-semibold text-[var(--on-accent)]"
        >
          새로고침
        </button>
      </section>
    </main>
  );
};

export default LoadFailure;
