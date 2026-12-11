'use strict';
// Open-Meteo daily weather, cached per 0.1-degree cell and year.
// Archive API covers 1940 to about two days ago; the forecast API's past_days (0-92) fills recent gaps.
const engine = require('./engine');

const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const DAILY = 'temperature_2m_max,temperature_2m_min,precipitation_sum';
const CURRENT_YEAR_TTL_MS = 12 * 60 * 60 * 1000;

function cellKey(lat, lng) {
  return `${(Math.round(lat * 10) / 10).toFixed(1)},${(Math.round(lng * 10) / 10).toFixed(1)}`;
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  return res.json();
}

async function fetchYear(lat, lng, year, todayStr) {
  const n = engine.daysInYear(year);
  const start = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const end = todayStr < yearEnd ? todayStr : yearEnd;
  const tmax = new Array(n).fill(null);
  const tmin = new Array(n).fill(null);
  const precip = new Array(n).fill(null);
  if (end < start) return { tmax, tmin, precip };

  const put = (daily) => {
    if (!daily || !Array.isArray(daily.time)) return;
    daily.time.forEach((t, i) => {
      if (!t.startsWith(String(year))) return;
      const idx = engine.doyFromDate(t) - 1;
      if (idx < 0 || idx >= n) return;
      if (tmax[idx] == null && Number.isFinite(daily.temperature_2m_max[i])) tmax[idx] = daily.temperature_2m_max[i];
      if (tmin[idx] == null && Number.isFinite(daily.temperature_2m_min[i])) tmin[idx] = daily.temperature_2m_min[i];
      if (precip[idx] == null && Number.isFinite(daily.precipitation_sum[i])) precip[idx] = daily.precipitation_sum[i];
    });
  };

  const q = `latitude=${lat}&longitude=${lng}&daily=${DAILY}&timezone=auto`;
  put((await getJson(`${ARCHIVE}?${q}&start_date=${start}&end_date=${end}`)).daily);

  // Fill the most recent days (archive lag) from the forecast endpoint.
  const endIdx = engine.doyFromDate(end) - 1;
  const missingRecent = tmax.slice(Math.max(0, endIdx - 10), endIdx + 1).some((v) => v == null);
  if (missingRecent) {
    try {
      put((await getJson(`${FORECAST}?${q}&past_days=92&forecast_days=1`)).daily);
    } catch (_) {
      /* archive data alone is acceptable */
    }
  }
  return { tmax, tmin, precip };
}

async function getYearSeries(db, lat, lng, year, todayStr) {
  const key = cellKey(lat, lng);
  const [clat, clng] = key.split(',').map(Number);
  const col = db.collection('weather_cache');
  const id = `${key}:${year}`;
  const cached = await col.findOne({ _id: id });
  const currentYear = Number(todayStr.slice(0, 4));
  const fresh =
    cached &&
    (year < currentYear ? cached.complete === true : Date.now() - new Date(cached.fetchedAt).getTime() < CURRENT_YEAR_TTL_MS);
  if (fresh) return withCum(cached);

  const data = await fetchYear(clat, clng, year, todayStr);
  const doc = {
    _id: id,
    cell: key,
    year,
    fetchedAt: new Date(),
    complete: year < currentYear && data.tmax.every((v) => v != null),
    ...data
  };
  await col.replaceOne({ _id: id }, doc, { upsert: true });
  return withCum(doc);
}

function withCum(doc) {
  return { ...doc, gdd: engine.gddCumulative(doc.tmax, doc.tmin) };
}

// Weather context for a single find.
async function weatherForFind(db, lat, lng, dateStr, todayStr) {
  const year = Number(dateStr.slice(0, 4));
  const s = await getYearSeries(db, lat, lng, year, todayStr);
  const idx = engine.doyFromDate(dateStr) - 1;
  const hi = s.tmax[idx];
  const lo = s.tmin[idx];
  let precip7 = null;
  const prior = [];
  for (let i = Math.max(0, idx - 7); i < idx; i++) if (Number.isFinite(s.precip[i])) prior.push(s.precip[i]);
  if (prior.length) precip7 = Math.round(prior.reduce((a, b) => a + b, 0) * 10) / 10;
  return {
    tmean: Number.isFinite(hi) && Number.isFinite(lo) ? Math.round(((hi + lo) / 2) * 10) / 10 : null,
    precip7,
    gdd: Number.isFinite(s.gdd[idx]) ? s.gdd[idx] : null,
    source: 'open-meteo'
  };
}

module.exports = { cellKey, getYearSeries, weatherForFind };
