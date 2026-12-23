// Overview screens: the list of review rounds (team) and a single round (everyone).

import { CONFIG } from './config.js';
import { api, store, isAdmin, findBatch, visiblePosts, tally } from './api.js';
import { h, fill, icon, busy, toast, openDialog, confirmDialog, copyText, fmtDay, fmtAgo, numberWord, plural } from './dom.js';
import { postCard, profileGrid, progressMeter, pill, field, notice, isDoc, publishTally } from './ui.js';
import { weekCalendar, pillarsSection } from './plan.js';

const VIEW_KEY = 'nm-review-view';

function savedView() {
  try {
    return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'queue';
  } catch {
    return 'queue';
  }
}

function saveView(value) {
  try {
    localStorage.setItem(VIEW_KEY, value);
  } catch {
    /* private mode */
  }
}

/* ---------- home ---------- */

export async function homeView(ctx) {
  if (!isAdmin()) {
    const latest = store.batches[0];
    if (latest) return roundView(ctx, latest.id);
    return {
      el: notice('Nothing to review right now.', `${CONFIG.teamName} will let you know when the next posts are ready.`),
    };
  }

  const list = store.batches.map((batch) => {
    const t = tally(batch);
    return h(
      'a',
      { class: 'card round-row', href: `#/round/${batch.id}` },
      h(
        'div',
        { class: 'round-row-main' },
        h('h2', { class: 'round-row-title' }, batch.title),
        h(
          'p',
          { class: 'round-row-meta' },
          [`${t.total} ${plural(t.total, nounFor(batch))}`, batch.due && `Review by ${fmtDay(batch.due)}`, `Created ${fmtAgo(batch.created_at)}`].filter(Boolean).join(' · '),
        ),
        (() => {
          const summary = publishSummary(batch, { compact: true });
          return summary && h('p', { class: 'round-row-meta round-row-publish' }, summary[0], summary[1]);
        })(),
      ),
      h('div', { class: 'round-row-side' }, batch.status === 'shared' ? pill(`Shared with ${CONFIG.clientName}`, 'ok', 'check') : pill('Draft', 'draft'), t.total > 0 && progressMeter(batch, { compact: true })),
      icon('chevronRight', 20),
    );
  });

  const el = h(
    'div',
    { class: 'page' },
    h(
      'div',
      { class: 'page-head' },
      h('div', {}, h('p', { class: 'eyebrow' }, 'Team view'), h('h1', { class: 'display' }, 'Review ', h('em', {}, 'rounds'))),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => roundDialog(ctx) }, icon('plus', 18), 'New round'),
    ),
    alertsLine(),
    list.length
      ? h('div', { class: 'round-list' }, list)
      : h(
          'div',
          { class: 'card empty' },
          h('h2', { class: 'empty-title' }, 'No rounds yet'),
          h('p', {}, `A round is one batch of posts for ${CONFIG.clientName} to review, usually a month. Create one, add the posts, then share it.`),
          h('button', { class: 'btn btn-primary', type: 'button', onclick: () => roundDialog(ctx) }, icon('plus', 18), 'Create the first round'),
        ),
  );
  return { el };
}

// Team only: whether email alerts are set up, with a button to prove it.
function alertsLine() {
  const status = store.notifications;
  if (!status) return null;
  const test = h(
    'button',
    {
      class: 'btn btn-secondary btn-sm',
      type: 'button',
      onclick: (e) =>
        busy(e.currentTarget, async () => {
          const result = await api('notify/test', { method: 'POST' });
          toast(`Test email sent to ${result.to} ${plural(result.to, 'address', 'addresses')}. Check the inbox, and the spam folder the first time.`, { duration: 9000 });
        }),
    },
    'Send a test email',
  );
  return h(
    'div',
    { class: `alerts-line${status.email ? ' is-on' : ''}` },
    icon('bell', 18),
    h(
      'span',
      {},
      status.email
        ? `Email alerts are on. You get a message when ${CONFIG.clientName} approves a post, requests edits or leaves a note.`
        : 'Email alerts are off. The setup steps are under "Email alerts" in portal/README.md.',
    ),
    test,
  );
}

/* ---------- one round ---------- */

