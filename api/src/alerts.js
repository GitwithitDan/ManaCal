'use strict';
// Hourly alert sweep. Idempotent: one alert document per user/species/year/kind, keyed by _id.
// The document is inserted before sending; a duplicate-key error means it was already sent.
// If the email fails, the document is removed so the next sweep retries.
const { buildDashboard } = require('./service');
const engine = require('./engine');
const mail = require('./mail');

let running = false;

async function runAlerts(db) {
  if (running) return;
  running = true;
  try {
    const users = await db.collection('users').find({ alertsEnabled: true }).toArray();
    for (const user of users) {
      try {
        await alertUser(db, user);
      } catch (err) {
        console.error(`[alerts] user ${user._id}:`, err.message);
      }
    }
  } finally {
    running = false;
  }
}

async function alertUser(db, user) {
  const tz = user.tz || process.env.DEFAULT_TZ || 'America/New_York';
  const year = Number(engine.todayInTz(tz).slice(0, 4));
  const dash = await buildDashboard(db, user, year);
  const items = [];
  const claimed = [];
  for (const row of dash.rows) {
    if (!row.watched || !row.predicted || (row.status !== 'ripe' && row.status !== 'soon')) continue;
    const id = `${user._id}:${row.species.id}:${year}:${row.status}`;
    try {
      await db.collection('alerts').insertOne({ _id: id, userId: String(user._id), speciesId: row.species.id, year, kind: row.status, createdAt: new Date() });
    } catch (err) {
      if (err && err.code === 11000) continue;
      throw err;
    }
    claimed.push(id);
    items.push({
      kind: row.status,
      name: row.species.name,
      days: row.daysUntil,
      startLabel: engine.doyLabel(row.predicted.start),
      endLabel: engine.doyLabel(row.predicted.end)
    });
  }
  if (!items.length) return;
  const msg = mail.alertEmail(items, process.env.APP_URL || '');
  try {
    await mail.send({ to: user.email, ...msg, idempotencyKey: `alerts/${claimed.sort().join('|')}`.slice(0, 256) });
  } catch (err) {
    await db.collection('alerts').deleteMany({ _id: { $in: claimed } });
    throw err;
  }
}

function startScheduler(db) {
  const minutes = Math.max(15, Number(process.env.ALERT_INTERVAL_MINUTES) || 60);
  setTimeout(() => runAlerts(db).catch((e) => console.error('[alerts]', e.message)), 30 * 1000);
  setInterval(() => runAlerts(db).catch((e) => console.error('[alerts]', e.message)), minutes * 60 * 1000);
}

module.exports = { runAlerts, startScheduler };
