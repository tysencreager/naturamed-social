// "Edit the text" on a written draft: each paragraph becomes a box the reviewer can rewrite in
// place. Headings, tables and pictures stay as they are. Only the paragraphs that changed are
// sent, each with the wording before and after. Unsent work is kept in this browser.

import { h } from './dom.js';

export const NOTE_LIMIT = 20000; // one note
export const EDIT_LIMIT = 6000; // one rewritten paragraph

/* ----- kept on this device until sent ----- */

const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // a private window
  }
};
const write = (key, value) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* a private window */
  }
};

// A long note should survive a refresh or a closed tab.
export const noteDraft = {
  read: (postId) => read(`nm_note_${postId}`) || '',
  keep: (postId, value) => write(`nm_note_${postId}`, value),
};

// Rewritten wording is tied to the exact text it was written against.
export const signature = (post) => `${post.version}:${post.doc && post.doc.html ? post.doc.html.length : 0}`;

export const savedEdits = {
  // {block number: new wording}, or an empty object.
  read(post) {
    try {
      const saved = JSON.parse(read(`nm_edit_${post.id}`) || 'null');
      return saved && saved.sig === signature(post) && saved.edits && typeof saved.edits === 'object' ? saved.edits : {};
    } catch {
      return {};
    }
  },
  keep(post, edits) {
    write(`nm_edit_${post.id}`, edits && Object.keys(edits).length ? JSON.stringify({ sig: signature(post), edits }) : '');
  },
  count: (post) => Object.keys(savedEdits.read(post)).length,
};

/* ----- what can be rewritten ----- */

// Wording with stray spaces and empty lines taken out, so only a real change counts as a change.
export const tidy = (value) =>
  String(value)
    .replace(/ /g, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');

// The text of a node, with its line breaks kept.
function textOf(node) {
  const copy = node.cloneNode(true);
  copy.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return copy.textContent;
}

const isHeading = (node) => node.nodeType === 1 && /^H[2-5]$/.test(node.tagName);

// The plain wording of a block the reviewer may rewrite: a paragraph, or a simple list with one
// line per point. Anything else (a heading, a table, a picture, a list inside a list) is null.
export function wording(node) {
  if (node.nodeType !== 1) return null;
  if (node.tagName === 'P') {
    if (node.querySelector('.doc-image')) return null;
    return tidy(textOf(node)) || null;
  }
  if (node.tagName === 'UL' || node.tagName === 'OL') {
    if (node.querySelector('ul, ol, table')) return null;
    const points = [...node.children].map((li) => tidy(textOf(li)).replace(/\n/g, ' ')).filter(Boolean);
    return points.join('\n') || null;
  }
  return null;
}

/* ----- the editor ----- */

function fit(area) {
  area.style.setProperty('height', 'auto');
  area.style.setProperty('height', `${area.scrollHeight + 2}px`);
}

// The draft's blocks with every rewritable one turned into a box. `edits` is changed in place
// as the reviewer types, and `onChange` is called after each change.
export function editorNodes(blocks, edits, onChange) {
  const areas = [];
  for (const key of Object.keys(edits)) {
    const block = blocks[Number(key)];
    if (!block || wording(block) === null) delete edits[key];
  }
  const out = blocks.map((block, i) => {
    const was = wording(block);
    if (was === null) return block;
    const list = block.tagName !== 'P';
    const area = h('textarea', {
      class: 'doc-edit-area',
      rows: 1,
      maxlength: String(EDIT_LIMIT),
      'aria-label': `Rewrite this ${list ? 'list' : 'paragraph'}: ${was.slice(0, 60)}`,
    });
    area.value = edits[i] !== undefined ? edits[i] : was;
    const undo = h('button', { class: 'link-btn', type: 'button', hidden: true }, 'Put the original back');
    const field = h(
      'div',
      { class: `doc-edit-field${list ? ' is-list' : ''}` },
      area,
      h('div', { class: 'doc-edit-foot' }, list && h('span', { class: 'doc-edit-hint' }, 'One point per line'), undo),
    );
    const mark = (typed) => {
      const changed = tidy(area.value) !== was;
      field.classList.toggle('is-changed', changed);
      undo.hidden = !changed;
      if (changed) edits[i] = area.value;
      else delete edits[i];
      fit(area);
      if (typed) onChange();
    };
    area.addEventListener('input', () => mark(true));
    undo.addEventListener('click', () => {
      area.value = was;
      mark(true);
      area.focus();
    });
    mark(false);
    areas.push(area);
    return field;
  });
  const refit = () => areas.forEach(fit);
  requestAnimationFrame(refit);
  return { nodes: out, refit };
}

// What was rewritten, ready to send: the block number, the heading it sits under, the wording
// before and the wording now.
export function editList(blocks, edits) {
  return Object.keys(edits)
    .map(Number)
    .sort((a, b) => a - b)
    .map((i) => {
      const was = blocks[i] ? wording(blocks[i]) : null;
      if (was === null) return null;
      let under = '';
      for (let k = i - 1; k >= 0 && !under; k -= 1) if (isHeading(blocks[k])) under = tidy(blocks[k].textContent).replace(/\n/g, ' ').slice(0, 300);
      return { i, under, was, now: tidy(edits[i]) };
    })
    .filter((edit) => edit && edit.was !== edit.now);
}
