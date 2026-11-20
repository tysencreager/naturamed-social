// Streams images and video out of R2 to signed-in visitors only.
// Supports byte ranges, which Safari on iPhone requires to play video.

import { readSession } from './auth.js';
import { missingSetup } from './util.js';
import { describeKey } from './types.js';

export async function handleMedia(context) {
  const { request, env, params } = context;
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  if (missingSetup(env).length) return new Response('Not set up', { status: 503 });
  if (!(await readSession(env, request))) return new Response('Please sign in.', { status: 401 });

  const key = (Array.isArray(params.key) ? params.key : [params.key]).join('/');
  if (!key.startsWith('p/') || key.includes('..')) return new Response('Not found', { status: 404 });

  // Parse the Range header ourselves so the 206 response is exact.
  const range = parseRange(request.headers.get('range'));
  let object;
  try {
    object = await env.MEDIA.get(key, range ? { range } : undefined);
  } catch {
    object = undefined; // R2 throws on a range it cannot satisfy
  }
  if (object === undefined || (object && range && 'offset' in range && range.offset >= object.size)) {
    const head = await env.MEDIA.head(key);
    if (!head) return new Response('Not found', { status: 404 });
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${head.size}` } });
  }
  if (!object) return new Response('Not found', { status: 404 });

  const info = describeKey(key);
  const headers = new Headers({
    'content-type': info?.contentType || object.httpMetadata?.contentType || 'application/octet-stream',
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
    'content-disposition': 'inline',
    etag: object.httpEtag,
  });
  // A Word file is a download; name it after the draft instead of the stored id.
  if (info && info.kind === 'doc' && key.endsWith('.docx')) {
    const post = await env.DB.prepare('SELECT title FROM posts WHERE id = ?').bind(key.split('/')[1] || '').first().catch(() => null);
    const name = String((post && post.title) || 'NaturaMed draft').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 80) || 'NaturaMed draft';
    headers.set('content-disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '')}.docx"; filename*=UTF-8''${encodeURIComponent(name)}.docx`);
  }

  let status = 200;
  let length = object.size;
  if (range) {
    let start;
    let end;
    if ('suffix' in range) {
      start = Math.max(0, object.size - range.suffix);
      end = object.size - 1;
    } else {
      start = range.offset;
      end = range.length != null ? Math.min(object.size - 1, start + range.length - 1) : object.size - 1;
    }
    length = end - start + 1;
    status = 206;
    headers.set('content-range', `bytes ${start}-${end}/${object.size}`);
  }
  headers.set('content-length', String(length));
  return new Response(request.method === 'HEAD' ? null : object.body, { status, headers });
}

// "bytes=0-99", "bytes=100-" or "bytes=-500". Anything else is served whole.
function parseRange(header) {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    return suffix > 0 ? { suffix } : null;
  }
  const offset = Number(m[1]);
  if (m[2] === '') return { offset };
  const last = Number(m[2]);
  return last >= offset ? { offset, length: last - offset + 1 } : null;
}
