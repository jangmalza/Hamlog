import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { dataDir } from '../config/paths.js';
import { readCategories } from '../models/categoryModel.js';
import { readPosts } from '../models/postModel.js';
import { writeJsonAtomic } from '../utils/fsUtils.js';
import { runWithDataStoreLock } from '../utils/storeLock.js';
import { filterPublicPosts } from '../utils/postVisibility.js';
import { getSearchCategoryKeys } from '../utils/postSearch.js';
import { normalizeCategoryKey } from '../utils/normalizers/categoryNormalizers.js';
import { categoryScope } from '../utils/postOrder.js';

const file = path.join(dataDir, 'post-orders.json');

function validOrder(order) {
  return Array.isArray(order?.ids) && order.ids.every(id => typeof id === 'string' && id.length > 0)
    && new Set(order.ids).size === order.ids.length
    && Number.isSafeInteger(order.pinned) && order.pinned >= 0 && order.pinned <= order.ids.length;
}

async function readOrders() {
  let raw;
  try {
    raw = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
  const orders = JSON.parse(raw);
  if (!orders || typeof orders !== 'object' || Array.isArray(orders) || !Object.values(orders).every(validOrder)) {
    throw new Error('Invalid post order data');
  }
  return orders;
}

function members(scope, posts, categories) {
  if (scope === 'home') return posts;
  if (scope === 'featured') return posts.filter(post => post.featured);
  const category = categories.find(item => categoryScope(item.id) === scope);
  if (!category) return null;
  const keys = getSearchCategoryKeys(categories, category.id);
  return posts.filter(post => keys.has(normalizeCategoryKey(post.category)));
}

// Never send IDs of private, deleted or scheduled posts to readers. Category
// identity is independent of its label and survives a rename.
function visibleOrders(stored, posts, categories) {
  const orders = {};
  for (const [scope, value] of Object.entries(stored)) {
    const items = members(scope, posts, categories);
    if (!items) continue;
    const allowed = new Set(items.map(item => item.id));
    const ids = value.ids.filter(id => allowed.has(id));
    const pinned = value.ids.slice(0, value.pinned).filter(id => allowed.has(id)).length;
    if (ids.length) orders[scope] = { ids, pinned };
  }
  return orders;
}

export async function publicOrders(posts, categories) {
  try {
    const stored = await readOrders();
    if (!Object.keys(stored).length) return {};
    return visibleOrders(stored, filterPublicPosts(posts), categories ?? await readCategories());
  } catch (error) {
    // Readers can still browse by date. Admin saves must fail on corrupt data.
    console.error('Unable to load public post order', error);
    return {};
  }
}

function snapshot(posts, categories, orders) {
  const version = createHash('sha256').update(JSON.stringify([posts, categories, orders])).digest('hex');
  return { posts, categories, orders, version };
}

export function managePostOrder(change) {
  return runWithDataStoreLock(async () => {
    const [index, categories, stored] = await Promise.all([readPosts({ detailId: '' }), readCategories(), readOrders()]);
    const posts = filterPublicPosts(index).map(({ id, title, category, publishedAt, featured, summary, cover }) =>
      ({ id, title, category, publishedAt, featured, summary, cover }));
    const orders = visibleOrders(stored, posts, categories);
    const current = snapshot(posts, categories, orders);
    if (!change) return current;
    const { scope, order, version } = change;
    if (!version) return { error: '목록 버전을 확인해 주세요.', status: 428 };
    if (version !== current.version) return { error: '다른 탭에서 글이나 순서가 변경됐습니다. 최신 목록을 다시 불러와 주세요.', status: 409 };
    const items = members(scope, posts, categories);
    if (!items) return { error: '정렬할 목록을 확인해 주세요.', status: 400 };
    if (order === null) {
      delete orders[scope];
    } else {
      const allowed = new Set(items.map(item => item.id));
      if (!validOrder(order) || order.ids.length !== allowed.size || order.ids.some(id => !allowed.has(id))) {
        return { error: '현재 목록에 있는 글을 빠짐없이 한 번씩 지정해 주세요.', status: 400 };
      }
      orders[scope] = { ids: order.ids, pinned: order.pinned };
    }
    // Store only ordering metadata. Never write a post, a revision, or its dates.
    const next = { ...stored };
    if (order === null) delete next[scope];
    else next[scope] = orders[scope];
    await writeJsonAtomic(file, next);
    return snapshot(posts, categories, orders);
  });
}
