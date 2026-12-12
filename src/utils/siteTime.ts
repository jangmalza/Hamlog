// Post dates (YYYY-MM-DD) are days on the site's calendar: the server's
// ANALYTICS_TIME_ZONE, sent with the auth config and the page bootstrap.
// server/config/timeZone.js keeps the server side of these rules.
const DEFAULT_SITE_TIME_ZONE = 'Asia/Seoul';
const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

let siteTimeZone = DEFAULT_SITE_TIME_ZONE;

const isValidTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

/** Adopts the server's time zone. An empty or unknown value keeps the current one. */
export const configureSiteTimeZone = (value: unknown) => {
  const zone = typeof value === 'string' ? value.trim() : '';
  if (zone && isValidTimeZone(zone)) siteTimeZone = zone;
};

export const getSiteTimeZone = () => siteTimeZone;

/** YYYY-MM-DD on the site's calendar. The browser may be in another time zone. */
export const formatSiteDate = (value: Date | number = Date.now()) => (
  new Intl.DateTimeFormat('en-CA', {
    timeZone: siteTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(value))
);

const DAY_MS = 86_400_000;

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

// The site clock's reading at a whole-second instant, as numbers.
const siteClockParts = (timestamp: number) => Object.fromEntries(
  new Intl.DateTimeFormat('en-US', {
    timeZone: siteTimeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric'
  }).formatToParts(new Date(timestamp)).map(part => [part.type, Number(part.value)])
) as Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number>;

// How far the site clock is ahead of UTC at a whole-second instant.
const siteOffsetAt = (timestamp: number) => {
  const parts = siteClockParts(timestamp);
  const wallClock = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return wallClock - timestamp;
};

const formatOffset = (offsetMs: number) => {
  const minutes = Math.round(Math.abs(offsetMs) / 60_000);
  return `${offsetMs < 0 ? '-' : '+'}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
};

// The first instant of a site calendar day (utcMidnight: that date at 00:00 UTC).
const siteDayStart = (text: string, utcMidnight: number) => {
  // The day starts at midnight in one of the offsets the site uses around it.
  const offsets = [...new Set([utcMidnight - DAY_MS, utcMidnight, utcMidnight + DAY_MS].map(siteOffsetAt))];
  const midnights = offsets
    .map(offset => utcMidnight - offset)
    .filter(instant => siteOffsetAt(instant) === utcMidnight - instant);
  if (midnights.length > 0) return Math.min(...midnights);
  // The clocks skipped midnight that day, so it starts at the change.
  let before = utcMidnight - Math.max(...offsets);
  let after = utcMidnight - Math.min(...offsets);
  while (after - before > 1000) {
    const middle = before + Math.floor((after - before) / 2000) * 1000;
    if (formatSiteDate(middle) < text) before = middle;
    else after = middle;
  }
  return after;
};

// The site clock's date and time at an instant, with its offset.
// ISO 8601 offsets are whole minutes, but before standard time (Seoul until
// 1908) a zone's offset can carry seconds. Round it up to the next minute and
// read the clock in that offset: the text then still names this very instant,
// a few seconds after midnight on the same day.
const formatSiteClock = (instant: number) => {
  const offset = Math.ceil(siteOffsetAt(instant) / 60_000) * 60_000;
  const clock = new Date(instant + offset);
  return `${pad(clock.getUTCFullYear(), 4)}-${pad(clock.getUTCMonth() + 1)}-${pad(clock.getUTCDate())}`
    + `T${pad(clock.getUTCHours())}:${pad(clock.getUTCMinutes())}:${pad(clock.getUTCSeconds())}${formatOffset(offset)}`;
};

/**
 * An ISO 8601 date-time for a stored post date. A date alone is the start of
 * that site day, with the site's offset (usually 00:00; 01:00 when the clocks
 * skipped midnight); a full timestamp keeps its instant. Returns '' for an
 * invalid value.
 */
export const toSiteDateTime = (value?: string) => {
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
