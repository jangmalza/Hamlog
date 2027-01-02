import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AdminSection } from '../types/admin';
import { parseAdminSection } from '../utils/adminSections';

interface AdminLocationUpdates {
  section?: AdminSection;
  commentId?: string;
  post?: string | null;
  list?: Record<string, string | undefined>;
  history?: boolean;
  ordering?: boolean;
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

  const ordering = activeSection === 'posts' && !editing && searchParams.get('order') === '1';

  const updateAdminLocation = useCallback((
    updates: AdminLocationUpdates,
    options?: AdminLocationOptions
  ) => {
    setSearchParams(current => {
      // Post-list filters and comment searches belong to separate workspaces.
      const switchingComments = updates.section !== undefined &&
        (current.get('section') === 'comments' || updates.section === 'comments');
      const next = new URLSearchParams(switchingComments ? undefined : current);

      if (updates.section !== undefined) {
        next.set('section', updates.section);
        if (updates.section === 'comments' && updates.commentId) next.set('commentId', updates.commentId);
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
        next.delete('order');
      }
      if (updates.ordering) next.set('order', '1');
      else if (updates.ordering === false) next.delete('order');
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
    ordering,
    activeSection,
    updateAdminLocation
  };
};
