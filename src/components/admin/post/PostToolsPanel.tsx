import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import type { PostDraft } from '../../../types/admin';
import type { PostRevision } from '../../../data/blogData';
import PostRevisionHistory from './PostRevisionHistory';
import { POST_TOOL_LABELS, type PostTool } from './postTools';
import { TableOfContents } from '../../TableOfContents';
import type { TocItem } from '../../TableOfContents';
import { collectCleanupProtectedFilenames, collectUploadFilenames } from '../../../utils/uploadReferences';
import {
  deleteUnusedUploads,
  fetchUnusedUploads,
  type UploadFileInfo,
  type UnusedUploadsResponse
} from '../../../api/uploadApi';

const POST_TOOL_DESCRIPTIONS: Record<PostTool, string> = {
  toc: '문서 구조를 보면서 원하는 제목으로 빠르게 이동합니다.',
  revisions: '전체 저장 이력을 조회하고 현재 편집본과 비교한 뒤 복구합니다.',
  cleanup: '저장된 글·리비전·프로필과 이 브라우저의 작성 중인 글·임시 저장본에 쓰인 이미지를 보호합니다. 최근 24시간 업로드는 정리하지 않습니다.'
};

interface PostToolsPanelProps {
  tool: PostTool;
  activeId: string | null;
  draft: PostDraft;
  revisions: PostRevision[];
  revisionsLoading?: boolean;
  restoringRevisionId?: string | null;
  onRestoreRevision: (revisionId: string) => void;
  tocItems: TocItem[];
  onTocLinkClick: (id: string) => void;
  onClose: () => void;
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

const PostToolsPanel: React.FC<PostToolsPanelProps> = ({
  tool,
  activeId,
  draft,
  revisions,
  revisionsLoading,
  restoringRevisionId,
  onRestoreRevision,
  tocItems,
  onTocLinkClick,
  onClose
}) => {
  const headingRef = useRef<HTMLHeadingElement>(null);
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

  // The panel sits above the writing column on small screens, so opening a
  // tool from the menu has to bring it into view.
  useEffect(() => {
    headingRef.current?.focus();
  }, [tool]);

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
    <aside
      id="post-tools-panel"
      aria-labelledby="post-tools-panel-title"
      className="min-w-0 scroll-mt-[calc(var(--admin-header-offset)+var(--admin-post-command-offset)+0.75rem)] self-start border-b border-[color:var(--border)] pb-4 pt-3 lg:sticky lg:top-[calc(var(--admin-header-offset)+var(--admin-post-command-offset)+0.75rem)] lg:max-h-[calc(100vh-var(--admin-header-offset)-var(--admin-post-command-offset)-var(--admin-post-action-offset)-1.5rem)] lg:overflow-y-auto lg:border-b-0 lg:pb-0 lg:pr-1"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="post-tools-panel-title"
            ref={headingRef}
            tabIndex={-1}
            className="scroll-mt-[calc(var(--admin-header-offset)+var(--admin-post-command-offset)+0.75rem)] text-sm font-semibold text-[var(--text)] outline-none"
          >
            {POST_TOOL_LABELS[tool]}
            {tool === 'revisions' && activeId && (
              <span className="ml-2 text-[11px] font-normal tabular-nums text-[var(--text-muted)]">
                {revisions.length}개
              </span>
            )}
          </h2>
          <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">{POST_TOOL_DESCRIPTIONS[tool]}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={`${POST_TOOL_LABELS[tool]} 닫기`}
          title="닫기"
          className="-mr-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
        >
          <X size={15} />
        </button>
      </div>

      <div className="mt-4">
        {tool === 'toc' && (
          tocItems.length > 0 ? (
            <TableOfContents
              tocItems={tocItems}
              onLinkClick={onTocLinkClick}
              className="[&>h2]:hidden"
            />
          ) : (
            <p className="text-xs text-[var(--text-muted)]">본문에 제목(H2·H3)을 넣으면 목차가 만들어집니다.</p>
          )
        )}

        {tool === 'revisions' && (
          !activeId ? (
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
          )
        )}

        {tool === 'cleanup' && (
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
        )}
      </div>
    </aside>
  );
};

export default PostToolsPanel;
