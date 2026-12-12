const DEFAULT_TIME_ZONE = 'Asia/Seoul';

// The site's calendar day: daily visitor counts and post dates both use it.
// The setting predates post dates, so it keeps its analytics name.
const resolveSiteTimeZone = () => {
    const configured = String(process.env.ANALYTICS_TIME_ZONE ?? '').trim() || DEFAULT_TIME_ZONE;
    try {
        new Intl.DateTimeFormat('en-CA', { timeZone: configured }).format(new Date());
        return configured;
    } catch {
        return DEFAULT_TIME_ZONE;
    }
};

export const SITE_TIME_ZONE = resolveSiteTimeZone();

const siteDateFormat = new Intl.DateTimeFormat('en-CA', {
    timeZone: SITE_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
});

/** YYYY-MM-DD in the site time zone. toISOString() would give the UTC day. */
export const toSiteDateKey = (date = new Date()) => siteDateFormat.format(date);

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const siteClockFormat = new Intl.DateTimeFormat('en-US', {
    timeZone: SITE_TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric'
});

const DAY_MS = 86_400_000;

const pad = (value, length = 2) => String(value).padStart(length, '0');

// The site clock's reading at a whole-second instant, as numbers.
const siteClockParts = (timestamp) => Object.fromEntries(
    siteClockFormat.formatToParts(new Date(timestamp)).map(part => [part.type, Number(part.value)])
);

// How far the site clock is ahead of UTC at a whole-second instant.
const siteOffsetAt = (timestamp) => {
    const parts = siteClockParts(timestamp);
    const wallClock = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    return wallClock - timestamp;
};

const formatOffset = (offsetMs) => {
    const minutes = Math.round(Math.abs(offsetMs) / 60_000);
    return `${offsetMs < 0 ? '-' : '+'}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
};

// The first instant of a site calendar day (utcMidnight: that date at 00:00 UTC).
const siteDayStart = (text, utcMidnight) => {
    // The day starts at midnight in one of the offsets the site uses around it.
    const offsets = [...new Set([utcMidnight - DAY_MS, utcMidnight, utcMidnight + DAY_MS].map(siteOffsetAt))];
    const midnights = offsets
        .map(offset => utcMidnight - offset)
        .filter(instant => siteOffsetAt(instant) === utcMidnight - instant);
    if (midnights.length > 0) return Math.min(...midnights);
    // The clocks skipped midnight that day (Cairo and Beirut start daylight
    // saving at 00:00), so the day starts at the change.
    let before = utcMidnight - Math.max(...offsets);
    let after = utcMidnight - Math.min(...offsets);
    while (after - before > 1000) {
        const middle = before + Math.floor((after - before) / 2000) * 1000;
        if (toSiteDateKey(new Date(middle)) < text) before = middle;
        else after = middle;
    }
    return after;
};

// The site clock's date and time at an instant, with its offset.
// ISO 8601 offsets are whole minutes, but before standard time (Seoul until
// 1908) a zone's offset can carry seconds. Round it up to the next minute and
// read the clock in that offset: the text then still names this very instant,
// a few seconds after midnight on the same day.
const formatSiteClock = (instant) => {
    const offset = Math.ceil(siteOffsetAt(instant) / 60_000) * 60_000;
    const clock = new Date(instant + offset);
    return `${pad(clock.getUTCFullYear(), 4)}-${pad(clock.getUTCMonth() + 1)}-${pad(clock.getUTCDate())}`
        + `T${pad(clock.getUTCHours())}:${pad(clock.getUTCMinutes())}:${pad(clock.getUTCSeconds())}${formatOffset(offset)}`;
};

/**
 * An ISO 8601 date-time for a stored post date. A date alone (YYYY-MM-DD) is a
 * site calendar day, so it becomes the start of that day in the site time zone,
 * with its offset (usually 00:00; 01:00 when the clocks skipped midnight). Read
 * as UTC midnight it could lie hours after the real publish time. A full
 * timestamp keeps its instant; an invalid value gives ''.
 */
export const toSiteDateTime = (value) => {
    const text = String(value ?? '').trim();
    const match = DATE_KEY_PATTERN.exec(text);
    if (match) {
        const utcMidnight = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
        if (new Date(utcMidnight).toISOString().slice(0, 10) !== text) return '';
        return formatSiteClock(siteDayStart(text, utcMidnight));
    }
    const timestamp = Date.parse(text);
    return Number.isNaN(timestamp) ? '' : new Date(timestamp).toISOString();
};
