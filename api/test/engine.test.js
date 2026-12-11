'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const e = require('../src/engine');

test('day-of-year helpers', () => {
  assert.equal(e.doyFromDate('2025-01-01'), 1);
  assert.equal(e.doyFromDate('2025-12-31'), 365);
  assert.equal(e.doyFromDate('2024-12-31'), 366);
  assert.equal(e.doyFromDate('2025-02-29'), null);
  assert.equal(e.dateFromDoy(2025, 60), '2025-03-01');
  assert.equal(e.normalizeDoy(0, 365), 365);
  assert.equal(e.normalizeDoy(370, 365), 5);
});

test('rcal seasonal block spans whole months by default', () => {
  const w = e.rcalToWindow({ fuzzy_start: true, recurrence: [{ pattern: 'annual', season_start: 'apr', season_end: 'may' }] }, 2025);
  assert.equal(w.start, e.doyFromDate('2025-04-01'));
  assert.equal(w.end, e.doyFromDate('2025-05-31'));
  assert.equal(w.fuzzyStart, true);
  assert.equal(w.fuzzyEnd, false);
});

test('rcal block honors season_start_day/season_end_day and wraps', () => {
  const w = e.rcalToWindow({ recurrence: [{ pattern: 'annual', season_start: 'nov', season_start_day: 15, season_end: 'feb', season_end_day: 10 }] }, 2025);
  assert.equal(w.start, e.doyFromDate('2025-11-15'));
  assert.equal(w.end, e.doyFromDate('2025-02-10'));
  assert.ok(e.wraps(w));
  assert.ok(e.inWindow(w, 1));
  assert.ok(!e.inWindow(w, 100));
});

test('personal window from 1 to many finds', () => {
  assert.equal(e.personalWindow([], 365), null);
  const one = e.personalWindow([180], 365);
  assert.deepEqual([one.start, one.end], [170, 190]);
  const many = e.personalWindow([170, 175, 180, 185, 190, 195, 200], 365);
  assert.ok(many.start >= 170 && many.start <= 175, `start ${many.start}`);
  assert.ok(many.end >= 195 && many.end <= 200, `end ${many.end}`);
});

test('personal window handles a Dec/Jan cluster', () => {
  const w = e.personalWindow([355, 360, 3, 8, 12], 365);
  assert.ok(e.wraps(w), JSON.stringify(w));
  assert.ok(e.inWindow(w, 1));
  assert.ok(!e.inWindow(w, 180));
});

test('GDD accumulation and threshold lookup', () => {
  const cum = e.gddCumulative([20, 20, 5, 30], [10, 10, 0, 20]);
  assert.deepEqual(cum, [5, 10, 10, 25]);
  assert.equal(e.doyWhenReached(cum, 10), 2);
  assert.equal(e.doyWhenReached(cum, 26), null);
  assert.deepEqual(e.gddCumulative([20, null, 20], [10, 5, 10]), [5, null, null]);
});

function linearCurve(n, perDay, knownDays) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(knownDays == null || i < knownDays ? Math.round((i + 1) * perDay * 10) / 10 : null);
  return out;
}

test('season shift: warmer year runs ahead (negative)', () => {
  const ref = linearCurve(365, 5);
  const cur = linearCurve(365, 6, 150); // 20% warmer, known through day 150
  const s = e.seasonShift(cur, [ref]);
  assert.equal(s, -30); // reaches day-150 GDD of the warmer year 30 days earlier in the reference year
});

test('season shift is null early in the year', () => {
  const ref = linearCurve(365, 5);
  const cur = linearCurve(365, 0.1, 30);
  assert.equal(e.seasonShift(cur, [ref]), null);
});

test('projected curve continues with reference increments', () => {
  const ref = linearCurve(365, 5);
  const cur = linearCurve(365, 6, 100);
  const p = e.projectCurve(cur, [ref], 365);
  assert.equal(p.length, 365);
  assert.equal(p[99], 600);
  assert.equal(p[100], 605);
});

