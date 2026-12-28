import { randomUUID } from 'node:crypto';
import { readCategories, writeCategories } from '../models/categoryModel.js';
import {
  detachChildCategories,
  findCategoryByIdentifier,
  isDefaultCategoryName,
  resolveCategoryUpdate,
  validateCategoryCreate,
  validateCategoryReorder
} from './category/categoryHelpers.js';
import { syncCategories } from './category/categoryPostSync.js';
import { DEFAULT_CATEGORY, normalizeCategoryList } from '../utils/normalizers/categoryNormalizers.js';
import { runWithDataStoreLock } from '../utils/storeLock.js';

async function createCategoryInternal(name, parentId) {
  const categories = await readCategories();
  const validation = validateCategoryCreate(categories, name, parentId);

  if (!validation.valid) {
    return { created: false, reason: validation.reason };
  }

  const newCategory = {
    id: randomUUID(),
    name: validation.normalizedName,
    parentId: validation.normalizedParentId,
    order: validation.order
  };

  const nextCategories = [...categories, newCategory];
  await writeCategories(nextCategories);

  return { categories: nextCategories, created: true, category: newCategory };
}

async function reorderCategoriesInternal(parentId, orderedIds) {
  const categories = await readCategories();
  const validation = validateCategoryReorder(categories, parentId, orderedIds);

  if (!validation.valid) {
    return { updated: false, reason: validation.reason };
  }

  const nextCategories = categories.map(category => {
    if (!validation.nextOrderMap.has(category.id)) {
      return category;
    }
    return { ...category, order: validation.nextOrderMap.get(category.id) };
  });

  const saved = await writeCategories(nextCategories);
  return { updated: true, categories: saved };
}

async function removeCategoryInternal(categoryIdentifier, destinationId) {
  const categories = await readCategories();
  const target = findCategoryByIdentifier(categories, categoryIdentifier);

  if (!target || isDefaultCategoryName(target.name)) {
    return { categories, reassignedCount: 0, removed: false, reparentedCount: 0 };
  }

  const filteredCategories = categories.filter(category => category.id !== target.id);
  const { nextCategories, reparentedCount } = detachChildCategories(
    filteredCategories,
    target.id
  );
  const savedCategories = normalizeCategoryList(nextCategories);
  const destination = destinationId === undefined ? DEFAULT_CATEGORY
    : savedCategories.find(item => item.id === destinationId)?.name;
  if (!destination) return { removed: false };
  const reassignedCount = await syncCategories(categories, savedCategories, [target.name], destination);

  return { categories: savedCategories, reassignedCount, removed: true, reparentedCount };
}

async function updateCategoryInternal(id, updates) {
  const categories = await readCategories();
  const resolution = resolveCategoryUpdate(categories, id, updates);

  if (!resolution.valid) {
    return { categories, updated: false, reason: resolution.reason };
  }

  const nextCategories = [...categories];
  nextCategories[resolution.targetIndex] = {
    ...resolution.target,
    name: resolution.nextName,
    parentId: resolution.nextParentId,
    order: resolution.nextOrder
  };

  const savedCategories = normalizeCategoryList(nextCategories);
  const reassignedCount = resolution.nameChanged
    ? await syncCategories(categories, savedCategories, [resolution.target.name], resolution.nextName)
    : 0;
  if (!resolution.nameChanged) await writeCategories(savedCategories);

  return {
    categories: savedCategories,
    updated: true,
    reassignedCount,
    previousName: resolution.target.name,
    nextName: resolution.nextName
  };
}

// Caller holds the data store lock. Only direct assignments are moved.
export async function transferCategoriesUnlocked({ mode, sourceIds, targetId }) {
  const categories = await readCategories();
  if (!['merge', 'move'].includes(mode) || !Array.isArray(sourceIds) || !sourceIds.length ||
      new Set(sourceIds).size !== sourceIds.length || sourceIds.includes(targetId)) return { updated: false };

  const byId = new Map(categories.map(item => [item.id, item]));
  const target = byId.get(targetId);
  const sources = sourceIds.map(id => byId.get(id));
  if (!target || sources.some(item => !item)) return { updated: false };
  const ids = new Set(sourceIds);
  const merge = mode === 'merge';
  if (merge) {
    if (sources.some(item => isDefaultCategoryName(item.name))) return { updated: false };
    for (let node = target; node; node = byId.get(node.parentId)) {
      if (ids.has(node.id)) return { updated: false };
    }
  }
  const next = merge ? normalizeCategoryList(categories.filter(item => !ids.has(item.id)).map(item =>
    ids.has(item.parentId)
      ? { ...item, parentId: isDefaultCategoryName(target.name) ? null : targetId, order: null }
      : item
  )) : categories;
  const reassignedCount = await syncCategories(categories, next, sources.map(item => item.name), target.name, { moveOnly: !merge });
  return { updated: true, categories: next, reassignedCount };
}

export async function createCategory(name, parentId) {
  return runWithDataStoreLock(() => createCategoryInternal(name, parentId));
}

export async function reorderCategories(parentId, orderedIds) {
  return runWithDataStoreLock(() => reorderCategoriesInternal(parentId, orderedIds));
}

export async function removeCategory(categoryIdentifier) {
  return runWithDataStoreLock(() => removeCategoryInternal(categoryIdentifier));
}

export async function updateCategory(id, updates) {
  return runWithDataStoreLock(() => updateCategoryInternal(id, updates));
}

export {
  createCategoryInternal as createCategoryUnlocked,
  reorderCategoriesInternal as reorderCategoriesUnlocked,
  removeCategoryInternal as removeCategoryUnlocked,
  updateCategoryInternal as updateCategoryUnlocked
};
