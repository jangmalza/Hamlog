import React, { useRef } from 'react';
import { NodeViewWrapper } from '@tiptap/react';
import { ExternalLink } from 'lucide-react';

interface LinkCardProps {
    node: {
        attrs: {
            url: string;
            title: string;
            description: string;
            image: string;
            domain: string;
        };
    };
    selected: boolean;
}

// How far a press may move and still be a click, as ProseMirror tells a click
// from a drag: a press that goes further at any point is a drag.
const DRAG_DISTANCE = 4;

interface CardPress {
    x: number;
    y: number;
    dragged: boolean;
}

const movedFrom = (press: CardPress, { clientX, clientY }: { clientX: number; clientY: number }) => (
    Math.abs(clientX - press.x) > DRAG_DISTANCE || Math.abs(clientY - press.y) > DRAG_DISTANCE
);

export const LinkCardComponent: React.FC<LinkCardProps> = ({ node, selected }) => {
    const { url, title, description, image, domain } = node.attrs;
    // A press that moved before it was let go is a drag, not a click on the
    // link, though the card may still get the click: let go on the card it
    // lands there, and Firefox sends it there wherever the drag ends. Mouse
    // events tell: a finger's tap comes as a mousedown where the browser
    // takes the tap to be, even after the finger slid a little.
    const press = useRef<CardPress | null>(null);
    const notePress = (event: React.MouseEvent) => {
        const current: CardPress = { x: event.clientX, y: event.clientY, dragged: false };
        press.current = current;
        const follow = (move: MouseEvent) => {
            if (movedFrom(current, move)) current.dragged = true;
        };
        const release = () => {
            document.removeEventListener('mousemove', follow, true);
            document.removeEventListener('mouseup', release, true);
        };
        document.addEventListener('mousemove', follow, true);
        document.addEventListener('mouseup', release, true);
    };
    const ignoreDrag = (event: React.MouseEvent) => {
        const current = press.current;
        press.current = null;
        // A click from the keys (detail 0) follows no press.
        if (!current || event.detail === 0) return;
        if (current.dragged || movedFrom(current, event)) event.preventDefault();
    };
    // Firefox starts the drag of a selected card on the element pressed in
    // it, where ProseMirror leaves it be, and the drop would paste a copy of
    // the card's picture and text. The card is not moved by dragging.
    const cancelDrag = (event: React.DragEvent) => event.preventDefault();

    return (
        <NodeViewWrapper className="my-4">
            <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className={`group flex overflow-hidden rounded-xl border border-[color:var(--border)] bg-[var(--surface)] no-underline transition-all hover:border-[color:var(--accent)] ${selected ? 'ring-2 ring-[var(--accent)]' : ''
                    }`}
                contentEditable={false} // Make it read-only
                draggable="false"
                onMouseDown={notePress}
                onClick={ignoreDrag}
                onDragStart={cancelDrag}
            >
                {image && (
                    <div className="relative h-auto w-[120px] shrink-0 sm:w-[160px]">
                        <img
                            src={image}
                            alt=""
                            width={160}
                            height={96}
                            loading="lazy"
                            decoding="async"
                            fetchPriority="low"
                            // Like the card: a thumbnail dragged and dropped
                            // in the text would come back as a copy of the image.
                            draggable={false}
                            className="absolute inset-0 h-full w-full object-cover"
                        />
                    </div>
                )}
                <div className="flex min-w-0 flex-1 flex-col justify-center p-4">
                    <p className="line-clamp-1 text-sm font-semibold text-[var(--text)] group-hover:text-[var(--accent-strong)]">
                        {title}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--text-muted)]">
                        {description}
                    </p>
                    <div className="mt-2 flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                        <ExternalLink size={10} />
                        <span>{domain}</span>
                    </div>
                </div>
            </a>
        </NodeViewWrapper>
    );
};
