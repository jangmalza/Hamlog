// Seoul has no daylight saving time, so these expectations hold all year.
process.env.TZ = 'Asia/Seoul';

const { default: test } = await import('node:test');
const { default: assert } = await import('node:assert/strict');
const { execFileSync } = await import('node:child_process');
const { toIsoDateTime } = await import('../../src/utils/adminDate.ts');
const { configureSiteTimeZone, formatSiteDate, getSiteTimeZone, toSiteDateTime } = await import('../../src/utils/siteTime.ts');
const { getSavedSchedule, isPastScheduleChange, restoreKeptPublishing } = await import('../../src/utils/postStatus.ts');
const { matchPostEditorShortcut } = await import('../../src/hooks/usePostEditorShortcuts.ts');

test('post dates use the site calendar day, not the UTC day or the browser day', () => {
  assert.equal(getSiteTimeZone(), 'Asia/Seoul');
  // 08:30 on 10 December in Seoul is still 9 December in UTC.
  const morning = new Date('2026-12-09T23:30:00.000Z');
  assert.equal(morning.toISOString().slice(0, 10), '2026-12-09');
  assert.equal(formatSiteDate(morning), '2026-12-10');
  assert.equal(formatSiteDate(new Date('2026-12-10T14:59:00.000Z')), '2026-12-10');
  assert.equal(formatSiteDate(new Date('2026-12-10T15:00:00.000Z')), '2026-12-11');
  // A schedule typed into the datetime-local input gets its site day.
  assert.equal(formatSiteDate(new Date(toIsoDateTime('2026-12-11T07:00'))), '2026-12-11');

  // The server's zone wins over the browser's (this process runs in Seoul).
  try {
    configureSiteTimeZone('America/New_York');
    assert.equal(formatSiteDate(morning), '2026-12-09');
    configureSiteTimeZone('Not/AZone');
    configureSiteTimeZone('');
    configureSiteTimeZone(undefined);
    assert.equal(getSiteTimeZone(), 'America/New_York');
  } finally {
    configureSiteTimeZone('Asia/Seoul');
  }
});

