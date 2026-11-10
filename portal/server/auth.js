// Passcode sign-in and signed session cookies.
//
// Two passcodes, both stored as Cloudflare secrets:
//   CLIENT_PASSCODE  the reviewer (Karolina): can view shared rounds, approve, leave notes
//   ADMIN_PASSCODE   the team (Tysen): can also upload, edit and delete
// SESSION_SECRET signs the cookie. Changing a passcode signs out everyone who used the old one.

import { HttpError } from './util.js';

const COOKIE = 'nm_session';
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const MAX_FAILURES = 8;
const WINDOW_MS = 15 * 60 * 1000;

const enc = new TextEncoder();

function b64u(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64uDecode(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);
}

async function sign(secret, text) {
  return b64u(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(text)));
}

const normalize = (passcode) => String(passcode || '').trim().toLowerCase();

// Constant-time comparison: verify HMAC(expected) against the input.
async function samePasscode(env, input, expected) {
  if (!expected) return false;
  const key = await hmacKey(env.SESSION_SECRET);
  const expectedSig = await crypto.subtle.sign('HMAC', key, enc.encode(normalize(expected)));
  return crypto.subtle.verify('HMAC', key, expectedSig, enc.encode(normalize(input)));
}

// A short fingerprint of the current passcode, stored in the session so that
// rotating a passcode invalidates sessions created with the old one.
async function passcodeStamp(env, role) {
  const passcode = role === 'admin' ? env.ADMIN_PASSCODE : env.CLIENT_PASSCODE;
  return (await sign(env.SESSION_SECRET, `stamp:${role}:${normalize(passcode)}`)).slice(0, 12);
}

export async function roleForPasscode(env, input) {
  if (!normalize(input)) return null;
  if (await samePasscode(env, input, env.ADMIN_PASSCODE)) return 'admin';
  if (await samePasscode(env, input, env.CLIENT_PASSCODE)) return 'client';
  return null;
}

export async function sessionCookie(env, request, role) {
  const payload = b64u(
    enc.encode(JSON.stringify({ r: role, e: Date.now() + MAX_AGE_SECONDS * 1000, p: await passcodeStamp(env, role) })),
  );
  const token = `${payload}.${await sign(env.SESSION_SECRET, payload)}`;
  return cookieHeader(request, token, MAX_AGE_SECONDS);
}

export function clearCookie(request) {
  return cookieHeader(request, '', 0);
}

function cookieHeader(request, value, maxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? ' Secure;' : '';
  return `${COOKIE}=${value}; Path=/; HttpOnly;${secure} SameSite=Lax; Max-Age=${maxAge}`;
}

export async function readSession(env, request) {
  const header = request.headers.get('cookie') || '';
  const match = header.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`));
  if (!match) return null;
  const token = match.slice(COOKIE.length + 1);
  const dot = token.indexOf('.');
  if (dot < 1) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  try {
    const ok = await crypto.subtle.verify(
      'HMAC',
      await hmacKey(env.SESSION_SECRET),
      b64uDecode(sig),
      enc.encode(payload),
    );
    if (!ok) return null;
    const data = JSON.parse(new TextDecoder().decode(b64uDecode(payload)));
    if (data.r !== 'admin' && data.r !== 'client') return null;
    if (!data.e || data.e < Date.now()) return null;
    if (data.p !== (await passcodeStamp(env, data.r))) return null;
    return { role: data.r };
  } catch {
    return null;
  }
}

export async function requireSession(env, request, role) {
  const session = await readSession(env, request);
  if (!session) throw new HttpError(401, 'Please sign in.');
  if (role === 'admin' && session.role !== 'admin') throw new HttpError(403, 'That needs the team passcode.');
  return session;
}

// Per-address throttle on wrong passcodes.
export async function checkThrottle(env, request) {
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  const since = Date.now() - WINDOW_MS;
  await env.DB.prepare('DELETE FROM login_attempts WHERE at < ?').bind(since).run();
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND at >= ?')
    .bind(ip, since)
    .first();
  if ((row?.n || 0) >= MAX_FAILURES) {
    throw new HttpError(429, 'Too many tries. Please wait 15 minutes and try again.');
  }
  return {
    fail: () => env.DB.prepare('INSERT INTO login_attempts (ip, at) VALUES (?, ?)').bind(ip, Date.now()).run(),
    clear: () => env.DB.prepare('DELETE FROM login_attempts WHERE ip = ?').bind(ip).run(),
  };
}
