// JSON API for the review portal. Mounted at /api/* by functions/api/[[route]].js.

import { ensureSchema } from './schema.js';
import { checkThrottle, clearCookie, readSession, requireSession, roleForPasscode, sessionCookie } from './auth.js';
import { MEDIA_TYPES, describeKey } from './types.js';
import { notify, notificationStatus, sendTestEmail } from './notify.js';
import { PILLAR_QUERY, addSuggestedPillars, createPillar, deletePillar, orderPillars, pillarTagStatement, publicPillar, updatePillar } from './pillars.js';
import { HttpError, checkOrigin, dateOrNull, json, missingSetup, newId, now, readJson, text } from './util.js';

const POST_TYPES = ['reel', 'carousel', 'static', 'gbp', 'doc'];
const TYPE_ERROR = 'Choose reel, carousel, static post, Google post or written draft.';
// What a written draft is, and how much of its converted text the portal keeps.
const DOC_KINDS = ['blog', 'location', 'page'];
const MAX_DOC_HTML = 600000;
// How long a note can be, and how much rewritten text one request can carry.
const NOTE_LIMIT = 20000;
const EDIT_LIMIT = 6000; // one rewritten paragraph
const EDITS_MAX = 150;
const EDITS_ROOM = 600000;
// Pillars belong to the social and Google posts, not to written drafts.
const takesPillar = (type) => type !== 'doc';
const PLATFORMS = ['instagram', 'facebook', 'google'];
// What the team can mark an approved post as. The client never sees this.
const PUBLISH_STATES = ['scheduled', 'posted'];
// Button choices for a Google Business Profile post.
const BUTTON_LABELS = ['Book', 'Learn more', 'Sign up', 'Call now'];

const PART_SIZE = 8 * 1024 * 1024; // R2 needs 5 MiB or more per part (except the last)
const MAX_IMAGE_BYTES = 30 * 1024 * 1024; // also the limit for a Word file or PDF
const MAX_VIDEO_BYTES = 1024 * 1024 * 1024;
const MAX_SLIDES = 20;

export async function handleApi(context) {
  const { request, env } = context;
  try {
    const missing = missingSetup(env);
    if (missing.length) return json({ error: 'The portal is not fully set up yet.', setup: missing }, 503);
    checkOrigin(request);
    await ensureSchema(env);
    return await route(context);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message, ...err.extra }, err.status);
    console.error(err);
    return json({ error: 'Something went wrong on our side. Please try again.' }, 500);
  }
}

async function route(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const method = request.method;
  const [a, b, c] = parts;
  const is = (m, ...shape) => method === m && parts.length === shape.length && shape.every((s, i) => s === '*' || s === parts[i]);

  // Sessions
  if (is('POST', 'login')) return login(env, request);
  if (is('POST', 'logout')) return json({ ok: true }, 200, { 'set-cookie': clearCookie(request) });
  if (is('GET', 'me')) {
    const session = await readSession(env, request);
    return session ? json({ role: session.role }) : json({ error: 'Please sign in.' }, 401);
  }

  // Everything below needs a session.
  if (is('GET', 'state')) {
    const session = await requireSession(env, request);
    return json(await loadState(env, session.role));
  }

  // Review actions (client and team)
  if (is('POST', 'posts', '*', 'decision')) return decide(context, await requireSession(env, request), b);
  if (is('POST', 'posts', '*', 'notes')) return addNote(context, await requireSession(env, request), b);
  if (is('DELETE', 'notes', '*')) return deleteNote(env, await requireSession(env, request), b);

  // Team only
  const admin = () => requireSession(env, request, 'admin');
  if (is('PATCH', 'notes', '*')) return (await admin(), resolveNote(env, request, b));
  if (is('POST', 'notify', 'test')) return (await admin(), sendTestEmail(env, request));
  if (is('POST', 'pillars')) return (await admin(), createPillar(env, request));
  if (is('POST', 'pillars', 'suggested')) return (await admin(), addSuggestedPillars(env, request));
  if (is('POST', 'pillars', 'order')) return (await admin(), orderPillars(env, request));
  if (is('PATCH', 'pillars', '*')) return (await admin(), updatePillar(env, request, b));
  if (is('DELETE', 'pillars', '*')) return (await admin(), deletePillar(env, b));
  if (is('POST', 'batches')) return (await admin(), createBatch(env, request));
  if (is('PATCH', 'batches', '*')) return (await admin(), updateBatch(env, request, b));
  if (is('DELETE', 'batches', '*')) return (await admin(), deleteBatch(env, b));
  if (is('POST', 'posts')) return (await admin(), createPost(env, request));
  if (is('PATCH', 'posts', '*')) return (await admin(), updatePost(env, request, b));
  if (is('PUT', 'posts', '*', 'publish')) return (await admin(), markPublished(env, request, b));
  if (is('DELETE', 'posts', '*')) return (await admin(), deletePost(env, b));
  if (is('DELETE', 'media', '*')) return (await admin(), deleteMedia(env, b));
  if (is('POST', 'uploads')) return (await admin(), startUpload(env, request));
  if (is('PUT', 'uploads', 'part')) return (await admin(), uploadPart(env, request, url));
  if (is('POST', 'uploads', 'complete')) return (await admin(), completeUpload(env, request));
  if (is('POST', 'uploads', 'abort')) return (await admin(), abortUpload(env, request));

  void a;
  void c;
  throw new HttpError(404, 'Not found.');
}

