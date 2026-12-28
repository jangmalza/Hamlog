import { useEffect, useRef } from 'react';
import type { Editor } from '@tiptap/react';
import { getEditorContentSnapshot } from '../editor/utils/editorContentSnapshot';

// A position only makes sense in the same document. Keep a small change
// detector in the tab, never another copy of the article.
function documentStamp(editor: Editor) {
    const content = getEditorContentSnapshot(editor).contentJsonKey;
    let hash = 0;
    for (let i = 0; i < content.length; i++) hash = (Math.imul(31, hash) + content.charCodeAt(i)) | 0;
    return `${content.length}:${hash}`;
}

export function useWritingPosition(editor: Editor | null, id: string | null, paused: boolean) {
    const previous = useRef<{ editor: Editor; id: string | null }>();
    useEffect(() => {
        if (!editor || editor.isDestroyed || paused) return;
        const key = `hamlog:writing-position:${id || 'new'}`;
        // The first server save gives the same editing session a permanent ID.
        if (id && previous.current?.editor === editor && previous.current.id === null) {
            try {
                const pending = sessionStorage.getItem('hamlog:writing-position:new');
                if (pending) {
                    sessionStorage.setItem(key, pending);
                    sessionStorage.removeItem('hamlog:writing-position:new');
                }
            } catch { /* Storage is optional. */ }
        }
        previous.current = { editor, id };
        let active = editor.isFocused;
        let timer: number | undefined;
        let observer: ResizeObserver | undefined;
        let stopTimer: number | undefined;
        const stopAligning = () => {
            observer?.disconnect();
            window.clearTimeout(stopTimer);
        };
        let lastDoc = editor.state.doc;
        let stamp = documentStamp(editor);
        const persist = () => {
            if (!active || editor.isDestroyed || editor.isEmpty || !editor.view.dom.getClientRects().length) return;
            if (lastDoc !== editor.state.doc) {
                lastDoc = editor.state.doc;
                stamp = documentStamp(editor);
            }
            const head = editor.state.selection.head;
            const top = window.scrollY;
            try {
                const caretTop = editor.view.coordsAtPos(head).top;
                sessionStorage.setItem(key, JSON.stringify({ stamp, head, top, caretTop }));
            } catch { /* Optional convenience when tab storage is available. */ }
        };
        const remember = () => {
            if (!editor.isFocused && !active) return;
            active = true;
            window.clearTimeout(timer);
            timer = window.setTimeout(persist, 180);
        };
        const restore = window.requestAnimationFrame(() => {
            if (active || editor.isDestroyed || editor.isEmpty || !editor.view.dom.getClientRects().length) return;
            try {
                const raw = sessionStorage.getItem(key);
                if (!raw) return;
                const saved = JSON.parse(raw);
                if (saved?.stamp !== stamp || !Number.isInteger(saved.head) || saved.head < 1 ||
                    saved.head >= editor.state.doc.content.size || !Number.isFinite(saved.top)) return;
                if (document.activeElement !== document.body && document.activeElement?.tagName !== 'BUTTON') return;
                editor.commands.setTextSelection(saved.head);
                if (document.activeElement === document.body && window.matchMedia('(pointer: fine)').matches) {
                    editor.view.focus();
                }
                // Late images and web fonts above the cursor change its document
                // offset. Keep its visual position until the user takes over.
                const align = () => {
                    if (editor.isDestroyed || editor.state.doc !== lastDoc || editor.state.selection.head !== saved.head) {
                        stopAligning();
                        return;
                    }
                    const top = Number.isFinite(saved.caretTop)
                        ? window.scrollY + editor.view.coordsAtPos(saved.head).top - saved.caretTop
                        : saved.top;
                    window.scrollTo({ top, behavior: 'instant' });
                };
                align();
                active = true;
                observer = new ResizeObserver(align);
                observer.observe(editor.view.dom);
                stopTimer = window.setTimeout(stopAligning, 3000);
            } catch { /* An unreadable position must not block editing. */ }
        });
        const inputEvents = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
        const takeOver = () => {
            window.cancelAnimationFrame(restore);
            stopAligning();
        };
        for (const event of inputEvents) window.addEventListener(event, takeOver, { passive: true });
        editor.on('focus', remember);
        editor.on('selectionUpdate', remember);
        editor.on('update', remember);
        window.addEventListener('scroll', remember, { passive: true });
        window.addEventListener('pagehide', persist);
        return () => {
            takeOver();
            for (const event of inputEvents) window.removeEventListener(event, takeOver);
            window.clearTimeout(timer);
            editor.off('focus', remember);
            editor.off('selectionUpdate', remember);
            editor.off('update', remember);
            window.removeEventListener('scroll', remember);
            window.removeEventListener('pagehide', persist);
            if (timer !== undefined) persist();
        };
    }, [editor, id, paused]);
}
