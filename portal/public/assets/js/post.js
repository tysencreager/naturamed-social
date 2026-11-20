// The review screen for one post: a feed-style preview (or, for a written draft, the page itself)
// on one side, the decision, caption and notes on the other.

import { CONFIG } from './config.js';
import { api, refresh, isAdmin, findPost } from './api.js';
import { h, fill, icon, busy, toast, openDialog, confirmDialog, copyText, fmtDay, fmtAgo, fmtClock, plural } from './dom.js';
import { statusPill, pillarChip, typeDetail, platformText, notice, isDoc, docKind } from './ui.js';
import { createCarousel, createReelPlayer, ratioOf } from './viewer.js';
import { docNodes, PDF_TYPE } from './docx.js';

const names = { client: CONFIG.clientName, team: CONFIG.teamName };

// The button a Google post shows under its text.
function googleButton(button) {
  return button.url
    ? h('a', { class: 'google-button', href: button.url, target: '_blank', rel: 'noopener noreferrer' }, button.label)
    : h('span', { class: 'google-button' }, button.label);
}

// Caption text with hashtags and mentions tinted, the way a feed shows them.
function captionNodes(text) {
  return text.split(/([#@][\p{L}\p{N}_.]+)/u).map((part, i) => (i % 2 ? h('span', { class: 'caption-tag' }, part) : part));
}

export async function postView(ctx, postId) {
  const found = findPost(postId);
  if (!found || (found.post.hidden && !isAdmin())) {
    return { el: notice('That post is not here.', 'It may have been replaced or removed.', { label: 'Back to overview', href: '#/' }) };
  }
  if (found.post.hidden) {
    return { el: notice('This upload is not finished.', 'Open the editor to add the files and publish it to the round.', { label: 'Open editor', href: `#/post/${postId}/edit` }) };
  }

  let { post, batch } = found;
  const admin = isAdmin();
  const me = admin ? 'team' : 'client';
  const other = admin ? CONFIG.clientName : CONFIG.teamName;

  /* ----- stage: built once so video and slide position survive updates ----- */

  const isReel = post.type === 'reel';
  const isGoogle = post.type === 'gbp';
  const isDraft = isDoc(post);
  const reelMedia = isReel ? post.media.find((m) => m.kind === 'video') : null;
  const player = reelMedia ? createReelPlayer(reelMedia, { label: post.title }) : null;
  const carousel = !player && !isDraft && post.media.length ? createCarousel(post.media, { label: post.title }) : null;

  // A written draft: the page itself, with its original file one tap away.
  const docStage = h('div', { class: 'doc-stage' });
  function paintDoc() {
    const file = post.media.find((m) => m.kind === 'doc');
    const pdf = !!file && file.content_type === PDF_TYPE;
    const html = post.doc && post.doc.html;
    fill(docStage, h(
        'article',
        { class: 'doc-sheet', 'aria-label': post.title },
        h(
          'div',
          { class: 'doc-sheet-head' },
          h('span', { class: 'eyebrow' }, docKind(post).draft),
          file &&
            h(
              'a',
              { class: 'btn btn-secondary btn-sm', href: file.url, ...(pdf ? { target: '_blank', rel: 'noopener' } : { download: '' }) },
              icon(pdf ? 'doc' : 'download', 16),
              pdf ? 'Open the PDF' : 'Download the Word file',
            ),
        ),
        html
          ? h('div', { class: 'doc-body' }, docNodes(html))
          : h(
              'div',
              { class: 'doc-empty' },
              icon('doc', 28),
              h('p', {}, pdf ? 'This draft is a PDF. Open it to read it, then leave your notes and decision here.' : 'This draft opens as a file. Download it to read it, then leave your notes and decision here.'),
            ),
      ),
    );
  }

  const mediaBox = h('div', { class: 'frame-media' }, player ? player.el : carousel ? carousel.el : h('div', { class: 'thumb-empty' }, 'No media yet'));
  const ratio = Math.min(1.91, Math.max(0.5, ratioOf(post.media[0], isReel ? 9 / 16 : isGoogle ? 4 / 3 : 4 / 5)));
  mediaBox.style.setProperty('--ratio', String(ratio));

  // A designed reel cover can be looked at on its own, next to the video.
  const hasCover = !!(player && reelMedia.custom_cover && reelMedia.poster);
  let coverView = null;
  let coverTabs = null;
  let coverOn = false;
  let showCover = () => {};
  if (hasCover) {
    coverView = h('div', { class: 'reel-cover', hidden: true }, h('img', { src: reelMedia.poster, alt: `Cover image for ${post.title}` }));
    mediaBox.append(coverView);
    const tabs = [
      ['video', 'Video'],
      ['cover', 'Cover'],
    ].map(([value, label]) => h('button', { class: 'segmented-btn', type: 'button', dataset: { value }, onclick: () => (showCover(value === 'cover'), paintPin()) }, label));
    coverTabs = h('div', { class: 'segmented segmented-sm', role: 'group', 'aria-label': 'Show the video or its cover' }, tabs);
    showCover = (on) => {
      coverOn = on;
      if (on) player.pause();
      coverView.hidden = !on;
      player.controls.hidden = on;
      tabs.forEach((btn) => {
        const active = (btn.dataset.value === 'cover') === on;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    };
    showCover(false);
  }

  const frameCaption = h('div', { class: 'frame-caption' });
  const frame = h(
    'div',
    { class: `frame frame-${post.type}` },
    h(
      'div',
      { class: 'frame-head' },
      h('span', { class: 'avatar' }, h('img', { src: '/assets/brand/NM_MONO_SKY_RGB.png', alt: '' })),
      h('span', { class: 'frame-handle' }, isGoogle ? CONFIG.brand : CONFIG.handle),
      carousel && carousel.counter ? carousel.counter : coverTabs || h('span', { class: 'frame-tag' }, isGoogle ? 'Google preview' : 'Preview'),
    ),
    mediaBox,
    player && player.controls,
    !isGoogle &&
      h(
        'div',
        { class: 'frame-actions' },
        h('span', { class: 'frame-icons', 'aria-hidden': 'true' }, icon('heart', 22), icon('bubble', 22), icon('send', 22)),
        carousel ? carousel.dots : h('span', {}),
        h('span', { class: 'frame-icons frame-icons-end', 'aria-hidden': 'true' }, icon('bookmark', 22)),
      ),
    frameCaption,
  );
  frame.style.setProperty('--ratio', String(ratio));

  function currentAnchor() {
    if (player) {
      if (coverOn) return null; // a note written while looking at the cover is not tied to a second of video
      const t = player.getTime();
      return t >= 1 ? { timecode: Math.round(t * 10) / 10, label: `At ${fmtClock(t)}` } : null;
    }
    if (carousel && carousel.count > 1) {
      return { media_id: carousel.getMedia().id, label: `Slide ${carousel.getIndex() + 1}` };
    }
    return null;
  }

  /* ----- panel: repainted whenever something changes ----- */

  const navBox = h('div', { class: 'post-nav' });
  const headBox = h('div', { class: 'panel-head' });
  const decisionBox = h('section', { class: 'decision', 'aria-label': 'Your decision' });
  const captionBox = h('section', { class: 'panel-section' });
  const notesBox = h('div', { class: 'notes' });

  // Composer stays mounted so a half-written note is never lost.
  const noteInput = h('textarea', {
    class: 'input',
    rows: 2,
    maxlength: '4000',
    placeholder: admin ? `Reply or leave a note for ${CONFIG.clientName}` : `Add a note for ${CONFIG.teamName}`,
    'aria-label': 'Add a note',
  });
  let pinNote = false;
  const pinBtn = h('button', { class: 'chip-toggle', type: 'button', 'aria-pressed': 'false', hidden: true });

  // On a written draft, text selected on the page can be quoted into a note.
  let quoted = '';
  const quoteBtn = h('button', { class: 'chip-toggle', type: 'button', hidden: true }, icon('quote', 14), 'Quote the selected text');
  const quoteInto = (field) => {
    if (!quoted) return;
    field.value = `"${quoted}"\n${field.value}`;
    quoted = '';
    quoteBtn.hidden = true;
  };
  quoteBtn.addEventListener('click', () => {
    quoteInto(noteInput);
    noteInput.focus();
  });
  const onSelection = () => {
    const selection = document.getSelection();
    if (!selection || selection.isCollapsed) return;
    const body = docStage.querySelector('.doc-body');
    const inside = body && body.contains(selection.anchorNode) && body.contains(selection.focusNode);
    quoted = inside ? selection.toString().replace(/\s+/g, ' ').trim().slice(0, 600) : '';
    quoteBtn.hidden = !quoted;
  };
  if (isDraft) document.addEventListener('selectionchange', onSelection);
  const sendNote = h('button', { class: 'btn btn-secondary btn-sm', type: 'submit' }, 'Add note');
  const composer = h(
    'form',
    {
      class: 'composer',
      onsubmit: (event) => {
        event.preventDefault();
        if (!noteInput.value.trim()) return noteInput.focus();
        busy(sendNote, async () => {
          const anchor = pinNote ? currentAnchor() : null;
          await api(`posts/${post.id}/notes`, { method: 'POST', body: { body: noteInput.value, media_id: anchor?.media_id, timecode: anchor?.timecode } });
          noteInput.value = '';
          setPin(false);
          await reload();
        });
      },
    },
    noteInput,
    h('div', { class: 'composer-foot' }, pinBtn, quoteBtn, h('span', { class: 'spacer' }), sendNote),
  );

  function paintPin() {
    const anchor = currentAnchor();
    pinBtn.hidden = !anchor;
    if (!anchor) return;
    const label = anchor.label.toLowerCase();
    fill(pinBtn, icon(player ? 'clock' : 'static', 14), pinNote ? `Pinned to ${label.replace(/^at /, '')}` : `Pin to ${label.replace(/^at /, '')}`);
    pinBtn.setAttribute('aria-pressed', String(pinNote));
    pinBtn.classList.toggle('is-on', pinNote);
  }
  function setPin(value) {
    pinNote = value;
    paintPin();
  }
  pinBtn.addEventListener('click', () => setPin(!pinNote));
  if (carousel) carousel.onChange(paintPin);
  if (player) player.onTime(paintPin);

  async function reload() {
    await refresh();
    const next = findPost(postId);
    if (!next || (next.post.hidden && !admin)) return ctx.navigate('#/');
    post = next.post;
    batch = next.batch;
    paint();
  }

  function siblings() {
    const list = batch.posts.filter((p) => !p.hidden);
    const index = list.findIndex((p) => p.id === post.id);
    return { list, index, prev: list[index - 1], next: list[index + 1], nextPending: list.find((p) => p.status === 'pending' && p.id !== post.id) };
  }

  function paintHead() {
    const s = siblings();
    fill(navBox, h('a', { class: 'back-link', href: `#/round/${batch.id}` }, icon('arrowLeft', 16), batch.title),
      h(
        'div',
        { class: 'post-nav-step' },
        h('span', {}, `${s.index + 1} of ${s.list.length}`),
        s.prev ? h('a', { class: 'icon-btn', href: `#/post/${s.prev.id}`, 'aria-label': `Previous post: ${s.prev.title}` }, icon('chevronLeft')) : h('span', { class: 'icon-btn is-disabled' }, icon('chevronLeft')),
        s.next ? h('a', { class: 'icon-btn', href: `#/post/${s.next.id}`, 'aria-label': `Next post: ${s.next.title}` }, icon('chevronRight')) : h('span', { class: 'icon-btn is-disabled' }, icon('chevronRight')),
      ),
    );
    fill(headBox, h('p', { class: 'eyebrow' }, [typeDetail(post), platformText(post)].filter(Boolean).join(' · ')),
      h('h1', { class: 'display display-sm' }, post.title),
      h(
        'div',
        { class: 'post-meta' },
        statusPill(post),
        pillarChip(post),
        post.version > 1 && h('span', { class: 'meta-item' }, `Version ${post.version}`),
        post.scheduled_for && h('span', { class: 'meta-item' }, icon('calendar', 16), `${isDraft ? 'Planned to go live' : 'Planned for'} ${fmtDay(post.scheduled_for)}`),
      ),
      admin &&
        h(
          'div',
          { class: 'admin-tools' },
          h('a', { class: 'btn btn-secondary btn-sm', href: `#/post/${post.id}/edit` }, icon('pencil', 16), post.status === 'changes' ? 'Edit and send revision' : 'Edit'),
          h(
            'button',
            {
              class: 'btn btn-quiet btn-sm btn-danger-text',
              type: 'button',
              onclick: async () => {
                const ok = await confirmDialog({ title: 'Delete this post?', body: `"${post.title}", its files and its notes will be removed for good.`, confirmLabel: 'Delete post', danger: true });
                if (!ok) return;
                await api(`posts/${post.id}`, { method: 'DELETE' }).catch((err) => toast(err.message, { tone: 'warn' }));
                ctx.navigate(`#/round/${batch.id}`);
              },
            },
            icon('trash', 16),
            'Delete',
          ),
        ),
    );
  }

  async function decide(decision, extra = {}) {
    await api(`posts/${post.id}/decision`, { method: 'POST', body: { decision, ...extra } });
    await reload();
  }

  function approveButton(label = 'Approve') {
    return h(
      'button',
      {
        class: 'btn btn-primary btn-lg',
        type: 'button',
        onclick: (e) =>
          busy(e.currentTarget, async () => {
            await decide('approved');
            toast(admin ? 'Marked as approved.' : 'Approved. Thank you.', { action: 'Undo', onAction: () => decide('pending').catch((err) => toast(err.message, { tone: 'warn' })) });
          }),
      },
      icon('check', 18),
      label,
    );
  }

  const editsButton = (label = 'Request edits', cls = 'btn-secondary') =>
    h('button', { class: `btn ${cls} btn-lg`, type: 'button', onclick: requestEdits }, icon('pencil', 18), label);

  function nextStep() {
    const s = siblings();
    if (s.nextPending) {
      return h('a', { class: 'next-link', href: `#/post/${s.nextPending.id}` }, h('span', {}, h('span', { class: 'next-label' }, 'Next to review'), h('span', { class: 'next-title' }, s.nextPending.title)), icon('arrowRight', 18));
    }
    return h('a', { class: 'next-link', href: `#/round/${batch.id}` }, h('span', {}, h('span', { class: 'next-label' }, 'All caught up'), h('span', { class: 'next-title' }, 'Back to the overview')), icon('arrowRight', 18));
  }

  function paintDecision() {
    decisionBox.className = `decision is-${post.status}`;
    const undo = (label) =>
      h('button', { class: 'btn btn-quiet btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => decide('pending')) }, icon('undo', 16), label);

    if (post.status === 'pending') {
      fill(decisionBox, h(
          'div',
          { class: 'decision-text' },
          h('p', { class: 'decision-title' }, admin ? `Waiting on ${CONFIG.clientName}` : post.version > 1 ? 'Revised and ready for another look' : 'Ready for your review'),
          h('p', { class: 'decision-sub' }, admin ? 'You can record a decision made by text or email.' : 'Happy with it? Approve. Otherwise say what should change.'),
        ),
        h('div', { class: 'decision-actions' }, editsButton(), approveButton()),
      );
    } else if (post.status === 'approved') {
      const after = isDraft ? (admin ? 'Ready to publish.' : `${CONFIG.teamName} will get it ready to publish.`) : admin ? 'Ready to schedule.' : `${CONFIG.teamName} will schedule it as planned.`;
      fill(decisionBox, h('div', { class: 'decision-text' }, h('p', { class: 'decision-title' }, icon('check', 18), 'Approved'), h('p', { class: 'decision-sub' }, `${fmtAgo(post.decided_at)}. ${after}`)),
        h('div', { class: 'decision-links' }, undo('Undo'), h('button', { class: 'btn btn-quiet btn-sm', type: 'button', onclick: requestEdits }, icon('pencil', 16), 'Request edits instead')),
        !admin && nextStep(),
      );
    } else {
      fill(decisionBox, h(
          'div',
          { class: 'decision-text' },
          h('p', { class: 'decision-title' }, icon('pencil', 18), 'Edits requested'),
          h('p', { class: 'decision-sub' }, `${fmtAgo(post.decided_at)}. ${admin ? 'Edit the post and send a revised version when it is ready.' : `${CONFIG.teamName} will send a revised version here.`}`),
        ),
        h('div', { class: 'decision-links' }, undo('Undo'), h('button', { class: 'btn btn-quiet btn-sm', type: 'button', onclick: (e) => busy(e.currentTarget, () => decide('approved')) }, icon('check', 16), 'Approve instead')),
        !admin && nextStep(),
      );
    }
  }

  function paintCaption() {
    const text = post.caption;
    let expanded = false;
    const paintFrameCaption = () => {
      const long = text.length > 140 || text.split('\n').length > 2;
      frameCaption.classList.toggle('is-clamped', long && !expanded);
      fill(frameCaption, h('p', { class: 'frame-caption-text' }, !isGoogle && [h('b', {}, CONFIG.handle), ' '], text ? captionNodes(text) : h('span', { class: 'muted' }, 'No caption yet.')),
        long &&
          h(
            'button',
            { class: 'frame-more', type: 'button', onclick: () => ((expanded = !expanded), paintFrameCaption()) },
            expanded ? 'less' : 'more',
          ),
        isGoogle && post.button && googleButton(post.button),
      );
    };
    paintFrameCaption();

    const tags = (text.match(/#[\p{L}\p{N}_]+/gu) || []).length;
    const countText = isGoogle ? `${text.length} / ${CONFIG.googleLimit}` : `${text.length} / ${CONFIG.captionLimit} · ${tags} ${plural(tags, 'hashtag')}`;
    fill(captionBox, h(
        'div',
        { class: 'section-head' },
        h('h2', { class: 'eyebrow' }, 'Caption'),
        admin &&
          text &&
          h('span', { class: 'section-meta' }, countText),
        admin && text && h('button', { class: 'btn btn-quiet btn-sm', type: 'button', onclick: () => copyText(text, 'Caption copied.') }, icon('copy', 16), 'Copy'),
      ),
      text ? h('p', { class: 'caption-text' }, captionNodes(text)) : h('p', { class: 'muted' }, 'No caption yet.'),
      isGoogle &&
        h(
          'p',
          { class: 'button-line' },
          h('span', { class: 'eyebrow' }, 'Button'),
          post.button
            ? post.button.url
              ? [h('b', {}, post.button.label), ' opens ', h('a', { href: post.button.url, target: '_blank', rel: 'noopener noreferrer' }, post.button.url)]
              : [h('b', {}, post.button.label), ' dials the phone number on the profile']
            : h('span', { class: 'muted' }, 'No button on this post'),
        ),
    );
  }

  function anchorChip(note) {
    if (note.timecode != null && player) {
      return h('button', { class: 'anchor-chip', type: 'button', onclick: () => (hasCover && showCover(false), player.seek(note.timecode), frame.scrollIntoView({ block: 'nearest', behavior: 'smooth' })) }, icon('clock', 13), fmtClock(note.timecode));
    }
    if (note.media_id && carousel) {
      const index = post.media.findIndex((m) => m.id === note.media_id);
      if (index < 0) return h('span', { class: 'anchor-chip is-static' }, 'A removed slide');
      return h('button', { class: 'anchor-chip', type: 'button', onclick: () => (carousel.goTo(index), frame.scrollIntoView({ block: 'nearest', behavior: 'smooth' })) }, icon('static', 13), `Slide ${index + 1}`);
    }
    return null;
  }

  function noteItem(note) {
    if (note.kind === 'version') {
      return h('li', { class: 'note-divider' }, h('span', {}, `Version ${note.version} sent ${fmtAgo(note.created_at)}`), note.body && h('p', { class: 'note-divider-body' }, note.body));
    }
    const mine = note.author === me;
    const kindLabel = note.kind === 'approve' ? 'Approved' : note.kind === 'changes' ? 'Requested edits' : null;
    return h(
      'li',
      { class: `note note-${note.author}${note.resolved ? ' is-resolved' : ''}` },
      h('span', { class: 'note-avatar', 'aria-hidden': 'true' }, names[note.author][0]),
      h(
        'div',
        { class: 'note-main' },
        h(
          'div',
          { class: 'note-head' },
          h('span', { class: 'note-author' }, names[note.author]),
          kindLabel && h('span', { class: `note-kind note-kind-${note.kind}` }, kindLabel),
          anchorChip(note),
          h('span', { class: 'note-time' }, fmtAgo(note.created_at)),
          note.resolved && note.kind !== 'approve' && h('span', { class: 'note-resolved' }, icon('check', 12), 'Done'),
        ),
        note.body && h('p', { class: 'note-body' }, note.body),
        note.caption_suggestion &&
          h(
            'div',
            { class: 'note-suggest' },
            h('p', { class: 'note-suggest-label' }, 'Suggested caption'),
            h('p', { class: 'note-suggest-text' }, captionNodes(note.caption_suggestion)),
            admin &&
              !note.resolved &&
              h(
                'button',
                {
                  class: 'btn btn-secondary btn-sm',
                  type: 'button',
                  onclick: (e) =>
                    busy(e.currentTarget, async () => {
                      await api(`posts/${post.id}`, { method: 'PATCH', body: { caption: note.caption_suggestion } });
                      await api(`notes/${note.id}`, { method: 'PATCH', body: { resolved: true } });
                      toast('Caption updated.');
                      await reload();
                    }),
                },
                'Use this caption',
              ),
          ),
        h(
          'div',
          { class: 'note-actions' },
          admin &&
            note.kind !== 'approve' &&
            h(
              'button',
              {
                class: 'link-btn',
                type: 'button',
                onclick: (e) =>
                  busy(e.currentTarget, async () => {
                    await api(`notes/${note.id}`, { method: 'PATCH', body: { resolved: !note.resolved } });
                    await reload();
                  }),
              },
              note.resolved ? 'Reopen' : 'Mark done',
            ),
          mine &&
            note.kind === 'note' &&
            h(
              'button',
              {
                class: 'link-btn',
                type: 'button',
                onclick: (e) =>
                  busy(e.currentTarget, async () => {
                    await api(`notes/${note.id}`, { method: 'DELETE' });
                    await reload();
                  }),
              },
              'Remove',
            ),
        ),
      ),
    );
  }

  function paintNotes() {
    const notes = post.notes.filter((n) => !(n.kind === 'approve' && !n.body && !n.caption_suggestion && n.version < post.version));
    fill(notesBox, h('div', { class: 'section-head' }, h('h2', { class: 'eyebrow' }, 'Notes'), notes.length > 0 && h('span', { class: 'section-meta' }, String(notes.filter((n) => n.kind !== 'version').length))),
      notes.length ? h('ul', { class: 'note-list' }, notes.map(noteItem)) : h('p', { class: 'muted notes-empty' }, admin ? 'No notes yet.' : `No notes yet. Anything you add here goes to ${other}.`),
    );
    const open = post.notes.filter((n) => !n.resolved && n.kind !== 'version' && n.version === post.version);
    if (carousel) carousel.setMarkers(open.map((n) => post.media.findIndex((m) => m.id === n.media_id)).filter((i) => i >= 0));
    if (player) player.setMarkers(open.filter((n) => n.timecode != null).map((n) => n.timecode));
  }

  function paint() {
    paintHead();
    paintDecision();
    if (isDraft) paintDoc();
    else paintCaption();
    paintNotes();
    paintPin();
  }

  /* ----- request edits ----- */

  function requestEdits() {
    const anchor = currentAnchor();
    let scope = anchor && (player || carousel.getIndex() > 0) ? 'anchor' : 'whole';
    const noteField = h('textarea', {
      class: 'input',
      rows: 4,
      maxlength: '4000',
      placeholder: isDraft ? 'For example: shorten the intro, or add a line about how visits work.' : 'For example: swap the second photo, or soften the headline.',
      'aria-label': 'What should change',
    });
    if (isDraft) quoteInto(noteField);
    const captionField = h('textarea', { class: 'input', rows: 7, maxlength: '5000', 'aria-label': 'Suggested caption' });
    captionField.value = post.caption;
    const suggest = h('details', { class: 'suggest' }, h('summary', {}, icon('pencil', 16), 'Suggest caption wording'), h('p', { class: 'field-hint' }, 'Edit the caption below. Your version is sent as a suggestion.'), captionField);
    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });

    const scopeButtons = anchor
      ? [
          ['whole', player ? 'The whole reel' : 'The whole post'],
          ['anchor', anchor.label],
        ].map(([value, label]) =>
          h(
            'button',
            {
              class: 'segmented-btn',
              type: 'button',
              dataset: { value },
              onclick: () => {
                scope = value;
                paintScope();
              },
            },
            label,
          ),
        )
      : [];
    const paintScope = () =>
      scopeButtons.forEach((btn) => {
        const on = btn.dataset.value === scope;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', String(on));
      });
    paintScope();

    openDialog({
      eyebrow: post.title,
      title: 'What should change?',
      build: (close) => {
        const send = h('button', { class: 'btn btn-primary', type: 'submit' }, icon('send', 18), admin ? 'Record edits' : `Send to ${CONFIG.teamName}`);
        return h(
          'form',
          {
            class: 'form',
            onsubmit: (event) => {
              event.preventDefault();
              const suggestion = suggest.open && captionField.value.trim() !== post.caption.trim() ? captionField.value : undefined;
              if (!noteField.value.trim() && !suggestion) {
                error.textContent = 'Add a short note, or edit the caption, so the change is clear.';
                error.hidden = false;
                return noteField.focus();
              }
              busy(send, async () => {
                const pinned = scope === 'anchor' ? anchor : null;
                await decide('changes', { body: noteField.value, media_id: pinned?.media_id, timecode: pinned?.timecode, caption_suggestion: suggestion });
                close();
                toast(admin ? 'Edits recorded.' : `Sent to ${CONFIG.teamName}. Thank you.`);
              });
            },
          },
          scopeButtons.length > 0 && h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'This is about'), h('div', { class: 'segmented segmented-block' }, scopeButtons)),
          noteField,
          !isDraft && suggest,
          error,
          h('div', { class: 'dialog-actions' }, h('span', { class: 'spacer' }), h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => close() }, 'Cancel'), send),
        );
      },
    });
    noteField.focus();
  }

  /* ----- keyboard: arrows flip slides unless typing ----- */

  const onKey = (event) => {
    if (!carousel || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    const tag = (event.target.tagName || '').toLowerCase();
    if (tag === 'textarea' || tag === 'input' || tag === 'select') return;
    if (event.key === 'ArrowRight') carousel.goTo(carousel.getIndex() + 1);
    if (event.key === 'ArrowLeft') carousel.goTo(carousel.getIndex() - 1);
  };
  document.addEventListener('keydown', onKey);

  paint();

  const el = h(
    'div',
    { class: `page post-view post-view-${post.type}` },
    navBox,
    headBox,
    h('div', { class: 'stage' }, isDraft ? docStage : frame),
    h('div', { class: 'panel' }, decisionBox, !isDraft && captionBox, h('section', { class: 'panel-section' }, notesBox, composer)),
  );

  return {
    el,
    cleanup() {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('selectionchange', onSelection);
      if (player) player.destroy();
    },
  };
}

