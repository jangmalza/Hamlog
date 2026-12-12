import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AdminSection } from '../types/admin';
import { parseAdminSection } from '../utils/adminSections';

interface AdminLocationUpdates {
  section?: AdminSection;
  post?: string | null;
  list?: Record<string, string | undefined>;
  history?: boolean;
}

interface AdminLocationOptions {
  replace?: boolean;
}

export const useAdminRouteState = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const sectionParam = searchParams.get('section');
  const activeSection = parseAdminSection(sectionParam);
  const activeId = activeSection === 'posts' ? searchParams.get('post') : null;
  const editing = activeSection === 'posts' && Boolean(activeId || searchParams.get('new') === '1');

  const updateAdminLocation = useCallback((
    updates: AdminLocationUpdates,
    options?: AdminLocationOptions
  ) => {
    setSearchParams(current => {
      const next = new URLSearchParams(current);

      if (updates.section !== undefined) {
        next.set('section', updates.section);
      }

      if (updates.list) {
        for (const key of [...next.keys()]) next.delete(key);
        next.set('section', 'posts');
        for (const [key, value] of Object.entries(updates.list)) {
          if (value) next.set(key, value);
        }
      }
      if (updates.post !== undefined || updates.section !== undefined) {
        next.delete('post');
        next.delete('new');
        next.delete('history');
      }
      if (updates.post !== undefined) {
        if (updates.post) {
          next.set('post', updates.post);
          if (updates.history) next.set('history', '1');
        } else {
          next.set('new', '1');
        }
      }

      return next;
    }, options);
  }, [setSearchParams]);

  useEffect(() => {
    if (!sectionParam) {
      setSearchParams(current => {
        const next = new URLSearchParams(current);
        next.set('section', activeSection);
        return next;
      }, { replace: true });
    }
  }, [activeSection, sectionParam, setSearchParams]);

  return {
    activeId,
    editing,
    activeSection,
    updateAdminLocation
  };
};
