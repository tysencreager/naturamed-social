// Content pillars: the handful of themes the social plan is built on.
// Pillars are shared across every round. Each post can be tagged with one.

import { HttpError, json, newId, now, readJson, text } from './util.js';

const MAX_PILLARS = 8;

// A starting set the team can load with one click and then edit.
// Written to the NaturaMed voice rules: plain language, no outcome promises.
export const SUGGESTED_PILLARS = [
  {
    name: 'Clear answers',
    purpose:
      "The questions you hear from patients all the time, answered the way you'd explain them in the exam room. One question per post, with a number and where it comes from.",
    frequency: '1 to 2 posts a week',
    examples: ['How much water do you actually need?', 'How much iodine do you need in a day?', 'Is your 2 p.m. crash normal?'],
  },
  {
    name: 'Timely topics',
    purpose:
      'Posts tied to something happening right now, like a health trend going around on social media or an awareness month. You weigh in with what the evidence says.',
    frequency: '2 to 3 posts a month',
    examples: [
      'The wellness trend everyone is asking about, explained',
      'Energy and sleep when the clocks change',
      'Thyroid Awareness Month: what your labs can and cannot tell you',
    ],
  },
  {
    name: 'How care works here',
    purpose:
      "Posts that walk people through being a patient at NaturaMed, starting with what happens at a first visit. Someone thinking about booking should already know how testing works and that they'll leave with a written plan.",
    frequency: '2 to 3 posts a month',
    examples: ['What happens at a first visit', 'What "test, then decide" means', 'Acupuncture at NaturaMed with Katarzyna Rusnak, AP'],
  },
  {
    name: 'Meet your care team',
    purpose:
      "Posts that introduce you, Katarzyna and the rest of the team, including your training and why you practice the way you do. People want to know who they'll be seeing before they come in.",
    frequency: 'About 2 posts a month',
    examples: ['Why I practice this way: Karolina Skrzypek, MD, MBA, ABOIM', 'Meet your Nurse Care Coordinator', 'A morning at the Maitland clinic'],
  },
  {
    name: 'Patient stories',
    purpose:
      'Patients talking about their experience at NaturaMed in their own words. We only share these with their written permission, and we keep them to what the care was like so nothing reads as a promised result.',
    frequency: '1 to 2 posts a month, as stories come in',
    examples: ['A patient describes a first visit', 'What I wish I had known sooner', 'Why one patient wanted a written plan'],
  },
];

export const PILLAR_QUERY = 'SELECT * FROM pillars ORDER BY position, created_at';

export function publicPillar(row) {
  return {
    id: row.id,
    name: row.name,
    purpose: row.purpose,
    frequency: row.frequency,
    examples: row.examples ? row.examples.split('\n').filter(Boolean) : [],
  };
}

function fields(body, current = {}) {
  const lines = Array.isArray(body.examples) ? body.examples.join('\n') : body.examples;
  const examples =
    'examples' in body
      ? text(lines, 1200, { label: 'The examples' })
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .slice(0, 6)
          .join('\n')
      : current.examples || '';
  return {
    name: 'name' in body ? text(body.name, 60, { required: true, label: 'The pillar name' }) : current.name,
    purpose: 'purpose' in body ? text(body.purpose, 600, { label: 'The description' }) : current.purpose || '',
    frequency: 'frequency' in body ? text(body.frequency, 80, { label: 'How often' }) : current.frequency || '',
    examples,
  };
}

async function nextPosition(env) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(position), -1) + 1 AS p FROM pillars').first();
  if ((row?.n || 0) >= MAX_PILLARS) throw new HttpError(400, `Keep it to ${MAX_PILLARS} pillars or fewer.`);
  return row?.p || 0;
}

function insert(env, f, position) {
  const id = newId();
  return {
    id,
    statement: env.DB.prepare('INSERT INTO pillars (id, name, purpose, frequency, examples, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(
      id,
      f.name,
      f.purpose,
      f.frequency,
      f.examples,
      position,
      now(),
    ),
  };
}

