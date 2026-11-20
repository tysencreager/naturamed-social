// Team only: create or edit a post and upload its files.

import { CONFIG } from './config.js';
import { api, store, isAdmin, findPost, findBatch } from './api.js';
import { h, fill, icon, toast, fmtBytes, fmtClock, plural } from './dom.js';
import { TYPES, DOC_KINDS, field, notice } from './ui.js';
import { DOCX_TYPE, PDF_TYPE, docNodes, docTypeOf, docxToHtml } from './docx.js';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v'];
const MAX_SLIDES = 20;

const RULES = {
  reel: { accept: [...VIDEO_TYPES, ...IMAGE_TYPES], multiple: true, hint: 'One video (9:16), plus a cover image if you have one. MP4 plays everywhere; MOV may not play in Chrome.' },
  carousel: { accept: [...IMAGE_TYPES, ...VIDEO_TYPES], multiple: true, hint: `2 to ${MAX_SLIDES} slides, in order. 1080 × 1350 looks best.` },
  static: { accept: IMAGE_TYPES, multiple: false, hint: 'One image. 1080 × 1350 looks best.' },
  gbp: { accept: IMAGE_TYPES, multiple: false, hint: 'One photo for the Google Business Profile post. Landscape works best there (1200 × 900).' },
  doc: {
    accept: [DOCX_TYPE, PDF_TYPE, '.docx', '.pdf'],
    multiple: false,
    hint: `A Word file (.docx) shows as a page ${CONFIG.clientName} can read and comment on. From Google Docs: File > Download > Microsoft Word. A PDF works too, as a file to open.`,
  },
};

const BUTTONS = ['Book', 'Learn more', 'Sign up', 'Call now'];
const needsImage = (type) => type === 'static' || type === 'gbp';

/* ---------- reading a file's size, length and a cover frame ---------- */

function readImage(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight, preview: url });
    img.onerror = () => resolve({ preview: url });
    img.src = url;
  });
}

function readVideo(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    const out = { preview: null, objectUrl: url };
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(out);
    };
    const timer = setTimeout(finish, 8000);
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.onloadedmetadata = () => {
      out.width = video.videoWidth;
      out.height = video.videoHeight;
      out.duration = Number.isFinite(video.duration) ? video.duration : null;
      video.currentTime = Math.min(0.6, (out.duration || 1) / 2);
    };
    video.onseeked = () => {
      try {
        const scale = Math.min(1, 1080 / (video.videoWidth || 1080));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (blob) {
              out.posterBlob = blob;
              out.preview = URL.createObjectURL(blob);
            }
            finish();
          },
          'image/jpeg',
          0.84,
        );
      } catch {
        finish();
      }
    };
    video.onerror = finish;
    video.src = url;
  });
}

/* ---------- chunked upload with progress ---------- */

function putPart(url, blob, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.responseType = 'json';
    xhr.upload.onprogress = (event) => onProgress(event.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response);
      else if (xhr.getResponseHeader('cf-mitigated') === 'challenge') reject(new Error('A security check interrupted the upload. Reload the page, then save again.'));
      else reject(new Error((xhr.response && xhr.response.error) || 'The upload was interrupted. Please try again.'));
    };
    xhr.onerror = () => reject(new Error('The upload was interrupted. Check your connection and try again.'));
    xhr.send(blob);
  });
}

async function uploadFile(postId, blob, contentType, meta, onProgress) {
  const started = await api('uploads', { method: 'POST', body: { post_id: postId, content_type: contentType, size: blob.size, purpose: meta.purpose, custom: meta.custom } });
  const parts = [];
  try {
    const count = Math.ceil(blob.size / started.part_size);
    for (let i = 0; i < count; i++) {
      const offset = i * started.part_size;
      const chunk = blob.slice(offset, offset + started.part_size);
      const query = new URLSearchParams({ post_id: postId, key: started.key, upload_id: started.upload_id, part: String(i + 1) });
      let attempt = 0;
      for (;;) {
        try {
          parts.push(await putPart(`/api/uploads/part?${query}`, chunk, (loaded) => onProgress(offset + loaded)));
          break;
        } catch (err) {
          if (++attempt >= 3) throw err;
          await new Promise((r) => setTimeout(r, 1200 * attempt));
        }
      }
    }
    return await api('uploads/complete', { method: 'POST', body: { post_id: postId, key: started.key, upload_id: started.upload_id, parts, ...meta } });
  } catch (err) {
    api('uploads/abort', { method: 'POST', body: { post_id: postId, key: started.key, upload_id: started.upload_id } }).catch(() => {});
    throw err;
  }
}

