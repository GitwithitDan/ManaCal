'use strict';
const express = require('express');
const { ObjectId } = require('mongodb');
const { connect } = require('./db');
const auth = require('./auth');
const mail = require('./mail');
const engine = require('./engine');
const movable = require('./movable');
const weather = require('./weather');
const { buildDashboard, speciesFor } = require('./service');
const { startScheduler } = require('./alerts');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '50kb' }));

// Security headers (API returns JSON only).
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Cache-Control': 'no-store'
  });
  next();
});

// CORS: only the configured frontend origin.
const allowed = (process.env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use((req, res, next) => {
  const origin = req.get('origin');
  if (origin && allowed.includes(origin)) {
    res.set({
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Max-Age': '600'
    });
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Simple in-memory rate limiter (per instance).
const buckets = new Map();
function rateLimit(name, max, windowMs) {
  return (req, res, next) => {
    const key = `${name}:${req.ip}`;
    const now = Date.now();
    const b = buckets.get(key) || { count: 0, reset: now + windowMs };
    if (now > b.reset) {
      b.count = 0;
      b.reset = now + windowMs;
    }
    b.count += 1;
    buckets.set(key, b);
    if (b.count > max) return res.status(429).json({ error: 'Too many requests. Try again later.' });
    next();
  };
}
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now > b.reset) buckets.delete(k);
}, 5 * 60 * 1000).unref();

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

let db;
async function requireUser(req, res, next) {
  const h = req.get('authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  const sub = auth.verifySession(token);
  if (!sub || !ObjectId.isValid(sub)) return res.status(401).json({ error: 'Sign in required.' });
  const user = await db.collection('users').findOne({ _id: new ObjectId(sub) });
  if (!user) return res.status(401).json({ error: 'Sign in required.' });
  req.user = user;
  next();
}

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};
function publicUser(u) {
  return {
    email: u.email,
    home: u.home || null,
    tz: u.tz || process.env.DEFAULT_TZ || 'America/New_York',
    leadDays: u.leadDays || 7,
    alertsEnabled: u.alertsEnabled !== false
  };
}

// ---------- health ----------
app.get('/health', (req, res) => res.json({ ok: true }));

// ---------- auth ----------
app.post(
  '/auth/request',
  rateLimit('auth', 8, 15 * 60 * 1000),
  wrap(async (req, res) => {
    const email = str(req.body.email, 254).toLowerCase();
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    const raw = await auth.createLoginToken(db, email);
    const link = `${process.env.APP_URL}/#token=${raw}`;
    const msg = mail.loginEmail(link);
    await mail.send({ to: email, ...msg, idempotencyKey: `login/${auth.sha256(raw)}` });
    res.json({ ok: true });
  })
);

function cleanTz(v) {
  const tz = str(v, 64);
  if (!tz) return process.env.DEFAULT_TZ || 'America/New_York';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch (_) {
    return process.env.DEFAULT_TZ || 'America/New_York';
  }
}

// Finds the account for this email, or creates it. Email link and Google share one account per email.
async function upsertUserByEmail(email, tz, extraSet) {
  const r = await db.collection('users').findOneAndUpdate(
    { email },
    {
      $setOnInsert: { email, createdAt: new Date(), leadDays: 7, alertsEnabled: true, tz },
      $set: Object.assign({ lastLoginAt: new Date() }, extraSet || {})
    },
    { upsert: true, returnDocument: 'after' }
  );
  return r && r.value !== undefined ? r.value : r;
}

app.post(
  '/auth/verify',
  rateLimit('verify', 20, 15 * 60 * 1000),
  wrap(async (req, res) => {
    const email = await auth.consumeLoginToken(db, req.body.token);
    if (!email) return res.status(400).json({ error: 'That sign-in link is invalid or expired.' });
    const user = await upsertUserByEmail(email, cleanTz(req.body.tz));
    res.json({ session: auth.signSession(user._id), user: publicUser(user) });
  })
);

// Tells the frontend whether to show the Google button.
// The client ID is public by design (it is visible in every Google sign-in page); kept in one place, Railway.
app.get('/auth/config', (req, res) =>
  res.json({ google: auth.googleEnabled(), googleClientId: auth.googleEnabled() ? process.env.GOOGLE_CLIENT_ID : null })
);

app.post(
  '/auth/google',
  rateLimit('google', 30, 15 * 60 * 1000),
  wrap(async (req, res) => {
    if (!auth.googleEnabled()) return res.status(503).json({ error: 'Google sign-in is not set up yet.' });
    const g = await auth.verifyGoogleCredential(req.body.credential);
    if (!g) return res.status(401).json({ error: 'Google sign-in failed. Try again.' });

    // 1) Already linked to this Google account.
    const linked = await db.collection('users').findOne({ googleSub: g.sub });
    if (linked) {
      await db.collection('users').updateOne({ _id: linked._id }, { $set: { lastLoginAt: new Date() } });
      return res.json({ session: auth.signSession(linked._id), user: publicUser(linked) });
    }
    // 2) An account with this verified email exists but is linked to a different Google account.
    const byEmail = await db.collection('users').findOne({ email: g.email });
    if (byEmail && byEmail.googleSub && byEmail.googleSub !== g.sub) {
      return res.status(409).json({ error: 'This email is already linked to a different Google account. Use the email link instead.' });
    }
    // 3) Link the existing email account, or create a new one.
    const user = await upsertUserByEmail(g.email, cleanTz(req.body.tz), { googleSub: g.sub });
    res.json({ session: auth.signSession(user._id), user: publicUser(user) });
  })
);

// ---------- profile ----------
app.get('/me', wrap(requireUser), (req, res) => res.json(publicUser(req.user)));

app.put(
  '/me',
  wrap(requireUser),
  wrap(async (req, res) => {
    const set = {};
    const b = req.body || {};
    if (b.home !== undefined) {
      if (b.home === null) set.home = null;
      else {
        const lat = num(b.home.lat, -90, 90);
        const lng = num(b.home.lng, -180, 180);
        if (lat == null || lng == null) return res.status(400).json({ error: 'Home location needs a valid latitude and longitude.' });
        set.home = { lat: Math.round(lat * 1000) / 1000, lng: Math.round(lng * 1000) / 1000, label: str(b.home.label, 80) };
      }
    }
    if (b.leadDays !== undefined) {
      const l = num(b.leadDays, 0, 60);
      if (l == null) return res.status(400).json({ error: 'Lead days must be 0 to 60.' });
      set.leadDays = Math.round(l);
    }
    if (b.alertsEnabled !== undefined) set.alertsEnabled = Boolean(b.alertsEnabled);
    if (b.tz !== undefined) {
      const tz = str(b.tz, 64);
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
        set.tz = tz;
      } catch (_) {
        return res.status(400).json({ error: 'Unknown time zone.' });
      }
    }
    await db.collection('users').updateOne({ _id: req.user._id }, { $set: set });
    const user = await db.collection('users').findOne({ _id: req.user._id });
    res.json(publicUser(user));
  })
);