export async function createPillar(env, request) {
  const f = fields(await readJson(request));
  if (!f.name) throw new HttpError(400, 'The pillar name is required.');
  const row = insert(env, f, await nextPosition(env));
  await row.statement.run();
  return json({ id: row.id }, 201);
}

// Loads the starting set when there are no pillars yet. With { refresh: true } it
// instead rewrites the wording of existing pillars that share a name with the
// starting set, keeping their ids so posts stay tagged.
export async function addSuggestedPillars(env, request) {
  const body = (request.headers.get('content-type') || '').includes('application/json') ? await readJson(request) : {};
  const existing = (await env.DB.prepare('SELECT id, name FROM pillars').all()).results;
  if (body.refresh) {
    const idByName = new Map(existing.map((p) => [p.name.trim().toLowerCase(), p.id]));
    const statements = SUGGESTED_PILLARS.filter((p) => idByName.has(p.name.toLowerCase())).map((p) =>
      env.DB.prepare('UPDATE pillars SET purpose = ?, frequency = ?, examples = ? WHERE id = ?').bind(p.purpose, p.frequency, p.examples.join('\n'), idByName.get(p.name.toLowerCase())),
    );
    if (!statements.length) throw new HttpError(400, 'None of your pillars share a name with the drafted set, so there is nothing to reload.');
    await env.DB.batch(statements);
    return json({ ok: true, updated: statements.length });
  }
  if (existing.length) throw new HttpError(400, 'There are pillars already. Edit those, or delete them first.');
  await env.DB.batch(SUGGESTED_PILLARS.map((p, i) => insert(env, { ...p, examples: p.examples.join('\n') }, i).statement));
  return json({ ok: true }, 201);
}

export async function updatePillar(env, request, id) {
  const current = await env.DB.prepare('SELECT * FROM pillars WHERE id = ?').bind(id).first();
  if (!current) throw new HttpError(404, 'That pillar no longer exists.');
  const f = fields(await readJson(request), current);
  await env.DB.prepare('UPDATE pillars SET name = ?, purpose = ?, frequency = ?, examples = ? WHERE id = ?').bind(f.name, f.purpose, f.frequency, f.examples, id).run();
  return json({ ok: true });
}

export async function orderPillars(env, request) {
  const body = await readJson(request);
  const ids = Array.isArray(body.ids) ? body.ids.slice(0, 50).map(String) : [];
  if (!ids.length) throw new HttpError(400, 'Nothing to reorder.');
  await env.DB.batch(ids.map((id, i) => env.DB.prepare('UPDATE pillars SET position = ? WHERE id = ?').bind(i, id)));
  return json({ ok: true });
}

export async function deletePillar(env, id) {
  const result = await env.DB.batch([
    env.DB.prepare('DELETE FROM post_pillars WHERE pillar_id = ?').bind(id),
    env.DB.prepare('DELETE FROM pillars WHERE id = ?').bind(id),
  ]);
  if (!result[1].meta.changes) throw new HttpError(404, 'That pillar no longer exists.');
  return json({ ok: true });
}

// Statement that tags a post with a pillar, or clears the tag when pillarId is empty.
export async function pillarTagStatement(env, postId, pillarId) {
  if (!pillarId) return env.DB.prepare('DELETE FROM post_pillars WHERE post_id = ?').bind(postId);
  const pillar = await env.DB.prepare('SELECT id FROM pillars WHERE id = ?').bind(String(pillarId)).first();
  if (!pillar) throw new HttpError(400, 'That pillar no longer exists. Pick another one.');
  return env.DB.prepare('INSERT INTO post_pillars (post_id, pillar_id) VALUES (?, ?) ON CONFLICT(post_id) DO UPDATE SET pillar_id = excluded.pillar_id').bind(postId, pillar.id);
}
