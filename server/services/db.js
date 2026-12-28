import { recoverCategoryChange } from './category/categoryPostSync.js';
import { mkdir } from 'fs/promises';
import { uploadDir } from '../config/paths.js';
import { ensurePostsFile, readPosts } from '../models/postModel.js';
import { ensureCategoriesFile } from '../models/categoryModel.js';
import { ensureProfileFile } from '../models/profileModel.js';
import { ensureCommentsFile } from '../models/commentModel.js';
import { ensureRevisionsStorage } from '../models/revisionModel.js';
import { recoverPendingPostSave } from '../models/postSaveModel.js';
import { ensurePostViewsFile } from '../models/postViewModel.js';
import { ensureAnalyticsFile } from '../models/analyticsModel.js';
import { recoverPendingPostDeletions } from './postDeletionService.js';

export async function initializeDatabase() {
    try {
        await ensurePostsFile();
        await ensureRevisionsStorage();
        await recoverPendingPostSave();
        await recoverCategoryChange();
        await ensurePostViewsFile(await readPosts());
        await ensureAnalyticsFile();
        await ensureCategoriesFile();
        await ensureProfileFile();
        await ensureCommentsFile();
        await recoverPendingPostDeletions();
        await mkdir(uploadDir, { recursive: true });
        console.log('Database and directories initialized successfully');
    } catch (error) {
        console.error('Failed to initialize database:', error);
        throw error;
    }
}
