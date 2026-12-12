import { Extension } from '@tiptap/core';
import type { Editor, Range } from '@tiptap/core';
import Suggestion, { exitSuggestion } from '@tiptap/suggestion';
import type { SuggestionKeyDownProps, SuggestionOptions, SuggestionProps } from '@tiptap/suggestion';
import { ReactRenderer } from '@tiptap/react';
import tippy from 'tippy.js';
import type { Instance } from 'tippy.js';
import {
    SlashCommandList,
    type SlashCommandListHandle,
    type SlashCommandListProps
} from '../../components/editor/SlashCommandList';
import type { SlashCommandItem } from '../slashCommands/types';
import { EDITOR_CLOSE_OVERLAYS_EVENT } from '../../utils/editorOverlays';

type SlashSuggestionOptions = Omit<SuggestionOptions<SlashCommandItem, SlashCommandItem>, 'editor'>;

interface SlashCommandExtensionOptions {
    suggestion: SlashSuggestionOptions;
}

interface SuggestionCommandPayload {
    editor: Editor;
    range: Range;
    props: SlashCommandItem;
}

export const SlashCommand = Extension.create<SlashCommandExtensionOptions>({
    name: 'slashCommand',

    addOptions() {
        return {
            suggestion: {
                char: '/',
                command: ({ editor, range, props }: SuggestionCommandPayload) => {
                    props.command({ editor, range });
                },
            },
        };
    },

    addProseMirrorPlugins() {
        return [
            Suggestion<SlashCommandItem, SlashCommandItem>({
                editor: this.editor,
                ...this.options.suggestion,
            }),
        ];
    },
});

