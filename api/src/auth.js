'use strict';
// Magic-link login + HMAC-signed bearer sessions. No password storage.
const crypto = require('crypto');

const SESSION_TTL_S = 30 * 24 * 60 * 60;
const LINK_TTL_MS = 15 * 60 * 1000;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  return s;
}
function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}
function sha256(s) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

function signSession(userId) {
  const payload = b64url(JSON.stringify({ sub: String(userId), exp: Math.floor(Date.now() / 1000) + SESSION_TTL_S }));
  const sig = b64url(crypto.createHmac('sha256', secret()).update(payload).digest());
  return `${payload}.${sig}`;
}

function verifySession(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = b64url(crypto.createHmac('sha256', secret()).update(payload).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.sub || !data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data.sub;
  } catch (_) {
    return null;
  }
}

async function createLoginToken(db, email) {
  const raw = crypto.randomBytes(32).toString('hex');
  await db.collection('login_tokens').insertOne({
    _id: sha256(raw),
    email,
    expiresAt: new Date(Date.now() + LINK_TTL_MS)
  });
  return raw;
}

// Single use: the token document is deleted as it is read.
async function consumeLoginToken(db, raw) {
  if (typeof raw !== 'string' || !/^[a-f0-9]{64}$/.test(raw)) return null;
  const doc = await db.collection('login_tokens').findOneAndDelete({ _id: sha256(raw) });
  const rec = doc && doc.value !== undefined ? doc.value : doc; // driver v5/v6 shapes
  if (!rec || new Date(rec.expiresAt).getTime() < Date.now()) return null;
  return rec.email;
}

// ---------- Sign in with Google ----------
// The browser gets a Google ID token (a signed JWT) from Google Identity Services.
// The server checks its signature, audience (our client ID), issuer and expiry.
let googleClient = null;
function googleEnabled() {
  return Boolean(process.env.GOOGLE_CLIENT_ID);
}
async function verifyGoogleCredential(credential) {
  if (!googleEnabled()) return null;
  if (typeof credential !== 'string' || credential.length > 4096 || credential.split('.').length !== 3) return null;
  if (!googleClient) {
    const { OAuth2Client } = require('google-auth-library');
    googleClient = new OAuth2Client();
  }
  try {
    const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: process.env.GOOGLE_CLIENT_ID });
    const p = ticket.getPayload();
    if (!p || !p.sub || !p.email || p.email_verified !== true) return null;
    return { sub: String(p.sub), email: String(p.email).toLowerCase(), name: p.name ? String(p.name).slice(0, 120) : '' };
  } catch (_) {
    return null;
  }
}

// Test hook: replace the Google verifier without network access.
function _setGoogleClient(c) {
  googleClient = c;
}

module.exports = {
  signSession,
  verifySession,
  createLoginToken,
  consumeLoginToken,
  sha256,
  googleEnabled,
  verifyGoogleCredential,
  _setGoogleClient
};
