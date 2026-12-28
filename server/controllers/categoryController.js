import { isPostPublicVisible } from '../utils/postVisibility.js';
import { createHash } from 'node:crypto';
import { readCategories } from '../models/categoryModel.js';
import {
  createCategoryUnlocked, removeCategoryUnlocked, reorderCategoriesUnlocked,
  transferCategoriesUnlocked, updateCategoryUnlocked
} from '../services/categoryService.js';
import { getAllPostsService } from '../services/postService.js';
import { runWithDataStoreLock } from '../utils/storeLock.js';

export async function getCategories(_req, res) {
  try {
    const categories = await readCategories();
    res.json({ categories, total: categories.length });
  } catch (error) {
    console.error('Failed to fetch categories', error);
    res.status(500).json({ message: '카테고리를 불러오지 못했습니다.' });
  }
}

// Private, body-free snapshot. Version both the tree and the assignments shown
// in the confirmation dialog, so new posts cannot silently join a bulk edit.
async function snapshot() {
  const categories = await readCategories();
  const result = await getAllPostsService(true, false, '');
  const posts = result.data.map(post => ({
    id: post.id, publishedAt: post.publishedAt, status: post.status, scheduledAt: post.scheduledAt,
    title: post.editDraft?.title ?? post.title,
    category: post.editDraft?.category ?? post.category,
    originalCategory: post.category, published: isPostPublicVisible(post), hasEdit: Boolean(post.editDraft)
  }));
  const version = createHash('sha256').update(JSON.stringify([categories, posts])).digest('hex');
  return { categories, posts, version };
}

export async function getCategoryManagement(_req, res) {
  try {
    res.set('Cache-Control', 'no-store').json(await runWithDataStoreLock(snapshot));
  } catch (error) {
    console.error('Failed to read category assignments', error);
    res.status(500).json({ message: '카테고리와 관련 글을 불러오지 못했습니다.' });
  }
}

const problems = {
  name_required: '카테고리 이름을 입력해 주세요.',
  duplicate: '이미 존재하는 카테고리입니다.',
  default: '미분류는 이름과 위치를 바꿀 수 없습니다.',
  parent_default: '미분류를 상위 카테고리로 지정할 수 없습니다.',
  parent_not_found: '상위 카테고리를 찾을 수 없습니다.',
  cycle: '하위 카테고리로 이동할 수 없습니다.',
  self_parent: '자기 자신을 상위 카테고리로 지정할 수 없습니다.'
};

function mutation(action, creating = false) {
  return async (req, res) => {
    const expected = req.get('If-Match');
    if (!expected && !creating) return res.status(428).json({ message: '카테고리 목록을 먼저 새로고침해 주세요.' });
    try {
      await runWithDataStoreLock(async () => {
        if (expected && expected !== JSON.stringify((await snapshot()).version)) {
          return res.status(409).json({ message: '다른 탭에서 카테고리나 관련 글이 변경됐습니다. 새로고침 후 다시 확인해 주세요.' });
        }
        const result = await action(req, req.body ?? {});
        if (!result.created && !result.updated && !result.removed) {
          const status = result.reason === 'duplicate' ? 409 : result.reason === 'not_found' ? 404 : 400;
          return res.status(status).json({ message: problems[result.reason] || '선택한 카테고리와 이동 위치를 다시 확인해 주세요.' });
        }
        res.set('Cache-Control', 'no-store').status(creating ? 201 : 200).json({ ...result, ...await snapshot() });
      });
    } catch (error) {
      console.error('Failed to change categories', error);
      res.status(500).json({ message: '변경 결과를 확인할 수 없습니다. 새로고침 후 다시 확인해 주세요.' });
    }
  };
}

export const createCategory = mutation((_req, body) => createCategoryUnlocked(body.name, body.parentId), true);
export const reorderCategories = mutation((_req, body) => reorderCategoriesUnlocked(body.parentId, body.orderedIds));
export const deleteCategory = mutation(req => removeCategoryUnlocked(req.params.name, req.query.targetId));
export const transferCategories = mutation((_req, body) => transferCategoriesUnlocked(body));
export const updateCategory = mutation((req, body) => {
  const updates = {};
  if (typeof body.name === 'string') updates.name = body.name;
  if (body.parentId === null || typeof body.parentId === 'string') updates.parentId = body.parentId;
  if (!Object.keys(updates).length) return { updated: false };
  return updateCategoryUnlocked(req.params.id, updates);
});
