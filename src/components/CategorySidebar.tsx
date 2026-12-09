import React, { useState } from 'react';
import type { CategoryNode } from '../utils/categoryTree';
import { normalizeCategoryKey } from '../utils/category';

interface CategorySidebarProps {
    categoryTree: {
        roots: CategoryNode[];
        allNames: string[];
        totalCount: number;
        hasNew: boolean;
        nodesByKey: Map<string, CategoryNode>;
    };
    selectedCategory: string | null;
    onSelectCategory: (category: string | null) => void;
}

export const CategorySidebar: React.FC<CategorySidebarProps> = ({
    categoryTree,
    selectedCategory,
    onSelectCategory,
}) => {
    const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});

    const toggleCategory = (id: string) => {
        setExpandedCategories(prev => {
            const current = prev[id];
            return { ...prev, [id]: current === undefined ? true : !current };
        });
    };

    const renderCategoryNode = (node: CategoryNode, depth: number) => {
        const hasChildren = node.children.length > 0;
        const isExpanded = expandedCategories[node.id] ?? false;
        const isActive =
            selectedCategory &&
            normalizeCategoryKey(selectedCategory) === normalizeCategoryKey(node.name);
        const paddingLeft = depth * 14;

        return (
            <li key={node.id}>
                <div className="flex items-center gap-2" style={{ paddingLeft }}>
                    {hasChildren ? (
                        <button
                            type="button"
                            onClick={() => toggleCategory(node.id)}
                            className="-m-1 flex h-6 w-6 items-center justify-center rounded-sm text-[var(--text-muted)]"
                            aria-label={`${node.name} 하위 카테고리`}
                            aria-expanded={isExpanded}
                        >
                            <svg
                                className={`h-3 w-3 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                            >
                                <path d="M9 6l6 6-6 6" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                        </button>
                    ) : (
                        <span className="h-4 w-4" />
                    )}
                    <button
                        type="button"
                        onClick={() => onSelectCategory(isActive ? null : node.name)}
                        className={`flex flex-1 items-center justify-between rounded px-2 py-1.5 text-[13px] transition-colors ${isActive
                            ? 'bg-[var(--surface-muted)] font-semibold text-[var(--text)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                    >
                        <span className="flex min-w-0 items-center gap-2">
                            <span className="truncate">{node.name}</span>
                            {node.hasNew && (
                                <span className="angular-chip inline-flex h-4 w-4 items-center justify-center rounded-md bg-[var(--accent)] text-[10px] font-semibold text-[var(--on-accent)]">
                                    N
                                </span>
                            )}
                        </span>
                        <span className="text-xs font-normal tabular-nums text-[var(--text-muted)]">{node.count}</span>
                    </button>
                </div>
                {hasChildren && isExpanded && (
                    <ul className="mt-0.5 space-y-0.5">
                        {node.children.map(child => renderCategoryNode(child, depth + 1))}
                    </ul>
                )}
            </li>
        );
    };

    return (
        <aside className="space-y-3">
            <div className="lg:sticky lg:top-6">
                <div className="flex items-center justify-between px-2">
                    <p className="text-xs text-[var(--text-muted)]">
                        카테고리
                    </p>
                    <span className="text-xs text-[var(--text-muted)]">
                        {categoryTree.allNames.length}개
                    </span>
                </div>
                <div className="mt-2 space-y-0.5">
                    <button
                        type="button"
                        onClick={() => onSelectCategory(null)}
                        className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-[13px] transition-colors ${selectedCategory === null
                            ? 'bg-[var(--surface-muted)] font-semibold text-[var(--text)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                    >
                        <span className="flex items-center gap-2">
                            <span>분류 전체보기</span>
                            {categoryTree.hasNew && (
                                <span className="angular-chip inline-flex h-4 w-4 items-center justify-center rounded-md bg-[var(--accent)] text-[10px] font-semibold text-[var(--on-accent)]">
                                    N
                                </span>
                            )}
                        </span>
                        <span className="text-xs font-normal tabular-nums text-[var(--text-muted)]">{categoryTree.totalCount}</span>
                    </button>
                    {categoryTree.roots.length > 0 ? (
                        <ul className="space-y-0.5">
                            {categoryTree.roots.map(node => renderCategoryNode(node, 0))}
                        </ul>
                    ) : (
                        <p className="px-2 text-xs text-[var(--text-muted)]">
                            등록된 카테고리가 없습니다.
                        </p>
                    )}
                </div>
            </div>
        </aside>
    );
};
