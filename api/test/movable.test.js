'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const e = require('../src/engine');
const m = require('../src/movable');
const seeds = require('../data/seed-species.rcal.json');

function span(id, year) {
  const w = e.rcalToWindow(seeds.find((s) => s.id === id), year);
  if (!w) return null;
  const end = w.end < w.start ? e.dateFromDoy(year + 1, w.end) : e.dateFromDoy(year, w.end);
  return [e.dateFromDoy(year, w.start), end];
}

// Reference dates from published sources: hebcal, Farmers' Almanac, Wego, Gulf News.
test('Hanukkah moves with the Hebrew calendar and wraps the new year', () => {
  assert.deepEqual(span('hanukkah', 2026), ['2026-12-04', '2026-12-12']);
  assert.deepEqual(span('hanukkah', 2027), ['2027-12-24', '2028-01-01']);
  assert.ok(e.wraps(e.rcalToWindow(seeds.find((s) => s.id === 'hanukkah'), 2027)));
});
test('Ramadan follows the Islamic calendar and drifts earlier each year', () => {
  assert.equal(span('ramadan', 2026)[0], '2026-02-18');
  assert.equal(span('ramadan', 2027)[0], '2027-02-08');
  assert.equal(span('ramadan', 2028)[0], '2028-01-28');
});
test('Lunar New Year uses the checked table, including years Intl gets wrong', () => {
  assert.equal(span('lunar-new-year', 2027)[0], '2027-02-06');
  assert.equal(span('lunar-new-year', 2030)[0], '2030-02-03');
  assert.deepEqual(span('lunar-new-year', 2027), ['2027-02-06', '2027-02-20']);
  assert.equal(span('lunar-new-year', 2040 + 5), null);
});
test('Easter-based windows', () => {
  assert.equal(new Date(m.easterMs(2027)).toISOString().slice(0, 10), '2027-03-28');
  assert.equal(new Date(m.easterMs(2026)).toISOString().slice(0, 10), '2026-04-05');
  assert.deepEqual(span('lent', 2027), ['2027-02-10', '2027-03-27']);
  assert.deepEqual(span('holy-week', 2027), ['2027-03-21', '2027-03-28']);
  assert.deepEqual(span('carnival-mardi-gras', 2027), ['2027-01-06', '2027-02-09']);
});
test('Passover and Sukkot', () => {
  assert.deepEqual(span('passover', 2027), ['2027-04-21', '2027-04-29']);
  assert.deepEqual(span('sukkot', 2026), ['2026-09-25', '2026-10-02']);
});
test('sanitizeMovable accepts good input and rejects bad input', () => {
  const ok = m.sanitizeMovable({ calendar: 'hebrew', month: 'kislev', day: 25, offset: -1, lengthDays: 9 });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.start.month, 'Kislev');
  assert.equal(m.sanitizeMovable({ calendar: 'hebrew', month: 'Nope', day: 1, lengthDays: 3 }).ok, false);
  assert.equal(m.sanitizeMovable({ calendar: 'islamic', month: 13, day: 1, lengthDays: 3 }).ok, false);
  assert.equal(m.sanitizeMovable({ calendar: 'easter', offset: 9999, lengthDays: 3 }).ok, false);
  assert.equal(m.sanitizeMovable({ calendar: 'easter', offset: -46, lengthDays: 0 }).ok, false);
  assert.equal(m.sanitizeMovable({ calendar: 'mayan', offset: 0, lengthDays: 3 }).ok, false);
  assert.equal(m.sanitizeMovable({ calendar: 'chinese', offset: 0, lengthDays: 15 }).ok, true);
});
test('a user-built movable block resolves like a seed', () => {
  const v = m.sanitizeMovable({ calendar: 'easter', offset: -46, lengthDays: 46 }).value;
  const w = e.rcalToWindow({ recurrence: [{ pattern: 'annual', movable: v }] }, 2027);
  assert.equal(e.dateFromDoy(2027, w.start), '2027-02-10');
});

// ---- library packs 1-6 ----
const { orthodoxEasterMs, resolveMovable, sanitizeMovable } = m;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const seed = (id) => seeds.find((b) => b.id === id).recurrence[0].movable;