test('predictWindow prefers GDD when 3+ finds carry GDD', () => {
  const ref = linearCurve(365, 5);
  const cur = linearCurve(365, 6, 100);
  // finds historically at GDD 900-1000 (days 180-200 in ref)
  const finds = [180, 190, 200].map((doy) => ({ doy, gdd: doy * 5 }));
  const p = e.predictWindow(finds, null, { year: 2026, n: 365, isCurrentYear: true, currentCum: cur, refCums: [ref], shift: e.seasonShift(cur, [ref]) });
  assert.equal(p.basis, 'gdd');
  // projected: 600 at day 100, +5/day -> 900 at day 160
  assert.ok(p.window.start >= 158 && p.window.start <= 165, JSON.stringify(p.window));
});

test('predictWindow falls back to personal+shift, then baseline', () => {
  const p1 = e.predictWindow([{ doy: 180, gdd: null }], { start: 150, end: 200 }, { year: 2026, n: 365, isCurrentYear: true, shift: -5 });
  assert.equal(p1.basis, 'personal+shift');
  assert.deepEqual([p1.window.start, p1.window.end], [165, 185]);
  const p2 = e.predictWindow([], { start: 150, end: 200 }, { year: 2026, n: 365, isCurrentYear: false, shift: null });
  assert.equal(p2.basis, 'baseline');
});

test('status: ripe, soon, later, past', () => {
  const w = { start: 100, end: 120 };
  assert.equal(e.statusFor(w, 110, 365, 7), 'ripe');
  assert.equal(e.statusFor(w, 95, 365, 7), 'soon');
  assert.equal(e.statusFor(w, 50, 365, 7), 'later');
  assert.equal(e.statusFor(w, 200, 365, 7), 'past');
  assert.equal(e.daysUntil(w, 95, 365), 5);
});

test('insights describe habitat, rain and temperature', () => {
  const finds = [
    { doy: 170, habitat: ['mixed oak'], precip7: 40, tmean: 21, year: 2024 },
    { doy: 175, habitat: ['mixed oak', 'creek'], precip7: 35, tmean: 22, year: 2025 },
    { doy: 180, habitat: ['pine'], precip7: 30, tmean: 23, year: 2025 }
  ];
  const out = e.insights(finds, 365);
  assert.ok(out.some((s) => s.includes('2 of 3 finds were in mixed oak')), out.join(' | '));
  assert.ok(out.some((s) => s.includes('35 mm (wet)')), out.join(' | '));
  assert.ok(out.some((s) => s.includes('2 seasons')), out.join(' | '));
});

test('Meeus solstices and equinoxes land on known dates', () => {
  const m = require('../../docs/meeus.js');
  // Published UTC dates: 2024-03-20, 2024-06-20, 2024-09-22, 2024-12-21; 2025-06-21; 2026-03-20.
  const d = (y, k) => m.event(y, k).toISOString().slice(0, 10);
  assert.equal(d(2024, 0), '2024-03-20');
  assert.equal(d(2024, 1), '2024-06-20');
  assert.equal(d(2024, 2), '2024-09-22');
  assert.equal(d(2024, 3), '2024-12-21');
  assert.equal(d(2025, 1), '2025-06-21');
  assert.equal(d(2026, 0), '2026-03-20');
});

test('seed library parses for every entry', () => {
  const seed = require('../data/seed-species.rcal.json');
  assert.ok(seed.length >= 20);
  for (const b of seed) {
    const w = e.rcalToWindow(b, 2026);
    assert.ok(w && w.start && w.end, b.id);
    assert.equal(b.recurrence[0].pattern, 'annual');
    assert.ok(!('days' in b.recurrence[0]) && !('time_start' in b.recurrence[0]), b.id);
  }
});

test('fixed (scheduled) seasons ignore weather shift and personal logs', () => {
  const seed = require('../data/seed-species.rcal.json');
  const nfl = seed.find((b) => b.id === 'nfl');
  const base = e.rcalToWindow(nfl, 2026);
  assert.ok(base.end < base.start, 'NFL wraps past Dec 31');
  const p = e.predictWindow([{ doy: 100, year: 2025, habitat: [] }], base, { year: 2026, n: 365, isCurrentYear: true, shift: 20, fixed: true });
  assert.deepEqual(p.window, base);
  assert.equal(p.basis, 'fixed');
});
