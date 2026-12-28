import {
    getAllPostsService,
    getPostBySlugService,
    createPostService,
    updatePostService,
    deletePostService,
    getPostRevisionsService,
    getPostRevisionService,
    restorePostRevisionService,
    recordPostViewService,
    getTrashedPostsService,
    restoreTrashedPostService,
    permanentlyDeletePostService
} from '../services/postService.js';
import { publicOrders } from '../services/postOrderService.js';
import { toPublicPostDetail } from '../utils/seoContent.js';

export const getPosts = async (req, res) => {
    try {
        const summaryOnly = req.query.summary === 'true';
        const detailId = req.query.editor;
        if (detailId !== undefined && !req.user) return res.status(401).json({ message: '관리자 로그인이 필요합니다.' });
        if (detailId !== undefined && typeof detailId !== 'string') return res.status(400).json({ message: '잘못된 글 ID입니다.' });
        const result = await getAllPostsService(Boolean(req.user) && !summaryOnly, summaryOnly, detailId);
        if (req.user && !summaryOnly) res.set('Cache-Control', 'no-store');
        const orders = await publicOrders(result.data);
        res.json({ posts: result.data, total: result.data.length, ...(Object.keys(orders).length && { orders }) });
    } catch (error) {
        console.error('Failed to fetch posts', error);
        res.status(500).json({ message: '포스트를 불러오지 못했습니다.' });
    }
};

export const getPostBySlug = async (req, res) => {
    try {
        const result = await getPostBySlugService(req.params.slug);
        if (!result.success) {
            return res.status(404).json({ message: result.error });
        }
        res.json(toPublicPostDetail(result.data));
    } catch (error) {
        console.error('Failed to fetch post', error);
        res.status(500).json({ message: '포스트를 불러오지 못했습니다.' });
    }
};

export const createPost = async (req, res) => {
    try {
        const result = await createPostService(req.body);

        if (!result.success) {
            const status = result.code === 'validation_error' ? 400
                : result.code === 'duplicate_slug' ? 409
                    : 500;
            return res.status(status).json({ message: result.error });
        }

        res.status(201).json(result.data);
    } catch (error) {
        console.error('Failed to create post', error);
        res.status(500).json({ message: '포스트 생성에 실패했습니다.' });
    }
};

export const recordPostView = async (req, res) => {
    try {
        const { slug } = req.params;
        const result = await recordPostViewService(slug);

        if (!result.success) {
            return res.status(404).json({ message: result.error });
        }

        res.json(result.data);
    } catch (error) {
        console.error('Failed to record post view', error);
        res.status(500).json({ message: '조회수를 기록하지 못했습니다.' });
    }
};

export const updatePost = async (req, res) => {
    try {
        const { id } = req.params;
        const result = await updatePostService(id, req.body);

        if (!result.success) {
            const status = result.code === 'not_found' ? 404
                : result.code === 'validation_error' ? 400
                    : result.code === 'precondition_required' ? 428
                    : result.code === 'duplicate_slug' || result.code === 'edit_conflict' ? 409
                        : 500;
            return res.status(status).json({ message: result.error });
        }

        res.json(result.data);
    } catch (error) {
        console.error('Failed to update post', error);
        res.status(500).json({ message: '포스트 수정에 실패했습니다.' });
    }
};

export const getPostRevisions = async (req, res) => {
    try {
        const { id } = req.params;
        const result = await getPostRevisionsService(id);

        if (!result.success) {
            return res.status(404).json({ message: result.error });
        }

        res.json(result.data);
    } catch (error) {
        console.error('Failed to fetch post revisions', error);
        res.status(500).json({ message: '리비전을 불러오지 못했습니다.' });
    }
};

export const restorePostRevision = async (req, res) => {
    try {
        const { id, revisionId } = req.params;
        const result = await restorePostRevisionService(id, revisionId, req.body);

        if (!result.success) {
            const status = result.code === 'not_found' ? 404
                : result.code === 'validation_error' ? 400
                    : result.code === 'precondition_required' ? 428
                    : result.code === 'duplicate_slug' || result.code === 'edit_conflict' ? 409
                        : 500;
            return res.status(status).json({ message: result.error });
        }

        res.json(result.data);
    } catch (error) {
        console.error('Failed to restore post revision', error);
        res.status(500).json({ message: '리비전 복구에 실패했습니다.' });
    }
};

export const getPostRevision = async (req, res) => {
    try {
        const result = await getPostRevisionService(req.params.id, req.params.revisionId);
        if (!result.success) return res.status(404).json({ message: result.error });
        res.set('Cache-Control', 'no-store').json(result.data);
    } catch (error) {
        console.error('Failed to fetch post revision', error);
        res.status(500).json({ message: '리비전 미리보기를 불러오지 못했습니다.' });
    }
};

export const deletePost = async (req, res) => {
    try {
        const { id } = req.params;
        const result = await deletePostService(id, req.get('If-Match'));
        if (result.code === 'edit_conflict') return res.status(412).json({ message: result.error });

        if (!result.success) {
            return res.status(404).json({ message: result.error });
        }

        res.status(204).send();
    } catch (error) {
        console.error('Failed to delete post', error);
        res.status(500).json({ message: '포스트 삭제에 실패했습니다.' });
    }
};

export const getTrash = async (_req, res) => {
    try {
        const result = await getTrashedPostsService();
        res.set('Cache-Control', 'no-store').json({ posts: result.data, total: result.data.length });
    } catch (error) {
        console.error('Failed to load trash', error);
        res.status(500).json({ message: '휴지통을 불러오지 못했습니다.' });
    }
};

const trashAction = (service, successStatus) => async (req, res) => {
    try {
        const result = await service(req.params.id, req.body);
        if (!result.success) {
            const status = { not_found: 404, precondition_required: 428, edit_conflict: 409, validation_error: 400 }[result.code] ?? 500;
            return res.status(status).json({ message: result.error });
        }
        if (successStatus === 204) return res.status(204).send();
        return res.set('Cache-Control', 'no-store').json(result.data);
    } catch (error) {
        console.error('Trash action failed', error);
        return res.status(500).json({ message: '휴지통 작업에 실패했습니다. 목록을 새로고침해 확인해 주세요.' });
    }
};

export const restoreTrashedPost = trashAction(restoreTrashedPostService, 200);
export const permanentlyDeletePost = trashAction(permanentlyDeletePostService, 204);
