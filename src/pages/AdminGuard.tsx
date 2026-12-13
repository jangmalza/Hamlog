import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as authApi from '../api/authApi';
import { ACCESS_EXPIRED, accessConfirmed, isReauthenticating, reauthenticate } from '../api/accessSession';
import ThemeSelect from '../components/ThemeSelect';
import { ApiError, type AuthMode } from '../api/client';

interface AdminGuardProps {
  children: React.ReactNode;
}

const wait = (ms: number) => new Promise<void>((resolve) => {
  window.setTimeout(resolve, ms);
});

const AdminGuard: React.FC<AdminGuardProps> = ({ children }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [isAuthed, setIsAuthed] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [showProgress, setShowProgress] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [password, setPassword] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);

  const [recoveryError, setRecoveryError] = useState('');
  const renew = useCallback((manual = false) => {
    setRecoveryError(reauthenticate(manual));
  }, []);
  const authReason = searchParams.get('auth');

  const confirmSession = useCallback(async (retryDelays: number[] = [0]) => {
    for (const delay of retryDelays) {
      if (delay > 0) {
        await wait(delay);
      }

      try {
        await authApi.getMe();
        setIsAuthed(true);
        return true;
      } catch {
        // Retry a few times because some browsers apply Set-Cookie asynchronously.
      }
    }

    setIsAuthed(false);
    return false;
  }, []);

  useEffect(() => {
    let active = true;
    const expired = () => renew();
    window.addEventListener(ACCESS_EXPIRED, expired);
    const check = async () => {
      try {
        const config = await authApi.getAuthConfig();
        if (!active) return;
        setAuthMode(config.mode);
        if (config.mode === 'password') {
          await confirmSession();
          return;
        }
        const { user } = await authApi.getMe();
        if (!active) return;
        if (user?.role !== 'admin') throw new Error('관리자 인증이 필요합니다.');
        accessConfirmed(user.sub);
        setIsAuthed(true);
      } catch {
        if (active) setError('인증 상태를 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.');
      } finally {
        if (active && !isReauthenticating()) setIsLoading(false);
      }
    };
    const progress = window.setTimeout(() => { if (active) setShowProgress(true); }, 800);
    void check().finally(() => window.clearTimeout(progress));
    return () => {
      window.clearTimeout(progress);
      active = false;
      window.removeEventListener(ACCESS_EXPIRED, expired);
    };
  }, [confirmSession, renew]);

  useEffect(() => {
    if (!isAuthed || authMode !== 'cloudflare-access') return;
    let pending = false;
    const verify = async () => {
      if (pending || document.hidden || isReauthenticating()) return;
      pending = true;
      try {
        await authApi.getMe();
        setRecoveryError('');
      } catch {
        // The API client reports expired sessions. Network failures alone
        // must never navigate away from an open editor.
      } finally {
        pending = false;
      }
    };
    const timer = window.setInterval(verify, 60_000);
    document.addEventListener('visibilitychange', verify);
    window.addEventListener('focus', verify);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', verify);
      window.removeEventListener('focus', verify);
    };
  }, [isAuthed, authMode]);

  useEffect(() => {
    if (isAuthed || authReason !== 'required') return;
    setError('세션이 만료되었거나 인증 쿠키가 저장되지 않았습니다. 다시 로그인해주세요.');
  }, [authReason, isAuthed]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (authMode !== 'password') return;
    setIsSubmitting(true);
    setError('');

    try {
      await authApi.login(password);
    } catch (loginError) {
      if (loginError instanceof ApiError && loginError.status === 401) {
        setError('비밀번호가 올바르지 않습니다.');
      } else {
        setError('로그인 요청을 완료하지 못했습니다. 잠시 후 다시 시도해주세요.');
      }
      setIsSubmitting(false);
      return;
    }

    try {
      const isSessionConfirmed = await confirmSession([0, 150, 400, 900]);
      if (!isSessionConfirmed) {
        setError('로그인은 성공했지만 세션을 확인하지 못했습니다. 브라우저 쿠키 또는 서버 HTTPS 설정을 확인해주세요.');
        return;
      }

      setPassword('');
      if (searchParams.has('auth')) {
        const next = new URLSearchParams(searchParams);
        next.delete('auth');
        setSearchParams(next, { replace: true });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) return <p role="status" className={showProgress
    ? 'grid min-h-screen place-items-center text-sm text-[var(--text-muted)]'
    : 'sr-only'}>관리자 인증 확인 중…</p>;

  if (isAuthed) return <>
    {recoveryError && <div role="alert" className="fixed inset-x-0 top-0 z-[120] flex flex-wrap items-center justify-center gap-3 border-b border-[color:var(--border)] bg-[var(--surface)] p-3 text-sm text-[var(--text)]">
      <span>{recoveryError}</span>
      <a href="/admin" target="_blank" rel="noopener noreferrer" className="underline">새 탭에서 인증</a>
      <button type="button" onClick={() => renew(true)} className="underline">다시 시도</button>
    </div>}
    {children}
  </>;

  if (authMode !== 'password') {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 text-[var(--text)]">
        <section className="w-full max-w-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-display text-xl font-semibold">{authMode ? 'Cloudflare Access 인증' : '인증 설정 확인'}</h1>
            <ThemeSelect />
          </div>
          <p role="alert" className="mt-4 text-sm leading-relaxed text-[var(--text-muted)]">{recoveryError || error}</p>
          <button type="button" onClick={() => window.location.reload()}
            className="mt-6 w-full rounded-lg bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[var(--on-accent)]">
            {authMode ? 'Cloudflare Access로 다시 인증' : '다시 시도'}
          </button>
          <a href="/" className="mt-4 block text-center text-sm text-[var(--text-muted)]">블로그로 돌아가기</a>
        </section>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 text-[var(--text)]">
      <div className="w-full max-w-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--text-muted)]">
            관리자 접근
          </p>
          <ThemeSelect />
        </div>
        <h1 className="mt-2 font-display text-xl font-semibold">비밀번호 입력</h1>
        <p className="mt-2 text-sm text-[var(--text-muted)]">
          서버에 설정된 관리자 비밀번호를 입력해주세요.
        </p>
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <label className="block text-xs text-[var(--text-muted)]">
            비밀번호
            <input
              type="password"
              autoFocus
              value={password}
              disabled={isSubmitting}
              onChange={(event) => {
                setPassword(event.target.value);
                if (error) {
                  setError('');
                }
              }}
              className="mt-2 w-full rounded-lg border border-[color:var(--border)] bg-[var(--surface-muted)] px-4 py-3 text-sm text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent-soft)]"
              placeholder="••••••••"
              aria-label="관리자 비밀번호"
            />
          </label>
          {error && <p className="text-sm text-red-600 dark:text-red-300">{error}</p>}
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--on-accent)]"
          >
            {isSubmitting ? '로그인 중...' : '로그인'}
          </button>
        </form>
        <div className="mt-4 text-center">
          <a
            href="/"
            className="text-xs text-[var(--text-muted)] hover:text-[var(--accent-strong)]"
          >
            홈으로 돌아가기
          </a>
        </div>
      </div>
    </div>
  );
};

export default AdminGuard;
