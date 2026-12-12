import { getRequestOrigin, isTrustedOrigin } from '../config/security.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SAFE_METHODS = new Set(['GET', 'HEAD']);

// Browsers send no Origin header on same-origin GET requests, and the site's
// Referrer-Policy (no-referrer) removes the Referer. They still label every
// request with Fetch Metadata, which page scripts cannot set or change.
// Mode cors limits this to the page's own fetch() calls: an <img> or <iframe>
// pointed at the API (say, from a link card's image URL) is no-cors or
// navigate, and stays refused.
const isSameOriginRead = (req) => (
    SAFE_METHODS.has(req.method)
    && req.get('sec-fetch-site') === 'same-origin'
    && req.get('sec-fetch-mode') === 'cors'
);

export function requireTrustedRequestOrigin(req, res, next) {
    const requestOrigin = getRequestOrigin(req);
    const trusted = requestOrigin
        ? isTrustedOrigin(req, requestOrigin)
        : isSameOriginRead(req);
    if (!trusted) {
        return res.status(403).json({ message: '유효하지 않은 요청 출처입니다.' });
    }

    next();
}

export function requireTrustedOrigin(req, res, next) {
    if (!MUTATING_METHODS.has(req.method)) {
        return next();
    }

    return requireTrustedRequestOrigin(req, res, next);
}
