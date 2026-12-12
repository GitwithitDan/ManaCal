'use strict';
// Pure pattern engine. No I/O. Every function here is unit-tested in test/engine.test.js.
// Day-of-year (doy) is 1-based. A window is { start, end } in doy; end < start means it wraps past Dec 31.

const movable = require('./movable');

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function isLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}
function daysInYear(y) {
  return isLeap(y) ? 366 : 365;
}
function daysInMonth(y, m0) {
  return new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
}
function parseDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return { y, m, d };
}
function doyOf(y, m, d) {
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86400000) + 1;
}
function doyFromDate(s) {
  const p = parseDate(s);
  return p ? doyOf(p.y, p.m, p.d) : null;
}
function dateFromDoy(y, doy) {
  const dt = new Date(Date.UTC(y, 0, doy));
  return dt.toISOString().slice(0, 10);
}
function normalizeDoy(d, n) {
  return ((((Math.round(d) - 1) % n) + n) % n) + 1;
}
function todayInTz(tz) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz || 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
  return parts; // YYYY-MM-DD
}

// .rcal v0.2 seasonal block -> window for a given year.
function rcalToWindow(block, year) {
  if (!block || !Array.isArray(block.recurrence)) return null;
  const mv = block.recurrence.find((x) => x && x.pattern === 'annual' && x.movable);
  if (mv) {
    const res = movable.resolveMovable(mv.movable, year);
    if (!res) return null;
    const s = new Date(res.startMs);
    const e = new Date(res.endMs);
    // An end in the following year becomes a small day-of-year, i.e. the window wraps past Dec 31.
    return {
      start: doyOf(s.getUTCFullYear(), s.getUTCMonth() + 1, s.getUTCDate()),
      end: doyOf(e.getUTCFullYear(), e.getUTCMonth() + 1, e.getUTCDate()),
      fuzzyStart: block.fuzzy_start === true,
      fuzzyEnd: block.fuzzy_end === true
    };
  }
  const r = block.recurrence.find((x) => x && x.pattern === 'annual' && x.season_start && x.season_end);
  if (!r) return null;
  const sm = MONTHS.indexOf(String(r.season_start).toLowerCase().slice(0, 3));
  const em = MONTHS.indexOf(String(r.season_end).toLowerCase().slice(0, 3));
  if (sm < 0 || em < 0) return null;
  const sd = clampInt(r.season_start_day, 1, daysInMonth(year, sm), 1);
  const ed = clampInt(r.season_end_day, 1, daysInMonth(year, em), daysInMonth(year, em));
  return {
    start: doyOf(year, sm + 1, sd),
    end: doyOf(year, em + 1, ed),
    fuzzyStart: block.fuzzy_start === true,
    fuzzyEnd: block.fuzzy_end === true
  };
}
function clampInt(v, lo, hi, dflt) {
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(hi, Math.max(lo, n));
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}
function median(arr) {
  const s = arr.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? percentile(s, 0.5) : null;
}

// Unwrap doys around their circular mean so a Dec/Jan cluster is contiguous.
function unwrapDoys(doys, n) {
  if (!doys.length) return { values: [], center: null };
  let sx = 0;
  let sy = 0;
  for (const d of doys) {
    const a = ((d - 1) / n) * 2 * Math.PI;
    sx += Math.cos(a);
    sy += Math.sin(a);
  }
  let ang = Math.atan2(sy, sx);
  if (ang < 0) ang += 2 * Math.PI;
  const center = (ang / (2 * Math.PI)) * n + 1;
  const values = doys.map((d) => {
    let v = d;
    if (v - center > n / 2) v -= n;
    if (center - v > n / 2) v += n;
    return v;
  });
  return { values, center };
}

