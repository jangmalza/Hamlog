import type { EditorView } from '@tiptap/pm/view';

const CARET_MARGIN = 24;

/**
 * The writing screen keeps a tool row stuck under the header and an action bar
 * pinned to the bottom edge. ProseMirror scrolls the caret into the window,
 * not into the strip those two leave free, so by itself it parks the line
 * being typed underneath a bar.
 *
 * ProseMirror still scrolls first (it also scrolls sideways inside code blocks
 * and tables); this only moves the window the rest of the way, before paint.
 */
export const keepCaretClearOfEditorBars = (view: EditorView): boolean => {
  window.requestAnimationFrame(() => {
    if (view.isDestroyed) return;
    const topEdge = document.querySelector('[data-editor-top-edge]')?.getBoundingClientRect().bottom;
    const bottomEdge = document.querySelector('[data-editor-bottom-edge]')?.getBoundingClientRect().top;
    if (topEdge === undefined && bottomEdge === undefined) return;

    let caret: { top: number; bottom: number };
    try {
      caret = view.coordsAtPos(view.state.selection.head);
    } catch {
      return;
    }

    const freeTop = Math.max(0, topEdge ?? 0) + CARET_MARGIN;
    const freeBottom = Math.min(window.innerHeight, bottomEdge ?? window.innerHeight) - CARET_MARGIN;
    if (freeBottom <= freeTop) return;

    if (caret.bottom > freeBottom) window.scrollBy(0, caret.bottom - freeBottom);
    else if (caret.top < freeTop) window.scrollBy(0, caret.top - freeTop);
  });

  return false;
};
