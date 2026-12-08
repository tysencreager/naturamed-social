// Sign-in handed over from the growth report. Karolina is already signed in there, so its
// "Review this month's content" button sends her here with a short-lived signed link in place
// of the passcode screen.
//
// Setup: add the same PORTAL_LINK_SECRET (24 or more characters) as a secret on both Cloudflare
// Pages projects, the report and this portal. Without it this address just opens the portal,
// which asks for the passcode as usual.
//
// The link is /sso?t=<expires>.<nonce>.<signature>. It works once, for two minutes, and only
// ever opens the reviewer's view, never the team's.

import { ensureSchema } from './schema.js';
import { readSession, sessionCookie } from './auth.js';
import { missingSetup } from './util.js';

const MAX_AHEAD_SECONDS = 300; // a link claiming to last longer than this was not made by the report
const enc = new TextEncoder();

const unhex = (text) => new Uint8Array(text.match(/../g).map((pair) => parseInt(pair, 16)));

function home(cookie) {
  const headers = { location: '/', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow' };
  if (cookie) headers['set-cookie'] = cookie;
  return new Response(null, { status: 303, headers });
}

export async function handleSso(context) {
  const { request, env } = context;
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
  const secret = String(env.PORTAL_LINK_SECRET || '');
  if (missingSetup(env).length || secret.length < 24) return home();
  // Someone already signed in keeps that session, so the team is never switched to the reviewer's view.
  if (await readSession(env, request)) return home();

  const match = /^(\d{9,11})\.([a-f0-9]{16,64})\.([a-f0-9]{64})$/.exec(new URL(request.url).searchParams.get('t') || '');
  if (!match) return home();
  const [, expires, nonce, signature] = match;
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Number(expires) < nowSeconds || Number(expires) > nowSeconds + MAX_AHEAD_SECONDS) return home();

  try {
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('HMAC', key, unhex(signature), enc.encode(`nm-portal-handoff:${expires}.${nonce}`));
    if (!ok) return home();

    // Each link opens the portal once.
    await ensureSchema(env);
    await env.DB.prepare('DELETE FROM sso_links WHERE expires < ?').bind(nowSeconds - 60).run();
    const used = await env.DB.prepare('INSERT OR IGNORE INTO sso_links (signature, expires) VALUES (?, ?)').bind(signature, Number(expires)).run();
    if (!used.meta.changes) return home();

    return home(await sessionCookie(env, request, 'client'));
  } catch (err) {
    console.error('sso failed', err);
    return home();
  }
}