// ---------- species ----------
app.get(
  '/species',
  wrap(requireUser),
  wrap(async (req, res) => {
    const list = await speciesFor(db, req.user._id);
    const watch = await db.collection('watchlist').find({ userId: String(req.user._id), active: true }).toArray();
    const watched = new Set(watch.map((w) => w.speciesId));
    res.json(
      list.map((s) => ({ id: s._id, name: s.name, category: s.category, custom: s.ownerId != null, watched: watched.has(s._id), source: s.source || null }))
    );
  })
);

const CATEGORIES = ['sports', 'culture', 'weather', 'sky', 'fungi', 'plants', 'fruit', 'vegetables', 'nuts', 'fish', 'hunting', 'wildlife', 'other'];
const FIXED_CATEGORIES = ['sports', 'culture'];
app.post(
  '/species',
  wrap(requireUser),
  rateLimit('species', 60, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const b = req.body || {};
    const name = str(b.name, 80);
    const category = CATEGORIES.includes(b.category) ? b.category : 'other';
    if (!name) return res.status(400).json({ error: 'Name is required.' });
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'species';
    const id = `u-${String(req.user._id).slice(-8)}-${slug}`;
    // A user-made window repeats on the same dates, or moves with another calendar (Hebrew, Islamic, Chinese, Easter).
    const fixed = FIXED_CATEGORIES.includes(category) || b.fuzzy === false;
    const fuzzy = !fixed;
    let recurrence = [];
    if (b.movable) {
      const m = movable.sanitizeMovable(b.movable);
      if (!m.ok) return res.status(400).json({ error: m.error });
      recurrence = [{ pattern: 'annual', movable: m.value }];
    } else {
      const sm = engine.MONTHS.includes(b.seasonStart) ? b.seasonStart : null;
      const em = engine.MONTHS.includes(b.seasonEnd) ? b.seasonEnd : null;
      if (sm && em) {
        const r = { pattern: 'annual', season_start: sm, season_end: em };
        const sd = Number.parseInt(b.seasonStartDay, 10);
        const ed = Number.parseInt(b.seasonEndDay, 10);
        if (Number.isFinite(sd) && sd >= 1 && sd <= 31) r.season_start_day = sd;
        if (Number.isFinite(ed) && ed >= 1 && ed <= 31) r.season_end_day = ed;
        recurrence = [r];
      }
    }
    const rcal = { id, name, category, fixed, fuzzy_start: fuzzy, fuzzy_end: fuzzy, recurrence };
    try {
      await db.collection('species').insertOne({ _id: id, ownerId: String(req.user._id), name, category, rcal, source: 'user' });
    } catch (err) {
      if (err.code === 11000) return res.status(409).json({ error: 'You already have a species with that name.' });
      throw err;
    }
    await db.collection('watchlist').updateOne(
      { userId: String(req.user._id), speciesId: id },
      { $set: { active: true, updatedAt: new Date() } },
      { upsert: true }
    );
    res.status(201).json({ id, name, category, custom: true, watched: true });
  })
);

