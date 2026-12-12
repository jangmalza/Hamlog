import {
    normalizePostStatus,
    isAllowedPostStatus,
    normalizeScheduledAt,
    normalizeSeo,
    normalizeTags,
    normalizeSections,
    normalizeContentHtml,
    normalizeContentJson,
    hasContentJsonContent,
    normalizePostViews
} from './normalizers/postNormalizers.js';
import { normalizeCategory } from './normalizers/categoryNormalizers.js';
import { toSiteDateKey } from '../config/timeZone.js';
import { parseHtmlToContentJson, renderContentJsonToHtml } from './contentRenderer.js';
import { escapeHtml } from './seoHtml.js';

const MINUTE_MS = 60_000;

export const isPastScheduleChange = (scheduledAt, existing, now = Date.now()) => {
    const scheduled = Date.parse(scheduledAt);
    if (Number.isNaN(scheduled) || scheduled > now) return false;
    const saved = normalizePostStatus(existing.status) === 'scheduled'
        ? Date.parse(normalizeScheduledAt(existing.scheduledAt))
        : Number.NaN;
    // The editor saves whole minutes; an older value may carry seconds.
    return Number.isNaN(saved) || Math.floor(saved / MINUTE_MS) !== Math.floor(scheduled / MINUTE_MS);
};

