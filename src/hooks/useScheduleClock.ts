import { useEffect, useState } from 'react';
import type { Post } from '../types/blog';

// Recompute on the nearest deadline, including after a tab has slept.
export function useScheduleClock(posts: Post[]) {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        let timer: number;
        const refresh = () => {
            window.clearTimeout(timer);
            const time = Date.now();
            setNow(time);
            let next = Infinity;
            for (const post of posts) {
                if (post.status !== 'scheduled' || !post.scheduledAt) continue;
                const due = Date.parse(post.scheduledAt);
                if (due > time) next = Math.min(next, due);
            }
            if (Number.isFinite(next)) timer = window.setTimeout(refresh, Math.min(60_000, next - time + 1));
        };
        refresh();
        document.addEventListener('visibilitychange', refresh);
        window.addEventListener('focus', refresh);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', refresh);
            window.removeEventListener('focus', refresh);
        };
    }, [posts]);
    return now;
}