// A round of written drafts only talks about drafts; anything with a social post in it talks about posts.
const nounFor = (batch) => (batch.posts.length && batch.posts.every(isDoc) ? 'draft' : 'post');

// Team only: where the approved posts stand once they leave the portal.
function publishSummary(batch, { compact = false } = {}) {
  const p = publishTally(batch.posts);
  const drafts = nounFor(batch) === 'draft';
  const parts = [
    p.toSchedule && `${p.toSchedule} to ${drafts ? 'publish' : 'schedule'}`,
    p.scheduled && `${p.scheduled} scheduled`,
    p.posted && `${p.posted} ${drafts ? 'published' : 'posted'}`,
  ].filter(Boolean);
  const check = p.check > 0 && pill(`${p.check} to check`, 'warn', 'alert');
  if (!parts.length && !check) return null;
  if (compact) return [parts.join(' · '), check];
  return h('span', { class: 'meta-item publish-summary' }, parts.length > 0 && [icon('clock', 16), parts.join(' · ')], check);
}

function clientHeadline(t, noun) {
  if (!t.total) return ['Nothing here yet.', ''];
  if (t.pending === 0) {
    return t.changes === 0 ? ['Everything is approved. ', 'Thank you.'] : ['All reviewed. ', 'Thank you.'];
  }
  if (t.pending === t.total) {
    return t.total === 1 ? [`One ${noun} is ready `, 'for your review.'] : [`${numberWord(t.total)} ${noun}s are ready `, 'for your review.'];
  }
  return [`${numberWord(t.pending)} more `, 'to review.'];
}

function clientLede(batch, t, noun) {
  if (!t.total) return `${CONFIG.teamName} is still adding posts to this round.`;
  if (t.pending === 0) {
    if (t.changes > 0) return `${CONFIG.teamName} has your notes and will send revised versions here.`;
    return noun === 'draft'
      ? `${CONFIG.teamName} will get these ready to publish. You can still reopen any draft if you change your mind.`
      : `${CONFIG.teamName} will schedule these as planned. You can still reopen any post if you change your mind.`;
  }
  return noun === 'draft'
    ? 'Open a draft to read it. Approve it, or say what should change.'
    : 'Open a post to see it the way it will appear. Approve it, or say what should change.';
}

