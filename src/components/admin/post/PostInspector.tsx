import React, { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { PostDraft } from '../../../types/admin';
import type { CategoryTreeResult } from '../../../utils/categoryTree';
import type { PostRevision } from '../../../data/blogData';
import { PostMetadata } from '../PostMetadata';
import PostInspectorSection from './PostInspectorSection';
import PostRevisionHistory from './PostRevisionHistory';
import { TableOfContents } from '../../TableOfContents';
import type { TocItem } from '../../TableOfContents';
import { collectCleanupProtectedFilenames, collectUploadFilenames } from '../../../utils/uploadReferences';
import {
  getEffectiveSeoMetadata,
  SEO_DESCRIPTION_MAX_LENGTH,
  SEO_DESCRIPTION_MIN_LENGTH,
  SEO_TITLE_MAX_LENGTH
} from '../../../utils/postQuality';
import {
  deleteUnusedUploads,
  fetchUnusedUploads,
  type UploadFileInfo,
  type UnusedUploadsResponse
} from '../../../api/uploadApi';

interface PostInspectorProps {
  embedded?: boolean;
  activeId: string | null;
  draft: PostDraft;
  categoryTree: CategoryTreeResult;
  revisions: PostRevision[];
  revisionsLoading?: boolean;
  restoringRevisionId?: string | null;
  contentStats: { chars: number; words: number };
  tagInput: string;
  onTagInputChange: (value: string) => void;
  onTagKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onTagBlur: () => void;
  onRemoveTag: (tag: string) => void;
  onUpdateDraft: (patch: Partial<PostDraft>) => void;
  onCoverUpload?: (file: File) => Promise<void>;
  onRestoreRevision: (revisionId: string) => void;
  tocItems: TocItem[];
  onTocLinkClick: (id: string) => void;
}

const StatCard = ({ label, value }: { label: string; value: ReactNode }) => (
  <div>
    <p className="text-[11px] text-[var(--text-muted)]">
      {label}
    </p>
    <p className="mt-0.5 text-base font-semibold tabular-nums text-[var(--text)]">{value}</p>
  </div>
);

const formatBytes = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / (1024 ** exponent);
  return `${value.toFixed(value >= 10 || exponent === 0 ? 0 : 1)} ${units[exponent]}`;
};

