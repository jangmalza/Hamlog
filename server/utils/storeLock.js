import { recoverPendingPostSave } from '../models/postSaveModel.js';

let mutationQueue = Promise.resolve();

export function runWithDataStoreLock(task) {
    const queued = mutationQueue.then(async () => {
        await recoverPendingPostSave();
        return task();
    });
    mutationQueue = queued.catch(() => { });
    return queued;
}
