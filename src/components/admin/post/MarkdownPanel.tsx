import { isReauthenticating, protectInput } from '../../../api/accessSession';
import { useEffect, useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import type { Editor } from '@tiptap/react';
import { closeHistory } from '@tiptap/pm/history';
import { exportMarkdown, importMarkdown } from '../../../editor/utils/articleMarkdown';

export default function MarkdownPanel({ editor, title, close, onDirty, restoredSource }: { restoredSource?: string; editor: Editor; title: string; close: () => void; onDirty: (dirty: boolean) => void }) {
  const [original] = useState(() => editor.state.doc);
  const [initial] = useState(() => exportMarkdown(editor.getHTML()));
  const [source, setSource] = useState(restoredSource ?? initial);
  useEffect(() => protectInput(record => {
    if (source !== initial) record.markdown = source;
    return true;
  }), [source, initial]);
  useEffect(() => {
    onDirty(source !== initial);
    if (source === initial) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (isReauthenticating()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [source, initial, onDirty]);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const load = async (file: File) => {
    if (source !== initial && !window.confirm('편집하던 마크다운 원문을 파일 내용으로 교체할까요?')) return;
    if (file.size > 800000) return setError('파일이 너무 큽니다. 20만 자 이하의 파일을 선택하세요.');
    try {
      const text = await file.text();
      if (text.length > 200000) return setError('20만 자 이하의 파일을 선택하세요.');
      setSource(current => current === source ? text : current);
      setError('');
    } catch { setError('파일을 읽지 못했습니다. UTF-8 문서를 선택하세요.'); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = (title.trim().replace(/[\\/:*?"<>|]/g, '-').slice(0, 80) || 'hamlog') + '.md';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const apply = () => {
    if (editor.isDestroyed || editor.state.doc !== original) return setError('본문이 변경되었습니다. 창을 닫고 다시 열어 주세요.');
    try {
      const html = importMarkdown(source);
      if (!html.trim()) throw new Error('변환할 본문이 없습니다.');
      if (!editor.isEmpty && !window.confirm('현재 본문을 변환한 내용으로 교체할까요? 일부 서식이나 임베드가 달라질 수 있습니다. 실행 취소로 복원할 수 있습니다.')) return;
      editor.view.dispatch(closeHistory(editor.state.tr));
      editor.commands.setContent(html, { errorOnInvalidContent: true });
      close();
    } catch (reason) { setError(reason instanceof Error ? reason.message : '마크다운을 변환하지 못했습니다.'); }
  };
  return <>
    <p className="tool-note">본문만 편집합니다. 링크 카드와 동영상은 링크로 변환되며 색상과 글자 크기 등 일부 서식은 달라질 수 있습니다.</p>
    <div className="flex flex-wrap gap-2">
      <input ref={fileInput} type="file" accept=".md,.markdown,.txt" className="hidden" onChange={e => {
        const file = e.target.files?.[0];
        if (file) void load(file);
        e.target.value = '';
      }} />
      <button className="tool-secondary" onClick={() => fileInput.current?.click()}><Upload size={15} />가져오기</button>
      <button className="tool-secondary" onClick={download}><Download size={15} />내보내기</button>
    </div>
    <textarea aria-label="마크다운 원문" className="tool-field min-h-64 font-mono leading-6" value={source}
      onChange={event => { setSource(event.target.value); setError(''); }} spellCheck={false} />
    {error && <p role="alert">{error}</p>}
    <div className="tool-actions"><button className="tool-primary" disabled={source === initial || !source.trim()} onClick={apply}>본문에 적용</button></div>
  </>;
}
