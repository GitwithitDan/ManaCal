'use strict';
// Movable windows: seasons whose calendar dates change every year because they follow another calendar.
// Pure functions, no I/O. All dates are UTC midnights (ms).
//
// .rcal extension (ManaCal v0.2):
//   { "pattern": "annual", "movable": {
//       "calendar": "hebrew" | "islamic" | "chinese" | "easter",   // chinese = days from Lunar New Year (2020-2036)
//       "start": { "month": "Kislev", "day": 25, "offset": -1 },   // lunar anchor (month + day, offset in days)
//       "start": { "offset": -46 },                                // easter anchor (days from Easter Sunday)
//       "start": { "fixed": { "month": "jan", "day": 6 } },        // fixed Gregorian anchor
//       "length_days": 8,                                          // OR "end": { ...anchor }
//   } }
// If a lunar date occurs twice in one Gregorian year (Islamic months drift about 11 days a year), the first
// occurrence in the year is used.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY = 86400000;

const CALENDARS = {
  hebrew: { intl: 'hebrew', byName: true },
  islamic: { intl: 'islamic-umalqura', byName: false }
};
// Intl's Chinese calendar is off by a day in some years (2027 and 2030), so Lunar New Year comes from a table
// checked against published dates (travelchinaguide, chinatravel.com, topmarks, calendardate). Outside it: no window.
const LUNAR_NEW_YEAR = {
  2020: '01-25', 2021: '02-12', 2022: '02-01', 2023: '01-22', 2024: '02-10', 2025: '01-29', 2026: '02-17',
  2027: '02-06', 2028: '01-26', 2029: '02-13', 2030: '02-03', 2031: '01-23', 2032: '02-11', 2033: '01-31',
  2034: '02-19', 2035: '02-08', 2036: '01-28'
};
function lunarNewYearMs(year) {
  const md = LUNAR_NEW_YEAR[year];
  if (!md) return null;
  const [m, d] = md.split('-').map(Number);
  return Date.UTC(year, m - 1, d);
}
const HEBREW_MONTHS = ['Tishri', 'Heshvan', 'Kislev', 'Tevet', 'Shevat', 'Adar', 'Nisan', 'Iyar', 'Sivan', 'Tamuz', 'Av', 'Elul'];
const ISLAMIC_MONTHS = ['Muharram', 'Safar', 'Rabi I', 'Rabi II', 'Jumada I', 'Jumada II', 'Rajab', 'Shaban', 'Ramadan', 'Shawwal', 'Dhul Qadah', 'Dhul Hijjah'];
const CALENDAR_IDS = ['hebrew', 'islamic', 'chinese', 'easter'];

const formatters = {};
function fmt(cal) {
  if (!formatters[cal]) {
    const c = CALENDARS[cal];
    formatters[cal] = new Intl.DateTimeFormat('en-u-ca-' + c.intl + '-nu-latn', {
      timeZone: 'UTC',
      year: 'numeric',
      month: c.byName ? 'long' : 'numeric',
      day: 'numeric'
    });
  }
  return formatters[cal];
}
function lunarParts(cal, ms) {
  const o = {};
  for (const p of fmt(cal).formatToParts(ms)) o[p.type] = p.value;
  return o;
}

// Western Easter Sunday (Meeus/Jones/Butcher algorithm), UTC ms.
function easterMs(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(year, month - 1, day);
}

const lunarCache = new Map();
// First Gregorian date in `year` on which the given lunar month/day occurs, or null.
function findLunar(cal, month, day, year) {
  const key = [cal, month, day, year].join('|');
  if (lunarCache.has(key)) return lunarCache.get(key);
  const want = CALENDARS[cal].byName ? String(month).toLowerCase() : String(Number(month));
  let hit = null;
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year, 11, 31);
  for (let ms = start; ms <= end; ms += DAY) {
    const p = lunarParts(cal, ms);
    if (Number(p.day) !== Number(day)) continue;
    const got = String(p.month).toLowerCase();
    // Hebrew: "Adar" also matches Adar II in leap years.
    const ok = got === want || (cal === 'hebrew' && want === 'adar' && got === 'adar ii');
    if (ok) {
      hit = ms;
      break;
    }
  }
  lunarCache.set(key, hit);
  return hit;
}

function resolveAnchor(calendar, a, year) {
  if (!a || typeof a !== 'object') return null;
  const off = Number.isFinite(Number(a.offset)) ? Math.round(Number(a.offset)) : 0;
  if (a.fixed) {
    const mi = MONTHS.indexOf(String(a.fixed.month).toLowerCase().slice(0, 3));
    const d = Number(a.fixed.day);
    if (mi < 0 || !Number.isFinite(d)) return null;
    return Date.UTC(year, mi, d) + off * DAY;
  }
  if (calendar === 'easter') return easterMs(year) + off * DAY;
  if (calendar === 'chinese') {
    const base = lunarNewYearMs(year);
    return base == null ? null : base + off * DAY;
  }
  if (!CALENDARS[calendar]) return null;
  const base = findLunar(calendar, a.month, a.day, year);
  return base == null ? null : base + off * DAY;
}

// -> { startMs, endMs } for the Gregorian year, or null.
function resolveMovable(m, year) {
  if (!m || !CALENDAR_IDS.includes(m.calendar)) return null;
  const s = resolveAnchor(m.calendar, m.start, year);
  if (s == null) return null;
  let e;
  if (m.end) e = resolveAnchor(m.calendar, m.end, year);
  else {
    const len = Math.round(Number(m.length_days));
    if (!Number.isFinite(len) || len < 1) return null;
    e = s + (len - 1) * DAY;
  }
  if (e == null || e < s) return null;
  return { startMs: s, endMs: e };
}

// Validate and normalise a user-submitted movable definition. Returns { ok, value } or { ok:false, error }.
function sanitizeMovable(b) {
  if (!b || typeof b !== 'object') return { ok: false, error: 'Missing calendar settings.' };
  const calendar = b.calendar;
  if (!CALENDAR_IDS.includes(calendar)) return { ok: false, error: 'Unknown calendar.' };
  const len = Math.round(Number(b.lengthDays));
  if (!Number.isFinite(len) || len < 1 || len > 120) return { ok: false, error: 'Length must be 1 to 120 days.' };
  const off = Number.isFinite(Number(b.offset)) ? Math.round(Number(b.offset)) : 0;
  if (Math.abs(off) > 400) return { ok: false, error: 'Offset is out of range.' };
  let start;
  if (calendar === 'easter' || calendar === 'chinese') start = { offset: off };
  else {
    const day = Math.round(Number(b.day));
    if (!Number.isFinite(day) || day < 1 || day > 30) return { ok: false, error: 'Day must be 1 to 30.' };
    let month;
    if (calendar === 'hebrew') {
      month = HEBREW_MONTHS.find((x) => x.toLowerCase() === String(b.month).toLowerCase());
      if (!month) return { ok: false, error: 'Unknown Hebrew month.' };
    } else {
      month = Math.round(Number(b.month));
      if (!Number.isFinite(month) || month < 1 || month > 12) return { ok: false, error: 'Month must be 1 to 12.' };
    }
    start = { month, day, offset: off };
  }
  return { ok: true, value: { calendar, start, length_days: len } };
}

module.exports = { resolveMovable, sanitizeMovable, easterMs, findLunar, HEBREW_MONTHS, ISLAMIC_MONTHS, CALENDAR_IDS };