// ---------- watchlist ----------
app.put(
  '/watchlist/:speciesId',
  wrap(requireUser),
  wrap(async (req, res) => {
    const speciesId = str(req.params.speciesId, 80);
    const sp = await db.collection('species').findOne({ _id: speciesId, $or: [{ ownerId: null }, { ownerId: String(req.user._id) }] });
    if (!sp) return res.status(404).json({ error: 'Species not found.' });
    const set = { active: Boolean(req.body.active), updatedAt: new Date() };
    if (req.body.leadDays !== undefined) {
      const l = num(req.body.leadDays, 0, 60);
      if (l == null) return res.status(400).json({ error: 'Lead days must be 0 to 60.' });
      set.leadDays = Math.round(l);
    }
    await db.collection('watchlist').updateOne({ userId: String(req.user._id), speciesId }, { $set: set }, { upsert: true });
    res.json({ ok: true });
  })
);

// ---------- finds ----------
app.post(
  '/finds',
  wrap(requireUser),
  rateLimit('finds', 200, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const b = req.body || {};
    const userId = String(req.user._id);
    const speciesId = str(b.speciesId, 80);
    const sp = await db.collection('species').findOne({ _id: speciesId, $or: [{ ownerId: null }, { ownerId: userId }] });
    if (!sp) return res.status(400).json({ error: 'Choose a species.' });
    const tz = req.user.tz || process.env.DEFAULT_TZ || 'America/New_York';
    const todayStr = engine.todayInTz(tz);
    if (!engine.parseDate(b.date) || b.date > todayStr || b.date < '1950-01-01') return res.status(400).json({ error: 'Enter a valid past date.' });

    let lat = num(b.lat, -90, 90);
    let lng = num(b.lng, -180, 180);
    if ((lat == null || lng == null) && req.user.home) {
      lat = req.user.home.lat;
      lng = req.user.home.lng;
    }
    const habitat = (Array.isArray(b.habitat) ? b.habitat : String(b.habitat || '').split(','))
      .map((h) => str(h, 40).toLowerCase())
      .filter(Boolean)
      .slice(0, 8);

    let wx = null;
    if (lat != null && lng != null) {
      try {
        wx = await weather.weatherForFind(db, lat, lng, b.date, todayStr);
      } catch (err) {
        console.error('[weather] find lookup failed:', err.message);
      }
    }
    const doc = {
      userId,
      speciesId,
      date: b.date,
      // Stored rounded to about 100 m; weather uses a coarser 0.1-degree cell.
      lat: lat != null ? Math.round(lat * 1000) / 1000 : null,
      lng: lng != null ? Math.round(lng * 1000) / 1000 : null,
      placeLabel: str(b.placeLabel, 80),
      habitat,
      quantity: str(b.quantity, 40),
      notes: str(b.notes, 1000),
      weather: wx,
      createdAt: new Date()
    };
    const r = await db.collection('finds').insertOne(doc);
    await db.collection('watchlist').updateOne(
      { userId, speciesId },
      { $setOnInsert: { active: true, updatedAt: new Date() } },
      { upsert: true }
    );
    res.status(201).json({ id: String(r.insertedId), weather: wx });
  })
);

