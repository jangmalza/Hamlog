import type { CategoryNode } from '../../../utils/categoryTree';

export const getDescendantIds = (root: CategoryNode) => {
  const ids = new Set<string>();

  const walk = (current: CategoryNode) => {
    current.children.forEach(child => {
      ids.add(child.id);
      walk(child);
    });
  };

  walk(root);
  return ids;
};