const normalizeSlug = (value) => (
    String(value ?? '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9가-힣]+/gu, '-')
        .replace(/^-+|-+$/g, '')
);

/**
 * Normalizes and validates post data for creation or update.
 * @param {Object} body - Request body
 * @param {Object} [existing] - Existing post object (for updates)
 * @param {{ now?: number }} [options] - now: the time the request is checked against
 * @returns {{ error: string|null, data: Object|null }}
 */
export function normalizePostData(body, existing = {}, { now = Date.now() } = {}) {
    // Destructure inputs, falling back to existing values if update, or undefined if create
    const {
        slug, title, summary, contentJson, contentHtml, category, status,
        scheduledAt, seo, publishedAt, tags,
        series, featured, cover, sections
    } = body;

    // 1. Basic Fields
    const normalizedSlug = slug !== undefined
        ? normalizeSlug(slug)
        : normalizeSlug(existing.slug || '');
    // null clears a value like an empty string; it must not be stored as "null".
    const normalizedTitle = title !== undefined ? String(title ?? '').trim() : existing.title || '';

    // Validation: Slug and Title are required
    if (!normalizedSlug || !normalizedTitle) {
        return { error: '슬러그와 제목이 필요합니다.', data: null };
    }

    // 2. Content & Sections
    const normalizedSections = sections !== undefined
        ? normalizeSections(sections)
        : existing.sections || [];

    const normalizedContentHtml = contentHtml !== undefined
        ? normalizeContentHtml(contentHtml)
        : normalizeContentHtml(existing.contentHtml);

    let normalizedContentJson = contentJson !== undefined
        ? normalizeContentJson(contentJson)
        : normalizeContentJson(existing.contentJson);

    if (!hasContentJsonContent(normalizedContentJson) && normalizedContentHtml) {
        try {
            normalizedContentJson = normalizeContentJson(
                parseHtmlToContentJson(normalizedContentHtml)
            );
        } catch (error) {
            console.error('Failed to parse HTML to content JSON', error);
            return { error: '본문 JSON 변환에 실패했습니다.', data: null };
        }
    }

    let effectiveContentHtml = normalizedContentHtml;
    if (hasContentJsonContent(normalizedContentJson)) {
        try {
            effectiveContentHtml = renderContentJsonToHtml(normalizedContentJson);
        } catch (error) {
            console.error('Failed to render content JSON to HTML', error);
            return { error: '본문 HTML 생성에 실패했습니다.', data: null };
        }
    }

    // 3. Status
    if (status !== undefined && !isAllowedPostStatus(status)) {
        return { error: '유효하지 않은 포스트 상태입니다.', data: null };
    }

    const normalizedStatus = status !== undefined
        ? normalizePostStatus(status)
        : normalizePostStatus(existing.status);

    // Validation: Content required unless draft
    if (
        normalizedStatus !== 'draft'
        && normalizedSections.length === 0
        && !effectiveContentHtml
        && !hasContentJsonContent(normalizedContentJson)
    ) {
        return { error: '본문 내용이 필요합니다.', data: null };
    }

    // 4. Other Fields
    const normalizedSummary = summary !== undefined ? String(summary ?? '').trim() : existing.summary || '';
    const normalizedCategory = category !== undefined ? normalizeCategory(category) : normalizeCategory(existing.category);
    const normalizedTags = tags !== undefined ? normalizeTags(tags) : existing.tags || [];
    const normalizedSeries = series !== undefined ? String(series ?? '').trim() : existing.series || '';
    const order = body.seriesOrder === undefined ? existing.seriesOrder : body.seriesOrder;
    if (normalizedSeries && order != null && order !== 0 && (!Number.isSafeInteger(order) || order < 1)) {
        return { error: '시리즈 순서는 1 이상의 정수로 입력해 주세요.', data: null };
    }
    const normalizedCover = cover !== undefined ? String(cover ?? '').trim() : existing.cover || '';
    const normalizedFeatured = featured !== undefined ? Boolean(featured) : existing.featured || false;
    const normalizedViews = normalizePostViews(existing.views);
    const normalizedSeo = seo !== undefined ? normalizeSeo(seo) : normalizeSeo(existing.seo || {});

    // 5. Scheduling & Publishing
    const normalizedScheduledAt = scheduledAt !== undefined
        ? normalizeScheduledAt(scheduledAt)
        : normalizeScheduledAt(existing.scheduledAt);

    // Validation: Scheduled date required for scheduled status
    if (normalizedStatus === 'scheduled' && !normalizedScheduledAt) {
        return { error: '예약 발행 날짜가 필요합니다.', data: null };
    }

    // A passed schedule makes the post public at once, so a save may only keep
    // the schedule the post already had (it went public at that time).
    if (normalizedStatus === 'scheduled' && isPastScheduleChange(normalizedScheduledAt, existing, now)) {
        return {
            // Shown in the publish sheet as is: the same sentence as the
            // editor's own check (src/utils/postStatus.ts).
            error: '예약 시간이 이미 지났습니다. 지금 공개하려면 공개를 고르고, 예약하려면 지금 이후 시간을 고르세요.',
            data: null
        };
    }

    const inputPublishedAt = publishedAt !== undefined ? String(publishedAt ?? '') : existing.publishedAt;
    // If Creating (no existing.publishedAt) and no input, use today.
    // If Updating, keep existing unless changed.
    // Both dates are site calendar days: a UTC day starts at 09:00 in Seoul.
    const basePublishedAt = inputPublishedAt || toSiteDateKey(new Date(now));

    const effectivePublishedAt = (normalizedStatus === 'scheduled' && normalizedScheduledAt)
        ? toSiteDateKey(new Date(normalizedScheduledAt))
        : basePublishedAt;

    return {
        error: null,
        data: {
            slug: normalizedSlug,
            title: normalizedTitle,
            summary: normalizedSummary,
            autoSummary: (summary === undefined ? existing.autoSummary : body.autoSummary === true) || undefined,
            category: normalizedCategory,
            contentJson: normalizedContentJson,
            contentHtml: effectiveContentHtml || undefined,
            status: normalizedStatus,
            scheduledAt: normalizedScheduledAt || undefined,
            publishedAt: effectivePublishedAt,
            tags: normalizedTags,
            series: normalizedSeries || undefined,
            seriesOrder: normalizedSeries && order || undefined,
            featured: normalizedFeatured,
            views: normalizedViews,
            cover: normalizedCover || undefined,
            seo: normalizedSeo,
            sections: normalizedSections
        }
    };
}

// The editor's conversion of pre-editor posts (src/utils/postContent.ts).
const renderSectionsToHtml = (sections) => sections.map((section) => {
    switch (section.type) {
        case 'heading':
            return `<h2>${escapeHtml(section.content)}</h2>`;
        case 'paragraph':
            return `<p>${escapeHtml(section.content)}</p>`;
        case 'list':
            return `<ul>${section.content.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
        case 'code':
            return `<pre><code>${escapeHtml(section.content)}</code></pre>`;
        case 'quote':
        case 'callout':
            return `<blockquote>${escapeHtml(section.content)}</blockquote>`;
        case 'image':
            return `<figure><img src="${escapeHtml(section.content)}" alt="${escapeHtml(section.alt ?? '')}" />${
                section.caption ? `<figcaption>${escapeHtml(section.caption)}</figcaption>` : ''
            }</figure>`;
        default:
            return '';
    }
}).join('');

/**
 * The save input that puts a revision snapshot back onto the current post.
 * keptPublishing is true when the post kept its publishing state because the
 * snapshot's schedule has passed. Pass the same now to normalizePostData, so
 * both decide on the same moment.
 */
export function buildRevisionRestoreInput(snapshot, existing, now = Date.now()) {
    const input = {
        // A snapshot omits the optional fields that were empty when it was
        // saved. Restoring must clear those fields, not keep the current values.
        contentJson: null,
        contentHtml: '',
        scheduledAt: '',
        series: '',
        seriesOrder: 0,
        cover: '',
        seo: null,
        ...snapshot,
        id: existing.id
    };

    // Posts from before the editor kept their body only as sections, which
    // public pages do not render: restore that body as HTML.
    const sections = normalizeSections(snapshot.sections);
    if (
        sections.length > 0
        && !normalizeContentHtml(snapshot.contentHtml)
        && !hasContentJsonContent(normalizeContentJson(snapshot.contentJson))
    ) {
        input.contentHtml = renderSectionsToHtml(sections);
    }

    // A schedule that has passed would make the post public at once; it only
    // held while it lay ahead. Unless the post still has that schedule, it
    // keeps its current status, schedule and date, and gets the rest back.
    const keptPublishing = normalizePostStatus(snapshot.status) === 'scheduled'
        && isPastScheduleChange(normalizeScheduledAt(snapshot.scheduledAt), existing, now);
    if (keptPublishing) {
        const currentSchedule = normalizeScheduledAt(existing.scheduledAt);
        // A scheduled post without a valid time is private (broken data that
        // a save never writes): it stays private as a draft.
        input.status = normalizePostStatus(existing.status) === 'scheduled' && !currentSchedule
            ? 'draft'
            : existing.status;
        input.scheduledAt = currentSchedule;
        input.publishedAt = existing.publishedAt;
    }

    return { input, keptPublishing };
}
