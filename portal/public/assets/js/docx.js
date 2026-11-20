// Written drafts: turn a Word file (.docx) into simple HTML for review, and turn that HTML back
// into safe page nodes. No library: a .docx is a zip of XML files, and the browser can unzip it.
//
// Kept: headings, paragraphs, bold, italic, underline, links, bullet and numbered lists, tables.
// Images become a small "[Image]" marker; the original file stays downloadable for those.

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const PDF_TYPE = 'application/pdf';

// The content type a chosen file should be uploaded as (some systems leave .docx blank).
export function docTypeOf(file) {
  const name = (file.name || '').toLowerCase();
  if (file.type === DOCX_TYPE || name.endsWith('.docx')) return DOCX_TYPE;
  if (file.type === PDF_TYPE || name.endsWith('.pdf')) return PDF_TYPE;
  return null;
}

/* ---------- reading the zip ---------- */

async function inflate(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

async function unzip(buffer, wanted) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let end = -1;
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('not a zip');
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const out = {};
  for (let n = 0; n < count && view.getUint32(offset, true) === 0x02014b50; n++) {
    const method = view.getUint16(offset + 10, true);
    const size = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    offset += 46 + nameLength + extraLength + commentLength;
    if (!wanted.includes(name)) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    if (method === 0) out[name] = decoder.decode(data);
    else if (method === 8) out[name] = await inflate(data);
  }
  return out;
}

/* ---------- reading the XML ---------- */

const xml = (source) => (source ? new DOMParser().parseFromString(source, 'application/xml') : null);
const kids = (el, name) => [...el.children].filter((c) => c.namespaceURI === W && (!name || c.localName === name));
const kid = (el, name) => kids(el, name)[0] || null;
const val = (el) => (el ? el.getAttributeNS(W, 'val') : null);
const on = (el) => !!el && !['0', 'false', 'none'].includes(String(val(el)));
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// styleId -> { name, numPr }. Word's "List Bullet" and "List Number" styles carry their numbering
// in the style rather than on each paragraph.
function styleInfo(doc) {
  const map = new Map();
  if (!doc) return map;
  for (const style of doc.getElementsByTagNameNS(W, 'style')) {
    const props = kid(style, 'pPr');
    map.set(style.getAttributeNS(W, 'styleId'), { name: String(val(kid(style, 'name')) || '').toLowerCase(), numPr: (props && kid(props, 'numPr')) || null });
  }
  return map;
}

// numId -> level -> 'ul' or 'ol'
function listKinds(doc) {
  const abstract = new Map();
  const result = new Map();
  if (!doc) return result;
  for (const a of doc.getElementsByTagNameNS(W, 'abstractNum')) {
    const levels = new Map();
    for (const lvl of kids(a, 'lvl')) levels.set(lvl.getAttributeNS(W, 'ilvl'), val(kid(lvl, 'numFmt')) === 'bullet' ? 'ul' : 'ol');
    abstract.set(a.getAttributeNS(W, 'abstractNumId'), levels);
  }
  for (const num of doc.getElementsByTagNameNS(W, 'num')) {
    result.set(num.getAttributeNS(W, 'numId'), abstract.get(val(kid(num, 'abstractNumId'))) || new Map());
  }
  return result;
}

function linkTargets(doc) {
  const map = new Map();
  if (!doc) return map;
  for (const rel of doc.getElementsByTagName('Relationship')) map.set(rel.getAttribute('Id'), rel.getAttribute('Target'));
  return map;
}

/* ---------- converting ---------- */

