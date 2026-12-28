import { recoverCategoryChange } from '../services/category/categoryPostSync.js';
import { recoverPendingPostSave } from '../models/postSaveModel.js';

let mutationQueue = Promise.resolve();

export function runWithDataStoreLock(task) {
    const queued = mutationQueue.then(async () => {
        await recoverPendingPostSave();
        await recoverCategoryChange();
        return task();
    });
    mutationQueue = queued.catch(() => { });
    return queued;
}
