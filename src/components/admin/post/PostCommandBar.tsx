import React from 'react';
import { ChevronUp } from 'lucide-react';
import type { PostStatus } from '../../../data/blogData';
import type { BrowserSaveStatus } from '../../../hooks/useAutosave';

interface PostCommandBarProps {
  status: PostStatus;
  schedulePublished: boolean;
  hasEdit: boolean;
  saving: boolean;
  isDirty: boolean;
  contentStats: { chars: number; words: number; minutes: number };
  notice: string;
  onNoticeClick?: () => void;
  hasRestorableDraft?: boolean;
  autosaveLabel?: string;
  browserSaveStatus?: BrowserSaveStatus;
  browserSavedAt?: string | null;
  serverSavedAt?: string | null;
  onRestoreAutosave?: () => void;
  onDiscardAutosave?: () => void;
  onSave: () => void;
  onPublish: () => void;
}

const statusLabels: Record<PostStatus, string> = {
  draft: '초안',
  scheduled: '예약',
  published: '발행'
};

/**
 * The bar pinned to the bottom of the writing screen: where the post stands on
 * the left, the two ways to keep it (save, or finish and publish) on the right.
 */
const PostCommandBar: React.FC<PostCommandBarProps> = ({
  status,
  schedulePublished,
  hasEdit,
  saving,
  isDirty,
  contentStats,
  notice,
  onNoticeClick,
  hasRestorableDraft,
  autosaveLabel,
  browserSaveStatus = 'idle',
  browserSavedAt,
  serverSavedAt,
  onRestoreAutosave,
  onDiscardAutosave,
  onSave,
  onPublish
}) => {
  const statusLabel = schedulePublished ? '예약 발행 완료' : statusLabels[status];
  const saveLabel = status === 'draft' ? '초안 저장' : '수정 초안 저장';
  const formatSavedAt = (value?: string | null) => {
    if (!value || !Number.isFinite(Date.parse(value))) return '';
    return new Date(value).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  };
  const browserStatusLabels: Record<BrowserSaveStatus, string> = {
    idle: '브라우저: 변경 없음',
    pending: '브라우저 임시 저장 대기',
    saved: `브라우저 임시 저장됨 · ${formatSavedAt(browserSavedAt)}`,
    error: '브라우저 임시 저장 실패',
    blocked: '브라우저 복구본 확인 필요'
  };
  const compactSaveStatus = saving ? '서버 저장 중…'
    : browserSaveStatus === 'error' ? '임시 저장 실패'
      : hasRestorableDraft ? '복구본 확인 필요'
        : isDirty ? (browserSaveStatus === 'saved' ? '이 기기에 임시 저장됨' : '임시 저장 대기')
          : hasEdit ? '수정 초안 저장됨'
          : serverSavedAt ? '서버 저장됨' : '서버 미저장';

  return (
    <div data-testid="post-command-bar" className="flex w-full items-center justify-between gap-1.5 sm:gap-4">
      <div className="relative min-w-0 flex-1">
        <div
          className="flex flex-wrap items-center gap-x-2 gap-y-0 text-xs leading-5 sm:leading-6 text-[var(--text-muted)]"
        >
          <span
            aria-label={`현재 글 상태: ${statusLabel}`}
            className="font-semibold text-[var(--text)]"
            title="상태 변경은 발행 설정에서 할 수 있습니다."
          >
            {statusLabel}
          </span>
          {isDirty && hasRestorableDraft && (
            <span
              className="rounded-full bg-red-50 dark:bg-red-400/10 px-2 py-0.5 font-medium text-red-700 dark:text-red-300"
              title="임시 저장본을 복구하거나 삭제하기 전에는 지금 입력한 내용이 브라우저와 서버 어디에도 보관되지 않습니다."
            >
              입력 내용 미보관
            </span>
          )}
          <details className="min-w-0" onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
          }} onKeyDown={event => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              event.currentTarget.open = false;
              event.currentTarget.querySelector('summary')?.focus();
            }
          }}>
            <summary aria-label="저장 상태 상세" className={`flex cursor-pointer list-none items-center gap-1 rounded px-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${browserSaveStatus === 'error' ? 'text-red-600 dark:text-red-300' : ''}`}>
              <span role="status" aria-live="polite">{compactSaveStatus}{isDirty && !hasRestorableDraft && !saving && <> · <span className="font-semibold text-[var(--accent-strong)]">서버 저장 필요</span></>}</span><ChevronUp size={13} aria-hidden="true" />
            </summary>
            <div className="absolute bottom-full left-0 z-50 mb-1 w-[min(280px,calc(100vw-2rem))] space-y-2 rounded-lg border border-[color:var(--border)] bg-[var(--surface)] p-3 text-xs leading-5 shadow-lg">
              <p className="font-semibold">{contentStats.chars.toLocaleString()}자 · {contentStats.words.toLocaleString()}단어 · 읽기 약 {contentStats.minutes}분</p>
              <p data-testid="browser-save-status">{browserStatusLabels[browserSaveStatus]}</p>
              <p data-testid="server-save-status">{saving ? '서버 저장 중…' : serverSavedAt ? `서버 저장 · ${formatSavedAt(serverSavedAt)}` : '서버 미저장'}</p>
              {isDirty && hasRestorableDraft && (
                <p className="text-red-600 dark:text-red-300">임시 저장본을 복구하거나 삭제하기 전에는 지금 입력한 내용이 브라우저와 서버 어디에도 보관되지 않습니다.</p>
              )}
              <p>브라우저 임시본은 이 기기에만 보관됩니다. 다른 기기에서 이어 쓰려면 서버에 저장하세요. 시각은 한국 시간입니다.</p>
            </div>
          </details>
          {serverSavedAt && !saving && <time dateTime={serverSavedAt} className="hidden tabular-nums md:inline">
            마지막 서버 저장 {formatSavedAt(serverSavedAt).slice(-8)}
          </time>}
          <span
            className="hidden tabular-nums sm:inline"
            title={`단어 ${contentStats.words.toLocaleString('ko-KR')}개`}
          >
            {contentStats.chars.toLocaleString('ko-KR')}자 · {contentStats.words.toLocaleString('ko-KR')}단어 · 약 {contentStats.minutes}분
          </span>
          {notice ? (
            <p role={browserSaveStatus === 'error' ? 'alert' : 'status'} className="basis-full break-words text-xs leading-5">
              {onNoticeClick ? <button type="button" onClick={onNoticeClick} className="text-left text-[var(--accent-strong)] underline">{notice}</button> : notice}
            </p>
          ) : null}
          {hasRestorableDraft && (
            <span className="inline-flex flex-wrap items-center gap-x-2.5">
              <span>임시 저장본 {autosaveLabel ? `(${autosaveLabel})` : ''}</span>
              {/* The two answers stay side by side even when the bar wraps. */}
              <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => onRestoreAutosave?.()}
                  className="border-b border-[color:var(--border)] text-[var(--text)] transition hover:border-[color:var(--accent)]"
                >
                  복구
                </button>
                <button
                  type="button"
                  onClick={() => onDiscardAutosave?.()}
                  className="border-b border-transparent transition hover:border-red-300 hover:text-red-500 dark:hover:text-red-300"
                >
                  삭제
                </button>
              </span>
            </span>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onSave}
          disabled={saving || hasRestorableDraft}
          title={saveLabel}
          className="inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-md border border-[color:var(--border)] px-2 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)] disabled:opacity-50 sm:min-h-9 sm:px-4"
        >
          {saving ? '저장 중' : saveLabel}
        </button>
        <button
          type="button"
          data-testid="post-publish-button"
          onClick={onPublish}
          disabled={saving || hasRestorableDraft}
          title="발행 설정 열기"
          className="inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-md bg-[var(--accent)] dark:bg-[var(--text)] px-2.5 text-xs sm:px-5 font-semibold text-[var(--on-accent)] dark:text-[var(--bg)] transition hover:opacity-90 disabled:opacity-50 sm:min-h-9"
        >
          발행 설정
        </button>
      </div>
    </div>
  );
};

export default PostCommandBar;
