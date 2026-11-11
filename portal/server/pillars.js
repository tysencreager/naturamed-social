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
      'The questions women actually ask, answered the way Dr. Skrzypek would in the exam room: plain language, real numbers and a named source. This is the backbone of the feed, and the kind of post people save and share.',
    frequency: '1 to 2 posts a week',
    examples: ['How much water do you actually need?', 'How much iodine do you need in a day?', 'Is your 2 p.m. crash normal?'],
  },
  {
    name: 'Timely topics',
    purpose:
      'What people are hearing about right now, checked against the evidence. Seasonal questions, awareness months and trends from social media, each with a calm, physician-led take.',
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
      'What physician-led functional medicine looks like at NaturaMed, so a first visit feels familiar before someone books: test, then decide, and leave with a written plan.',
    frequency: '2 to 3 posts a month',
    examples: ['What happens at a first visit', 'What "test, then decide" means', 'Acupuncture at NaturaMed with Katarzyna Rusnak, AP'],
  },
  {
    name: 'Meet your care team',
    purpose:
      'The people behind the practice. Faces, credentials and the reasons they do this work, so the feed feels like a real clinic in Maitland and not a logo.',
    frequency: 'About 2 posts a month',
    examples: ['Why I practice this way: Karolina Skrzypek, MD, MBA, ABOIM', 'Meet your Nurse Care Coordinator', 'A morning at the Maitland clinic'],
  },
  {
    name: 'Patient stories',
    purpose:
      "Real experiences in patients' own words, shared only with written permission. They describe what care was like, never a promised result.",
    frequency: '1 to 2 posts a month, as stories come in',
    examples: ['A patient on what it meant to be listened to', 'What I wish I had known sooner', 'Why one patient wanted a written plan'],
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

// Loads the starting set, only when there are no pillars yet.
export async function addSuggestedPillars(env) {
  const existing = await env.DB.prepare('SELECT COUNT(*) AS n FROM pillars').first();
  if (existing?.n) throw new HttpError(400, 'There are pillars already. Edit those, or delete them first.');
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