test('a post date becomes the start of that site day, the same on client and server', () => {
  assert.equal(toSiteDateTime('2026-12-11'), '2026-12-11T00:00:00+09:00');
  // Never after the real publish time: 01:30 in Seoul on the 11th is 16:30 UTC on the 10th.
  assert.ok(Date.parse(toSiteDateTime('2026-12-11')) <= Date.parse('2026-12-10T16:30:00.000Z'));
  assert.equal(toSiteDateTime('2026-12-10T16:30:00.000Z'), '2026-12-10T16:30:00.000Z');
  for (const invalid of ['', 'garbage', '2026-02-30', undefined]) {
    assert.equal(toSiteDateTime(invalid), '');
  }

  const dates = ['2026-03-08', '2026-03-09', '2026-04-05', '2026-07-01', '2026-10-04', '2026-11-01', '2026-12-11'];
  const atMidnight = (offsets) => dates.map((date, index) => [date, `${date}T00:00:00${offsets[index]}`]);
  const expected = {
    'Asia/Seoul': [
      ...atMidnight(['+09:00', '+09:00', '+09:00', '+09:00', '+09:00', '+09:00', '+09:00']),
      // Local mean time (+8:27:52) until 1908: offsets are written in whole
      // minutes, so the first second of the day reads a few seconds past 00:00.
      ['1900-01-01', '1900-01-01T00:00:08+08:28'],
      // Standard time (+8:30) began at that midnight, skipping 2 minutes 8 seconds.
      ['1908-04-01', '1908-04-01T00:02:08+08:30']
    ],
    // Paris mean time (+0:09:21) until 1911: rounded down, 00:00 would fall on the day before.
    'Europe/Paris': [['1900-01-01', '1900-01-01T00:00:39+00:10']],
    // −0:43:08 until 1919, −0:44:30 until UTC began at midnight on 7 January 1972.
    'Africa/Monrovia': [
      ['1900-01-01', '1900-01-01T00:00:08-00:43'],
      ['1919-03-01', '1919-03-01T00:00:30-00:44'],
      ['1972-01-07', '1972-01-07T00:44:30+00:00']
    ],
    // Daylight saving starts at 02:00 on 8 March and ends at 02:00 on 1 November.
    'America/New_York': atMidnight(['-05:00', '-04:00', '-04:00', '-04:00', '-04:00', '-04:00', '-05:00']),
    // Half-hour daylight saving: ends 5 April, starts 4 October (both at 02:00).
    'Australia/Lord_Howe': atMidnight(['+11:00', '+11:00', '+11:00', '+10:30', '+10:30', '+11:00', '+11:00']),
    // These clocks skip midnight when daylight saving starts: the day starts at 01:00.
    // When it ends they go back from 00:00 to 23:00, so the day starts at the second midnight.
    'Africa/Cairo': [['2026-04-23', '2026-04-23T00:00:00+02:00'], ['2026-04-24', '2026-04-24T01:00:00+03:00'], ['2026-04-25', '2026-04-25T00:00:00+03:00']],
    'Asia/Beirut': [['2026-03-29', '2026-03-29T01:00:00+03:00'], ['2026-10-25', '2026-10-25T00:00:00+02:00']],
    'America/Santiago': [['2026-09-06', '2026-09-06T01:00:00-03:00'], ['2026-04-05', '2026-04-05T00:00:00-04:00']]
  };
  for (const [zone, pairs] of Object.entries(expected)) {
    const days = pairs.map(([date]) => date);
    const wanted = pairs.map(([, value]) => value);
    try {
      configureSiteTimeZone(zone);
      assert.deepEqual(days.map(date => toSiteDateTime(date)), wanted, zone);
      for (const [date, value] of pairs) {
        // The first second of that site day, not the last second of the day before.
        assert.equal(formatSiteDate(Date.parse(value)), date, `${zone} ${date}`);
        assert.notEqual(formatSiteDate(Date.parse(value) - 1000), date, `${zone} ${date} starts there`);
      }
    } finally {
      configureSiteTimeZone('Asia/Seoul');
    }
    const server = JSON.parse(execFileSync(process.execPath, [
      '--input-type=module',
      '-e',
      `const { toSiteDateTime } = await import(${JSON.stringify(new URL('../config/timeZone.js', import.meta.url).href)});
       console.log(JSON.stringify(${JSON.stringify(days)}.map(date => toSiteDateTime(date))));`
    ], { env: { ...process.env, ANALYTICS_TIME_ZONE: zone } }).toString());
    assert.deepEqual(server, wanted, `server ${zone}`);
  }
});

test('a post date shows as written in any browser time zone', () => {
  const shown = (zone) => JSON.parse(execFileSync(process.execPath, [
    '--input-type=module',
    '-e',
    `const { formatDate } = await import(${JSON.stringify(new URL('../../src/utils/formatDate.ts', import.meta.url).href)});
     console.log(JSON.stringify([formatDate('2026-12-11'), formatDate('2026-12-10T16:30:00.000Z')]));`
  ], { env: { ...process.env, TZ: zone } }).toString());
  // A post date is a site day; a comment's timestamp shows in the viewer's zone.
  assert.deepEqual(shown('America/Los_Angeles'), ['2026년 12월 11일', '2026년 12월 10일']);
  assert.deepEqual(shown('Asia/Seoul'), ['2026년 12월 11일', '2026년 12월 11일']);
});