test('Orthodox Easter matches published dates (ACROD, OfficeHolidays)', () => {
  assert.equal(iso(orthodoxEasterMs(2026)), '2026-04-12');
  assert.equal(iso(orthodoxEasterMs(2027)), '2027-05-02');
  assert.equal(iso(orthodoxEasterMs(2028)), '2028-04-16');
  assert.equal(iso(orthodoxEasterMs(2029)), '2029-04-08');
});

test('US daylight saving and Advent resolve via nth-weekday anchors', () => {
  const dst = (y) => resolveMovable(seed('us-daylight-saving'), y);
  assert.deepEqual([iso(dst(2026).startMs), iso(dst(2026).endMs)], ['2026-03-08', '2026-11-01']);
  assert.deepEqual([iso(dst(2027).startMs), iso(dst(2027).endMs)], ['2027-03-14', '2027-11-07']);
  const adv = (y) => resolveMovable(seed('advent'), y);
  assert.deepEqual([iso(adv(2026).startMs), iso(adv(2026).endMs)], ['2026-11-29', '2026-12-24']);
  assert.equal(iso(adv(2027).startMs), '2027-11-28');
  assert.equal(iso(adv(2028).startMs), '2028-12-03');
});

test('Jewish, Islamic, Orthodox and Hindu library holidays match published 2027 dates', () => {
  const r = (id, y) => resolveMovable(seed(id), y);
  assert.deepEqual([iso(r('rosh-hashanah', 2027).startMs), iso(r('rosh-hashanah', 2027).endMs)], ['2027-10-01', '2027-10-03']);
  assert.deepEqual([iso(r('yom-kippur', 2027).startMs), iso(r('yom-kippur', 2027).endMs)], ['2027-10-10', '2027-10-11']);
  assert.deepEqual([iso(r('eid-al-adha', 2027).startMs), iso(r('eid-al-adha', 2027).endMs)], ['2027-05-16', '2027-05-19']);
  assert.deepEqual([iso(r('eastertide', 2027).startMs), iso(r('eastertide', 2027).endMs)], ['2027-03-28', '2027-05-16']);
  assert.deepEqual([iso(r('orthodox-great-lent', 2027).startMs), iso(r('orthodox-great-lent', 2027).endMs)], ['2027-03-15', '2027-05-01']);
  assert.deepEqual([iso(r('orthodox-holy-week', 2027).startMs), iso(r('orthodox-holy-week', 2027).endMs)], ['2027-04-25', '2027-05-02']);
  assert.deepEqual([iso(r('diwali', 2027).startMs), iso(r('diwali', 2027).endMs)], ['2027-10-27', '2027-10-31']);
  assert.deepEqual([iso(r('holi', 2027).startMs), iso(r('holi', 2027).endMs)], ['2027-03-21', '2027-03-22']);
  assert.deepEqual([iso(r('sharad-navratri', 2027).startMs), iso(r('sharad-navratri', 2027).endMs)], ['2027-09-30', '2027-10-09']);
  assert.equal(r('diwali', 2035), null, 'outside the verified table there is no window');
});

test('library seeds: unique ids, valid categories, every window sourced', () => {
  const cats = ['sports', 'culture', 'weather', 'sky', 'fungi', 'plants', 'fruit', 'vegetables', 'nuts', 'fish', 'hunting', 'wildlife', 'other'];
  const ids = new Set();
  for (const b of seeds) {
    assert.ok(!ids.has(b.id), 'duplicate ' + b.id);
    ids.add(b.id);
    assert.ok(cats.includes(b.category), b.id + ' category');
    assert.ok(b.source && b.source.length > 20, b.id + ' needs a source');
    assert.ok(b.recurrence && b.recurrence[0].pattern === 'annual', b.id + ' recurrence');
  }
  assert.ok(seeds.filter((b) => b.category === 'vegetables').length >= 25);
});

test('sanitizeMovable still rejects library-only calendars', () => {
  assert.equal(sanitizeMovable({ calendar: 'table', lengthDays: 3 }).ok, false);
  assert.equal(sanitizeMovable({ calendar: 'orthodox', lengthDays: 3 }).ok, false);
});