/* ---------- the editor ---------- */

export async function editorView(ctx, { batchId, postId }) {
  if (!isAdmin()) return { el: notice('That page is for the team.', '', { label: 'Back to overview', href: '#/' }) };
  const existing = postId ? findPost(postId) : null;
  const batch = existing ? existing.batch : findBatch(batchId);
  if (!batch || (postId && !existing)) return { el: notice('That post is not here.', 'It may have been removed.', { label: 'Back to overview', href: '#/' }) };
  const post = existing ? existing.post : null;
  const live = post && !post.hidden && batch.status === 'shared';

  let type = post ? post.type : 'carousel';
  // A written draft's kind and its text, converted from the Word file when one is chosen.
  const doc = post && post.doc ? { ...post.doc } : { kind: 'blog', html: '', words: 0 };
  // Each item is an uploaded file ({ media }) or a new one ({ file, ... }).
  let items = post ? post.media.map((media) => ({ media })) : [];
  const removed = [];
  let cover = null; // optional custom cover image for a reel
  let saving = false;
  let savedId = post ? post.id : null; // set once a new post exists, so a retry never creates a duplicate
  const objectUrls = [];

  const title = h('input', { class: 'input', type: 'text', maxlength: '140', required: true, value: post ? post.title : '', placeholder: 'How much water do you actually need?' });
  const caption = h('textarea', { class: 'input', rows: 9, maxlength: '5000', placeholder: 'The caption exactly as it will be posted, hashtags included.' });
  caption.value = post ? post.caption : '';
  const captionCount = h('span', { class: 'field-count' });
  const date = h('input', { class: 'input', type: 'date', value: post && post.scheduled_for ? post.scheduled_for : '' });
  const platforms = ['instagram', 'facebook'].map((name) => {
    const box = h('input', { type: 'checkbox', value: name, checked: post ? post.platforms.includes(name) : true });
    return { name, box, el: h('label', { class: 'check' }, box, h('span', {}, name === 'instagram' ? 'Instagram' : 'Facebook')) };
  });

  const docKindSelect = h('select', { class: 'input' }, Object.entries(DOC_KINDS).map(([value, info]) => h('option', { value }, info.label)));
  docKindSelect.value = doc.kind in DOC_KINDS ? doc.kind : 'blog';
  const docKindField = field('What this draft is', docKindSelect);
  const docPreview = h('div', { class: 'doc-preview', hidden: true });

  const pillar = h(
    'select',
    { class: 'input' },
    h('option', { value: '' }, store.pillars.length ? 'No pillar' : 'No pillars set up yet'),
    store.pillars.map((p) => h('option', { value: p.id }, p.name)),
  );
  pillar.value = post && post.pillar_id ? post.pillar_id : '';
  pillar.disabled = store.pillars.length === 0;

  // Google post button
  const buttonLabel = h('select', { class: 'input' }, h('option', { value: '' }, 'No button'), BUTTONS.map((label) => h('option', { value: label }, label)));
  buttonLabel.value = post && post.button ? post.button.label : '';
  const buttonLink = h('input', { class: 'input', type: 'url', maxlength: '500', placeholder: 'https://naturamed.org/', value: post && post.button ? post.button.url : '' });
  const buttonLinkField = field('Button link', buttonLink, { hint: 'The page the button opens.' });
  const buttonBox = h('div', { class: 'field-pair' }, field('Button', buttonLabel, { optional: true }), buttonLinkField);
  const paintButton = () => {
    buttonLinkField.hidden = !buttonLabel.value || buttonLabel.value === 'Call now';
  };
  buttonLabel.addEventListener('change', paintButton);

  const paintCount = () => {
    const tags = (caption.value.match(/#[\p{L}\p{N}_]+/gu) || []).length;
    const limit = type === 'gbp' ? CONFIG.googleLimit : CONFIG.captionLimit;
    captionCount.textContent = type === 'gbp' ? `${caption.value.length} / ${limit}` : `${caption.value.length} / ${limit} · ${tags} ${plural(tags, 'hashtag')}`;
    captionCount.classList.toggle('is-over', caption.value.length > limit);
  };
  caption.addEventListener('input', paintCount);
  paintCount();

  const platformField = h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Platforms'), h('div', { class: 'checks' }, platforms.map((p) => p.el)));
  const captionField = h('div', { class: 'field' }, h('div', { class: 'field-label-row' }, h('label', { class: 'field-label', for: 'caption-input' }, 'Caption'), captionCount), Object.assign(caption, { id: 'caption-input' }));
  const pillarField = field('Content pillar', pillar, { optional: true, hint: store.pillars.length ? `Shown to ${CONFIG.clientName} as a tag on the post and on the calendar.` : 'Add pillars from the round page first, then tag posts here.' });
  const dateField = field('Planned date', date, { optional: true });

  /* type picker */
  const typeButtons = Object.entries(TYPES).map(([value, info]) =>
    h(
      'button',
      {
        class: 'type-option',
        type: 'button',
        dataset: { value },
        onclick: () => {
          type = value;
          paintType();
          paintFiles();
        },
      },
      icon(info.icon, 22),
      h('span', {}, info.label),
    ),
  );
  const fileHint = h('p', { class: 'field-hint' });
  const fileInput = h('input', { type: 'file', class: 'visually-hidden', id: 'file-input' });
  const coverInput = h('input', { type: 'file', class: 'visually-hidden', accept: IMAGE_TYPES.join(',') });
  const dropzone = h(
    'label',
    { class: 'dropzone', for: 'file-input' },
    icon('upload', 26),
    h('span', { class: 'dropzone-title' }, 'Choose files or drop them here'),
    h('span', { class: 'dropzone-sub' }),
  );
  const fileList = h('ol', { class: 'file-list' });
  const coverRow = h('div', { class: 'cover-row' });
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const progress = h('div', { class: 'upload-progress', hidden: true }, h('div', { class: 'upload-progress-bar' }, h('span', {})), h('p', { class: 'upload-progress-text' }));

  function paintType() {
    const rule = RULES[type];
    typeButtons.forEach((btn) => {
      const on = btn.dataset.value === type;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    const isDocType = type === 'doc';
    platformField.hidden = type === 'gbp' || isDocType;
    buttonBox.hidden = type !== 'gbp';
    captionField.hidden = isDocType;
    pillarField.hidden = isDocType;
    docKindField.hidden = !isDocType;
    dateField.querySelector('.field-label').firstChild.textContent = isDocType ? 'Planned to go live' : 'Planned date';
    paintButton();
    paintCount();
    fileInput.accept = rule.accept.join(',');
    fileInput.multiple = rule.multiple;
    fileHint.textContent = rule.hint;
    dropzone.querySelector('.dropzone-title').textContent =
      type === 'reel' ? 'Choose the video, or drop the video and its cover here' : isDocType ? 'Choose the Word file or PDF, or drop it here' : 'Choose files or drop them here';
    dropzone.querySelector('.dropzone-sub').textContent = type === 'reel' ? 'MP4 or MOV up to 1 GB. Cover: JPG, PNG or WebP.' : isDocType ? 'Word (.docx) or PDF, up to 30 MB' : 'JPG, PNG or WebP';
  }

  const kindOf = (item) => (item.media ? item.media.kind : item.kind);
  const isPdf = (item) => (item.media ? item.media.content_type === PDF_TYPE : item.contentType === PDF_TYPE);

  function paintPreview() {
    const docItem = items.find((item) => kindOf(item) === 'doc');
    docPreview.hidden = type !== 'doc' || !docItem;
    if (docPreview.hidden) return;
    if (isPdf(docItem)) {
      fill(docPreview, h('p', { class: 'field-hint' }, `${CONFIG.clientName} gets this PDF as a file to open, with notes and the decision next to it.`));
    } else if (doc.html) {
      fill(docPreview, h('p', { class: 'field-hint' }, `How ${CONFIG.clientName} will see it:`), h('div', { class: 'doc-sheet doc-sheet-preview' }, h('div', { class: 'doc-body' }, docNodes(doc.html))));
    } else {
      fill(docPreview, h('p', { class: 'field-hint' }, `The text in this file could not be read, so ${CONFIG.clientName} gets it as a download. Saving it again as .docx usually fixes that.`));
    }
  }

  function paintFiles() {
    const full = type === 'carousel' ? items.length >= MAX_SLIDES : type !== 'doc' && items.length >= 1;
    dropzone.hidden = full;
    paintPreview();
    fill(fileList, ...items.map((item, index) => {
        const isDocItem = kindOf(item) === 'doc';
        const src = isDocItem ? null : item.media ? (item.media.kind === 'video' ? item.media.poster : item.media.url) : item.preview;
        const name = item.media ? (isDocItem ? (isPdf(item) ? 'PDF' : 'Word file') : item.media.kind === 'video' ? 'Video' : 'Image') : item.file.name;
        const size = item.media ? item.media.size : item.file.size;
        const dims = item.media ? item.media : item;
        const wrongKind =
          (type === 'reel' && kindOf(item) !== 'video') || (needsImage(type) && kindOf(item) !== 'image') || ((type === 'doc') !== isDocItem);
        return h(
          'li',
          { class: `file-row${wrongKind ? ' is-wrong' : ''}` },
          type === 'carousel' && h('span', { class: 'file-index' }, String(index + 1)),
          h('span', { class: 'file-thumb' }, src ? h('img', { src, alt: '' }) : icon(isDocItem ? 'doc' : kindOf(item) === 'video' ? 'reel' : 'static', 22)),
          h(
            'span',
            { class: 'file-info' },
            h('span', { class: 'file-name' }, name),
            h(
              'span',
              { class: 'file-meta' },
              [
                item.media ? 'Uploaded' : 'New',
                fmtBytes(size),
                dims.width && dims.height && `${dims.width} × ${dims.height}`,
                dims.duration && fmtClock(dims.duration),
                isDocItem && !isPdf(item) && doc.words > 0 && `${doc.words.toLocaleString('en-US')} ${plural(doc.words, 'word')}`,
                wrongKind &&
                  (type === 'reel' ? 'A reel needs a video' : type === 'doc' ? 'A draft needs a Word file or PDF' : isDocItem ? 'Word files and PDFs go in a written draft' : `A ${TYPES[type].noun} needs an image`),
              ]
                .filter(Boolean)
                .join(' · '),
            ),
          ),
          type === 'carousel' &&
            h(
              'span',
              { class: 'file-move' },
              h('button', { class: 'icon-btn', type: 'button', disabled: index === 0, 'aria-label': `Move slide ${index + 1} earlier`, onclick: () => move(index, -1) }, icon('arrowUp', 18)),
              h('button', { class: 'icon-btn', type: 'button', disabled: index === items.length - 1, 'aria-label': `Move slide ${index + 1} later`, onclick: () => move(index, 1) }, icon('arrowDown', 18)),
            ),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Remove ${name}`, onclick: () => remove(index) }, icon('x', 18)),
        );
      }),
    );

    // Reel cover
    const video = items.find((item) => kindOf(item) === 'video');
    // Always offered for a reel, even before the video is chosen.
    coverRow.hidden = type !== 'reel';
    if (!coverRow.hidden) {
      const saved = video && video.media && video.media.custom_cover;
      const current = cover ? cover.preview : video ? (video.media ? video.media.poster : video.preview) : null;
      const status = cover
        ? `New · ${cover.file.name}${cover.width && cover.height ? ` · ${cover.width} × ${cover.height}` : ''}`
        : saved
          ? 'Uploaded. This is the cover shown for review.'
          : video
            ? 'Optional. For now this is a frame from the video.'
            : 'Optional. 1080 × 1920 looks best. Without one, a frame from the video is used.';
      fill(coverRow, h('span', { class: 'file-thumb' }, current ? h('img', { src: current, alt: '' }) : icon('static', 22)),
        h('span', { class: 'file-info' }, h('span', { class: 'file-name' }, 'Reel cover'), h('span', { class: 'file-meta' }, status)),
        h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => coverInput.click() }, cover || saved ? 'Change cover' : 'Add cover'),
        cover && h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Remove the new cover', onclick: () => ((cover = null), paintFiles()) }, icon('x', 18)),
      );
    }
  }

  function move(index, by) {
    const [item] = items.splice(index, 1);
    items.splice(index + by, 0, item);
    paintFiles();
  }

  function remove(index) {
    const [item] = items.splice(index, 1);
    if (item.media) removed.push(item.media.id);
    if (kindOf(item) === 'doc') Object.assign(doc, { html: '', words: 0 });
    paintFiles();
  }

  // A written draft holds one file. A new one replaces the old, and a Word file is read for its text.
  async function addDraft(file) {
    const contentType = docTypeOf(file);
    if (!contentType) return false;
    items.forEach((item) => item.media && removed.push(item.media.id));
    items = [];
    Object.assign(doc, { html: '', words: 0 });
    if (contentType === DOCX_TYPE) {
      try {
        const result = await docxToHtml(file);
        Object.assign(doc, { html: result.html, words: result.words });
        if (!title.value.trim()) title.value = result.title || file.name.replace(/\.docx$/i, '');
      } catch {
        /* shown in the preview as a download-only file */
      }
    } else if (!title.value.trim()) title.value = file.name.replace(/\.pdf$/i, '');
    items.push({ file, kind: 'doc', contentType });
    paintFiles();
    return true;
  }

  async function setCover(file) {
    const info = await readImage(file);
    objectUrls.push(info.preview);
    cover = { file, ...info };
    paintFiles();
  }

  async function addFiles(fileListLike) {
    error.hidden = true;
    const rule = RULES[type];
    const rejected = [];
    const skipped = [];
    if (type === 'doc') {
      const [file, ...extra] = [...fileListLike];
      if (file && !(await addDraft(file))) rejected.push(file.name);
      extra.forEach((f) => skipped.push(f.name));
      if (rejected.length) error.textContent = `${rejected[0]} is not a Word file (.docx) or a PDF. From Google Docs, use File > Download > Microsoft Word.`;
      else if (skipped.length) error.textContent = `A draft holds one file, so ${skipped.join(', ')} was left out.`;
      error.hidden = !rejected.length && !skipped.length;
      return;
    }
    for (const file of [...fileListLike]) {
      if (!rule.accept.includes(file.type)) {
        rejected.push(file.name);
        continue;
      }
      if (type === 'reel') {
        // An image dropped with a reel is its cover; only one video is kept.
        if (file.type.startsWith('image/')) {
          await setCover(file);
          continue;
        }
        if (items.length >= 1) {
          skipped.push(file.name);
          continue;
        }
      } else if (!rule.multiple && items.length >= 1) break;
      if (items.length >= MAX_SLIDES) break;
      const kind = file.type.startsWith('video/') ? 'video' : 'image';
      const info = kind === 'video' ? await readVideo(file) : await readImage(file);
      for (const key of ['preview', 'objectUrl']) if (info[key]) objectUrls.push(info[key]);
      items.push({ file, kind, ...info });
      paintFiles();
    }
    if (rejected.length) {
      error.textContent = `${rejected.join(', ')} ${rejected.length === 1 ? 'is' : 'are'} not a supported file type for a ${TYPES[type].label.toLowerCase()}. iPhone HEIC photos need exporting as JPG first.`;
      error.hidden = false;
    } else if (skipped.length) {
      error.textContent = `A reel holds one video, so ${skipped.join(', ')} was left out. Remove the current video first to swap it.`;
      error.hidden = false;
    }
  }

  fileInput.addEventListener('change', () => {
    addFiles(fileInput.files);
    fileInput.value = '';
  });
  coverInput.addEventListener('change', async () => {
    const file = coverInput.files[0];
    coverInput.value = '';
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) {
      error.textContent = `${file.name} is not a supported image. Use JPG, PNG or WebP for the cover.`;
      error.hidden = false;
      return;
    }
    error.hidden = true;
    await setCover(file);
  });
  for (const type_ of ['dragenter', 'dragover']) {
    dropzone.addEventListener(type_, (event) => {
      event.preventDefault();
      dropzone.classList.add('is-over');
    });
  }
  for (const type_ of ['dragleave', 'drop']) {
    dropzone.addEventListener(type_, (event) => {
      event.preventDefault();
      dropzone.classList.remove('is-over');
    });
  }
  dropzone.addEventListener('drop', (event) => addFiles(event.dataTransfer.files));

  /* revision options (only once the client can already see the post) */
  const revise = h('input', { type: 'checkbox', checked: !!post && post.status !== 'pending' });
  const reviseNote = h('textarea', { class: 'input', rows: 2, maxlength: '2000', placeholder: 'What changed, in a line or two.' });
  const reviseBox =
    live &&
    h(
      'div',
      { class: 'callout revise' },
      h('label', { class: 'check' }, revise, h('span', {}, h('b', {}, `Send to ${CONFIG.clientName} as version ${post.version + 1}`), h('span', { class: 'field-hint' }, 'Marks it ready for review again and settles the earlier notes.'))),
      field('What changed', reviseNote, { optional: true }),
    );

  function validate() {
    if (!title.value.trim()) return type === 'doc' ? 'Give the draft a name.' : 'Give the post a name.';
    const kinds = items.map(kindOf);
    if (type === 'doc') return items.length === 1 && kinds[0] === 'doc' ? null : 'Add the Word file or PDF for this draft.';
    if (kinds.includes('doc')) return 'Word files and PDFs go in a written draft. Remove it, or switch the format to Written draft.';
    if (type === 'reel' && !(items.length === 1 && kinds[0] === 'video')) return items.length ? 'A reel needs exactly one video.' : cover ? 'Add the reel video. The cover is ready.' : 'Add the reel video.';
    if (needsImage(type) && !(items.length === 1 && kinds[0] === 'image')) return `A ${TYPES[type].noun} needs exactly one image.`;
    if (type === 'carousel' && items.length < 2) return 'A carousel needs at least two slides.';
    if (type === 'gbp') {
      if (caption.value.length > CONFIG.googleLimit) return `Google posts allow up to ${CONFIG.googleLimit.toLocaleString('en-US')} characters. This one has ${caption.value.length.toLocaleString('en-US')}.`;
      if (buttonLabel.value && buttonLabel.value !== 'Call now' && !/^https?:\/\/\S+\.\S+$/i.test(buttonLink.value.trim())) return 'Add the full link the button opens, starting with https://';
      return null;
    }
    if (!platforms.some((p) => p.box.checked)) return 'Choose at least one platform.';
    return null;
  }

  const saveBtn = h('button', { class: 'btn btn-primary btn-lg', type: 'submit' }, post && !post.hidden ? 'Save changes' : 'Add to round');
  const cancelHref = post && !post.hidden ? `#/post/${post.id}` : `#/round/${batch.id}`;

  async function save() {
    const problem = validate();
    if (problem) {
      error.textContent = problem;
      error.hidden = false;
      error.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    error.hidden = true;
    saving = true;
    saveBtn.disabled = true;
    progress.hidden = false;
    const bar = progress.querySelector('.upload-progress-bar span');
    const label = progress.querySelector('.upload-progress-text');
    const setProgress = (fraction, text) => {
      bar.style.setProperty('width', `${Math.round(fraction * 100)}%`);
      label.textContent = text;
    };

    try {
      const fields =
        type === 'doc'
          ? { type, title: title.value, caption: '', scheduled_for: date.value || null, platforms: [], pillar_id: null, doc: { kind: docKindSelect.value, html: doc.html, words: doc.words } }
          : {
              type,
              title: title.value,
              caption: caption.value,
              scheduled_for: date.value || null,
              platforms: platforms.filter((p) => p.box.checked).map((p) => p.name),
              pillar_id: pillar.value || null,
              ...(type === 'gbp' ? { button: buttonLabel.value ? { label: buttonLabel.value, url: buttonLink.value.trim() } : null } : {}),
            };
      setProgress(0, 'Saving…');
      if (savedId) await api(`posts/${savedId}`, { method: 'PATCH', body: fields });
      else savedId = (await api('posts', { method: 'POST', body: { ...fields, batch_id: batch.id } })).id;
      const id = savedId;

      for (const mediaId of removed.splice(0)) await api(`media/${mediaId}`, { method: 'DELETE' });

      const fresh = items.filter((item) => item.file);
      const totalBytes = fresh.reduce((sum, item) => sum + item.file.size, 0) || 1;
      let doneBytes = 0;
      for (const [n, item] of fresh.entries()) {
        const text = `Uploading ${n + 1} of ${fresh.length}: ${item.file.name}`;
        const media = await uploadFile(id, item.file, item.contentType || item.file.type, { purpose: 'media', width: item.width, height: item.height, duration: item.duration }, (loaded) =>
          setProgress((doneBytes + loaded) / totalBytes, text),
        );
        doneBytes += item.file.size;
        // Keep the server copy so a retry after a later failure does not upload it twice.
        const posterBlob = item.posterBlob;
        item.media = { id: media.id, kind: item.kind, url: media.url, poster: item.preview, size: item.file.size, width: item.width, height: item.height, duration: item.duration, content_type: item.contentType || item.file.type };
        delete item.file;
        if (item.kind === 'video' && posterBlob && !(type === 'reel' && cover)) {
          await uploadFile(id, posterBlob, 'image/jpeg', { purpose: 'poster', media_id: media.id }, () => {}).catch(() => {});
        }
      }

      if (type === 'reel' && cover) {
        setProgress(1, 'Uploading cover…');
        const video = items.find((item) => kindOf(item) === 'video');
        if (!video || !video.media) throw new Error('The video did not finish uploading, so the cover has nothing to attach to.');
        await uploadFile(id, cover.file, cover.file.type, { purpose: 'poster', custom: true, media_id: video.media.id }, () => {});
        video.media.poster = cover.preview;
        video.media.custom_cover = true;
        cover = null;
      }

      setProgress(1, 'Finishing…');
      const finish = { media_order: items.map((item) => item.media.id), hidden: false };
      if (live && revise.checked) Object.assign(finish, { new_version: true, version_note: reviseNote.value });
      await api(`posts/${id}`, { method: 'PATCH', body: finish });
      saving = false;
      toast(live && revise.checked ? `Version ${post.version + 1} is ready for ${CONFIG.clientName}.` : post && !post.hidden ? 'Saved.' : 'Post added to the round.');
      ctx.navigate(`#/post/${id}`);
    } catch (err) {
      saving = false;
      saveBtn.disabled = false;
      progress.hidden = true;
      error.textContent = `${err.message} Nothing already uploaded is lost: press save to pick up where it stopped.`;
      error.hidden = false;
      paintFiles();
    }
  }

  const beforeUnload = (event) => {
    if (saving) event.preventDefault();
  };
  window.addEventListener('beforeunload', beforeUnload);

  paintType();
  paintFiles();

  const el = h(
    'div',
    { class: 'page page-narrow' },
    h(
      'div',
      { class: 'page-head' },
      h(
        'div',
        {},
        h('a', { class: 'back-link', href: cancelHref }, icon('arrowLeft', 16), post && !post.hidden ? post.title : batch.title),
        h('p', { class: 'eyebrow' }, batch.title),
        h('h1', { class: 'display display-sm' }, post ? (post.hidden ? 'Finish this post' : 'Edit post') : 'Add a post'),
      ),
    ),
    h(
      'form',
      {
        class: 'form card editor',
        novalidate: true,
        onsubmit: (event) => {
          event.preventDefault();
          if (!saving) save();
        },
      },
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Format'), h('div', { class: 'type-options' }, typeButtons)),
      field('Post name', title, { hint: `Shown to ${CONFIG.clientName} as the title of the post.` }),
      docKindField,
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Files'), fileHint, fileList, coverRow, dropzone, fileInput, coverInput, docPreview),
      captionField,
      h(
        'div',
        { class: 'field-pair' },
        dateField,
        platformField,
      ),
      buttonBox,
      pillarField,
      reviseBox,
      error,
      progress,
      h('div', { class: 'form-actions' }, h('a', { class: 'btn btn-secondary btn-lg', href: cancelHref }, 'Cancel'), saveBtn),
    ),
  );

  return {
    el,
    cleanup() {
      window.removeEventListener('beforeunload', beforeUnload);
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
    },
  };
}