app.delete(
  '/finds/:id',
  wrap(requireUser),
  wrap(async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) return res.status(404).json({ error: 'Not found.' });
    const r = await db.collection('finds').deleteOne({ _id: new ObjectId(req.params.id), userId: String(req.user._id) });
    if (!r.deletedCount) return res.status(404).json({ error: 'Not found.' });
    res.json({ ok: true });
  })
);

app.get(
  '/finds.csv',
  wrap(requireUser),
  wrap(async (req, res) => {
    const finds = await db.collection('finds').find({ userId: String(req.user._id) }).sort({ date: 1 }).toArray();
    const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const rows = [['date', 'species', 'place', 'lat', 'lng', 'habitat', 'quantity', 'notes', 'tmean_c', 'rain_prior7_mm', 'gdd_base10']];
    for (const f of finds) {
      const w = f.weather || {};
      rows.push([f.date, f.speciesId, f.placeLabel, f.lat, f.lng, (f.habitat || []).join('; '), f.quantity, f.notes, w.tmean, w.precip7, w.gdd]);
    }
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="manacal-finds.csv"' });
    res.send(rows.map((r) => r.map(q).join(',')).join('\n'));
  })
);

// ---------- dashboard ----------
app.get(
  '/dashboard',
  wrap(requireUser),
  wrap(async (req, res) => {
    const year = Number.parseInt(req.query.year, 10);
    const tz = req.user.tz || process.env.DEFAULT_TZ || 'America/New_York';
    const y = Number.isFinite(year) && year >= 1950 && year <= 2100 ? year : Number(engine.todayInTz(tz).slice(0, 4));
    res.json(await buildDashboard(db, req.user, y));
  })
);

// ---------- errors ----------
app.use((req, res) => res.status(404).json({ error: 'Not found.' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[error]', req.method, req.path, err.message);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

async function main() {
  for (const k of ['MONGODB_URI', 'SESSION_SECRET', 'RESEND_API_KEY', 'MAIL_FROM', 'APP_URL', 'ALLOWED_ORIGIN']) {
    if (!process.env[k]) throw new Error(`Missing environment variable ${k}`);
  }
  db = await connect();
  startScheduler(db);
  const port = Number(process.env.PORT) || 8080;
  app.listen(port, () => console.log(`ManaCal API listening on ${port}`));
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

// Used by tests to supply a database without connecting to Atlas.
function useDb(d) {
  db = d;
}

module.exports = { app, useDb };
