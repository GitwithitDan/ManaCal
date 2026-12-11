'use strict';
const { MongoClient } = require('mongodb');
const fs = require('fs');
const path = require('path');

let client;
let db;

async function connect() {
  if (db) return db;
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set');
  client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000 });
  await client.connect();
  db = client.db(process.env.MONGODB_DB || 'manacal');
  await ensureIndexes(db);
  await seedSpecies(db);
  return db;
}

async function ensureIndexes(d) {
  await d.collection('users').createIndex({ email: 1 }, { unique: true });
  await d.collection('users').createIndex(
    { googleSub: 1 },
    { unique: true, partialFilterExpression: { googleSub: { $type: 'string' } } }
  );
  await d.collection('login_tokens').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await d.collection('finds').createIndex({ userId: 1, speciesId: 1, date: 1 });
  await d.collection('watchlist').createIndex({ userId: 1, speciesId: 1 }, { unique: true });
  await d.collection('species').createIndex({ ownerId: 1 });
  await d.collection('alerts').createIndex({ userId: 1, year: 1 });
}

// Upsert the shared library from data/seed-species.rcal.json. User-created species are untouched.
async function seedSpecies(d) {
  const file = path.join(__dirname, '..', 'data', 'seed-species.rcal.json');
  const blocks = JSON.parse(fs.readFileSync(file, 'utf8'));
  const ops = blocks.map((b) => ({
    replaceOne: {
      filter: { _id: b.id },
      replacement: { _id: b.id, ownerId: null, name: b.name, category: b.category, rcal: b, source: b.source || null },
      upsert: true
    }
  }));
  if (ops.length) await d.collection('species').bulkWrite(ops, { ordered: false });
}

module.exports = { connect };
