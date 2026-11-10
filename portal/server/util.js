export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);
export const now = () => new Date().toISOString();

export async function readJson(request) {
  const type = request.headers.get('content-type') || '';
  if (!type.includes('application/json')) throw new HttpError(415, 'Expected JSON.');
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object');
    return body;
  } catch {
    throw new HttpError(400, 'That request could not be read.');
  }
}

export function text(value, max, { required = false, label = 'This field' } = {}) {
  const s = value == null ? '' : String(value).replace(/\r\n/g, '\n').trim();
  if (required && !s) throw new HttpError(400, `${label} is required.`);
  if (s.length > max) throw new HttpError(400, `${label} is too long (max ${max} characters).`);
  return s;
}

export function dateOrNull(value, label = 'Date') {
  if (value == null || value === '') return null;
  const s = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new HttpError(400, `${label} is not a valid date.`);
  return s;
}

// The names of anything a fresh deployment still needs before it can run.
export function missingSetup(env) {
  const missing = [];
  if (!env.DB) missing.push('D1 binding "DB"');
  if (!env.MEDIA) missing.push('R2 binding "MEDIA"');
  for (const name of ['CLIENT_PASSCODE', 'ADMIN_PASSCODE', 'SESSION_SECRET']) {
    if (!env[name]) missing.push(`secret "${name}"`);
  }
  if (env.SESSION_SECRET && env.SESSION_SECRET.length < 24) missing.push('secret "SESSION_SECRET" (use 24 or more characters)');
  if (env.CLIENT_PASSCODE && env.ADMIN_PASSCODE && env.CLIENT_PASSCODE.trim().toLowerCase() === env.ADMIN_PASSCODE.trim().toLowerCase()) {
    missing.push('two different passcodes (CLIENT_PASSCODE and ADMIN_PASSCODE match)');
  }
  return missing;
}

// Reject cross-site writes. Browsers send Origin on every non-GET fetch.
export function checkOrigin(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) throw new HttpError(403, 'Cross-site request blocked.');
}
