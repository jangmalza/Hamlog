import { useId, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { getCategoryPath, type CategoryNode, type CategoryTreeResult } from '../utils/categoryTree';
import { normalizeCategoryKey } from '../utils/category';

interface CategorySidebarProps {
    categoryTree: CategoryTreeResult;
    compact?: boolean;
    selectedCategory: string | null;
    onSelectCategory: (category: string | null) => void;
}

const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]';

export const CategorySidebar = ({ categoryTree, selectedCategory, onSelectCategory, compact = false }: CategorySidebarProps) => {
    const panelId = useId();
    const trigger = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    const [expanded, setExpanded] = useState<Record<string, boolean>>({});
    const selected = selectedCategory ? categoryTree.nodesByKey.get(normalizeCategoryKey(selectedCategory)) : undefined;
    const path = selected ? getCategoryPath(selected, categoryTree.nodesById) : [];

    const close = () => {
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
    };

    const renderOption = (node?: CategoryNode) => {
        const active = node ? selected?.id === node.id : !selectedCategory;
        const name = node?.name ?? (compact ? '전체 글' : '분류 전체보기');
        return (
            <button type="button" aria-pressed={active} title={name}
                onClick={() => {
                    if (open) close();
                    onSelectCategory(active ? null : node?.name ?? null);
                }}
                className={`flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors lg:min-h-10 ${focus} ${active
                    ? 'bg-[var(--accent)] font-semibold text-[var(--on-accent)]'
                    : 'text-[var(--text)] hover:bg-[var(--accent-soft)]'}`}>
                <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate">{name}</span>
                    {!compact && (node?.hasNew ?? categoryTree.hasNew) && (
                        <span aria-label="새 글" className={`size-1.5 shrink-0 rounded-full ${active ? 'bg-current' : 'bg-[var(--accent)]'}`} />
                    )}
                </span>
                <span className={`text-xs tabular-nums ${active ? '' : 'text-[var(--text-muted)]'}`}>
                    {node?.count ?? categoryTree.totalCount}
                </span>
            </button>
        );
    };

    const renderNode = (node: CategoryNode, depth: number) => {
        const hasChildren = node.children.length > 0;
        const isExpanded = expanded[node.id] ?? path.includes(node.name);
        return (
            <li key={node.id}>
                <div className="flex items-center" style={{ paddingLeft: Math.min(depth, 4) * 12 }}>
                    {renderOption(node)}
                    {hasChildren && (
                        <button type="button" aria-expanded={isExpanded} aria-label={`${node.name} 하위 카테고리`}
                            onClick={() => setExpanded(previous => ({ ...previous, [node.id]: !isExpanded }))}
                            className={`grid ${compact ? 'min-h-10 px-2 text-xs' : 'size-11 lg:size-9'} shrink-0 place-items-center rounded-md text-[var(--text-muted)] hover:bg-[var(--accent-soft)] ${focus}`}>
                            {compact ? (isExpanded ? '접기' : '펼치기')
                                : <ChevronRight aria-hidden="true" size={16} className={isExpanded ? 'rotate-90' : ''} />}
                        </button>
                    )}
                </div>
                {hasChildren && isExpanded && (
                    <ul>{node.children.map(child => renderNode(child, depth + 1))}</ul>
                )}
            </li>
        );
    };

    const options = (
        <>
            <div className="flex">{renderOption()}</div>
            {categoryTree.roots.length ? (
                <ul>{categoryTree.roots.map(node => renderNode(node, 0))}</ul>
            ) : (
                <p className="px-3 py-2 text-xs text-[var(--text-muted)]">등록된 카테고리가 없습니다.</p>
            )}
        </>
    );

    if (compact) return (
        <aside className="home-categories" aria-label="글 카테고리">
            <h2 className="home-heading">카테고리</h2>
            <div className="mt-3 border-t border-[color:var(--border)] pt-2">{options}</div>
        </aside>
    );

    return (
        <aside aria-label="글 카테고리" className="min-w-0">
            <div className="rounded-lg bg-[var(--surface-muted)] lg:sticky lg:top-6 lg:p-3"
                onKeyDown={event => { if (open && event.key === 'Escape') close(); }}>
                <button type="button" ref={trigger} aria-expanded={open} aria-controls={panelId}
                    onClick={() => setOpen(value => !value)}
                    className={`flex min-h-12 w-full items-center gap-3 rounded-lg px-4 text-sm lg:hidden ${focus}`}>
                    <span className="font-semibold">카테고리</span>
                    <span className="ml-auto truncate text-[var(--accent-strong)]">{selectedCategory || '분류 전체보기'}</span>
                    <ChevronDown size={16} aria-hidden="true" className={`shrink-0 ${open ? 'rotate-180' : ''}`} />
                </button>
                <div className="mb-3 hidden items-center justify-between px-3 pt-1.5 lg:flex">
                    <h3 className="font-display text-base font-bold">카테고리</h3>
                    <span className="text-xs text-[var(--text-muted)]">{categoryTree.allNames.length}개</span>
                </div>
                <div id={panelId} className={`${open ? 'block' : 'hidden'} space-y-1 px-2 pb-2 lg:block lg:p-0`}>
                    {options}
                </div>
            </div>
        </aside>
    );
};