export const renderItems = () => {
    let component: ReactRenderer<SlashCommandListHandle, SlashCommandListProps> | null = null;
    let popup: Instance[] | null = null;
    let closeMenu: (() => void) | null = null;
    let onPress: ((event: PointerEvent) => void) | null = null;
    let onPressEnd: ((event: PointerEvent) => void) | null = null;
    let onPageBlur: ((event: FocusEvent) => void) | null = null;
    let onPressDone: ((event: MouseEvent) => void) | null = null;

    return {
        onStart: (props: SuggestionProps<SlashCommandItem, SlashCommandItem>) => {
            // Opening a sheet or dialog over the editor (such as the publish
            // sheet from Ctrl/Cmd+Enter) ends the menu, like other overlays.
            const { editor } = props;
            closeMenu = () => {
                if (!editor.isDestroyed) exitSuggestion(editor.view);
            };
            window.addEventListener(EDITOR_CLOSE_OVERLAYS_EVENT, closeMenu);
            // A press outside the editor and the menu ends the suggestion, as
            // @tiptap/suggestion's own dismissOnOutsideClick does. So does a
            // press on a field or button in the editor, such as an image
            // caption field: ProseMirror leaves the caret in the text, and keys
            // typed into the field never reach the menu. Other presses in the
            // editor are left to ProseMirror: on the text the suggestion
            // follows the caret, and a press on a block such as an image
            // selects the block, which hides the menu until the caret is back
            // after the '/'. The page scrollbar is not a press elsewhere: it
            // lies past the root element's client area.
            const endsSuggestion = ({ target, clientX, clientY }: PointerEvent) => {
                if (!(target instanceof Node) || editor.isDestroyed) return false;
                const root = document.documentElement;
                if (target === root && (clientX >= root.clientWidth || clientY >= root.clientHeight)) return false;
                if (popup?.[0]?.popper.contains(target)) return false;
                const { dom } = editor.view;
                if (!dom.contains(target)) return true;
                const element = target instanceof Element ? target : target.parentElement;
                const control = element?.closest('input, textarea, select, button');
                return Boolean(control && dom.contains(control));
            };
            // On pointerdown, before the press moves focus or the caret, so
            // ending it cannot put back an old caret position. A finger or pen
            // that slides scrolls the page (to reach the end of a long menu),
            // and the browser then cancels the pointer: only one it lets lift,
            // a tap, ends it, still before the caret moves.
            let touchPress: number | null = null;
            let pressInEditor = false;
            onPress = (event: PointerEvent) => {
                pressInEditor = event.target instanceof Node && !editor.isDestroyed
                    && editor.view.dom.contains(event.target);
                if (!endsSuggestion(event)) return;
                if (event.pointerType === 'touch' || event.pointerType === 'pen') {
                    touchPress = event.pointerId;
                    return;
                }
                closeMenu?.();
            };
            onPressEnd = (event: PointerEvent) => {
                if (event.pointerId !== touchPress) return;
                touchPress = null;
                if (event.type === 'pointerup') closeMenu?.();
            };
            // A press on a block that ProseMirror does not select, such as one
            // that moves a few pixels on a formula or a link card (a drag to
            // ProseMirror), leaves the focus on that block, where the keys go.
            // So once a press that began in the editor is over, focus anywhere
            // but the text ends the suggestion (ProseMirror has put the focus
            // back after selecting a block by then). Let go outside the editor,
            // the press clicks the element that holds both ends, outside it
            // too. Other clicks, such as on a menu item or in a command's
            // prompt, are left to their own handlers. A click from the keys or
            // from code (detail 0) follows no press: the one recorded may have
            // ended without a click, as a right click or a drag does.
            onPressDone = ({ target, detail }: MouseEvent) => {
                const began = pressInEditor && detail > 0;
                pressInEditor = false;
                if (!(target instanceof Node) || editor.isDestroyed) return;
                const { dom } = editor.view;
                if ((began || dom.contains(target)) && document.activeElement !== dom) closeMenu?.();
            };
            // A press on an embedded video lands in the video's own page: this
            // page sees no press, only focus leaving it for the frame, where
            // the keys go from then on.
            onPageBlur = (event: FocusEvent) => {
                if (event.target !== window) return;
                window.setTimeout(() => {
                    if (document.activeElement instanceof HTMLIFrameElement) closeMenu?.();
                }, 0);
            };
            document.addEventListener('pointerdown', onPress, true);
            document.addEventListener('pointerup', onPressEnd, true);
            document.addEventListener('pointercancel', onPressEnd, true);
            document.addEventListener('click', onPressDone, true);
            window.addEventListener('blur', onPageBlur);

            component = new ReactRenderer<SlashCommandListHandle, SlashCommandListProps>(SlashCommandList, {
                props,
                editor: props.editor,
            });

            if (!props.clientRect) {
                return;
            }

            const getReferenceClientRect = () => props.clientRect?.() ?? new DOMRect();

            popup = tippy('body', {
                getReferenceClientRect,
                appendTo: () => document.body,
                content: component.element,
                showOnCreate: true,
                interactive: true,
                trigger: 'manual',
                placement: 'bottom-start',
                // Not tippy's own hiding on any press: it hid the menu while the
                // suggestion stayed active, so Enter ran an item no one could see.
                hideOnClick: false,
            });
        },

        onUpdate: (props: SuggestionProps<SlashCommandItem, SlashCommandItem>) => {
            component?.updateProps(props);

            if (!props.clientRect) {
                return;
            }

            const getReferenceClientRect = () => props.clientRect?.() ?? new DOMRect();

            popup?.[0]?.setProps({
                getReferenceClientRect,
            });
        },

        onKeyDown: (props: SuggestionKeyDownProps) => {
            if (props.event.key === 'Escape') {
                popup?.[0]?.hide();
                return true;
            }

            return component?.ref?.onKeyDown(props) ?? false;
        },

        onExit: () => {
            if (closeMenu) window.removeEventListener(EDITOR_CLOSE_OVERLAYS_EVENT, closeMenu);
            if (onPress) document.removeEventListener('pointerdown', onPress, true);
            if (onPressEnd) {
                document.removeEventListener('pointerup', onPressEnd, true);
                document.removeEventListener('pointercancel', onPressEnd, true);
            }
            if (onPressDone) document.removeEventListener('click', onPressDone, true);
            if (onPageBlur) window.removeEventListener('blur', onPageBlur);
            closeMenu = null;
            onPress = null;
            onPressEnd = null;
            onPressDone = null;
            onPageBlur = null;
            popup?.[0]?.destroy();
            component?.destroy();
            popup = null;
            component = null;
        },
    };
};