export async function roundView(ctx, batchId) {
  const batch = findBatch(batchId);
  if (!batch) return { el: notice('That round is not here.', 'It may have been removed.', { label: 'Back to overview', href: '#/' }) };
  const admin = isAdmin();
  const posts = visiblePosts(batch);
  const t = tally(batch);
  const nextUp = posts.find((p) => p.status === 'pending' && !p.hidden);

  let head;
  if (admin) {
    head = h(
      'div',
      { class: 'page-head' },
      h(
        'div',
        {},
        h('a', { class: 'back-link', href: '#/' }, icon('arrowLeft', 16), 'All rounds'),
        h('h1', { class: 'display' }, batch.title),
        h(
          'p',
          { class: 'lede' },
          batch.status === 'shared' ? pill(`Shared with ${CONFIG.clientName}`, 'ok', 'check') : pill('Draft', 'draft'),
          batch.due && h('span', { class: 'meta-item' }, icon('calendar', 16), `Review by ${fmtDay(batch.due)}`),
          publishSummary(batch),
        ),
      ),
      h(
        'div',
        { class: 'toolbar' },
        h('a', { class: 'btn btn-primary', href: `#/round/${batch.id}/new` }, icon('plus', 18), 'Add post'),
        batch.status === 'shared'
          ? h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => copyInvite(batch) }, icon('link', 18), 'Copy invite')
          : h('button', { class: 'btn btn-secondary', type: 'button', onclick: (e) => share(ctx, batch, e.currentTarget) }, icon('send', 18), `Share with ${CONFIG.clientName}`),
        h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => roundDialog(ctx, batch) }, icon('settings', 18), 'Settings'),
      ),
    );
  } else {
    const noun = nounFor(batch);
    const [lead, accent] = clientHeadline(t, noun);
    head = h(
      'div',
      { class: 'page-head page-head-client' },
      h(
        'div',
        {},
        h('p', { class: 'eyebrow' }, `Content review · ${batch.title}`),
        h('h1', { class: 'display' }, lead, accent && h('em', {}, accent)),
        h('p', { class: 'lede' }, clientLede(batch, t, noun)),
        batch.due && t.pending > 0 && h('p', { class: 'meta-item' }, icon('calendar', 16), `Please review by ${fmtDay(batch.due, { weekday: 'long', month: 'long', day: 'numeric' })}`),
      ),
      nextUp &&
        h('a', { class: 'btn btn-primary btn-lg', href: `#/post/${nextUp.id}` }, t.pending === t.total ? 'Start reviewing' : 'Keep reviewing', icon('arrowRight', 18)),
    );
  }

  const noteBlock =
    batch.note &&
    h('aside', { class: 'callout' }, h('p', { class: 'eyebrow' }, admin ? `Your note to ${CONFIG.clientName}` : `A note from ${CONFIG.teamName}`), h('p', { class: 'callout-text' }, batch.note));

  const draftBanner =
    admin &&
    batch.status !== 'shared' &&
    h('div', { class: 'banner' }, icon('eyeOff', 18), h('span', {}, `${CONFIG.clientName} cannot see this round yet. Share it when the posts are ready.`));

  // Queue or profile grid
  let mode = savedView();
  const body = h('div', { class: 'round-body' });
  const tabs = h('div', { class: 'segmented', role: 'tablist', 'aria-label': 'View' });
  const tabButtons = [
    ['queue', 'Posts', 'list'],
    ['grid', 'Profile grid', 'grid'],
  ].map(([value, label, iconName]) =>
    h(
      'button',
      {
        class: 'segmented-btn',
        type: 'button',
        role: 'tab',
        dataset: { value },
        onclick: () => {
          mode = value;
          saveView(value);
          paintBody();
        },
      },
      icon(iconName, 16),
      label,
    ),
  );
  tabs.append(...tabButtons);

  // The profile grid only makes sense when the round has Instagram posts in it.
  const hasFeedPosts = posts.some((p) => !p.hidden && p.type !== 'gbp' && !isDoc(p));
  if (!hasFeedPosts) mode = 'queue';

  function paintBody() {
    tabButtons.forEach((btn) => {
      const on = btn.dataset.value === mode;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', String(on));
    });
    if (!posts.length) {
      fill(body, h(
          'div',
          { class: 'card empty' },
          h('h2', { class: 'empty-title' }, 'No posts yet'),
          admin
            ? [h('p', {}, 'Add a reel, a carousel, a static post, a Google post or a written draft to get this round started.'), h('a', { class: 'btn btn-primary', href: `#/round/${batch.id}/new` }, icon('plus', 18), 'Add the first post')]
            : h('p', {}, `${CONFIG.teamName} is still adding posts. Check back soon.`),
        ),
      );
      return;
    }
    fill(body, mode === 'grid' ? profileGrid(posts) : h('div', { class: 'post-grid' }, posts.map(postCard)));
  }
  paintBody();

  const others = !admin && store.batches.filter((b) => b.id !== batch.id);
  const el = h(
    'div',
    { class: 'page' },
    head,
    draftBanner,
    noteBlock,
    weekCalendar(posts),
    t.total > 0 && h('div', { class: 'round-bar' }, progressMeter(batch), hasFeedPosts && tabs),
    body,
    pillarsSection(ctx, batch),
    others &&
      others.length > 0 &&
      h(
        'section',
        { class: 'other-rounds' },
        h('p', { class: 'eyebrow' }, 'Other rounds'),
        h(
          'div',
          { class: 'round-list' },
          others.map((b) => {
            const bt = tally(b);
            return h(
              'a',
              { class: 'card round-row', href: `#/round/${b.id}` },
              h('div', { class: 'round-row-main' }, h('h2', { class: 'round-row-title' }, b.title), h('p', { class: 'round-row-meta' }, `${bt.total} ${plural(bt.total, nounFor(b))} · ${bt.approved} approved`)),
              icon('chevronRight', 20),
            );
          }),
        ),
      ),
  );
  return { el };
}

/* ---------- team actions ---------- */

