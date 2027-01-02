import React, { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import AdminNav from './AdminNav';
import ThemeSelect from '../ThemeSelect';
import type { AdminSection } from '../../types/admin';

interface AdminHeaderProps {
  compact?: boolean;
  ordering?: boolean;
  activeSection: AdminSection;
  sections: Array<{ key: AdminSection; label: string }>;
  logoutError: string;
  isLoggingOut: boolean;
  onSectionChange: (section: AdminSection) => void;
  onLogout: () => void;
  onBeforeNavigateHome: () => boolean;
}

const AdminHeader: React.FC<AdminHeaderProps> = ({
  compact,
  ordering,
  activeSection,
  sections,
  logoutError,
  isLoggingOut,
  onSectionChange,
  onLogout,
  onBeforeNavigateHome
}) => {
  const [expanded, setExpanded] = React.useState(false);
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
      {compact && (
        <button type="button" aria-expanded={expanded} aria-controls="admin-header-menu"
          onClick={() => setExpanded(value => !value)}
          className="flex min-h-9 w-full items-center justify-between px-4 text-xs sm:hidden">
          <span className="font-bold">
            {activeSection === 'posts' && !ordering ? '글 편집' : sections.find(section => section.key === activeSection)?.label}
          </span>
          <span>{expanded ? '관리 메뉴 접기' : '관리 메뉴 열기'}</span>
        </button>
      )}
      <div id="admin-header-menu" className={`mx-auto ${compact && !expanded ? 'hidden sm:flex' : 'flex'} max-w-[1700px] flex-col items-stretch gap-1 px-3 py-1.5 sm:gap-3 sm:px-4 sm:py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between`}>
        {logoutError && (
          <p className="sr-only" role="alert">{logoutError}</p>
        )}
        <AdminNav
          activeSection={activeSection}
          sections={sections}
          onChange={onSectionChange}
        />
        <div className="flex flex-wrap items-center justify-between gap-1 sm:gap-2">
          <ThemeSelect textOnly={compact} />
          <button
            onClick={onLogout}
            aria-label={isLoggingOut ? '로그아웃 중...' : '로그아웃'}
            disabled={isLoggingOut}
            className="inline-flex items-center gap-2 rounded-md px-2.5 py-2 text-xs font-semibold text-[var(--text-muted)] transition-colors hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LogOut size={16} />
            <span className="hidden min-[360px]:inline">{isLoggingOut ? '로그아웃 중...' : '로그아웃'}</span>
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
