import React from 'react';
import type { AdminSection } from '../../types/admin';

interface AdminNavProps {
  activeSection: AdminSection;
  sections: Array<{ key: AdminSection; label: string }>;
  onChange: (section: AdminSection) => void;
}

const AdminNav: React.FC<AdminNavProps> = ({ activeSection, sections, onChange }) => (
  <nav
    aria-label="관리 메뉴"
    className="flex flex-wrap items-center justify-between gap-0 sm:justify-start sm:gap-1"
  >
    {sections.map(item => (
      <button
        key={item.key}
        type="button"
        onClick={() => onChange(item.key)}
        className={`rounded-md px-1.5 py-2 sm:px-3 sm:py-1.5 text-xs font-semibold transition ${
          activeSection === item.key
            ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)] dark:bg-[var(--surface-muted)] dark:text-[var(--text)]'
            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
        }`}
        aria-current={activeSection === item.key ? 'page' : undefined}
      >
        {item.label}
      </button>
    ))}
  </nav>
);

export default AdminNav;