function inviteText(batch) {
  return [
    `Hi ${CONFIG.clientName}, the ${batch.title} posts are ready for your review:`,
    location.origin,
    '',
    'Use the passcode I sent you. Tap a post, then Approve or Request edits. It takes about five minutes.',
    batch.due ? `If you can, please review by ${fmtDay(batch.due, { weekday: 'long', month: 'long', day: 'numeric' })}.` : '',
  ]
    .filter((line, i) => line || i === 2)
    .join('\n');
}

const copyInvite = (batch) => copyText(inviteText(batch), `Invite copied. Paste it into a text or email to ${CONFIG.clientName}.`);

async function share(ctx, batch, button) {
  const ready = batch.posts.filter((p) => !p.hidden).length;
  if (!ready) return toast('Add at least one post before sharing.', { tone: 'warn' });
  const ok = await confirmDialog({
    title: `Share with ${CONFIG.clientName}?`,
    body: `${CONFIG.clientName} will see ${ready} ${plural(ready, 'post')} in "${batch.title}" on the next visit to the portal. Nothing is emailed for you, so copy the invite afterwards.`,
    confirmLabel: 'Share round',
  });
  if (!ok) return;
  await busy(button, async () => {
    await api(`batches/${batch.id}`, { method: 'PATCH', body: { status: 'shared' } });
    toast('Shared.', { action: 'Copy invite', onAction: () => copyInvite(batch), duration: 9000 });
    ctx.rerender();
  });
}

function roundDialog(ctx, batch) {
  const title = h('input', { class: 'input', type: 'text', maxlength: '120', required: true, value: batch ? batch.title : '', placeholder: 'November 2026' });
  const note = h('textarea', { class: 'input', rows: 4, maxlength: '2000', placeholder: 'Anything to know before reviewing.' });
  note.value = batch ? batch.note : '';
  const due = h('input', { class: 'input', type: 'date', value: batch && batch.due ? batch.due : '' });

  openDialog({
    eyebrow: batch ? 'Round settings' : 'New round',
    title: batch ? batch.title : 'Start a review round',
    build: (close) => {
      const save = h('button', { class: 'btn btn-primary', type: 'submit' }, batch ? 'Save' : 'Create round');
      return h(
        'form',
        {
          class: 'form',
          onsubmit: (event) => {
            event.preventDefault();
            busy(save, async () => {
              const body = { title: title.value, note: note.value, due: due.value || null };
              if (batch) {
                await api(`batches/${batch.id}`, { method: 'PATCH', body });
                close();
                ctx.rerender();
              } else {
                const created = await api('batches', { method: 'POST', body });
                close();
                ctx.navigate(`#/round/${created.id}`);
              }
            });
          },
        },
        field('Round name', title, { hint: `${CONFIG.clientName} sees this at the top of the review.` }),
        field(`Note to ${CONFIG.clientName}`, note, { optional: true }),
        field('Review by', due, { optional: true }),
        h(
          'div',
          { class: 'dialog-actions' },
          batch &&
            batch.status === 'shared' &&
            h(
              'button',
              {
                class: 'btn btn-quiet',
                type: 'button',
                onclick: (e) =>
                  busy(e.currentTarget, async () => {
                    await api(`batches/${batch.id}`, { method: 'PATCH', body: { status: 'draft' } });
                    close();
                    toast(`${CONFIG.clientName} can no longer see this round.`);
                    ctx.rerender();
                  }),
              },
              'Stop sharing',
            ),
          batch &&
            h(
              'button',
              {
                class: 'btn btn-quiet btn-danger-text',
                type: 'button',
                onclick: async () => {
                  const ok = await confirmDialog({
                    title: 'Delete this round?',
                    body: `"${batch.title}", its ${batch.posts.length} ${plural(batch.posts.length, 'post')}, every uploaded file and all notes will be removed for good.`,
                    confirmLabel: 'Delete round',
                    danger: true,
                  });
                  if (!ok) return;
                  await api(`batches/${batch.id}`, { method: 'DELETE' }).catch((err) => toast(err.message, { tone: 'warn' }));
                  close();
                  ctx.navigate('#/');
                },
              },
              'Delete round',
            ),
          h('span', { class: 'spacer' }),
          h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => close() }, 'Cancel'),
          save,
        ),
      );
    },
  });
  title.focus();
}
