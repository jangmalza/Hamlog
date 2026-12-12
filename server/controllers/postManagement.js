import { getAllPostsService, getManagementPostService } from '../services/postService.js';
import { readCategories } from '../models/categoryModel.js';
import { extractSearchBodyText, getSearchCategoryKeys, normalizeSearchQuery } from '../utils/postSearch.js';
import { normalizeCategoryKey, DEFAULT_CATEGORY } from '../utils/normalizers/categoryNormalizers.js';
import { isPostPublicVisible } from '../utils/postVisibility.js';
import { toPostSummaries } from '../utils/postSummaries.js';
import { toSiteDateKey } from '../config/timeZone.js';

const timestamp = value => Date.parse(value) || 0;
const statusOf = (post, now) => isPostPublicVisible(post, now) ? 'published' : post.status;

function dateOf(post, field) {
    if (field === 'published') return post.publishedAt.slice(0, 10);
    const time = timestamp(field === 'created' ? post.createdAt : post.updatedAt);
    return time ? toSiteDateKey(new Date(time)) : post.publishedAt.slice(0, 10);
}

function matchesReview(post, review) {
    switch (review) {
        case 'category': return !post.category || post.category === DEFAULT_CATEGORY;
        case 'summary': return !post.summary?.trim() || post.summary === '요약이 없습니다.';
        case 'cover': return !post.cover?.trim();
        case 'seo': return !post.seo?.title?.trim() || !post.seo?.description?.trim();
        default: return true;
    }
}

function matchesText(post, query) {
    if (!post) return false;
    return [post.title, post.slug, post.summary, post.category, post.series, ...(post.tags ?? [])]
        .some(value => normalizeSearchQuery(value).toLowerCase().includes(query))
        || extractSearchBodyText(post).toLowerCase().includes(query)
        || post.sections?.some(section => normalizeSearchQuery(section.content).toLowerCase().includes(query));
}

function rank(post, sort, now) {
    switch (sort) {
        case 'views': return post.views ?? 0;
        case 'created': return timestamp(post.createdAt || post.publishedAt);
        case 'published': return timestamp(post.publishedAt);
        case 'scheduled': return statusOf(post, now) === 'scheduled' ? -timestamp(post.scheduledAt) : -Infinity;
        default: return timestamp(post.updatedAt || post.publishedAt);
    }
}

const summarize = post => {
    const [summary] = toPostSummaries([post]);
    if (post.editDraft) summary.editDraft = toPostSummaries([post.editDraft])[0];
    return summary;
};

export async function getManagementPage(req, res) {
    res.set('Cache-Control', 'no-store');
    const filter = req.query;
    if (Object.values(filter).some(value => typeof value !== 'string' || value.length > 500)) {
        return res.status(400).json({ message: '검색 조건을 확인해 주세요.' });
    }
    const query = normalizeSearchQuery(filter.q).toLowerCase();
    const pageSize = Number(filter.size ?? 20);
    const page = Number(filter.page ?? 1);
    const status = filter.status || 'all';
    if (![10, 20, 50, 100].includes(pageSize) || !Number.isSafeInteger(page) || page < 1 ||
        !['all', 'draft', 'scheduled', 'published', 'editing'].includes(status) ||
        [filter.from, filter.to].some(day => day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) ||
        (filter.from && filter.to && filter.from > filter.to)) {
        return res.status(400).json({ message: '페이지 또는 조회 기간을 확인해 주세요.' });
    }
    try {
        const [result, categories] = await Promise.all([
            getAllPostsService(true, false, query ? undefined : ''), readCategories()
        ]);
        const now = Date.now();
        const names = new Set(categories.map(category => category.name));
        const series = new Set();
        const tags = new Set();
        const keys = !filter.category ? null : filter.descendants === '1'
            ? getSearchCategoryKeys(categories, filter.category) : new Set([normalizeCategoryKey(filter.category)]);
        const counts = { all: 0, published: 0, scheduled: 0, draft: 0, editing: 0 };
        const matches = [];
        let nextSchedule = Infinity;
        for (const post of result.data) {
            const item = post.editDraft ?? post;
            if (item.category) names.add(item.category);
            if (item.series) series.add(item.series);
            for (const tag of item.tags ?? []) tags.add(tag);
            const state = statusOf(post, now);
            if (state === 'scheduled' && timestamp(post.scheduledAt) > now) nextSchedule = Math.min(nextSchedule, timestamp(post.scheduledAt));
            if (keys && !keys.has(normalizeCategoryKey(item.category))) continue;
            if (filter.tag && !item.tags?.includes(filter.tag)) continue;
            if (filter.series && filter.series !== item.series) continue;
            if (filter.featured === '1' && !item.featured) continue;
            if (!matchesReview(item, filter.review)) continue;
            if (filter.from || filter.to) {
                const date = dateOf(post, filter.date);
                if ((filter.from && date < filter.from) || (filter.to && date > filter.to)) continue;
            }
            if (query && !matchesText(post, query) && !matchesText(post.editDraft, query)) continue;
            counts.all++;
            counts[state]++;
            if (post.editDraft) counts.editing++;
            if (status === 'all' || status === state || (status === 'editing' && post.editDraft)) matches.push(post);
        }
        matches.sort((a, b) => rank(b, filter.sort, now) - rank(a, filter.sort, now) || a.id.localeCompare(b.id));
        if (filter.selection === '1') {
            return res.json({ selection: matches.map(post => ({
                id: post.id, title: post.editDraft?.title ?? post.title, updatedAt: post.updatedAt ?? '',
                tags: post.tags, hasEdit: Boolean(post.editDraft)
            })) });
        }
        const current = Math.min(page, Math.max(1, Math.ceil(matches.length / pageSize)));
        const sorted = values => Array.from(values).sort((a, b) => a.localeCompare(b, 'ko'));
        res.json({
            posts: matches.slice((current - 1) * pageSize, current * pageSize).map(summarize),
            page: current, pageSize, total: matches.length, counts, nextSchedule: Number.isFinite(nextSchedule) ? nextSchedule : null,
            categories: sorted(names), series: sorted(series), tags: sorted(tags)
        });
    } catch (error) {
        console.error('Post management list failed', error);
        res.status(500).json({ message: '관리할 글을 불러오지 못했습니다.' });
    }
}

export async function getManagementPost(req, res) {
    res.set('Cache-Control', 'no-store');
    try {
        const post = await getManagementPostService(req.params.id);
        if (!post) return res.status(404).json({ message: '글을 찾을 수 없습니다. 목록을 새로고침해 주세요.' });
        res.json(post);
    } catch (error) {
        console.error('Post management read failed', error);
        res.status(500).json({ message: '글을 불러오지 못했습니다.' });
    }
}
