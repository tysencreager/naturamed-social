// Pieces shared by several screens: labels, pills, cards, the progress meter.

import { CONFIG } from './config.js';
import { h, icon, fmtDay, fmtClock, plural } from './dom.js';
import { isAdmin, tally, findPillar } from './api.js';
import { thumbFor } from './viewer.js';

export const TYPES = {
  reel: { label: 'Reel', noun: 'reel', icon: 'reel' },
  carousel: { label: 'Carousel', noun: 'carousel', icon: 'carousel' },
  static: { label: 'Static post', noun: 'static post', icon: 'static' },
  gbp: { label: 'Google post', noun: 'Google post', icon: 'pin' },
  doc: { label: 'Written draft', noun: 'draft', icon: 'doc' },
};

// What a written draft is for.
export const DOC_KINDS = {
  blog: { label: 'Blog post', draft: 'Blog post draft' },
  location: { label: 'Location page', draft: 'Location page draft' },
  page: { label: 'Other page', draft: 'Page draft' },
};
export const docKind = (post) => DOC_KINDS[(post.doc && post.doc.kind) || 'blog'] || DOC_KINDS.blog;

// Social and Google posts carry a content pillar and sit on the calendar; written drafts do not.
export const isDoc = (post) => post.type === 'doc';
export const hasPlanPosts = (posts) => posts.some((p) => !p.hidden && !isDoc(p));

const PLATFORM_LABELS = { instagram: 'Instagram', facebook: 'Facebook', google: 'Google Business Profile' };
export const platformText = (post) => post.platforms.map((p) => PLATFORM_LABELS[p] || p).join(' + ');

// Team only: whether an approved post has been scheduled or posted. A mark is current while the post
// is still approved on the version that was marked; otherwise the post changed after it was marked.
export function publishMark(post) {
  const mark = isAdmin() ? post.publish : null;
  if (!mark) return null;
  const posted = isDoc(post) ? 'Published' : 'Posted';
  return {
    ...mark,
    current: post.status === 'approved' && mark.version === post.version,
    label: mark.state === 'posted' ? posted : 'Scheduled',
  };
}

// Counts for the team: approved posts still to schedule, scheduled, posted, and marked posts that changed since.
export function publishTally(posts) {
  const t = { toSchedule: 0, scheduled: 0, posted: 0, check: 0 };
  for (const post of posts) {
    if (post.hidden) continue;
    const mark = publishMark(post);
    if (mark && !mark.current) t.check += 1;
    if (post.status !== 'approved') continue;
    if (mark && mark.current) t[mark.state === 'posted' ? 'posted' : 'scheduled'] += 1;
    else t.toSchedule += 1;
  }
  return t;
}

// A small warning for a marked post that changed after it was scheduled or posted.
export function publishCheckPill(post) {
  const mark = publishMark(post);
  if (!mark || mark.current) return null;
  return pill(mark.state === 'posted' ? 'Check the live post' : 'Check the scheduler', 'warn', 'alert');
}

export function statusInfo(post) {
  if (post.hidden) return { label: 'Upload not finished', tone: 'draft', icon: 'alert' };
  const mark = publishMark(post);
  if (mark && mark.current) {
    return mark.state === 'posted' ? { label: mark.label, tone: 'done', icon: 'send' } : { label: 'Scheduled', tone: 'sched', icon: 'clock' };
  }
  if (post.status === 'approved') return { label: 'Approved', tone: 'ok', icon: 'check' };
  if (post.status === 'changes') return { label: 'Edits requested', tone: 'warn', icon: 'pencil' };
  if (post.version > 1) return { label: 'Revised, ready for review', tone: 'pending', icon: 'eye' };
  return { label: isAdmin() ? `Waiting on ${CONFIG.clientName}` : 'Ready for review', tone: 'pending', icon: 'eye' };
}

export function pill(label, tone = 'pending', iconName) {
  return h('span', { class: `pill pill-${tone}` }, iconName && icon(iconName, 14), label);
}

export const statusPill = (post) => {
  const info = statusInfo(post);
  return pill(info.label, info.tone, info.icon);
};

export function typeDetail(post) {
  const first = post.media[0];
  if (post.type === 'reel') return first && first.duration ? `Reel · ${fmtClock(first.duration)}` : 'Reel';
  if (post.type === 'carousel') return `Carousel · ${post.media.length} ${plural(post.media.length, 'slide')}`;
  if (post.type === 'gbp') return 'Google post';
  if (isDoc(post)) {
    const words = post.doc && post.doc.words;
    return `${docKind(post).draft}${words ? ` · ${words.toLocaleString('en-US')} ${plural(words, 'word')}` : ''}`;
  }
  return 'Static post';
}

export function pillarChip(post) {
  if (isDoc(post)) return null;
  const pillar = findPillar(post.pillar_id);
  return pillar ? h('span', { class: 'pillar-chip' }, pillar.name) : null;
}

export const openNotes = (post) => post.notes.filter((n) => n.kind !== 'version' && n.kind !== 'approve' && !n.resolved);

/* ---------- post card ---------- */