/* ---------- sessions ---------- */

async function login(env, request) {
  const body = await readJson(request);
  const throttle = await checkThrottle(env, request);
  const role = await roleForPasscode(env, body.passcode);
  if (!role) {
    await throttle.fail();
    throw new HttpError(401, 'That passcode did not match. Please check it and try again.');
  }
  await throttle.clear();
  return json({ role }, 200, { 'set-cookie': await sessionCookie(env, request, role) });
}

/* ---------- reading ---------- */

async function loadState(env, role) {
  const [batches, posts, media, notes, pillars, tags, buttons, docs, rewrites, marks] = (
    await env.DB.batch([
      env.DB.prepare('SELECT * FROM batches ORDER BY created_at DESC'),
      env.DB.prepare('SELECT * FROM posts ORDER BY scheduled_for IS NULL, scheduled_for, created_at'),
      env.DB.prepare('SELECT * FROM media ORDER BY position, created_at'),
      env.DB.prepare('SELECT * FROM notes ORDER BY created_at'),
      env.DB.prepare(PILLAR_QUERY),
      env.DB.prepare('SELECT * FROM post_pillars'),
      env.DB.prepare('SELECT * FROM post_buttons'),
      env.DB.prepare('SELECT * FROM post_docs'),
      env.DB.prepare('SELECT note_id, edits FROM note_edits'),
      env.DB.prepare('SELECT * FROM post_publish'),
    ])
  ).map((r) => r.results);

  const isAdmin = role === 'admin';
  const mediaByPost = groupBy(media, 'post_id');
  const notesByPost = groupBy(notes, 'post_id');
  const buttonByPost = new Map(buttons.map((b) => [b.post_id, { label: b.label, url: b.url }]));
  const docByPost = new Map(docs.map((d) => [d.post_id, { kind: d.kind, html: d.html, words: d.words }]));
  const editsByNote = new Map(rewrites.map((r) => [r.note_id, parseEdits(r.edits)]));
  // Scheduled or posted marks are for the team only.
  const markByPost = new Map(isAdmin ? marks.map((m) => [m.post_id, { state: m.state, version: m.version, marked_at: m.marked_at }]) : []);
  const pillarIds = new Set(pillars.map((p) => p.id));
  const pillarByPost = new Map(tags.filter((t) => pillarIds.has(t.pillar_id)).map((t) => [t.post_id, t.pillar_id]));
  const postsByBatch = groupBy(
    posts.filter((p) => isAdmin || !p.hidden),
    'batch_id',
  );

  return {
    role,
    pillars: pillars.map(publicPillar),
    ...(isAdmin ? { notifications: notificationStatus(env) } : {}),
    batches: batches
      .filter((batch) => isAdmin || batch.status === 'shared')
      .map((batch) => ({
        id: batch.id,
        title: batch.title,
        note: batch.note,
        due: batch.due,
        status: batch.status,
        created_at: batch.created_at,
        shared_at: batch.shared_at,
        posts: (postsByBatch.get(batch.id) || []).map((post) => ({
          id: post.id,
          batch_id: post.batch_id,
          type: post.type,
          title: post.title,
          caption: post.caption,
          platforms: post.platforms ? post.platforms.split(',') : [],
          scheduled_for: post.scheduled_for,
          pillar_id: takesPillar(post.type) ? pillarByPost.get(post.id) || null : null,
          button: post.type === 'gbp' ? buttonByPost.get(post.id) || null : null,
          doc: post.type === 'doc' ? docByPost.get(post.id) || { kind: 'blog', html: '', words: 0 } : null,
          status: post.status,
          version: post.version,
          hidden: !!post.hidden,
          created_at: post.created_at,
          updated_at: post.updated_at,
          decided_at: post.decided_at,
          ...(isAdmin ? { publish: markByPost.get(post.id) || null } : {}),
          media: (mediaByPost.get(post.id) || []).map(publicMedia),
          notes: (notesByPost.get(post.id) || []).map((n) => ({ ...n, resolved: !!n.resolved, edits: editsByNote.get(n.id) || [] })),
        })),
      })),
  };
}

