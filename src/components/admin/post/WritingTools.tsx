import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { ArrowDownUp, FileCode2, Files, Image, Keyboard, Link2, X } from 'lucide-react';
import { usePostStore } from '../../../store/postStore';
import { isPostVisible } from '../../../utils/postStatus';
import { requestJson } from '../../../api/client';
import type { UploadFileInfo } from '../../../api/uploadApi';
import { buildImageVariantUrl } from '../../../utils/imageUrl';
import { createDefaultImageAlt } from '../../../editor/utils/imageAlt';
import BlockOrder from './BlockOrder';

const MarkdownPanel = lazy(() => import('./MarkdownPanel'));
const tools = [
  ['이미지 보관함', Image], ['내 글 연결', Link2], ['블록 순서', ArrowDownUp],
  ['글 템플릿', Files], ['마크다운', FileCode2], ['단축키', Keyboard]
] as const;
export type Tool = typeof tools[number][0];
const templates = [
  ['개발 기록', '해결할 문제', '시도한 방법', '해결 과정', '다음에 확인할 점'],
  ['프로젝트 소개', '만든 이유', '주요 기능', '기술 선택', '결과와 배운 점'],
  ['회고', '이번에 한 일', '잘된 점', '아쉬웠던 점', '다음 목표']
];
const shortcuts = [
  ['초안 저장', 'Ctrl / ⌘ + S'], ['발행 설정', 'Ctrl / ⌘ + Enter'], ['미리보기 전환', 'Alt + Shift + P'],
  ['서식 없이 붙여넣기', 'Ctrl / ⌘ + Shift + V'], ['블록 삽입', '/'], ['굵게', 'Ctrl / ⌘ + B'], ['기울임', 'Ctrl / ⌘ + I'],
  ['실행 취소', 'Ctrl / ⌘ + Z'], ['다시 실행', 'Ctrl / ⌘ + Shift + Z'], ['메뉴 닫기', 'Esc']
];

type Action = { editor: Editor; close: () => void };