// A written draft has no picture, so its card shows a small page with its title on it.
export function docThumb(post) {
  return h(
    'div',
    { class: 'doc-thumb', 'aria-hidden': 'true' },
    h('span', { class: 'doc-thumb-kind' }, docKind(post).label),
    h('span', { class: 'doc-thumb-title' }, post.title),
    h('span', { class: 'doc-thumb-lines' }, h('i', {}), h('i', {}), h('i', {}), h('i', {})),
  );
}

export function postCard(post) {
  const notes = openNotes(post).length;
  return h(
    'a',
    { class: `card post-card${post.hidden ? ' is-hidden' : ''}`, href: post.hidden ? `#/post/${post.id}/edit` : `#/post/${post.id}` },
    h('div', { class: 'post-card-thumb' }, isDoc(post) ? docThumb(post) : thumbFor(post.media[0], { alt: '' }), h('span', { class: 'type-glyph' }, icon(TYPES[post.type].icon, 16))),
    h(
      'div',
      { class: 'post-card-body' },
      h('p', { class: 'eyebrow' }, typeDetail(post)),
      h('h3', { class: 'post-card-title' }, post.title),
      h(
        'p',
        { class: 'post-card-meta' },
        [post.scheduled_for && `${isDoc(post) ? 'Planned to go live' : 'Planned for'} ${fmtDay(post.scheduled_for)}`, isDoc(post) ? 'Website' : platformText(post)].filter(Boolean).join(' · ') || 'No date yet',
      ),
      h(
        'div',
        { class: 'post-card-foot' },
        statusPill(post),
        publishCheckPill(post),
        pillarChip(post),
        notes > 0 && h('span', { class: 'note-count' }, icon('message', 15), `${notes} ${plural(notes, 'note')}`),
      ),
    ),
  );
}

/* ---------- profile grid preview ---------- */

export function profileGrid(posts) {
  // Newest first, the way a profile shows them.
  // Google posts and written drafts never appear on the Instagram profile.
  const ordered = [...posts].filter((p) => !p.hidden && p.type !== 'gbp' && !isDoc(p)).reverse();
  return h(
    'div',
    { class: 'profile' },
    h(
      'div',
      { class: 'profile-head' },
      h('span', { class: 'avatar' }, h('img', { src: '/assets/brand/NM_MONO_SKY_RGB.png', alt: '' })),
      h('div', {}, h('p', { class: 'profile-handle' }, CONFIG.handle), h('p', { class: 'profile-sub' }, 'How these sit together on the profile')),
    ),
    h(
      'div',
      { class: 'profile-grid' },
      ordered.map((post) =>
        h(
          'a',
          { class: 'profile-tile', href: `#/post/${post.id}`, 'aria-label': `${post.title}, ${statusInfo(post).label}` },
          thumbFor(post.media[0]),
          h('span', { class: 'profile-tile-type' }, icon(TYPES[post.type].icon, 16)),
          h('span', { class: `profile-tile-status tone-${statusInfo(post).tone}` }, icon(statusInfo(post).icon, 12)),
        ),
      ),
    ),
  );
}

/* ---------- progress meter ---------- */

export function progressMeter(batch, { compact = false } = {}) {
  const t = tally(batch);
  const reviewed = t.approved + t.changes;
  const bar = h('div', { class: 'progress-bar' });
  for (const [count, tone] of [
    [t.approved, 'ok'],
    [t.changes, 'warn'],
    [t.pending, 'pending'],
  ]) {
    if (!count) continue;
    const seg = h('span', { class: `progress-seg tone-${tone}` });
    seg.style.setProperty('flex-grow', String(count));
    bar.append(seg);
  }
  const legend = h(
    'ul',
    { class: 'progress-legend' },
    h('li', { class: 'tone-ok' }, h('b', {}, t.approved), ' approved'),
    h('li', { class: 'tone-warn' }, h('b', {}, t.changes), ` ${plural(t.changes, 'edit request')}`),
    h('li', { class: 'tone-pending' }, h('b', {}, t.pending), ' to review'),
  );
  return h(
    'div',
    { class: `progress${compact ? ' progress-compact' : ''}`, role: 'img', 'aria-label': `${reviewed} of ${t.total} reviewed` },
    bar,
    legend,
  );
}

/* ---------- form field ---------- */

export function field(label, control, { hint, optional = false } = {}) {
  const id = control.id || `f-${Math.random().toString(36).slice(2, 9)}`;
  control.id = id;
  return h(
    'div',
    { class: 'field' },
    h('label', { class: 'field-label', for: id }, label, optional && h('span', { class: 'field-optional' }, 'Optional')),
    control,
    hint && h('p', { class: 'field-hint' }, hint),
  );
}

/* ---------- empty and error states ---------- */

export function notice(title, body, action) {
  return h(
    'div',
    { class: 'notice' },
    h('h1', { class: 'display display-sm' }, title),
    body && h('p', { class: 'lede' }, body),
    action &&
      (action.href
        ? h('a', { class: 'btn btn-primary', href: action.href }, action.label)
        : h('button', { class: 'btn btn-primary', type: 'button', onclick: action.onclick }, action.label)),
  );
}