function convert(document, styles, lists, links) {
  const out = [];
  const stack = []; // open lists: { tag, li }
  let words = 0;
  let firstHeading = '';

  const closeLists = (depth = 0) => {
    while (stack.length > depth) {
      const top = stack.pop();
      out.push(`${top.li ? '</li>' : ''}</${top.tag}>`);
    }
  };

  // The text of a paragraph, with simple formatting and links.
  function inline(p) {
    let html = '';
    let text = '';
    let field = false; // inside a field's instruction (for example HYPERLINK "..."), which is not shown
    const run = (r, href) => {
      const props = kid(r, 'rPr');
      let piece = '';
      for (const c of kids(r)) {
        if (c.localName === 'fldChar') {
          const type = c.getAttributeNS(W, 'fldCharType');
          if (type === 'begin') field = true;
          if (type === 'separate' || type === 'end') field = false;
        } else if (field) continue;
        else if (c.localName === 't') piece += escape(c.textContent);
        else if (c.localName === 'tab') piece += ' ';
        else if (c.localName === 'br' || c.localName === 'cr') piece += '<br>';
        else if (c.localName === 'noBreakHyphen') piece += '-';
        else if (c.localName === 'drawing' || c.localName === 'pict' || c.localName === 'object') piece += '<span class="doc-image">[Image]</span>';
      }
      if (!piece) return;
      text += piece.replace(/<[^>]+>/g, ' ');
      if (props) {
        if (on(kid(props, 'u'))) piece = `<u>${piece}</u>`;
        if (on(kid(props, 'i'))) piece = `<em>${piece}</em>`;
        if (on(kid(props, 'b'))) piece = `<strong>${piece}</strong>`;
      }
      html += href ? `<a href="${escape(href)}">${piece}</a>` : piece;
    };
    const walk = (el, href) => {
      for (const c of kids(el)) {
        if (c.localName === 'r') run(c, href);
        else if (c.localName === 'hyperlink') {
          const id = c.getAttributeNS(R, 'id');
          walk(c, (id && links.get(id)) || href);
        } else if (['ins', 'smartTag', 'fldSimple', 'sdt', 'sdtContent', 'customXml'].includes(c.localName)) walk(c, href);
      }
    };
    walk(p, null);
    return { html: html.trim(), text };
  }

  function paragraph(p) {
    const props = kid(p, 'pPr');
    const { html, text } = inline(p);
    if (!html.replace(/<br>/g, '').trim()) return;
    words += (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
    const style = styles.get(val(props && kid(props, 'pStyle'))) || { name: '', numPr: null };
    const styleName = style.name;
    const ownNumPr = props && kid(props, 'numPr');
    // A paragraph's own numbering wins; numId 0 switches numbering off.
    const numPr = ownNumPr ? (val(kid(ownNumPr, 'numId')) === '0' ? null : ownNumPr) : style.numPr;
    const heading = /^heading ([1-6])$/.exec(styleName);
    if (numPr && !heading) {
      const level = Math.min(8, Number(val(kid(numPr, 'ilvl')) || 0));
      const numId = val(kid(numPr, 'numId')) || val(kid(style.numPr || numPr, 'numId'));
      const tag = (lists.get(numId) || new Map()).get(String(level)) || (/number/.test(styleName) ? 'ol' : 'ul');
      closeLists(level + 1);
      if (stack.length === level + 1 && stack[level].tag !== tag) closeLists(level);
      if (stack.length === level + 1 && stack[level].li) out.push('</li>');
      while (stack.length < level + 1) {
        out.push(`<${tag}>`);
        stack.push({ tag, li: false });
      }
      out.push(`<li>${html}`);
      stack[level].li = true;
      return;
    }
    closeLists();
    if (styleName === 'title' || heading) {
      const n = styleName === 'title' ? 1 : Number(heading[1]);
      const tag = `h${Math.min(5, n + 1)}`;
      if (!firstHeading) firstHeading = text.trim();
      out.push(`<${tag}>${html}</${tag}>`);
    } else if (styleName === 'subtitle') out.push(`<p class="doc-subtitle">${html}</p>`);
    else out.push(`<p>${html}</p>`);
  }

  function table(tbl) {
    closeLists();
    out.push('<table><tbody>');
    for (const tr of kids(tbl, 'tr')) {
      out.push('<tr>');
      for (const tc of kids(tr, 'tc')) {
        const cell = kids(tc, 'p').map((p) => inline(p)).filter((x) => x.html);
        cell.forEach((x) => (words += (x.text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length));
        out.push(`<td>${cell.map((x) => `<p>${x.html}</p>`).join('')}</td>`);
      }
      out.push('</tr>');
    }
    out.push('</tbody></table>');
  }

  const block = (el) => {
    for (const c of kids(el)) {
      if (c.localName === 'p') paragraph(c);
      else if (c.localName === 'tbl') table(c);
      else if (['sdt', 'sdtContent', 'customXml'].includes(c.localName)) block(c);
    }
  };
  const body = document.getElementsByTagNameNS(W, 'body')[0];
  if (body) block(body);
  closeLists();
  return { html: out.join('\n'), words, title: firstHeading };
}

// { html, words, title } for a .docx File. Throws if the file can't be read as a Word document.
export async function docxToHtml(file) {
  const files = await unzip(await file.arrayBuffer(), ['word/document.xml', 'word/styles.xml', 'word/numbering.xml', 'word/_rels/document.xml.rels']);
  const document = xml(files['word/document.xml']);
  if (!document || document.getElementsByTagName('parsererror').length) throw new Error('not a Word document');
  return convert(document, styleInfo(xml(files['word/styles.xml'])), listKinds(xml(files['word/numbering.xml'])), linkTargets(xml(files['word/_rels/document.xml.rels'])));
}

/* ---------- showing it safely ---------- */

const ALLOWED = new Set(['P', 'H2', 'H3', 'H4', 'H5', 'UL', 'OL', 'LI', 'STRONG', 'EM', 'U', 'A', 'BR', 'TABLE', 'TBODY', 'TR', 'TD', 'SPAN']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'NOSCRIPT']);
const CLASSES = new Set(['doc-image', 'doc-subtitle']);

function clean(node) {
  if (node.nodeType === Node.TEXT_NODE) return [document.createTextNode(node.textContent)];
  if (node.nodeType !== Node.ELEMENT_NODE || DROP.has(node.tagName)) return [];
  const children = [...node.childNodes].flatMap(clean);
  if (!ALLOWED.has(node.tagName)) return children;
  const el = document.createElement(node.tagName.toLowerCase());
  if (node.tagName === 'A') {
    const href = node.getAttribute('href') || '';
    if (/^(https?:|mailto:)/i.test(href.trim())) {
      el.setAttribute('href', href.trim());
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
  }
  const cls = node.getAttribute('class');
  if (cls && CLASSES.has(cls)) el.setAttribute('class', cls);
  el.append(...children);
  return [el];
}

// Page nodes for stored draft HTML. Only the tags and attributes above survive.
export function docNodes(html) {
  if (!html) return [];
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  return [...parsed.body.childNodes].flatMap(clean);
}
