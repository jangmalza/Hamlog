import type { PostOrders } from '../../server/utils/postOrder.js';
import { create } from 'zustand';
import type { Post, PostInput } from '../data/blogData';
import type { UpdatePostInput } from '../api/postApi';
import {
  fetchPosts as fetchPostsRequest,
  createPost as createPostRequest,
  updatePost as updatePostRequest,
  deletePost as deletePostRequest,
  recordPostView as recordPostViewRequest
} from '../api/postApi';
import { appBootstrapData } from '../utils/appBootstrap';

interface PostState {
  posts: Post[];
  orders: PostOrders;
  loading: boolean;
  error: string | null;
  fetchError: string | null;
  hasLoaded: boolean;
  loadedMode: 'none' | 'summary' | 'full';
  // A single confirmed mutation verifies only its own document, not the list.
  fullPostIds: string[];
  loadedEditorId?: string;
  invalidateEditorIndex: (orders?: PostOrders) => void;
  fetchPosts: (mode?: 'summary' | 'full', editorId?: string) => Promise<void>;
  addPost: (post: PostInput) => Promise<Post>;
  updatePost: (id: string, post: UpdatePostInput) => Promise<Post>;
  deletePost: (id: string, expectedUpdatedAt: string) => Promise<void>;
  applyConfirmedPost: (post: Post) => void;
  removeConfirmedPost: (id: string) => void;
  recordPostView: (slug: string) => Promise<number>;
}

const normalizeError = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
};

const initialPosts = appBootstrapData?.posts ?? [];
const hasBootstrapPosts = appBootstrapData !== null;

export const usePostStore = create<PostState>((set, get) => {
  let readSequence = 0;
  let contentGeneration = 0;
  let pendingWrites = 0;
  const beginWrite = () => {
    contentGeneration += 1;
    pendingWrites += 1;
    set({ loading: true, error: null });
  };
  const finishWrite = () => {
    contentGeneration += 1;
    pendingWrites -= 1;
  };

  return {
  posts: initialPosts,
  orders: appBootstrapData?.orders ?? {},
  loading: false,
  error: null,
  fetchError: null,
  hasLoaded: hasBootstrapPosts,
  loadedMode: hasBootstrapPosts ? 'summary' : 'none',
  fullPostIds: [],

  invalidateEditorIndex: (orders = get().orders) => {
    contentGeneration += 1;
    set({ orders, loadedMode: 'none', fullPostIds: [], loadedEditorId: undefined, fetchError: null, loading: pendingWrites > 0 });
  },

  fetchPosts: async (mode = 'full', editorId) => {
    // A save for document A may still be waiting while navigation needs B.
    // The generation check still invalidates a read if the save finishes first.
    if (get().loading && !(editorId && pendingWrites > 0)) return;
    if (get().loadedMode === 'full' && mode === 'summary') return;
    const generation = contentGeneration;
    const sequence = ++readSequence;
    set({ loading: true, error: null, fetchError: null });
    try {
      const { posts, orders = {} } = await fetchPostsRequest(mode === 'summary', editorId);
      // A list requested before a save/delete/restore is not authoritative after
      // that mutation. It must not resurrect a deletion or erase a new post.
      if (generation !== contentGeneration || sequence !== readSequence) return;
      set({
        posts, orders,
        loading: pendingWrites > 0,
        hasLoaded: true,
        loadedMode: mode,
        loadedEditorId: editorId,
        fullPostIds: mode === 'full' ? posts.filter(post => editorId === undefined || post.id === editorId).map(post => post.id) : []
      });
    } catch (error) {
      if (generation !== contentGeneration || sequence !== readSequence) return;
      set({
        loading: pendingWrites > 0,
        // A failed read does not verify list completeness. In particular, a
        // failed full read must not turn a public summary into an editor source.
        error: normalizeError(error, 'Failed to load posts.'),
        fetchError: normalizeError(error, 'Failed to load posts.')
      });
    }
  },

  addPost: async (post) => {
    beginWrite();
    try {
      const created = await createPostRequest(post);
      finishWrite();
      set(state => ({
        posts: [created, ...state.posts],
        loading: pendingWrites > 0,
        fullPostIds: [...new Set([...state.fullPostIds, created.id])]
      }));
      return created;
    } catch (error) {
      finishWrite();
      set({ loading: pendingWrites > 0, error: normalizeError(error, 'Failed to create post.') });
      throw error;
    }
  },

  updatePost: async (id, post) => {
    beginWrite();
    try {
      const updated = await updatePostRequest(id, post);
      finishWrite();
      set(state => ({
        posts: state.posts.map(item => (item.id === id ? updated : item)),
        loading: pendingWrites > 0,
        fullPostIds: [...new Set([...state.fullPostIds, updated.id])]
      }));
      return updated;
    } catch (error) {
      finishWrite();
      set({ loading: pendingWrites > 0, error: normalizeError(error, 'Failed to update post.') });
      throw error;
    }
  },

  deletePost: async (id, expectedUpdatedAt) => {
    beginWrite();
    try {
      await deletePostRequest(id, expectedUpdatedAt);
      finishWrite();
      set(state => ({
        posts: state.posts.filter(item => item.id !== id),
        loading: pendingWrites > 0,
        fullPostIds: state.fullPostIds.filter(postId => postId !== id)
      }));
    } catch (error) {
      finishWrite();
      set({ loading: pendingWrites > 0, error: normalizeError(error, 'Failed to delete post.') });
      throw error;
    }
  },

  applyConfirmedPost: (post) => {
    contentGeneration += 1;
    set(state => ({
      posts: state.posts.some(item => item.id === post.id)
        ? state.posts.map(item => item.id === post.id ? post : item)
        : [post, ...state.posts],
      loading: pendingWrites > 0,
      error: null,
      fullPostIds: [...new Set([...state.fullPostIds, post.id])]
    }));
  },

  removeConfirmedPost: (id) => {
    contentGeneration += 1;
    set(state => ({
      posts: state.posts.filter(post => post.id !== id),
      loading: pendingWrites > 0,
      fullPostIds: state.fullPostIds.filter(postId => postId !== id)
    }));
  },

  recordPostView: async (slug) => {
    const result = await recordPostViewRequest(slug);
    set(state => ({
      posts: state.posts.map(post => (
        post.slug === result.slug ? { ...post, views: result.views } : post
      ))
    }));
    return result.views;
  }
  };
});
