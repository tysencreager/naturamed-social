// The plan behind the posts: a week-by-week calendar strip and the content pillars.

import { CONFIG } from './config.js';
import { api, refresh, store, isAdmin, findPillar } from './api.js';
import { h, fill, icon, busy, toast, openDialog, confirmDialog, parseDay, plural } from './dom.js';
import { TYPES, statusInfo, field, isDoc, hasPlanPosts } from './ui.js';
import { thumbFor } from './viewer.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const isoDay = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

function mondayOf(day) {
  const date = parseDay(day);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
}

/* ---------- calendar ---------- */

function formatMix(posts) {
  const parts = Object.keys(TYPES)
    .map((type) => [type, posts.filter((p) => p.type === type).length])
    .filter(([, count]) => count > 0)
    .map(([type, count]) => `${count} ${plural(count, TYPES[type].noun)}`);
  return parts.join(', ');
}

// One row per week (Monday to Sunday) that has a planned post in it.
export function weekCalendar(posts) {
  // The posting calendar is for social and Google posts; written drafts are left off it.
  const planned = posts.filter((p) => !p.hidden && p.scheduled_for && !isDoc(p));
  if (!planned.length) return null;

  const weeks = new Map();
  for (const post of planned) {
    const key = isoDay(mondayOf(post.scheduled_for));
    if (!weeks.has(key)) weeks.set(key, []);
    weeks.get(key).push(post);
  }
  const keys = [...weeks.keys()].sort();
  const single = keys.length === 1;

  const rows = keys.map((key) => {
    const monday = parseDay(key);
    const inWeek = weeks.get(key);
    const days = WEEKDAYS.map((name, i) => {
      const date = new Date(monday.getTime());
      date.setDate(monday.getDate() + i);
      const iso = isoDay(date);
      const dayPosts = inWeek.filter((p) => p.scheduled_for === iso);
      return h(
        'li',
        { class: `cal-day${dayPosts.length ? '' : ' is-empty'}` },
        h('div', { class: 'cal-day-head' }, h('span', { class: 'cal-dow' }, name), h('span', { class: 'cal-date' }, String(date.getDate()))),
        dayPosts.length
          ? dayPosts.map((post) => {
              const pillar = findPillar(post.pillar_id);
              const status = statusInfo(post);
              return h(
                'a',
                { class: 'cal-post', href: `#/post/${post.id}`, 'aria-label': `${name} ${date.getDate()}: ${post.title}, ${TYPES[post.type].label}${pillar ? `, ${pillar.name}` : ''}, ${status.label}` },
                h('span', { class: 'cal-thumb' }, thumbFor(post.media[0]), h('span', { class: 'type-glyph' }, icon(TYPES[post.type].icon, 14)), h('span', { class: `cal-status tone-${status.tone}` }, icon(status.icon, 11))),
                h('span', { class: 'cal-post-text', 'aria-hidden': 'true' }, h('span', { class: 'cal-post-title' }, post.title), pillar && h('span', { class: 'cal-post-pillar' }, pillar.name)),
              );
            })
          : h('span', { class: 'cal-rest', 'aria-label': `${name} ${date.getDate()}: no post` }),
      );
    });
    return h(
      'div',
      { class: 'cal-week' },
      h(
        'p',
        { class: 'cal-week-label' },
        h('b', {}, `Week of ${monday.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`),
        h('span', {}, `${inWeek.length} ${plural(inWeek.length, 'post')}: ${formatMix(inWeek)}`),
      ),
      h('ol', { class: 'cal-days' }, days),
    );
  });

  return h(
    'section',
    { class: 'plan-section', 'aria-labelledby': 'cal-title' },
    h(
      'div',
      { class: 'plan-head' },
      h('div', {}, h('p', { class: 'eyebrow' }, 'On the calendar'), h('h2', { class: 'display display-sm', id: 'cal-title' }, ...(single ? ['What a week ', h('em', {}, 'looks like.')] : ['How these land ', h('em', {}, 'on the calendar.')]))),
    ),
    h('div', { class: 'card cal' }, rows),
  );
}

/* ---------- pillars ---------- */

