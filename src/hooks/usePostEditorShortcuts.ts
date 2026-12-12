import { useEffect } from 'react';

interface UsePostEditorShortcutsOptions {
  onSaveDraft: () => void | Promise<void>;
  onSave: () => void | Promise<void>;
  onPublish: () => void | Promise<void>;
  onTogglePreview: () => void;
}

type ShortcutAction = 'saveDraft' | 'save' | 'publish' | 'togglePreview';

export const matchPostEditorShortcut = (event: Pick<
  KeyboardEvent,
  'key' | 'code' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'
>): ShortcutAction | null => {
  const key = event.key.toLowerCase();
  const modifier = event.metaKey || event.ctrlKey;

  if (modifier && !event.altKey && key === 's') {
    return event.shiftKey ? 'saveDraft' : 'save';
  }
  if (modifier && event.key === 'Enter') return 'publish';
  // On macOS, Option turns the key into a symbol (Option+Shift+P is '∏'),
  // so the physical P key counts too. Not when it types a Latin letter a-z
  // (Dvorak's L on Windows and Linux), nor with Ctrl or Cmd: Ctrl+Alt is AltGr
  // on Windows, which types characters such as 'Ö'. Option hides the layout
  // on macOS, so there the physical key decides even with Dvorak (where it
  // takes the 'Ò' that key would type).
  const physicalP = event.code === 'KeyP' && !/^[a-z]$/.test(key) && !modifier;
  if (event.altKey && event.shiftKey && (key === 'p' || physicalP)) return 'togglePreview';
  return null;
};

export const usePostEditorShortcuts = ({
  onSaveDraft,
  onSave,
  onPublish,
  onTogglePreview
}: UsePostEditorShortcutsOptions) => {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // Not skipped while an IME composes: a shortcut pressed on the last
      // Hangul syllable still saves, and the editor ignores keys meanwhile.
      if (event.defaultPrevented) return;
      const action = matchPostEditorShortcut(event);
      if (!action) return;
      // An open dialog owns the keyboard, including its own Ctrl/Cmd+Enter.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      // The editor keymap binds the same keys (Mod-Enter inserts a line
      // break, Mod-Shift-S strikes through the selection). Preventing the
      // default here, before the editor sees the event, stops both edits.
      event.preventDefault();
      if (event.repeat) return;

      if (action === 'saveDraft') void onSaveDraft();
      else if (action === 'save') void onSave();
      else if (action === 'publish') void onPublish();
      else onTogglePreview();
    };

    // Capture phase: this runs before the editor's own keydown handling.
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onPublish, onSave, onSaveDraft, onTogglePreview]);
};