// Personal window from the user's own finds (doys may come from different years).
function personalWindow(doys, n) {
  const clean = doys.filter((d) => Number.isFinite(d));
  if (!clean.length) return null;
  const { values } = unwrapDoys(clean, n);
  const s = values.slice().sort((a, b) => a - b);
  let start;
  let end;
  if (s.length >= 3) {
    start = percentile(s, 0.1);
    end = percentile(s, 0.9);
    const pad = s.length < 5 ? 5 : 0;
    start -= pad;
    end += pad;
  } else {
    start = s[0] - 10;
    end = s[s.length - 1] + 10;
  }
  if (end - start >= n - 1) return { start: 1, end: n, count: clean.length };
  return { start: normalizeDoy(start, n), end: normalizeDoy(end, n), count: clean.length };
}

function wraps(w) {
  return w && w.end < w.start;
}
function inWindow(w, doy) {
  if (!w) return false;
  return wraps(w) ? doy >= w.start || doy <= w.end : doy >= w.start && doy <= w.end;
}
function shiftWindow(w, days, n) {
  if (!w || !days) return w;
  return { ...w, start: normalizeDoy(w.start + days, n), end: normalizeDoy(w.end + days, n) };
}

// Growing degree days, base 10 C, cumulative from Jan 1. Missing days -> null from that point on.
function gddCumulative(tmax, tmin, base = 10) {
  const out = [];
  let sum = 0;
  let broken = false;
  for (let i = 0; i < tmax.length; i++) {
    const hi = tmax[i];
    const lo = tmin[i];
    if (broken || !Number.isFinite(hi) || !Number.isFinite(lo)) {
      broken = true;
      out.push(null);
      continue;
    }
    sum += Math.max(0, (hi + lo) / 2 - base);
    out.push(Math.round(sum * 10) / 10);
  }
  return out;
}
function lastKnownIndex(cum) {
  for (let i = cum.length - 1; i >= 0; i--) if (Number.isFinite(cum[i])) return i;
  return -1;
}
function doyWhenReached(cum, target) {
  for (let i = 0; i < cum.length; i++) {
    if (Number.isFinite(cum[i]) && cum[i] >= target) return i + 1;
  }
  return null;
}

// Actual curve to the last known day, then the mean daily increment of reference years.
function projectCurve(currentCum, refCums, n) {
  const last = lastKnownIndex(currentCum);
  if (last < 0) return null;
  const out = currentCum.slice(0, last + 1);
  let running = currentCum[last];
  for (let i = last + 1; i < n; i++) {
    const incs = [];
    for (const r of refCums) {
      if (Number.isFinite(r[i]) && Number.isFinite(r[i - 1])) incs.push(r[i] - r[i - 1]);
    }
    if (!incs.length) break;
    running += incs.reduce((a, b) => a + b, 0) / incs.length;
    out.push(Math.round(running * 10) / 10);
  }
  return out;
}

// Positive = this year is running later (behind); negative = earlier (ahead).
function seasonShift(currentCum, refCums, minGdd = 30) {
  const last = lastKnownIndex(currentCum);
  if (last < 0) return null;
  const g = currentCum[last];
  if (!Number.isFinite(g) || g < minGdd) return null;
  const doys = refCums.map((r) => doyWhenReached(r, g)).filter((d) => d != null);
  if (!doys.length) return null;
  const mean = doys.reduce((a, b) => a + b, 0) / doys.length;
  return Math.round(last + 1 - mean);
}

function daysUntil(w, doy, n) {
  if (!w) return null;
  return (((w.start - doy) % n) + n) % n;
}

function statusFor(w, doy, n, leadDays) {
  if (!w || doy == null) return null;
  if (inWindow(w, doy)) return 'ripe';
  const until = daysUntil(w, doy, n);
  if (until > 0 && until <= leadDays) return 'soon';
  if (!wraps(w) && doy > w.end) return 'past';
  return 'later';
}

