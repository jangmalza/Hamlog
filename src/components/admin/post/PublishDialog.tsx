import React from 'react';
import { AlertTriangle, Check, ChevronDown } from 'lucide-react';
import type { PostStatus } from '../../../data/blogData';
import type { PostDraft } from '../../../types/admin';
import type { CategoryTreeResult } from '../../../utils/categoryTree';
import { DEFAULT_CATEGORY } from '../../../utils/category';
import { slugify } from '../../../utils/slugify';
import {
  auditPostQuality,
  getEffectiveSeoMetadata,
  SEO_DESCRIPTION_MAX_LENGTH,
  SEO_DESCRIPTION_MIN_LENGTH,
  SEO_TITLE_MAX_LENGTH
} from '../../../utils/postQuality';
import { formatSiteDate, getSiteTimeZone } from '../../../utils/siteTime';
import CategoryPicker from '../category/CategoryPicker';

interface PublishDialogProps {
  open: boolean;
  draft: PostDraft;
  categoryTree: CategoryTreeResult;
  status: PostStatus;
  slugTaken: boolean;
  savedScheduledAt?: string;
  saving: boolean;
  uploading: boolean;
  seriesNames: string[];
  suggestedSummary: string;
  editingLive: boolean;
  error: string;
  tagInput: string;
  onTagInputChange: (value: string) => void;
  onTagKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onTagBlur: () => void;
  onRemoveTag: (tag: string) => void;
  onUpdateDraft: (patch: Partial<PostDraft>) => void;
  onClose: (implicit?: boolean) => void;
  onKeepDraft: () => void;
  onStatusChange: (status: PostStatus) => void;
  onConfirm: () => void | Promise<void>;
  onCoverUpload?: (file: File) => Promise<void>;
}