function InternalLinks({ editor, close, activeId }: Action & { activeId: string | null }) {
  const posts = usePostStore(state => state.posts);
  const [query, setQuery] = useState('');
  const matches = posts.filter(post => post.id !== activeId && isPostVisible(post) &&
    [post.title, post.slug, ...post.tags].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <input autoFocus type="search" value={query} onChange={e => setQuery(e.target.value)}
      className="tool-field" aria-label="연결할 글 검색" placeholder="제목, 주소, 태그로 검색" />
    <p className="tool-note">현재 공개된 글만 표시합니다. 본문에서 선택한 문구가 있으면 그 문구에 링크를 겁니다.</p>
    {matches.map(post => <button key={post.id} className="tool-row" onClick={() => {
      const href = '/posts/' + encodeURIComponent(post.slug);
      const { from, to, empty } = editor.state.selection;
      if (!empty && editor.state.doc.textBetween(from, to)) editor.chain().setLink({ href }).run();
      else editor.commands.insertContent({ type: 'text', text: post.title, marks: [{ type: 'link', attrs: { href } }] });
      close();
    }}>
      <strong>{post.title}</strong><span className="tool-note"> /posts/{post.slug}</span>
    </button>)}
    {!matches.length && <p className="tool-note">연결할 수 있는 글이 없습니다.</p>}
  </>;
}

function Library({ editor, close, setCover }: Action & { setCover: (url: string) => void }) {
  const [files, setFiles] = useState<UploadFileInfo[]>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<UploadFileInfo>();
  const [alt, setAlt] = useState('');
  const [limit, setLimit] = useState(24);
  useEffect(() => {
    const controller = new AbortController();
    requestJson<{ files: UploadFileInfo[] }>('/uploads', { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setFiles(data.files.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [retry]);
  if (failed) return <button className="tool-secondary" onClick={() => { setFailed(false); setRetry(value => value + 1); }}>이미지 목록 다시 불러오기</button>;
  if (!files) return <p role="status">이미지를 불러오는 중입니다.</p>;
  const matches = files.filter(file => file.filename.toLowerCase().includes(query.toLowerCase().trim()));
  return <>
    <input type="search" className="tool-field" aria-label="이미지 검색" placeholder="파일 이름 검색" value={query}
      onChange={e => { setQuery(e.target.value); setChosen(undefined); setLimit(24); }} />
    <div className="grid max-h-[38dvh] grid-cols-2 gap-3 overflow-auto p-1 sm:grid-cols-4">
      {matches.slice(0, limit).map(file => <button key={file.filename} aria-pressed={chosen === file}
        className="min-w-0 rounded-md p-1 hover:bg-[var(--surface-muted)] aria-pressed:ring-2 aria-pressed:ring-[var(--accent)]"
        onClick={() => { setChosen(file); setAlt(createDefaultImageAlt(file.filename)); }}>
        <img className="aspect-[4/3] w-full rounded object-contain" alt={file.filename}
          src={buildImageVariantUrl(file.url, { width: 320 })} loading="lazy" />
        <span className="mt-1 block truncate text-xs">{file.filename}</span>
        <span className="tool-note">{new Date(file.modifiedAt).toLocaleDateString('ko-KR')} · {Math.ceil(file.size / 1024)}KB</span>
      </button>)}
    </div>
    {limit < matches.length && <button className="tool-secondary" onClick={() => setLimit(limit + 24)}>더 보기</button>}
    {!matches.length && <p className="tool-note">{files.length ? '검색 결과가 없습니다.' : '보관한 이미지가 없습니다. 편집 도구에서 먼저 이미지를 업로드하세요.'}</p>}
    {chosen && <>
      <input aria-label="이미지 대체 텍스트" placeholder="대체 텍스트 (장식용 이미지는 비워 두세요)" className="tool-field" value={alt} onChange={e => setAlt(e.target.value)} />
      <div className="tool-actions">
        <button className="tool-secondary" onClick={() => { setCover(chosen.url); close(); }}>대표 이미지로 설정</button>
        <button className="tool-primary" onClick={() => {
          editor.commands.setImage({ src: chosen.url, alt: alt.trim().slice(0, 180) });
          close();
        }}>본문에 삽입</button>
      </div>
    </>}
  </>;
}

export default function WritingTools({ editor, title, activeId, setCover, onClose, resumedMarkdown, initialTool }: {
  initialTool?: Tool; resumedMarkdown?: string; editor: Editor; title: string; activeId: string | null; setCover: (url: string) => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tool, setTool] = useState<Tool | undefined>(resumedMarkdown === undefined ? initialTool : '마크다운');
  const [restoredSource, setRestoredSource] = useState(resumedMarkdown);
  const [markdownDirty, setMarkdownDirty] = useState(false);
  const leave = (next?: Tool) => {
    if (next === tool && next) return;
    if (markdownDirty && !window.confirm('본문에 적용하지 않은 마크다운 변경을 버릴까요?')) return;
    setMarkdownDirty(false);
    setRestoredSource(undefined);
    if (next) setTool(next);
    else onClose();
  };
  useEffect(() => {
    const dialog = ref.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => { dialog.close(); document.body.style.overflow = overflow; };
  }, []);
  const close = () => {
    onClose();
    requestAnimationFrame(() => { if (!editor.isDestroyed) editor.commands.focus(); });
  };
  const action = { editor, close };
  return <dialog ref={ref} aria-label="작성 도구" aria-modal="true" role="dialog" onCancel={e => { e.preventDefault(); leave(); }}
    className="writing-tools m-auto max-h-[90dvh] w-[min(44rem,94vw)] max-w-none overflow-auto rounded-xl border border-[color:var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--text)] shadow-xl backdrop:bg-black/30 sm:p-6">
    <div className="mb-4 flex items-center justify-between">
      <h2 className="text-lg font-bold">작성 도구</h2>
      <button aria-label="작성 도구 닫기" className="grid size-10 place-items-center" onClick={() => leave()}><X size={19} /></button>
    </div>
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
      {tools.map(([label, Icon]) => <button key={label} aria-pressed={tool === label}
        className="flex min-h-16 flex-col items-center justify-center gap-2 rounded-md bg-[var(--surface-muted)] text-xs hover:text-[var(--accent-strong)] aria-pressed:bg-[var(--accent)] aria-pressed:text-[var(--on-accent)]"
        onClick={() => leave(label)}><Icon size={18} />{label}</button>)}
    </div>
    <div className="mt-5 space-y-3">
      {!tool && <p className="tool-note">본문에 넣을 자료를 고르거나 문단 순서와 마크다운을 편집할 수 있습니다.</p>}
      {tool === '블록 순서' && <BlockOrder {...action} />}
      {tool === '이미지 보관함' && <Library {...action} setCover={setCover} />}
      {tool === '내 글 연결' && <InternalLinks {...action} activeId={activeId} />}
      {tool === '마크다운' && <Suspense fallback={<p>변환기를 불러오는 중입니다.</p>}><MarkdownPanel {...action} restoredSource={restoredSource} title={title} onDirty={setMarkdownDirty} /></Suspense>}
      {tool === '글 템플릿' && <>
        <p className="tool-note">선택한 구성을 본문 끝에 추가합니다. 기존 내용은 유지됩니다.</p>
        {templates.map(([name, ...headings]) => <button key={name} className="tool-row" onClick={() => {
          const blocks = headings.flatMap(text => [
            { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] }, { type: 'paragraph' }
          ]);
          if (editor.isEmpty) editor.commands.setContent({ type: 'doc', content: blocks });
          else editor.commands.insertContentAt(editor.state.doc.content.size, blocks);
          close();
        }}><strong>{name}</strong><span className="tool-note">{headings.join(' → ')}</span></button>)}
      </>}
      {tool === '단축키' && <dl>{shortcuts.map(([label, keys]) => <div key={label} className="flex justify-between gap-2 border-b border-[color:var(--border)] py-3">
        <dt>{label}</dt><dd><kbd className="text-xs font-semibold text-[var(--accent-strong)]">{keys}</kbd></dd>
      </div>)}</dl>}
    </div>
  </dialog>;
}