const PostInspector: React.FC<PostInspectorProps> = ({
  embedded = false,
  activeId,
  draft,
  categoryTree,
  revisions,
  revisionsLoading,
  restoringRevisionId,
  contentStats,
  tagInput,
  onTagInputChange,
  onTagKeyDown,
  onTagBlur,
  onRemoveTag,
  onUpdateDraft,
  onCoverUpload,
  onRestoreRevision,
  tocItems,
  onTocLinkClick
}) => {
  const [unusedUploads, setUnusedUploads] = useState<UnusedUploadsResponse | null>(null);
  const [selectedUploads, setSelectedUploads] = useState<Set<string>>(() => new Set());
  const [uploadCleanupLoading, setUploadCleanupLoading] = useState(false);
  const [uploadCleanupNotice, setUploadCleanupNotice] = useState('');
  // A scan can finish after further typing. Never offer images now in the
  // current draft even when they appeared unused in the earlier response.
  const cleanupCandidates = useMemo(() => {
    if (!unusedUploads) return [];
    const draftReferences = new Set(collectUploadFilenames(draft));
    return unusedUploads.unused.filter(file => !draftReferences.has(file.filename));
  }, [draft, unusedUploads]);
  const selectedCandidates = cleanupCandidates.filter(file => selectedUploads.has(file.filename));
  const effectiveSeo = getEffectiveSeoMetadata(draft);
  const seoTitleLength = effectiveSeo.titleLength;
  const seoTitleNeedsWork = seoTitleLength > SEO_TITLE_MAX_LENGTH;
  const seoDescriptionLength = effectiveSeo.descriptionLength;
  const seoDescriptionNeedsWork = seoDescriptionLength < SEO_DESCRIPTION_MIN_LENGTH
    || seoDescriptionLength > SEO_DESCRIPTION_MAX_LENGTH;

  const loadUnusedUploads = async () => {
    setUploadCleanupLoading(true);
    setUploadCleanupNotice('');
    setUnusedUploads(null);
    setSelectedUploads(new Set());

    try {
      const response = await fetchUnusedUploads(collectCleanupProtectedFilenames(draft));
      setUnusedUploads(response);
      setUploadCleanupNotice(
        response.unused.length > 0
          ? `미사용 이미지 ${response.unused.length}개를 찾았습니다.`
          : '정리할 미사용 이미지가 없습니다.'
      );
    } catch (error) {
      setUploadCleanupNotice(error instanceof Error
        ? error.message
        : '미사용 이미지를 확인하지 못했습니다.');
    } finally {
      setUploadCleanupLoading(false);
    }
  };

  const toggleSelectedUpload = (filename: string) => {
    setSelectedUploads(current => {
      const next = new Set(current);
      if (next.has(filename)) {
        next.delete(filename);
      } else {
        next.add(filename);
      }
      return next;
    });
  };

  const handleDeleteUnusedUploads = async () => {
    if (!unusedUploads || selectedCandidates.length === 0) return;
    const confirmed = window.confirm(
      `선택한 미사용 이미지 ${selectedCandidates.length}개를 영구 삭제할까요?\n다른 기기에서 작성 중인 글에 사용하지 않는 이미지인지 확인해 주세요.`
    );
    if (!confirmed) return;

    setUploadCleanupLoading(true);
    setUploadCleanupNotice('');

    try {
      const protectedFilenames = collectCleanupProtectedFilenames(draft);
      const protectedNames = new Set(protectedFilenames);
      const filenames = selectedCandidates
        .map(file => file.filename)
        .filter(filename => !protectedNames.has(filename));
      if (filenames.length === 0) {
        setSelectedUploads(new Set());
        setUploadCleanupNotice('선택한 이미지가 작성 중인 글이나 임시 저장본에 사용되어 보호했습니다.');
        return;
      }
      const response = await deleteUnusedUploads(filenames, protectedFilenames);
      setUnusedUploads(current => current
        ? {
          ...current,
          totalFiles: current.totalFiles - response.deleted.length,
          totalBytes: Math.max(0, current.totalBytes - response.deletedBytes),
          unused: response.remainingUnused,
          unusedBytes: response.remainingUnused.reduce((sum, file) => sum + file.size, 0)
        }
        : null);
      setSelectedUploads(new Set());
      setUploadCleanupNotice(
        `${response.deleted.length}개 이미지(${formatBytes(response.deletedBytes)})를 삭제했습니다.`
      );
    } catch (error) {
      setUploadCleanupNotice(error instanceof Error
        ? error.message
        : '미사용 이미지를 삭제하지 못했습니다.');
    } finally {
      setUploadCleanupLoading(false);
    }
  };

  const renderUploadCleanupRow = (file: UploadFileInfo) => (
    <label
      key={file.filename}
      className="flex items-center gap-3 rounded-md p-1.5 transition-colors hover:bg-[var(--surface-muted)]"
    >
      <input
        type="checkbox"
        checked={selectedUploads.has(file.filename)}
        disabled={uploadCleanupLoading}
        onChange={() => toggleSelectedUpload(file.filename)}
        className="h-4 w-4"
      />
      <img
        src={file.url}
        alt=""
        className="h-12 w-12 shrink-0 rounded object-cover"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium text-[var(--text)]">
          {file.filename}
        </span>
        <span className="text-[11px] text-[var(--text-muted)]">
          {formatBytes(file.size)}
        </span>
      </span>
    </label>
  );

  return (
    <aside className={embedded
      ? 'space-y-4'
      : 'min-w-0 space-y-4 self-start lg:pt-3 lg:sticky lg:top-[calc(var(--admin-header-offset)+var(--admin-post-command-offset)+0.75rem)] lg:max-h-[calc(100vh-var(--admin-header-offset)-var(--admin-post-command-offset)-1.5rem)] lg:overflow-y-auto lg:pr-1'}>
      <PostInspectorSection
        title="발행과 메타"
        description="카테고리, 일정, 대표 이미지, 요약을 이 패널에서 관리합니다."
        collapsible
        defaultOpen
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="상태" value={draft.status === 'draft' ? '초안' : draft.status === 'scheduled' ? '예약' : '발행'} />
            <StatCard label="대표 이미지" value={draft.cover ? '설정됨' : '없음'} />
          </div>
          {draft.cover && (
            <div className="overflow-hidden rounded-lg bg-[var(--surface-muted)]">
              <img
                src={draft.cover}
                alt="대표 이미지 미리보기"
                className="h-40 w-full object-cover"
              />
            </div>
          )}
          <PostMetadata
            draft={draft}
            updateDraft={onUpdateDraft}
            categoryTree={categoryTree}
            onCoverUpload={onCoverUpload}
            variant="inspector"
          />
        </div>
      </PostInspectorSection>

      <PostInspectorSection
        title="이미지 정리"
        description="저장된 글·리비전·프로필과 이 브라우저의 작성 중인 글·임시 저장본에 쓰인 이미지를 보호합니다. 최근 24시간 업로드는 정리하지 않습니다."
        collapsible
        defaultOpen={false}
      >
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <StatCard label="업로드" value={unusedUploads ? unusedUploads.totalFiles : '-'} />
            <StatCard label="사용 중" value={unusedUploads ? unusedUploads.referencedFiles : '-'} />
            <StatCard label="정리 가능" value={unusedUploads ? cleanupCandidates.length : '-'} />
          </div>

          {unusedUploads && unusedUploads.recentFiles > 0 && (
            <p className="text-[11px] text-[var(--text-muted)]">
              최근 {unusedUploads.gracePeriodHours}시간 이내 업로드 {unusedUploads.recentFiles}개는 삭제 유예 중입니다.
            </p>
          )}

          {uploadCleanupNotice && (
            <p className="text-xs text-[var(--text-muted)]">{uploadCleanupNotice}</p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void loadUnusedUploads()}
              disabled={uploadCleanupLoading}
              className="rounded-lg border border-[color:var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--text)] transition hover:border-[color:var(--accent)] disabled:opacity-50"
            >
              {uploadCleanupLoading ? '확인 중...' : '미사용 이미지 확인'}
            </button>
            <button
              type="button"
              onClick={() => void handleDeleteUnusedUploads()}
              disabled={uploadCleanupLoading || selectedCandidates.length === 0}
              className="rounded-lg border border-red-200 dark:border-red-400/30 px-3 py-1.5 text-xs font-semibold text-red-500 dark:text-red-300 transition hover:bg-red-50 dark:hover:bg-red-400/10 disabled:opacity-50"
            >
              선택 삭제
            </button>
          </div>

          {cleanupCandidates.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] text-[var(--text-muted)]">
                선택됨 {selectedCandidates.length}개 / {formatBytes(selectedCandidates.reduce((sum, file) => sum + file.size, 0))}
              </p>
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {cleanupCandidates.map(renderUploadCleanupRow)}
              </div>
            </div>
          )}
        </div>
      </PostInspectorSection>

      <PostInspectorSection
        title="SEO"
        description="검색/공유에 노출되는 메타데이터를 조정합니다."
        collapsible
        defaultOpen={false}
      >
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-[10px] font-semibold text-[var(--text-muted)]">
              SEO 제목
            </label>
            <input
              value={draft.seoTitle}
              onChange={(event) => onUpdateDraft({ seoTitle: event.target.value })}
              placeholder="검색 결과 제목"
              aria-describedby="seo-title-guidance"
              className="w-full rounded-lg border border-[color:var(--border)] bg-[var(--surface-muted)] px-3 py-2.5 text-sm text-[var(--text)] outline-none transition focus:border-[color:var(--accent)]"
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
            <label className="text-[10px] font-semibold text-[var(--text-muted)]">
              설명
            </label>
            <textarea
              value={draft.seoDescription}
              onChange={(event) => onUpdateDraft({ seoDescription: event.target.value })}
              rows={3}
              placeholder="검색자가 글의 답과 범위를 이해할 수 있는 구체적인 1~2문장"
              aria-describedby="seo-description-guidance"
              className="w-full rounded-lg border border-[color:var(--border)] bg-[var(--surface-muted)] px-3 py-2.5 text-sm text-[var(--text)] outline-none transition focus:border-[color:var(--accent)]"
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
            <label className="text-[10px] font-semibold text-[var(--text-muted)]">
              OG 이미지
            </label>
            <input
              value={draft.seoOgImage}
              onChange={(event) => onUpdateDraft({ seoOgImage: event.target.value })}
              placeholder="https://..."
              className="w-full rounded-lg border border-[color:var(--border)] bg-[var(--surface-muted)] px-3 py-2.5 text-sm text-[var(--text)] outline-none transition focus:border-[color:var(--accent)]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-semibold text-[var(--text-muted)]">
              Canonical URL
            </label>
            <input
              value={draft.seoCanonicalUrl}
              onChange={(event) => onUpdateDraft({ seoCanonicalUrl: event.target.value })}
              placeholder="https://example.com/posts/slug"
              className="w-full rounded-lg border border-[color:var(--border)] bg-[var(--surface-muted)] px-3 py-2.5 text-sm text-[var(--text)] outline-none transition focus:border-[color:var(--accent)]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-semibold text-[var(--text-muted)]">
              키워드 (선택)
            </label>
            <input
              value={draft.seoKeywords}
              onChange={(event) => onUpdateDraft({ seoKeywords: event.target.value })}
              placeholder="react, vite, cms"
              className="w-full rounded-lg border border-[color:var(--border)] bg-[var(--surface-muted)] px-3 py-2.5 text-sm text-[var(--text)] outline-none transition focus:border-[color:var(--accent)]"
            />
            <p className="text-[11px] text-[var(--text-muted)]">
              필수 항목이 아니며 글 태그와 중복될 수 있습니다.
            </p>
          </div>
        </div>
      </PostInspectorSection>

      <PostInspectorSection
        title="태그와 통계"
        description="태그를 정리하고 문서 분량을 확인합니다."
        collapsible
        defaultOpen={false}
      >
        <div className="grid grid-cols-2 gap-3">
          <StatCard label="문자 수" value={contentStats.chars} />
          <StatCard label="단어 수" value={contentStats.words} />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {draft.tags.map(tag => (
            <span
              key={tag}
              className="flex items-center gap-1 rounded bg-[var(--surface-muted)] px-2 py-1 text-[11px] text-[var(--text-muted)]"
            >
              #{tag}
              <button
                type="button"
                onClick={() => onRemoveTag(tag)}
                className="text-[10px] transition hover:text-red-500 dark:hover:text-red-300"
                aria-label="태그 삭제"
              >
                ×
              </button>
            </span>
          ))}
          <input
            value={tagInput}
            onChange={(event) => onTagInputChange(event.target.value)}
            onKeyDown={onTagKeyDown}
            onBlur={onTagBlur}
            placeholder="태그 입력 후 Enter"
            className="min-w-[160px] flex-1 rounded-lg border border-[color:var(--border)] bg-[var(--surface-muted)] px-4 py-2 text-xs text-[var(--text)] outline-none transition focus:border-[color:var(--accent)]"
          />
        </div>
      </PostInspectorSection>

      <PostInspectorSection
        title="리비전"
        description="전체 저장 이력을 조회하고 현재 편집본과 비교한 뒤 복구합니다."
        action={
          activeId ? (
            <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
              {revisions.length}개
            </span>
          ) : undefined
        }
        collapsible
        defaultOpen={false}
      >
        {!activeId ? (
          <p className="text-xs text-[var(--text-muted)]">글을 먼저 저장하면 리비전이 생성됩니다.</p>
        ) : revisionsLoading ? (
          <p className="text-xs text-[var(--text-muted)]">리비전을 불러오는 중입니다.</p>
        ) : revisions.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">아직 저장된 리비전이 없습니다.</p>
        ) : (
          <PostRevisionHistory
            key={activeId}
            activeId={activeId}
            draft={draft}
            revisions={revisions}
            restoringRevisionId={restoringRevisionId}
            onRestoreRevision={onRestoreRevision}
          />
        )}
      </PostInspectorSection>

      {tocItems.length > 0 && (
        <PostInspectorSection
          title="목차"
          description="문서 구조를 보면서 원하는 제목으로 빠르게 이동합니다."
        >
          <TableOfContents
            tocItems={tocItems}
            onLinkClick={onTocLinkClick}
            className=""
          />
        </PostInspectorSection>
      )}
    </aside>
  );
};

export default PostInspector;