const resolvePostUrl = (slug: string) => {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/posts/${slug || 'post-url'}`;
};

const PublishDialog: React.FC<PublishDialogProps> = ({
  open,
  draft,
  categoryTree,
  status,
  slugTaken,
  savedScheduledAt,
  uploading,
  seriesNames,
  suggestedSummary,
  editingLive,
  saving,
  error,
  tagInput,
  onTagInputChange,
  onTagKeyDown,
  onTagBlur,
  onRemoveTag,
  onUpdateDraft,
  onClose,
  onKeepDraft,
  onStatusChange,
  onConfirm,
  onCoverUpload
}) => {
  const coverInputRef = React.useRef<HTMLInputElement>(null);
  const dialogRef = React.useRef<HTMLDivElement>(null);
  const closeRef = React.useRef(onClose);
  React.useLayoutEffect(() => { closeRef.current = onClose; }, [onClose]);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const errorRef = React.useRef<HTMLParagraphElement>(null);
  const coverUrlInputRef = React.useRef<HTMLInputElement>(null);
  const [coverUrlOpen, setCoverUrlOpen] = React.useState(false);
  const [showPassed, setShowPassed] = React.useState(false);
  const [seoOpen, setSeoOpen] = React.useState(false);
  // The past-schedule check compares with the current time. Keep it current
  // while the sheet is open, or a schedule that just passed would still read
  // as ready while saving refuses it.
  const [now, setNow] = React.useState(() => Date.now());
  // A layout effect: the sheet's first frame already uses the current time.
  React.useLayoutEffect(() => {
    if (!open || status !== 'scheduled') return;
    const scheduled = Date.parse(draft.scheduledAt ?? '');
    let timer: number | undefined;
    const refresh = () => {
      const current = Date.now();
      setNow(current);
      // Check again the moment the schedule passes. Timers run on their own
      // clock, so one can fire before the wall clock gets there (a clock
      // set back): then wait the rest.
      window.clearTimeout(timer);
      const delay = scheduled - current + 1;
      timer = delay > 0 && delay < 2 ** 31 ? window.setTimeout(refresh, delay) : undefined;
    };
    refresh();
    // Also every 15 seconds, and when the tab shows again (timers sleep
    // while it is hidden), for a clock set forward or a sleeping device.
    const interval = window.setInterval(refresh, 15_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [draft.scheduledAt, open, status]);
  const effectiveDraft = React.useMemo(() => (
    draft.summary.trim() ? draft : { ...draft, summary: suggestedSummary }
  ), [draft, suggestedSummary]);
  const qualityAudit = React.useMemo(() => (
    open
      ? auditPostQuality(effectiveDraft, status, { slugTaken, savedScheduledAt, now })
      : { items: [], warningCount: 0, requiredCount: 0 }
  ), [effectiveDraft, now, open, savedScheduledAt, slugTaken, status]);

  React.useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusAnimationFrame = window.requestAnimationFrame(() => {
      dialogRef.current?.focus({ preventScroll: true });
      if (contentRef.current) contentRef.current.scrollTop = 0;
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) {
        event.preventDefault();
        closeRef.current(true);
        return;
      }

      const dialog = dialogRef.current;
      if (event.key !== 'Tab' || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
        'summary, button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )).filter(element => element.tabIndex >= 0 && element.getClientRects().length > 0);
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (document.activeElement === dialog || !dialog.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusAnimationFrame);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [open]);

  React.useEffect(() => {
    if (open && error) errorRef.current?.focus({ preventScroll: true });
  }, [error, open]);

  React.useEffect(() => {
    if (open) return;
    setCoverUrlOpen(false);
    setSeoOpen(false);
    setShowPassed(false);
  }, [open]);

  React.useEffect(() => {
    if (coverUrlOpen) coverUrlInputRef.current?.focus();
  }, [coverUrlOpen]);

  if (!open) return null;

  const checks = qualityAudit.items.slice().sort((a, b) => {
    const order = { required: 0, warning: 1, pass: 2 };
    return order[a.status] - order[b.status];
  });
  const isPrivate = status === 'draft';
  const isScheduled = status === 'scheduled';
  const slug = slugify(draft.slug.trim() || draft.title.trim());
  const postUrl = resolvePostUrl(slug);
  const summaryLength = Array.from(effectiveDraft.summary.trim()).length;
  const summaryNeedsWork = !isPrivate && (
    summaryLength < SEO_DESCRIPTION_MIN_LENGTH
    || summaryLength > SEO_DESCRIPTION_MAX_LENGTH
  );
  const summaryGuidance = summaryLength < SEO_DESCRIPTION_MIN_LENGTH
    ? '글 목록 요약으로 쓰기에는 짧습니다.'
    : summaryLength > SEO_DESCRIPTION_MAX_LENGTH
      ? '글 목록 요약으로 쓰기에는 깁니다.'
      : '글 목록 요약으로 사용됩니다.';
  const effectiveSeo = getEffectiveSeoMetadata(effectiveDraft);
  const seoTitleLength = effectiveSeo.titleLength;
  const seoTitleNeedsWork = seoTitleLength > SEO_TITLE_MAX_LENGTH;
  const seoDescriptionLength = effectiveSeo.descriptionLength;
  const seoDescriptionNeedsWork = seoDescriptionLength < SEO_DESCRIPTION_MIN_LENGTH
    || seoDescriptionLength > SEO_DESCRIPTION_MAX_LENGTH;
  const seoCustomized = [draft.seoTitle, draft.seoDescription, draft.seoOgImage, draft.seoCanonicalUrl, draft.seoKeywords]
    .some(value => value.trim());
  const seoFieldClass = 'w-full rounded-lg border border-[color:var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-sm text-[var(--text)] outline-none transition focus:border-[color:var(--accent)]';
  const seoLabelClass = 'text-[11px] font-semibold text-[var(--text-muted)]';
  const confirmLabel = saving
    ? '저장 중...'
    : isPrivate
      ? '비공개 저장'
      : isScheduled
        ? '예약 저장'
        : '공개 발행';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/20 px-2 sm:px-4"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose(true);
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="publish-dialog-title"
        tabIndex={-1}
        className="publish-sheet flex max-h-[100dvh] w-full max-w-[820px] flex-col overflow-hidden rounded-t-xl border border-b-0 border-[color:var(--border)] bg-[var(--surface)] outline-none sm:max-h-[calc(100dvh-3rem)]"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[color:var(--border)] px-4 py-3 sm:px-6 sm:py-4">
          <h2 id="publish-dialog-title" className="text-sm font-semibold text-[var(--text)]">발행 설정</h2>
          <button type="button" className="min-h-9 rounded-md bg-[var(--accent-soft)] px-3 text-xs font-semibold text-[var(--accent-strong)]"
            onClick={() => {
              const heading = document.getElementById('publish-quality-title');
              heading?.focus({ preventScroll: true });
              heading?.scrollIntoView({ block: 'start' });
            }}>발행 전 점검 · {qualityAudit.requiredCount ? '필수 ' + qualityAudit.requiredCount + '개' : qualityAudit.warningCount ? '권장 ' + qualityAudit.warningCount + '개' : '완료'} ↓</button>
        </div>

        <div ref={contentRef} data-testid="publish-dialog-content" className="min-h-0 overflow-y-auto overscroll-contain">
          <div className="publish-fields px-4 py-4 sm:px-6">
            <p className="truncate text-xl font-semibold text-[var(--text)]">
              {draft.title.trim() || '제목 없음'}
            </p>
            <section aria-labelledby="publish-basic">
              <h3 id="publish-basic">기본 설정</h3>
              <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center border-b border-[color:var(--border)] py-5 text-sm">
                <span className="font-semibold text-[var(--text)]">상태</span>
                <div className="flex flex-wrap items-center gap-4 text-sm text-[var(--text-muted)]">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="radio"
                      checked={status === 'published'}
                      onChange={() => onStatusChange('published')}
                    />
                    공개
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="radio"
                      checked={isScheduled}
                      onChange={() => onStatusChange('scheduled')}
                    />
                    예약
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[var(--text)]">
                    <input
                      type="radio"
                      checked={isPrivate}
                      onChange={() => onStatusChange('draft')}
                    />
                    비공개
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center border-b border-[color:var(--border)] py-3 text-sm">
                <span className="font-semibold text-[var(--text-muted)]">카테고리</span>
                <CategoryPicker
                  categoryTree={categoryTree}
                  value={draft.category || DEFAULT_CATEGORY}
                  onChange={(category) => onUpdateDraft({ category })}
                  defaultOptionLabel={DEFAULT_CATEGORY}
                  recentStorageKey="hamlog:admin:editor-categories"
                  triggerClassName="flex h-9 w-full items-center justify-between border border-[color:var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--text)] transition hover:border-[color:var(--accent)]"
                  panelClassName="absolute left-0 top-full z-[60] mt-2 w-full min-w-[280px] border border-[color:var(--border)] bg-[var(--surface)] p-4"
                />
              </div>

              <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center border-b border-[color:var(--border)] py-3 text-sm">
                <span className="font-semibold text-[var(--text-muted)]">발행일</span>
                <input
                  type="date" aria-label="발행일"
                  disabled={isScheduled}
                  value={isScheduled && Number.isFinite(Date.parse(draft.scheduledAt))
                    ? formatSiteDate(Date.parse(draft.scheduledAt)) : draft.publishedAt}
                  onChange={event => onUpdateDraft({ publishedAt: event.target.value })}
                  className="h-9 w-full border border-transparent bg-transparent text-sm text-[var(--text)] outline-none transition focus:border-[color:var(--border)] focus:px-2"
                />
              </div>

              {isScheduled && (
                <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center border-b border-[color:var(--border)] py-3 text-sm">
                  <span className="font-semibold text-[var(--text-muted)]">예약일</span>
                  <input
                    aria-label="예약일" type="datetime-local"
                    value={draft.scheduledAt}
                    onChange={event => onUpdateDraft({ scheduledAt: event.target.value })}
                    className="h-9 w-full border border-transparent bg-transparent text-sm text-[var(--text)] outline-none transition focus:border-[color:var(--border)] focus:px-2"
                  />
                  <p className="col-span-2 mt-1 text-xs text-[var(--text-muted)]">
                    입력 기준 {Intl.DateTimeFormat().resolvedOptions().timeZone}
                    {Number.isFinite(Date.parse(draft.scheduledAt)) && <> · 사이트 공개 {new Date(draft.scheduledAt).toLocaleString('ko-KR', {
                      timeZone: getSiteTimeZone(), dateStyle: 'medium', timeStyle: 'short'
                    })} ({getSiteTimeZone()})</>}
                  </p>
                </div>
              )}
            </section>
            <section aria-labelledby="publish-content">
              <h3 id="publish-content">콘텐츠 설정</h3>
              <div className="grid grid-cols-[64px_minmax(0,1fr)] border-b border-[color:var(--border)] py-3 text-sm">
                <span className="pt-2 font-semibold text-[var(--text-muted)]">요약</span>
                <textarea
                  value={draft.summary}
                  onChange={event => onUpdateDraft({ summary: event.target.value })}
                  rows={2}
                  aria-label="글 목록 요약"
                  placeholder="목록과 검색 결과에서 글의 핵심을 설명하는 구체적인 1~2문장"
                  aria-describedby="publish-summary-guidance"
                  className="w-full resize-none border border-transparent bg-transparent px-0 py-2 text-sm text-[var(--text)] outline-none transition placeholder:text-[var(--text-muted)] focus:border-[color:var(--border)] focus:px-2"
                />
                <p
                  id="publish-summary-guidance"
                  className={`col-start-2 flex justify-between gap-3 pb-1 text-[11px] ${summaryNeedsWork ? 'text-amber-700 dark:text-amber-300' : 'text-[var(--text-muted)]'}`}
                >
                  <span className="min-w-0 [overflow-wrap:anywhere]">{!draft.summary.trim() && suggestedSummary ? (
                    <><strong className="text-[var(--accent-strong)]">자동 요약</strong> {suggestedSummary}</>
                  ) : summaryNeedsWork
                    ? summaryGuidance
                    : draft.seoDescription.trim()
                      ? '글 목록 요약으로 사용됩니다.'
                      : '글 목록과 검색 설명 기본값으로 사용됩니다.'}</span>
                  <span className="shrink-0">{summaryLength}자</span>
                </p>
              </div>

              <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center border-b border-[color:var(--border)] py-3 text-sm">
                <span className="font-semibold text-[var(--text-muted)]">태그</span>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {draft.tags.map(tag => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onRemoveTag(tag)}
                      className="text-xs text-[var(--text-muted)] transition hover:text-red-500 dark:hover:text-red-300"
                      title="태그 삭제"
                    >
                      #{tag}
                    </button>
                  ))}
                  <input
                    aria-label="발행 태그"
                    value={tagInput}
                    onChange={event => onTagInputChange(event.target.value)}
                    onKeyDown={onTagKeyDown}
                    onBlur={onTagBlur}
                    placeholder="#태그입력"
                    className="min-w-[120px] flex-1 bg-transparent text-xs text-[var(--text-muted)] outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-y-2 py-3 text-sm">
                <span className="font-semibold text-[var(--text-muted)]">대표 이미지</span>
                <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
                  <button
                    type="button"
                    disabled={saving || uploading}
                    onClick={() => coverInputRef.current?.click()}
                    className="flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-md border border-[color:var(--border)] bg-[var(--surface-muted)] text-sm text-[var(--text-muted)] transition hover:border-[color:var(--accent)] hover:text-[var(--accent-strong)]"
                  >
                    {draft.cover ? (
                      <img src={draft.cover} alt="대표 이미지" className="h-full w-full object-cover" />
                    ) : (
                      <span>대표이미지 추가</span>
                    )}
                  </button>
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={event => {
                      const file = event.target.files?.[0];
                      if (file) {
                        void onCoverUpload?.(file);
                      }
                      event.target.value = '';
                    }}
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                    <button
                      type="button"
                      disabled={uploading || saving}
                      onClick={() => setCoverUrlOpen(current => !current)}
                      aria-expanded={coverUrlOpen}
                      aria-controls="publish-cover-url"
                      className="underline decoration-[color:var(--border-strong)] underline-offset-4 transition-colors hover:text-[var(--text)]"
                    >
                      주소로 넣기
                    </button>
                    {draft.cover && (
                      <button
                        type="button"
                        disabled={uploading || saving}
                        onClick={() => {
                          onUpdateDraft({ cover: '' });
                          setCoverUrlOpen(false);
                        }}
                        className="underline decoration-[color:var(--border-strong)] underline-offset-4 transition-colors hover:text-red-500 dark:hover:text-red-300"
                      >
                        대표 이미지 지우기
                      </button>
                    )}
                  </div>
                  {coverUrlOpen && (
                    <input
                      disabled={uploading || saving}
                      id="publish-cover-url"
                      ref={coverUrlInputRef}
                      value={draft.cover}
                      onChange={event => onUpdateDraft({ cover: event.target.value })}
                      placeholder="https://..."
                      aria-label="대표 이미지 주소"
                      className="w-full rounded-lg border border-[color:var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-xs text-[var(--text)] outline-none transition focus:border-[color:var(--accent)]"
                    />
                  )}
                </div>
              </div>
            </section>
            <details className="publish-advanced">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 py-3">
                <span className="font-bold">고급 설정</span>
                <span className="text-xs text-[var(--text-muted)]">URL · 시리즈 · 추천글 · 검색 노출</span>
              </summary>
              <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center border-b border-[color:var(--border)] py-3 text-sm">
                <span className="font-semibold text-[var(--text-muted)]">URL</span>
                <div className="min-w-0">
                  <input
                    value={draft.slug}
                    onChange={event => onUpdateDraft({ slug: event.target.value })}
                    placeholder={slug}
                    aria-label="글 URL"
                    className="h-8 w-full border border-transparent bg-transparent text-sm text-[var(--text)] outline-none transition placeholder:text-[var(--text-muted)] focus:border-[color:var(--border)] focus:px-2"
                  />
                  <p className="truncate text-[11px] text-[var(--text-muted)]">{postUrl}</p>
                </div>
              </div>
              <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center border-b border-[color:var(--border)] py-3 text-sm">
                <label htmlFor="publish-series" className="font-semibold text-[var(--text-muted)]">시리즈</label>
                <div className="min-w-0">
                  <input id="publish-series" list="known-series" placeholder="선택하거나 새 이름 입력"
                    className={seoFieldClass} value={draft.series}
                    onChange={e => onUpdateDraft({ series: e.target.value, seriesOrder: '' })} />
                  <datalist id="known-series">{seriesNames.map(name => <option key={name} value={name} />)}</datalist>
                  {draft.series.trim() && <label className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    시리즈 순서
                    <input type="number" min="1" step="1" placeholder="발행일순" className="w-24 rounded border border-[color:var(--border)] bg-transparent p-2"
                      aria-label="시리즈 순서" value={draft.seriesOrder} onChange={e => onUpdateDraft({ seriesOrder: e.target.value })} />
                    <span className="text-[var(--text-muted)]">번호가 있는 글부터 표시합니다.</span>
                  </label>}
                </div>
              </div>

              <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center border-b border-[color:var(--border)] py-3 text-sm">
                <span className="font-semibold text-[var(--text-muted)]">옵션</span>
                <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-muted)]">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={draft.featured}
                      onChange={event => onUpdateDraft({ featured: event.target.checked })}
                    />
                    추천글
                  </label>
                  <span>메인에 최근 발행순으로 최대 3편 표시됩니다. 인기글은 조회수로 정해집니다.</span>
                </div>
              </div>

              <div className="py-1 text-sm">
                <button
                  type="button"
                  onClick={() => setSeoOpen(current => !current)}
                  aria-expanded={seoOpen}
                  aria-controls="publish-seo-fields"
                  className="flex min-h-11 w-full items-center gap-3 text-left"
                >
                  <span className="font-semibold text-[var(--text-muted)]">검색 노출</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-[var(--text-muted)]">
                    {seoCustomized ? '직접 설정함' : '제목·설명·대표 주소 (비워 두면 글 내용을 사용)'}
                  </span>
                  <ChevronDown size={15} aria-hidden="true" className={`shrink-0 text-[var(--text-muted)] transition-transform ${seoOpen ? 'rotate-180' : ''}`} />
                </button>
                {seoOpen && (
                  <div id="publish-seo-fields" className="space-y-3 pb-3 pt-1">
                    <div className="space-y-1">
                      <label htmlFor="publish-seo-title" className={seoLabelClass}>SEO 제목</label>
                      <input
                        id="publish-seo-title"
                        value={draft.seoTitle}
                        onChange={event => onUpdateDraft({ seoTitle: event.target.value })}
                        placeholder="검색 결과 제목"
                        aria-describedby="seo-title-guidance"
                        className={seoFieldClass}
                      />
                      <p
                        id="seo-title-guidance"
                        className={`flex justify-between gap-3 text-[11px] ${seoTitleNeedsWork ? 'text-amber-700 dark:text-amber-300' : 'text-[var(--text-muted)]'}`}
                      >
                        <span>{seoTitleNeedsWork
                          ? `${SEO_TITLE_MAX_LENGTH}자 이내를 권장합니다.`
                          : draft.seoTitle.trim()
                            ? '검색 전용 제목을 사용합니다.'
                            : '비워두면 글 제목을 사용합니다.'}</span>
                        <span>{seoTitleLength}자</span>
                      </p>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="publish-seo-description" className={seoLabelClass}>설명</label>
                      <textarea
                        id="publish-seo-description"
                        value={draft.seoDescription}
                        onChange={event => onUpdateDraft({ seoDescription: event.target.value })}
                        rows={3}
                        placeholder="검색자가 글의 답과 범위를 이해할 수 있는 구체적인 1~2문장"
                        aria-describedby="seo-description-guidance"
                        className={seoFieldClass}
                      />
                      <p
                        id="seo-description-guidance"
                        className={`flex justify-between gap-3 text-[11px] ${seoDescriptionNeedsWork ? 'text-amber-700 dark:text-amber-300' : 'text-[var(--text-muted)]'}`}
                      >
                        <span>
                          {seoDescriptionLength > SEO_DESCRIPTION_MAX_LENGTH
                            ? `${SEO_DESCRIPTION_MAX_LENGTH}자 이내를 권장합니다.`
                            : draft.seoDescription.trim()
                              ? (seoDescriptionNeedsWork ? '조금 더 구체적인 설명을 권장합니다.' : '검색 전용 설명을 사용합니다.')
                              : (seoDescriptionNeedsWork ? '대체할 글 요약도 더 구체적으로 작성해 주세요.' : '비워두면 글 요약을 사용합니다.')}
                        </span>
                        <span>{seoDescriptionLength}자</span>
                      </p>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="publish-seo-og-image" className={seoLabelClass}>OG 이미지</label>
                      <input
                        id="publish-seo-og-image"
                        value={draft.seoOgImage}
                        onChange={event => onUpdateDraft({ seoOgImage: event.target.value })}
                        placeholder="https://..."
                        className={seoFieldClass}
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="publish-seo-canonical" className={seoLabelClass}>Canonical URL</label>
                      <input
                        id="publish-seo-canonical"
                        value={draft.seoCanonicalUrl}
                        onChange={event => onUpdateDraft({ seoCanonicalUrl: event.target.value })}
                        placeholder="https://example.com/posts/slug"
                        className={seoFieldClass}
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="publish-seo-keywords" className={seoLabelClass}>키워드 (선택)</label>
                      <input
                        id="publish-seo-keywords"
                        value={draft.seoKeywords}
                        onChange={event => onUpdateDraft({ seoKeywords: event.target.value })}
                        placeholder="react, vite, cms"
                        className={seoFieldClass}
                      />
                      <p className="text-[11px] text-[var(--text-muted)]">
                        필수 항목이 아니며 글 태그와 중복될 수 있습니다.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </details>
          </div>
          <section
            aria-labelledby="publish-quality-title"
            className="mx-4 mb-5 border border-[color:var(--border)] bg-[var(--surface-muted)] p-4 sm:mx-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 id="publish-quality-title" tabIndex={-1} className="text-sm font-semibold text-[var(--text)]">
                  발행 전 점검
                </h3>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
                  필수 항목은 저장할 때 적용되며 권장 항목은 발행을 막지 않습니다.
                </p>
              </div>
              <span
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  qualityAudit.requiredCount > 0
                    ? 'bg-red-100 dark:bg-red-400/10 text-red-700 dark:text-red-300'
                    : qualityAudit.warningCount > 0
                      ? 'bg-amber-100 dark:bg-amber-400/10 text-amber-800 dark:text-amber-300'
                      : 'bg-emerald-100 dark:bg-emerald-400/10 text-emerald-800 dark:text-emerald-300'
                }`}
                aria-live="polite"
              >
                {qualityAudit.requiredCount > 0
                  ? `${qualityAudit.requiredCount}개 필수 확인`
                  : qualityAudit.warningCount > 0
                    ? `${qualityAudit.warningCount}개 확인 권장`
                    : '발행 준비 완료'}
              </span>
            </div>

            {qualityAudit.items.some(item => item.status === 'pass') && (
              <button type="button" aria-expanded={showPassed} aria-controls="publish-checks"
                className="mt-2 min-h-8 text-xs font-semibold underline underline-offset-4"
                onClick={() => setShowPassed(value => !value)}>
                {showPassed ? '완료 항목 숨기기' : '완료 항목 보기'}
              </button>
            )}
            <ul id="publish-checks" className="mt-2 grid gap-2 sm:grid-cols-2">
              {checks.map(item => {
                if (item.status === 'pass' && !showPassed) return null;
                const warning = item.status === 'warning';
                const required = item.status === 'required';
                return (
                  <li
                    key={item.id}
                    data-quality-id={item.id}
                    className="flex min-w-0 items-start gap-2 border-t border-[color:var(--border)] pt-2"
                  >
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                        required
                          ? 'bg-red-100 dark:bg-red-400/10 text-red-700 dark:text-red-300'
                          : warning
                            ? 'bg-amber-100 dark:bg-amber-400/10 text-amber-800 dark:text-amber-300'
                            : 'bg-emerald-100 dark:bg-emerald-400/10 text-emerald-700 dark:text-emerald-300'
                      }`}
                      aria-hidden="true"
                    >
                      {required || warning ? <AlertTriangle size={10} /> : <Check size={10} />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-[var(--text)]">
                        {required ? '필수 · ' : warning ? '권장 · ' : '완료 · '}{item.label}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-relaxed text-[var(--text-muted)]">
                        {item.detail}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <div className="shrink-0 border-t border-[color:var(--border)] bg-[var(--surface)] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
          {editingLive && (
            <p className="mb-2 text-center text-xs text-[var(--text-muted)]">
              {isPrivate ? '현재 글을 비공개로 전환합니다.' : isScheduled
                ? '예약 설정과 본문을 함께 변경합니다. 미래 시각으로 설정하면 예약일까지 공개되지 않습니다.'
                : '공개 발행을 누르면 현재 편집 내용이 독자에게 바로 보입니다.'}
            </p>
          )}
          {error && (
            <p
              ref={errorRef}
              role="alert"
              tabIndex={-1}
              className="mb-2 max-h-[20dvh] overflow-y-auto break-words rounded border border-[color:var(--danger)] bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]"
            >
              {error}
            </p>
          )}
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={() => onClose()}
              disabled={saving || uploading}
              className="min-h-11 min-w-0 flex-1 rounded-full border border-[color:var(--border)] px-3 text-sm text-[var(--text)] transition hover:bg-[var(--surface-muted)] disabled:opacity-50 sm:min-w-20 sm:flex-none sm:px-6"
            >
              취소
            </button>
            {draft.status === status && (
              <button type="button" disabled={saving || uploading} onClick={onKeepDraft}
                title="서버에 저장하지 않고 편집기에만 적용합니다."
                className="min-h-11 shrink-0 px-1 text-xs font-semibold text-[var(--accent-strong)] hover:underline disabled:opacity-50 sm:px-3">
                편집기에 적용
              </button>
            )}
            <button
              type="button"
              onClick={() => void onConfirm()}
              disabled={saving || uploading}
              className="min-h-11 min-w-0 flex-1 rounded-full bg-[var(--accent)] dark:bg-[var(--text)] px-3 text-sm font-semibold text-[var(--on-accent)] dark:text-[var(--bg)] transition hover:opacity-90 disabled:opacity-50 sm:min-w-36 sm:flex-none sm:px-7"
            >
              {uploading ? '이미지 업로드 중…' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PublishDialog;
