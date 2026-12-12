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