test('a restore reports when the passed schedule of a revision was not applied', () => {
  const revision = { status: 'scheduled', scheduledAt: '2026-01-05T03:04:00.000Z' };
  assert.equal(restoreKeptPublishing(revision, { status: 'published' }), true);
  assert.equal(restoreKeptPublishing(revision, { status: 'draft' }), true);
  assert.equal(restoreKeptPublishing(revision, { status: 'scheduled', scheduledAt: '2026-12-31T00:00:00.000Z' }), true);
  // The same schedule came back: it was applied (written another way, it is the same instant).
  assert.equal(restoreKeptPublishing(revision, { status: 'scheduled', scheduledAt: '2026-01-05T03:04:00.000Z' }), false);
  assert.equal(restoreKeptPublishing(revision, { status: 'scheduled', scheduledAt: '2026-01-05T12:04:00+09:00' }), false);
  assert.equal(restoreKeptPublishing({ status: 'published' }, { status: 'draft' }), false);
  assert.equal(restoreKeptPublishing(undefined, { status: 'draft' }), false);
});

test('a schedule may only move into the future, but a saved one may stay', () => {
  const now = Date.parse('2026-12-10T12:00:00+09:00');
  assert.equal(isPastScheduleChange('2026-12-10T11:59', undefined, now), true);
  assert.equal(isPastScheduleChange('2026-12-10T12:00', undefined, now), true);
  assert.equal(isPastScheduleChange('2026-12-10T12:01', undefined, now), false);
  assert.equal(isPastScheduleChange('', undefined, now), false);
  assert.equal(isPastScheduleChange('not-a-date', undefined, now), false);

  // The post went public at its saved time; editing it keeps that schedule.
  const saved = '2026-12-01T00:30:45.000Z';
  assert.equal(isPastScheduleChange('2026-12-01T09:30', saved, now), false);
  assert.equal(isPastScheduleChange('2026-12-01T09:31', saved, now), true);
  assert.equal(isPastScheduleChange('2026-12-02T09:30', saved, now), true);

  assert.equal(getSavedSchedule({ status: 'scheduled', scheduledAt: saved }), saved);
  assert.equal(getSavedSchedule({ status: 'published', scheduledAt: saved }), undefined);
  assert.equal(getSavedSchedule(null), undefined);
});

test('editor shortcuts are recognized without stealing other key combinations', () => {
  const key = (value, modifiers = {}) => ({ key: value, code: '', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...modifiers });
  assert.equal(matchPostEditorShortcut(key('s', { ctrlKey: true })), 'save');
  assert.equal(matchPostEditorShortcut(key('S', { metaKey: true, shiftKey: true })), 'saveDraft');
  assert.equal(matchPostEditorShortcut(key('Enter', { ctrlKey: true })), 'publish');
  assert.equal(matchPostEditorShortcut(key('Enter', { metaKey: true })), 'publish');
  assert.equal(matchPostEditorShortcut(key('P', { altKey: true, shiftKey: true })), 'togglePreview');
  // macOS: Option+Shift+P types '∏'; the physical key still says P.
  assert.equal(matchPostEditorShortcut(key('∏', { code: 'KeyP', altKey: true, shiftKey: true })), 'togglePreview');
  assert.equal(matchPostEditorShortcut(key('π', { code: 'KeyP', altKey: true })), null);
  // Windows AltGr (Ctrl+Alt) types characters: AltGr+Shift+P is 'Ö' on US-International.
  assert.equal(matchPostEditorShortcut(key('Ö', { code: 'KeyP', ctrlKey: true, altKey: true, shiftKey: true })), null);
  // Dvorak puts L on the physical P key: Alt+Shift+L is not the preview key.
  assert.equal(matchPostEditorShortcut(key('L', { code: 'KeyP', altKey: true, shiftKey: true })), null);
  assert.equal(matchPostEditorShortcut(key('Enter')), null);
  assert.equal(matchPostEditorShortcut(key('Enter', { shiftKey: true })), null);
  assert.equal(matchPostEditorShortcut(key('s')), null);
  assert.equal(matchPostEditorShortcut(key('s', { ctrlKey: true, altKey: true })), null);
  assert.equal(matchPostEditorShortcut(key('b', { ctrlKey: true })), null);
});