// Choose the best available window for a species in a year.
// finds: [{ doy, gdd }]. ctx: { year, n, isCurrentYear, currentCum, refCums, shift }.
function predictWindow(finds, baseline, ctx) {
  const n = ctx.n;
  // Scheduled seasons (sports, events) follow the calendar, not the weather or your logs.
  if (ctx.fixed && baseline) return { window: baseline, personal: null, basis: 'fixed' };
  const personal = personalWindow(finds.map((f) => f.doy), n);
  const withGdd = finds.filter((f) => Number.isFinite(f.gdd) && f.gdd > 0);
  if (ctx.isCurrentYear && personal && !wraps(personal) && withGdd.length >= 3 && ctx.currentCum && ctx.refCums && ctx.refCums.length) {
    const g = withGdd.map((f) => f.gdd).sort((a, b) => a - b);
    const lo = percentile(g, 0.1);
    const hi = percentile(g, 0.9);
    const curve = projectCurve(ctx.currentCum, ctx.refCums, n);
    if (curve) {
      const s = doyWhenReached(curve, lo);
      const e = doyWhenReached(curve, hi);
      if (s != null && e != null && e >= s) {
        return { window: { start: s, end: e }, personal, basis: 'gdd', gddRange: [Math.round(lo), Math.round(hi)] };
      }
    }
  }
  if (personal) {
    if (ctx.isCurrentYear && Number.isFinite(ctx.shift) && ctx.shift !== 0) {
      return { window: shiftWindow(personal, ctx.shift, n), personal, basis: 'personal+shift' };
    }
    return { window: personal, personal, basis: 'personal' };
  }
  if (baseline) {
    if (ctx.isCurrentYear && Number.isFinite(ctx.shift) && ctx.shift !== 0) {
      return { window: shiftWindow(baseline, ctx.shift, n), personal: null, basis: 'baseline+shift' };
    }
    return { window: baseline, personal: null, basis: 'baseline' };
  }
  return { window: null, personal: null, basis: 'none' };
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function doyLabel(doy) {
  // Label in a non-leap reference year so labels are stable across years.
  const dt = new Date(Date.UTC(2025, 0, Math.min(doy, 365)));
  return `${MONTH_NAMES[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

// Plain-language patterns from the user's own finds.
// finds: [{ doy, habitat: [], precip7, tmean, quantity }]
function insights(finds, n) {
  const out = [];
  if (!finds.length) return out;
  const total = finds.length;
  const pw = personalWindow(finds.map((f) => f.doy), n);
  if (pw && total >= 2) out.push(`Your finds cluster ${doyLabel(pw.start)} to ${doyLabel(pw.end)} (${total} logged).`);
  const counts = new Map();
  for (const f of finds) {
    for (const h of f.habitat || []) {
      const k = String(h).trim().toLowerCase();
      if (k) counts.set(k, (counts.get(k) || 0) + 1);
    }
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2);
  for (const [tag, c] of top) {
    if (c >= 2) out.push(`${c} of ${total} finds were in ${tag}.`);
  }
  const rain = median(finds.map((f) => f.precip7));
  if (rain != null && total >= 2) {
    const word = rain >= 25 ? 'wet' : rain <= 5 ? 'dry' : 'moderate';
    out.push(`Median rain in the 7 days before a find: ${Math.round(rain)} mm (${word}).`);
  }
  const temp = median(finds.map((f) => f.tmean));
  if (temp != null && total >= 2) out.push(`Median daily mean temperature on find days: ${Math.round(temp)} °C.`);
  const years = new Set(finds.map((f) => f.year).filter(Boolean));
  if (years.size >= 2) out.push(`Logged across ${years.size} seasons.`);
  return out;
}

module.exports = {
  MONTHS,
  isLeap,
  daysInYear,
  parseDate,
  doyOf,
  doyFromDate,
  dateFromDoy,
  normalizeDoy,
  todayInTz,
  rcalToWindow,
  percentile,
  median,
  unwrapDoys,
  personalWindow,
  wraps,
  inWindow,
  shiftWindow,
  gddCumulative,
  doyWhenReached,
  projectCurve,
  seasonShift,
  daysUntil,
  statusFor,
  predictWindow,
  doyLabel,
  insights
};