export function pillarsSection(ctx, batch) {
  const admin = isAdmin();
  const pillars = store.pillars;
  if (!pillars.length && !admin) return null;
  const posts = batch ? batch.posts.filter((p) => !p.hidden && !isDoc(p)) : [];
  // Pillars are about social and Google posts. A round of written drafts only doesn't show them
  // (the team still sees them on an empty round, to set them up).
  if (batch && !hasPlanPosts(batch.posts) && (!admin || batch.posts.length > 0)) return null;

  const head = h(
    'div',
    { class: 'plan-head' },
    h(
      'div',
      {},
      h('p', { class: 'eyebrow' }, 'The strategy'),
      h('h2', { class: 'display display-sm', id: 'pillars-title' }, 'Pillars'),
      pillars.length > 0 && h('p', { class: 'lede' }, 'These are the topics we rotate through each month. Every post falls under one of them.'),
    ),
    admin && pillars.length > 0 && h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => pillarsDialog(ctx) }, icon('pencil', 18), 'Edit pillars'),
  );

  if (!pillars.length) {
    return h(
      'section',
      { class: 'plan-section', 'aria-labelledby': 'pillars-title' },
      head,
      h(
        'div',
        { class: 'card empty' },
        h('h3', { class: 'empty-title' }, 'No content pillars yet'),
        h('p', {}, `Pillars are the few themes every post falls under. ${CONFIG.clientName} sees them under the posts, and each post can be tagged with one. Start from a drafted set and edit it, or write your own.`),
        h(
          'div',
          { class: 'toolbar' },
          h(
            'button',
            {
              class: 'btn btn-primary',
              type: 'button',
              onclick: (e) =>
                busy(e.currentTarget, async () => {
                  await api('pillars/suggested', { method: 'POST' });
                  toast('Five drafted pillars added. Edit them to fit.');
                  ctx.rerender();
                }),
            },
            'Start with drafted pillars',
          ),
          h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => pillarsDialog(ctx, { startNew: true }) }, icon('plus', 18), 'Write my own'),
        ),
      ),
    );
  }

  return h(
    'section',
    { class: 'plan-section', 'aria-labelledby': 'pillars-title' },
    head,
    h(
      'ol',
      { class: 'pillar-grid' },
      pillars.map((pillar, i) => {
        const count = posts.filter((p) => p.pillar_id === pillar.id).length;
        return h(
          'li',
          { class: 'card pillar' },
          h('span', { class: 'pillar-number', 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')),
          h('h3', { class: 'pillar-name' }, pillar.name),
          pillar.purpose && h('p', { class: 'pillar-purpose' }, pillar.purpose),
          pillar.examples.length > 0 && h('div', { class: 'pillar-examples' }, h('p', { class: 'pillar-label' }, 'For example'), h('ul', {}, pillar.examples.map((example) => h('li', {}, example)))),
          h(
            'p',
            { class: 'pillar-foot' },
            pillar.frequency && h('span', { class: 'meta-item' }, icon('calendar', 15), pillar.frequency),
            count > 0 && h('span', { class: 'pillar-chip' }, `${count} in this round`),
          ),
        );
      }),
    ),
  );
}

/* ---------- team: edit pillars ---------- */

export function pillarsDialog(ctx, { startNew = false } = {}) {
  const body = h('div', { class: 'pillar-editor' });

  async function reload() {
    await refresh();
    paintList();
  }

  function paintList() {
    const pillars = store.pillars;
    fill(
      body,
      pillars.length
        ? h(
            'ol',
            { class: 'file-list' },
            pillars.map((pillar, index) =>
              h(
                'li',
                { class: 'file-row' },
                h('span', { class: 'file-index' }, String(index + 1)),
                h('span', { class: 'file-info' }, h('span', { class: 'file-name' }, pillar.name), h('span', { class: 'file-meta' }, pillar.frequency || 'No frequency set')),
                h(
                  'span',
                  { class: 'file-move' },
                  h('button', { class: 'icon-btn', type: 'button', disabled: index === 0, 'aria-label': `Move ${pillar.name} earlier`, onclick: (e) => move(e.currentTarget, index, -1) }, icon('arrowUp', 18)),
                  h('button', { class: 'icon-btn', type: 'button', disabled: index === pillars.length - 1, 'aria-label': `Move ${pillar.name} later`, onclick: (e) => move(e.currentTarget, index, 1) }, icon('arrowDown', 18)),
                ),
                h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => paintForm(pillar) }, 'Edit'),
                h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Delete ${pillar.name}`, onclick: () => remove(pillar) }, icon('trash', 18)),
              ),
            ),
          )
        : h('p', { class: 'muted' }, 'No pillars yet.'),
      h(
        'div',
        { class: 'dialog-actions' },
        h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => paintForm(null) }, icon('plus', 18), 'Add a pillar'),
        pillars.length > 0 && h('button', { class: 'btn btn-quiet', type: 'button', onclick: reloadDrafts }, 'Reload drafted wording'),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: () => dialog.close() }, 'Done'),
      ),
    );
  }

  function move(button, index, by) {
    const ids = store.pillars.map((p) => p.id);
    const [id] = ids.splice(index, 1);
    ids.splice(index + by, 0, id);
    busy(button, async () => {
      await api('pillars/order', { method: 'POST', body: { ids } });
      await reload();
    });
  }

  async function reloadDrafts() {
    const ok = await confirmDialog({
      title: 'Reload the drafted wording?',
      body: 'Pillars that still have a drafted name get the latest drafted description, frequency and examples. Any edits you made to those are replaced. Pillars you renamed or added are left alone, and posts stay tagged.',
      confirmLabel: 'Reload wording',
    });
    if (!ok) return;
    try {
      const result = await api('pillars/suggested', { method: 'POST', body: { refresh: true } });
      toast(`Updated ${result.updated} ${plural(result.updated, 'pillar')}.`);
    } catch (err) {
      toast(err.message, { tone: 'warn' });
    }
    await reload();
  }

  async function remove(pillar) {
    const ok = await confirmDialog({ title: `Delete "${pillar.name}"?`, body: 'Posts tagged with this pillar keep everything else and simply lose the tag.', confirmLabel: 'Delete pillar', danger: true });
    if (!ok) return;
    await api(`pillars/${pillar.id}`, { method: 'DELETE' }).catch((err) => toast(err.message, { tone: 'warn' }));
    await reload();
  }

  function paintForm(pillar) {
    const name = h('input', { class: 'input', type: 'text', maxlength: '60', required: true, value: pillar ? pillar.name : '', placeholder: 'Clear answers' });
    const purpose = h('textarea', { class: 'input', rows: 4, maxlength: '600', placeholder: 'What this pillar covers and why it earns a place in the feed.' });
    purpose.value = pillar ? pillar.purpose : '';
    const frequency = h('input', { class: 'input', type: 'text', maxlength: '80', value: pillar ? pillar.frequency : '', placeholder: '1 to 2 posts a week' });
    const examples = h('textarea', { class: 'input', rows: 4, maxlength: '1200', placeholder: 'One post idea per line' });
    examples.value = pillar ? pillar.examples.join('\n') : '';
    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, pillar ? 'Save pillar' : 'Add pillar');
    fill(
      body,
      h(
        'form',
        {
          class: 'form',
          onsubmit: (event) => {
            event.preventDefault();
            busy(save, async () => {
              const payload = { name: name.value, purpose: purpose.value, frequency: frequency.value, examples: examples.value };
              if (pillar) await api(`pillars/${pillar.id}`, { method: 'PATCH', body: payload });
              else await api('pillars', { method: 'POST', body: payload });
              await reload();
            });
          },
        },
        field('Pillar name', name),
        field('What it covers, and why', purpose, { hint: `Written for ${CONFIG.clientName} to read.` }),
        field('How often', frequency, { optional: true }),
        field('Example posts', examples, { optional: true, hint: 'One per line, up to six.' }),
        h('div', { class: 'dialog-actions' }, h('span', { class: 'spacer' }), h('button', { class: 'btn btn-secondary', type: 'button', onclick: paintList }, 'Back'), save),
      ),
    );
    name.focus();
  }

  const dialog = openDialog({ eyebrow: 'The strategy', title: 'Content pillars', wide: true, build: () => body });
  dialog.addEventListener('close', () => ctx.rerender());
  if (startNew) paintForm(null);
  else paintList();
}