function publicMedia(m) {
  // The stored name is the authority, which also corrects rows saved before that was the rule.
  const info = describeKey(m.r2_key);
  return {
    id: m.id,
    kind: info ? info.kind : m.kind,
    url: `/media/${m.r2_key}`,
    poster: m.poster_key ? `/media/${m.poster_key}` : null,
    custom_cover: !!m.poster_key && m.poster_key.includes('/cover-'),
    content_type: info ? info.contentType : m.content_type,
    size: m.size,
    width: m.width,
    height: m.height,
    duration: m.duration,
  };
}

function parseEdits(value) {
  try {
    const list = JSON.parse(value);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function groupBy(rows, key) {
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row[key])) map.set(row[key], []);
    map.get(row[key]).push(row);
  }
  return map;
}

async function getBatch(env, id) {
  const batch = await env.DB.prepare('SELECT * FROM batches WHERE id = ?').bind(id).first();
  if (!batch) throw new HttpError(404, 'That round no longer exists.');
  return batch;
}

async function getPost(env, id) {
  const post = await env.DB.prepare('SELECT * FROM posts WHERE id = ?').bind(id).first();
  if (!post) throw new HttpError(404, 'That post no longer exists.');
  return post;
}

// A post the current session is allowed to see.
async function getVisiblePost(env, session, id) {
  const post = await getPost(env, id);
  if (session.role === 'admin') return post;
  const batch = await getBatch(env, post.batch_id);
  if (post.hidden || batch.status !== 'shared') throw new HttpError(404, 'That post no longer exists.');
  return post;
}

/* ---------- review: decisions and notes ---------- */

async function noteFields(env, post, body) {
  const out = {
    body: text(body.body, NOTE_LIMIT, { label: 'Your note' }),
    media_id: null,
    timecode: null,
    caption_suggestion: null,
  };
  if (body.media_id) {
    const m = await env.DB.prepare('SELECT id FROM media WHERE id = ? AND post_id = ?').bind(String(body.media_id), post.id).first();
    if (m) out.media_id = m.id;
  }
  if (body.timecode != null && body.timecode !== '') {
    const t = Number(body.timecode);
    if (Number.isFinite(t) && t >= 0 && t < 36000) out.timecode = Math.round(t * 10) / 10;
  }
  if (body.caption_suggestion != null) {
    const s = text(body.caption_suggestion, 5000, { label: 'The caption suggestion' });
    if (s && s !== post.caption.trim()) out.caption_suggestion = s;
  }
  return out;
}

// Paragraphs rewritten in "Edit the text": where each one sits, the wording before and the wording now.
// Only a written draft takes them, and only the ones that really changed are kept.
function editFields(post, body) {
  if (post.type !== 'doc' || body.edits == null) return [];
  if (!Array.isArray(body.edits)) throw new HttpError(400, 'Those edits could not be read.');
  if (body.edits.length > EDITS_MAX) throw new HttpError(400, `That is more than ${EDITS_MAX} rewritten paragraphs. Please send them in two parts.`);
  const seen = new Set();
  const edits = [];
  for (const item of body.edits) {
    if (!item || typeof item !== 'object') throw new HttpError(400, 'Those edits could not be read.');
    const i = Number(item.i);
    if (!Number.isInteger(i) || i < 0 || i > 100000 || seen.has(i)) throw new HttpError(400, 'Those edits could not be read.');
    seen.add(i);
    const was = text(item.was, EDIT_LIMIT, { label: 'The original paragraph' });
    const nowText = text(item.now, EDIT_LIMIT, { label: 'A rewritten paragraph' });
    if (!was || was === nowText) continue;
    edits.push({ i, under: text(item.under, 300, { label: 'A heading' }), was, now: nowText });
  }
  edits.sort((x, y) => x.i - y.i);
  if (JSON.stringify(edits).length > EDITS_ROOM) throw new HttpError(400, 'That is a lot of rewritten text for one go. Please send it in two parts.');
  return edits;
}

