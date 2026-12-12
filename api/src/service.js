'use strict';
// Builds the year dashboard: one row per watched or logged species, with baseline, personal and predicted windows.
const engine = require('./engine');
const weather = require('./weather');

const DEFAULT_LEAD = 7;
const MAX_REF_YEARS = 5;

const FIXED_CATEGORIES = ['sports', 'culture'];
function isFixed(sp) {
  return Boolean((sp.rcal && sp.rcal.fixed === true) || FIXED_CATEGORIES.includes(sp.category));
}

async function speciesFor(db, userId) {
  return db
    .collection('species')
    .find({ $or: [{ ownerId: null }, { ownerId: String(userId) }] })
    .sort({ name: 1 })
    .toArray();
}

async function homeCurves(db, user, todayStr, findYears) {
  if (!user.home || !Number.isFinite(user.home.lat) || !Number.isFinite(user.home.lng)) return null;
  const currentYear = Number(todayStr.slice(0, 4));
  let refYears = [...new Set(findYears)].filter((y) => y < currentYear).sort((a, b) => b - a).slice(0, MAX_REF_YEARS);
  if (!refYears.length) refYears = [currentYear - 1, currentYear - 2, currentYear - 3];
  try {
    const cur = await weather.getYearSeries(db, user.home.lat, user.home.lng, currentYear, todayStr);
    const refs = [];
    for (const y of refYears) refs.push((await weather.getYearSeries(db, user.home.lat, user.home.lng, y, todayStr)).gdd);
    return { currentCum: cur.gdd, refCums: refs, refYears };
  } catch (err) {
    console.error('[weather] home curves failed:', err.message);
    return null;
  }
}

async function buildDashboard(db, user, year) {
  const tz = user.tz || process.env.DEFAULT_TZ || 'America/New_York';
  const todayStr = engine.todayInTz(tz);
  const currentYear = Number(todayStr.slice(0, 4));
  const isCurrentYear = year === currentYear;
  const n = engine.daysInYear(year);
  // "Today" follows the viewed year: same month and day, so ripe/soon/later reads as of that date in that year.
  const mdToday = todayStr.slice(5);
  const projected = mdToday === '02-29' && !engine.isLeap(year) ? '02-28' : mdToday;
  const todayInYear = `${year}-${projected}`;
  const todayDoy = engine.doyFromDate(todayInYear);
  const userId = String(user._id);

  const [species, finds, watch] = await Promise.all([
    speciesFor(db, userId),
    db.collection('finds').find({ userId }).sort({ date: 1 }).toArray(),
    db.collection('watchlist').find({ userId }).toArray()
  ]);
  const watchMap = new Map(watch.map((w) => [w.speciesId, w]));
  const findsBySpecies = new Map();
  for (const f of finds) {
    if (!findsBySpecies.has(f.speciesId)) findsBySpecies.set(f.speciesId, []);
    findsBySpecies.get(f.speciesId).push(f);
  }

  const curves = isCurrentYear ? await homeCurves(db, user, todayStr, finds.map((f) => Number(f.date.slice(0, 4)))) : null;
  const shift = curves ? engine.seasonShift(curves.currentCum, curves.refCums) : null;

  const rows = [];
  for (const sp of species) {
    const w = watchMap.get(sp._id);
    const watched = Boolean(w && w.active);
    const spFinds = findsBySpecies.get(sp._id) || [];
    if (!watched && !spFinds.length) continue;
    const leadDays = (w && Number.isFinite(w.leadDays) ? w.leadDays : user.leadDays) || DEFAULT_LEAD;
    const baseline = engine.rcalToWindow(sp.rcal, year);
    const engineFinds = spFinds.map((f) => {
      const fy = Number(f.date.slice(0, 4));
      // Map each find to the viewed year's calendar by month/day.
      const doy = Math.min(engine.doyFromDate(`${year}${f.date.slice(4)}`) || engine.doyFromDate(f.date), n);
      return {
        doy,
        gdd: f.weather ? f.weather.gdd : null,
        precip7: f.weather ? f.weather.precip7 : null,
        tmean: f.weather ? f.weather.tmean : null,
        habitat: f.habitat || [],
        year: fy
      };
    });
    const pred = engine.predictWindow(engineFinds, baseline, {
      year,
      n,
      isCurrentYear,
      currentCum: curves ? curves.currentCum : null,
      refCums: curves ? curves.refCums : null,
      shift,
      fixed: isFixed(sp)
    });
    const status = engine.statusFor(pred.window, todayDoy, n, leadDays);
    rows.push({
      species: { id: sp._id, name: sp.name, category: sp.category, custom: sp.ownerId != null, source: sp.source || null },
      watched,
      leadDays,
      baseline,
      personal: pred.personal,
      predicted: pred.window,
      basis: pred.basis,
      gddRange: pred.gddRange || null,
      status,
      daysUntil: pred.window ? engine.daysUntil(pred.window, todayDoy, n) : null,
      finds: spFinds.map((f) => ({
        id: String(f._id),
        date: f.date,
        doy: engine.doyFromDate(f.date),
        placeLabel: f.placeLabel || '',
        habitat: f.habitat || [],
        quantity: f.quantity || null,
        notes: f.notes || '',
        weather: f.weather || null
      })),
      insights: engine.insights(engineFinds, n)
    });
  }

  const order = { ripe: 0, soon: 1, later: 2, past: 3 };
  rows.sort((a, b) => (order[a.status] ?? 4) - (order[b.status] ?? 4) || a.species.name.localeCompare(b.species.name));

  return {
    year,
    daysInYear: n,
    today: todayInYear,
    isCurrentYear,
    todayDoy,
    seasonShift: shift,
    refYears: curves ? curves.refYears : [],
    hasHome: Boolean(user.home),
    rows
  };
}

module.exports = { buildDashboard, speciesFor };
