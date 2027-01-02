export interface Comment {
    id: string;
    postId: string;
    author: string;
    content: string;
    createdAt: string;
}

export type CommentVisibilityFilter = 'all' | 'public' | 'hidden' | 'private' | 'trashed';

export interface CommentQuery {
    page: number;
    visibility: CommentVisibilityFilter;
    pageSize?: number;
    sort?: 'newest' | 'oldest';
    q?: string;
    postId?: string;
    from?: string;
    to?: string;
    focusId?: string;
}

export interface ModeratedComment extends Comment {
    moderation: {
        hidden: boolean;
        version: string;
        updatedAt?: string;
    };
    post: {
        id: string;
        title: string;
        slug?: string;
        status: 'draft' | 'scheduled' | 'published' | 'trashed' | 'missing';
        publicVisible: boolean;
    };
}

export interface CommentModerationPage {
    comments: ModeratedComment[];
    counts: Record<CommentVisibilityFilter, number>;
    posts: { id: string; title: string }[];
    total: number;
    page: number;
    pageSize: number;
    hasMore: boolean;
}