const editsStatement = (env, post, noteId, edits) =>
  env.DB.prepare('INSERT INTO note_edits (note_id, post_id, edits) VALUES (?, ?, ?)').bind(noteId, post.id, JSON.stringify(edits));

function insertNote(env, post, author, kind, f) {
  const id = newId();
  return {
    id,
    statement: env.DB.prepare(
      `INSERT INTO notes (id, post_id, version, author, kind, body, media_id, timecode, caption_suggestion, resolved, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    ).bind(id, post.id, post.version, author, kind, f.body, f.media_id, f.timecode, f.caption_suggestion, now()),
  };
}

async function decide(context, session, postId) {
  const { env, request } = context;
  const post = await getVisiblePost(env, session, postId);
  const body = await readJson(request);
  const decision = body.decision;
  const author = session.role === 'admin' ? 'team' : 'client';
  const ts = now();

  if (decision === 'pending') {
    // If the client reopens a post the team already scheduled or posted, the team needs to hear about it.
    const mark = author === 'client' && post.status === 'approved' ? await markFor(env, post.id) : null;
    // Undo: reopen the post and drop the decision marker it left behind.
    const last = await env.DB.prepare(
      `SELECT * FROM notes WHERE post_id = ? AND version = ? AND kind IN ('approve', 'changes') ORDER BY created_at DESC LIMIT 1`,
    )
      .bind(post.id, post.version)
      .first();
    const statements = [
      env.DB.prepare(`UPDATE posts SET status = 'pending', decided_at = NULL, updated_at = ? WHERE id = ?`).bind(ts, post.id),
    ];
    if (last && last.author === author) {
      // Rewritten paragraphs are taken back with the decision; the browser keeps them as unsent edits.
      statements.push(
        last.body || last.caption_suggestion
          ? env.DB.prepare(`UPDATE notes SET kind = 'note' WHERE id = ?`).bind(last.id)
          : env.DB.prepare('DELETE FROM notes WHERE id = ?').bind(last.id),
        env.DB.prepare('DELETE FROM note_edits WHERE note_id = ?').bind(last.id),
      );
    }
    await env.DB.batch(statements);
    if (mark) notify(context, { event: 'reopened', post, note: {}, publish: mark });
    return json({ ok: true });
  }

  if (decision !== 'approved' && decision !== 'changes') throw new HttpError(400, 'Unknown decision.');
  const fields = await noteFields(env, post, body);
  const edits = decision === 'changes' ? editFields(post, body) : [];
  if (decision === 'changes' && !fields.body && !fields.caption_suggestion && !edits.length) {
    throw new HttpError(400, 'Please add a short note about what should change.');
  }
  const note = insertNote(env, post, author, decision === 'approved' ? 'approve' : 'changes', fields);
  await env.DB.batch([
    env.DB.prepare('UPDATE posts SET status = ?, decided_at = ?, updated_at = ? WHERE id = ?').bind(decision, ts, ts, post.id),
    note.statement,
    ...(edits.length ? [editsStatement(env, post, note.id, edits)] : []),
  ]);
  if (author === 'client') {
    const publish = decision === 'approved' ? null : await markFor(env, post.id);
    notify(context, { event: decision === 'approved' ? 'approved' : 'changes_requested', post, note: { ...fields, edits }, publish });
  }
  return json({ ok: true, note_id: note.id });
}

async function addNote(context, session, postId) {
  const { env, request } = context;
  const post = await getVisiblePost(env, session, postId);
  const fields = await noteFields(env, post, await readJson(request));
  if (!fields.body && !fields.caption_suggestion) throw new HttpError(400, 'Please write a note first.');
  const author = session.role === 'admin' ? 'team' : 'client';
  const note = insertNote(env, post, author, 'note', fields);
  await note.statement.run();
  if (author === 'client') notify(context, { event: 'note', post, note: fields, publish: await markFor(env, post.id) });
  return json({ ok: true, note_id: note.id });
}

async function deleteNote(env, session, noteId) {
  const note = await env.DB.prepare('SELECT * FROM notes WHERE id = ?').bind(noteId).first();
  if (!note) throw new HttpError(404, 'That note no longer exists.');
  const author = session.role === 'admin' ? 'team' : 'client';
  if (session.role !== 'admin') {
    await getVisiblePost(env, session, note.post_id);
    if (note.author !== author) throw new HttpError(403, 'You can only remove your own notes.');
  }
  if (note.kind !== 'note') throw new HttpError(400, 'Use Undo to take back a decision.');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM notes WHERE id = ?').bind(noteId),
    env.DB.prepare('DELETE FROM note_edits WHERE note_id = ?').bind(noteId),
  ]);
  return json({ ok: true });
}

async function resolveNote(env, request, noteId) {
  const body = await readJson(request);
  const result = await env.DB.prepare('UPDATE notes SET resolved = ? WHERE id = ?').bind(body.resolved ? 1 : 0, noteId).run();
  if (!result.meta.changes) throw new HttpError(404, 'That note no longer exists.');
  return json({ ok: true });
}

/* ---------- team: rounds ---------- */

async function createBatch(env, request) {
  const body = await readJson(request);
  const id = newId();
  await env.DB.prepare('INSERT INTO batches (id, title, note, due, status, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, text(body.title, 120, { required: true, label: 'The round name' }), text(body.note, 2000, { label: 'The note' }), dateOrNull(body.due, 'The review-by date'), 'draft', now())
    .run();
  return json({ id }, 201);
}

async function updateBatch(env, request, id) {
  const batch = await getBatch(env, id);
  const body = await readJson(request);
  const next = {
    title: 'title' in body ? text(body.title, 120, { required: true, label: 'The round name' }) : batch.title,
    note: 'note' in body ? text(body.note, 2000, { label: 'The note' }) : batch.note,
    due: 'due' in body ? dateOrNull(body.due, 'The review-by date') : batch.due,
    status: batch.status,
    shared_at: batch.shared_at,
  };
  if ('status' in body) {
    if (body.status !== 'draft' && body.status !== 'shared') throw new HttpError(400, 'Unknown status.');
    next.status = body.status;
    if (body.status === 'shared' && batch.status !== 'shared') next.shared_at = now();
  }
  await env.DB.prepare('UPDATE batches SET title = ?, note = ?, due = ?, status = ?, shared_at = ? WHERE id = ?')
    .bind(next.title, next.note, next.due, next.status, next.shared_at, id)
    .run();
  return json({ ok: true });
}

async function deleteBatch(env, id) {
  await getBatch(env, id);
  const posts = (await env.DB.prepare('SELECT id FROM posts WHERE batch_id = ?').bind(id).all()).results;
  for (const post of posts) await removePost(env, post.id);
  await env.DB.prepare('DELETE FROM batches WHERE id = ?').bind(id).run();
  return json({ ok: true });
}

/* ---------- team: posts ---------- */

// A Google post always goes to Google; a written draft goes to the website; the other formats go to the chosen feeds.
const platformsFor = (type, value) =>
  type === 'gbp' ? 'google' : type === 'doc' ? '' : platformList((Array.isArray(value) ? value : []).filter((p) => p !== 'google'));

// Statement that saves, or clears, a written draft's kind and text.
function docStatement(env, postId, type, doc) {
  if (type !== 'doc') return env.DB.prepare('DELETE FROM post_docs WHERE post_id = ?').bind(postId);
  const kind = DOC_KINDS.includes(doc && doc.kind) ? doc.kind : 'blog';
  const html = doc && typeof doc.html === 'string' ? doc.html : '';
  if (html.length > MAX_DOC_HTML) throw new HttpError(400, 'That draft is too long to show here. Split it, or upload it as a PDF.');
  const words = Number.isInteger(doc && doc.words) && doc.words >= 0 ? Math.min(doc.words, 1000000) : 0;
  return env.DB.prepare(
    'INSERT INTO post_docs (post_id, kind, html, words) VALUES (?, ?, ?, ?) ON CONFLICT(post_id) DO UPDATE SET kind = excluded.kind, html = excluded.html, words = excluded.words',
  ).bind(postId, kind, html, words);
}

// Statement that saves, or clears, the button on a Google post.
function buttonStatement(env, postId, type, button) {
  if (type !== 'gbp' || !button || !button.label) return env.DB.prepare('DELETE FROM post_buttons WHERE post_id = ?').bind(postId);
  if (!BUTTON_LABELS.includes(button.label)) throw new HttpError(400, 'Choose one of the listed buttons.');
  const url = text(button.url, 500, { label: 'The button link' });
  if (button.label !== 'Call now' && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(url)) {
    throw new HttpError(400, 'Add the full link the button opens, starting with https://');
  }
  return env.DB.prepare('INSERT INTO post_buttons (post_id, label, url) VALUES (?, ?, ?) ON CONFLICT(post_id) DO UPDATE SET label = excluded.label, url = excluded.url').bind(
    postId,
    button.label,
    button.label === 'Call now' ? '' : url,
  );
}

function platformList(value) {
  const list = (Array.isArray(value) ? value : []).filter((p) => PLATFORMS.includes(p));
  return [...new Set(list)].join(',');
}

async function createPost(env, request) {
  const body = await readJson(request);
  await getBatch(env, String(body.batch_id || ''));
  if (!POST_TYPES.includes(body.type)) throw new HttpError(400, TYPE_ERROR);
  const id = newId();
  const ts = now();
  await env.DB.prepare(
    `INSERT INTO posts (id, batch_id, type, title, caption, platforms, scheduled_for, status, version, hidden, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 1, 1, ?, ?)`,
  )
    .bind(
      id,
      body.batch_id,
      body.type,
      text(body.title, 140, { required: true, label: 'The post name' }),
      text(body.caption, 5000, { label: 'The caption' }),
      platformsFor(body.type, body.platforms),
      dateOrNull(body.scheduled_for, 'The planned date'),
      ts,
      ts,
    )
    .run();
  if (body.pillar_id && takesPillar(body.type)) await (await pillarTagStatement(env, id, body.pillar_id)).run();
  if (body.type === 'gbp' && body.button) await buttonStatement(env, id, body.type, body.button).run();
  if (body.type === 'doc') await docStatement(env, id, body.type, body.doc).run();
  return json({ id }, 201);
}

async function updatePost(env, request, id) {
  const post = await getPost(env, id);
  const body = await readJson(request);
  const statements = [];
  const next = {
    type: post.type,
    title: 'title' in body ? text(body.title, 140, { required: true, label: 'The post name' }) : post.title,
    caption: 'caption' in body ? text(body.caption, 5000, { label: 'The caption' }) : post.caption,
    platforms: 'platforms' in body ? platformList(body.platforms) : post.platforms,
    scheduled_for: 'scheduled_for' in body ? dateOrNull(body.scheduled_for, 'The planned date') : post.scheduled_for,
    hidden: 'hidden' in body ? (body.hidden ? 1 : 0) : post.hidden,
    status: post.status,
    version: post.version,
    decided_at: post.decided_at,
  };
  if ('type' in body) {
    if (!POST_TYPES.includes(body.type)) throw new HttpError(400, TYPE_ERROR);
    next.type = body.type;
  }
  if (!takesPillar(next.type)) statements.push(await pillarTagStatement(env, id, null));
  else if ('pillar_id' in body) statements.push(await pillarTagStatement(env, id, body.pillar_id));
  if ('doc' in body || next.type !== 'doc') statements.push(docStatement(env, id, next.type, body.doc));
  next.platforms = platformsFor(next.type, next.platforms.split(','));
  if ('button' in body || next.type !== 'gbp') statements.push(buttonStatement(env, id, next.type, body.button));
  if (Array.isArray(body.media_order)) {
    body.media_order.slice(0, 100).forEach((mediaId, index) => {
      statements.push(env.DB.prepare('UPDATE media SET position = ? WHERE id = ? AND post_id = ?').bind(index, String(mediaId), id));
    });
  }
  if (body.status === 'pending' && post.status !== 'pending') {
    next.status = 'pending';
    next.decided_at = null;
  }
  if (body.new_version) {
    // A revised version goes back to the client. Earlier notes are settled.
    next.version = post.version + 1;
    next.status = 'pending';
    next.decided_at = null;
    statements.push(env.DB.prepare('UPDATE notes SET resolved = 1 WHERE post_id = ? AND version <= ?').bind(id, post.version));
    const summary = text(body.version_note, 2000, { label: 'The revision note' });
    statements.push(
      env.DB.prepare(
        `INSERT INTO notes (id, post_id, version, author, kind, body, resolved, created_at) VALUES (?, ?, ?, 'team', 'version', ?, 0, ?)`,
      ).bind(newId(), id, next.version, summary, now()),
    );
  }
  statements.unshift(
    env.DB.prepare(
      `UPDATE posts SET type = ?, title = ?, caption = ?, platforms = ?, scheduled_for = ?, hidden = ?, status = ?, version = ?, decided_at = ?, updated_at = ? WHERE id = ?`,
    ).bind(next.type, next.title, next.caption, next.platforms, next.scheduled_for, next.hidden, next.status, next.version, next.decided_at, now(), id),
  );
  await env.DB.batch(statements);
  return json({ ok: true });
}

async function removePost(env, id) {
  const media = (await env.DB.prepare('SELECT r2_key, poster_key FROM media WHERE post_id = ?').bind(id).all()).results;
  const keys = media.flatMap((m) => [m.r2_key, m.poster_key]).filter(Boolean);
  if (keys.length) await env.MEDIA.delete(keys);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM media WHERE post_id = ?').bind(id),
    env.DB.prepare('DELETE FROM notes WHERE post_id = ?').bind(id),
    env.DB.prepare('DELETE FROM note_edits WHERE post_id = ?').bind(id),
    env.DB.prepare('DELETE FROM post_pillars WHERE post_id = ?').bind(id),
    env.DB.prepare('DELETE FROM post_buttons WHERE post_id = ?').bind(id),
    env.DB.prepare('DELETE FROM post_docs WHERE post_id = ?').bind(id),
    env.DB.prepare('DELETE FROM post_publish WHERE post_id = ?').bind(id),
    env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(id),
  ]);
}

async function deletePost(env, id) {
  await getPost(env, id);
  await removePost(env, id);
  return json({ ok: true });
}

/* ---------- team: scheduled and posted ---------- */

const markFor = (env, postId) => env.DB.prepare('SELECT state, version, marked_at FROM post_publish WHERE post_id = ?').bind(postId).first();

// Marks an approved post as scheduled or posted, or clears the mark (state null). The mark keeps the
// version it was made on, so the team view can tell when a marked post has changed since.
async function markPublished(env, request, id) {
  const post = await getPost(env, id);
  const body = await readJson(request);
  if (body.state == null) {
    await env.DB.prepare('DELETE FROM post_publish WHERE post_id = ?').bind(id).run();
    return json({ ok: true });
  }
  if (!PUBLISH_STATES.includes(body.state)) throw new HttpError(400, 'Choose scheduled or posted.');
  if (post.status !== 'approved') throw new HttpError(400, 'Only an approved post can be marked as scheduled or posted.');
  await env.DB.prepare(
    'INSERT INTO post_publish (post_id, state, version, marked_at) VALUES (?, ?, ?, ?) ON CONFLICT(post_id) DO UPDATE SET state = excluded.state, version = excluded.version, marked_at = excluded.marked_at',
  )
    .bind(id, body.state, post.version, now())
    .run();
  return json({ ok: true });
}

async function deleteMedia(env, id) {
  const media = await env.DB.prepare('SELECT * FROM media WHERE id = ?').bind(id).first();
  if (!media) throw new HttpError(404, 'That file no longer exists.');
  await env.MEDIA.delete([media.r2_key, media.poster_key].filter(Boolean));
  await env.DB.prepare('DELETE FROM media WHERE id = ?').bind(id).run();
  return json({ ok: true });
}

/* ---------- team: uploads (chunked, so reels of any size go through) ---------- */

const keyBelongsTo = (key, postId) => typeof key === 'string' && key.startsWith(`p/${postId}/`) && !key.includes('..');

async function startUpload(env, request) {
  const body = await readJson(request);
  const post = await getPost(env, String(body.post_id || ''));
  const type = MEDIA_TYPES[body.content_type];
  if (!type) {
    throw new HttpError(400, 'That file type is not supported. Use JPG, PNG, WebP or GIF for images, MP4 or MOV for video, and Word (.docx) or PDF for drafts.');
  }
  const size = Number(body.size);
  const limit = type.kind === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (!Number.isFinite(size) || size <= 0) throw new HttpError(400, 'That file looks empty.');
  if (size > limit) throw new HttpError(400, `That file is too large (max ${Math.round(limit / 1024 / 1024)} MB).`);
  if (body.purpose === 'poster' && type.kind !== 'image') throw new HttpError(400, 'A cover has to be an image.');
  if ((type.kind === 'doc') !== (post.type === 'doc') && body.purpose !== 'poster') {
    throw new HttpError(400, post.type === 'doc' ? 'A written draft takes a Word file (.docx) or a PDF.' : 'Word files and PDFs go in a written draft.');
  }
  if (body.purpose !== 'poster') {
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM media WHERE post_id = ?').bind(post.id).first();
    if ((count?.n || 0) >= MAX_SLIDES) throw new HttpError(400, `A post can hold up to ${MAX_SLIDES} files.`);
  }
  // A designed cover gets a recognisable name, so the review screen can offer it on its own.
  const prefix = body.purpose === 'poster' && body.custom ? 'cover-' : '';
  const key = `p/${post.id}/${prefix}${crypto.randomUUID()}.${type.ext}`;
  const upload = await env.MEDIA.createMultipartUpload(key, {
    httpMetadata: { contentType: type.serveAs || body.content_type, cacheControl: 'private, max-age=31536000, immutable' },
  });
  return json({ key, upload_id: upload.uploadId, part_size: PART_SIZE });
}

async function uploadPart(env, request, url) {
  const key = url.searchParams.get('key');
  const uploadId = url.searchParams.get('upload_id');
  const partNumber = Number(url.searchParams.get('part'));
  const postId = url.searchParams.get('post_id');
  if (!keyBelongsTo(key, postId) || !uploadId || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > 1000) {
    throw new HttpError(400, 'That upload could not be continued.');
  }
  // Stream the chunk straight into R2 (no buffering, so it stays well inside the free plan's CPU limit).
  const length = Number(request.headers.get('content-length'));
  if (!request.body || !Number.isInteger(length) || length < 1 || length > PART_SIZE) throw new HttpError(400, 'Unexpected upload chunk size.');
  const upload = env.MEDIA.resumeMultipartUpload(key, uploadId);
  const part = await upload.uploadPart(partNumber, request.body);
  return json({ partNumber: part.partNumber, etag: part.etag });
}

async function completeUpload(env, request) {
  const body = await readJson(request);
  const post = await getPost(env, String(body.post_id || ''));
  if (!keyBelongsTo(body.key, post.id) || !body.upload_id || !Array.isArray(body.parts) || !body.parts.length) {
    throw new HttpError(400, 'That upload could not be finished.');
  }
  const upload = env.MEDIA.resumeMultipartUpload(body.key, String(body.upload_id));
  const object = await upload.complete(
    body.parts.map((p) => ({ partNumber: Number(p.partNumber), etag: String(p.etag) })).sort((x, y) => x.partNumber - y.partNumber),
  );
  // Decide what the file is from the name we gave it, not from what storage reports back.
  const info = describeKey(body.key);
  if (!info) {
    await env.MEDIA.delete(body.key);
    throw new HttpError(400, 'That upload could not be finished.');
  }
  const { kind, contentType } = info;
  const size = Number.isFinite(object?.size) ? object.size : ((await env.MEDIA.head(body.key))?.size ?? 0);
  const dim = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null);

  if (body.purpose === 'poster') {
    const media = await env.DB.prepare('SELECT * FROM media WHERE id = ? AND post_id = ?').bind(String(body.media_id || ''), post.id).first();
    if (!media || kind !== 'image') {
      await env.MEDIA.delete(body.key);
      throw new HttpError(400, 'That cover could not be attached.');
    }
    if (media.poster_key) await env.MEDIA.delete(media.poster_key);
    await env.DB.prepare('UPDATE media SET poster_key = ? WHERE id = ?').bind(body.key, media.id).run();
    return json({ ok: true, poster: `/media/${body.key}` });
  }

  const id = newId();
  const position = await env.DB.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM media WHERE post_id = ?').bind(post.id).first();
  const duration = Number.isFinite(Number(body.duration)) && Number(body.duration) > 0 ? Number(body.duration) : null;
  await env.DB.prepare(
    `INSERT INTO media (id, post_id, kind, r2_key, content_type, size, width, height, duration, position, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, post.id, kind, body.key, contentType, size, dim(body.width), dim(body.height), duration, position.p, now())
    .run();
  return json({ id, kind, url: `/media/${body.key}` }, 201);
}

async function abortUpload(env, request) {
  const body = await readJson(request);
  if (keyBelongsTo(body.key, String(body.post_id || '')) && body.upload_id) {
    await env.MEDIA.resumeMultipartUpload(body.key, String(body.upload_id)).abort().catch(() => {});
  }
  return json({ ok: true });
}
