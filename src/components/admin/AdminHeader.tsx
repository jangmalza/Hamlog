import React, { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import AdminNav from './AdminNav';
import ThemeSelect from '../ThemeSelect';
import type { AdminSection } from '../../types/admin';

interface AdminHeaderProps {
  activeSection: AdminSection;
  sections: Array<{ key: AdminSection; label: string }>;
  logoutError: string;
  isLoggingOut: boolean;
  onSectionChange: (section: AdminSection) => void;
  onLogout: () => void;
  onBeforeNavigateHome: () => boolean;
}

const AdminHeader: React.FC<AdminHeaderProps> = ({
  activeSection,
  sections,
  logoutError,
  isLoggingOut,
  onSectionChange,
  onLogout,
  onBeforeNavigateHome
}) => {
  const headerRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const header = headerRef.current;
    const admin = header?.closest<HTMLElement>('.admin-compact');
    if (!header || !admin) return;

    const syncHeight = () => {
      admin.style.setProperty('--admin-header-offset', `${Math.ceil(header.getBoundingClientRect().height)}px`);
    };
    syncHeight();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncHeight) : null;
    observer?.observe(header);
    window.addEventListener('resize', syncHeight);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', syncHeight);
      admin.style.removeProperty('--admin-header-offset');
    };
  }, []);

  return (
    <header ref={headerRef} className="sticky top-0 z-40 border-b border-[color:var(--border)] bg-[var(--surface-overlay)] backdrop-blur-md">
      <div className="mx-auto flex max-w-[1700px] flex-col items-stretch gap-3 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        {logoutError && (
          <p className="sr-only" role="alert">{logoutError}</p>
        )}
        <AdminNav
          activeSection={activeSection}
          sections={sections}
          onChange={onSectionChange}
        />
        <div className="flex flex-wrap items-center gap-2">
          <ThemeSelect />
          <button
            onClick={onLogout}
            disabled={isLoggingOut}
            className="inline-flex items-center gap-2 rounded-md px-2.5 py-2 text-xs font-semibold text-[var(--text-muted)] transition-colors hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LogOut size={16} />
            {isLoggingOut ? '로그아웃 중...' : '로그아웃'}
          </button>
          <Link
            to="/"
            onClick={(event) => {
              if (!onBeforeNavigateHome()) {
                event.preventDefault();
              }
            }}
            className="text-xs font-semibold text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
          >
            사이트로 돌아가기
          </Link>
        </div>
      </div>
    </header>
  );
};

export default AdminHeader;
