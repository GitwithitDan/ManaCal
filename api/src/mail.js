'use strict';
// Resend: POST https://api.resend.com/emails, Bearer auth, optional Idempotency-Key header (24 h window).

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function send({ to, subject, html, text, idempotencyKey }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is not set');
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  if (idempotencyKey) headers['Idempotency-Key'] = String(idempotencyKey).slice(0, 256);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers,
    body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject, html, text }),
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Resend ${res.status}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

function loginEmail(link) {
  return {
    subject: 'Your ManaCal sign-in link',
    text: `Sign in to ManaCal (link expires in 15 minutes):\n${link}\n\nIf you did not ask for this, ignore this email.`,
    html: `<p>Sign in to ManaCal. This link expires in 15 minutes.</p><p><a href="${esc(link)}">Sign in</a></p><p>If you did not ask for this, ignore this email.</p>`
  };
}

function alertEmail(items, appUrl) {
  const lines = items.map((i) =>
    i.kind === 'ripe' ? `${i.name}: in season now (until about ${i.endLabel}).` : `${i.name}: starts in about ${i.days} days (${i.startLabel}).`
  );
  return {
    subject: items.some((i) => i.kind === 'ripe') ? 'ManaCal: in season now' : 'ManaCal: coming into season',
    text: `${lines.join('\n')}\n\n${appUrl}`,
    html: `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><p><a href="${esc(appUrl)}">Open ManaCal</a></p>`
  };
}

module.exports = { send, loginEmail, alertEmail };
