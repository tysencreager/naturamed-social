// Tells the team when the client acts: an email (through Resend) and, optionally,
// a webhook for Zapier or Slack. Nothing here can block or fail the client's action.
//
// Email settings (Cloudflare Pages > Settings > Variables and Secrets):
//   RESEND_API_KEY     secret. An API key from resend.com
//   NOTIFY_EMAIL_TO    who gets the emails. One address, or several separated by commas
//   NOTIFY_EMAIL_FROM  optional. Defaults to Resend's shared test sender, which only
//                      delivers to the address that owns the Resend account. Set this to
//                      an address on a domain verified in Resend to reach anyone.
//   NOTIFY_WEBHOOK_URL optional. A Zapier, Make or Slack webhook

import { HttpError, json, now } from './util.js';

const RESEND_URL = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'NaturaMed Review Portal <onboarding@resend.dev>';
const TYPE_NAMES = { reel: 'Reel', carousel: 'Carousel', static: 'Static post', gbp: 'Google post', doc: 'Written draft' };
const VERBS = { approved: 'approved', changes_requested: 'requested edits on', note: 'left a note on', reopened: 'took back the approval on' };

// When the client acts on a post the team already marked as scheduled or posted.
function publishLine(post, publish) {
  if (!publish) return null;
  if (publish.state === 'posted') {
    return { label: 'Heads up', text: `You marked this as ${post.type === 'doc' ? 'published' : 'posted'}. The live version may need updating.` };
  }
  return { label: 'Heads up', text: 'You marked this as scheduled. Update or pause it in the scheduler before it goes out.' };
}

const recipients = (env) =>
  String(env.NOTIFY_EMAIL_TO || '')
    .split(',')
    .map((address) => address.trim())
    .filter((address) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address))
    .slice(0, 10);

const emailReady = (env) => !!env.RESEND_API_KEY && recipients(env).length > 0;

// Shown to the team so they can see whether alerts are set up. Never sent to the client.
export function notificationStatus(env) {
  return { email: emailReady(env), webhook: !!env.NOTIFY_WEBHOOK_URL };
}

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// How much rewritten text one email carries before it points to the portal for the rest.
const EMAIL_ROOM = 9000;

// One line per rewritten paragraph: where it sits, the wording before and the wording now.
function editLines(edits) {
  const lines = [];
  let room = EMAIL_ROOM;
  let shown = 0;
  for (const edit of edits) {
    const textOf = `Was: ${edit.was}\n\nNow: ${edit.now || '(removed)'}`;
    if (shown && textOf.length > room) break;
    lines.push({ label: edit.under ? `Rewrote, under "${edit.under}"` : 'Rewrote', text: textOf.length > EMAIL_ROOM ? `${textOf.slice(0, EMAIL_ROOM)}...` : textOf, pre: true });
    room -= textOf.length;
    shown += 1;
  }
  if (shown < edits.length) lines.push({ text: `${edits.length - shown} more rewritten ${edits.length - shown === 1 ? 'paragraph is' : 'paragraphs are'} in the portal.` });
  return lines;
}

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

async function sendEmail(env, { subject, lines, link, linkLabel }) {
  const text = [...lines.map((l) => (l.quote ? `"${l.text}"` : l.label ? `${l.label}: ${l.text}` : l.text)), '', `${linkLabel}: ${link}`].join('\n');
  const html = `<div style="background:#f0ecde;padding:28px 16px;font-family:Inter,Arial,sans-serif;color:#444f52;font-size:16px;line-height:1.55">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:20px;padding:28px">
${lines
  .map((l) =>
    l.quote
      ? `<p style="margin:0 0 16px;padding:14px 16px;background:#f0ecde;border-radius:12px;white-space:pre-wrap">${escapeHtml(l.text)}</p>`
      : l.label
        ? `<p style="margin:0 0 ${l.pre ? '16px;white-space:pre-wrap' : '10px'}"><span style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#5c6669">${escapeHtml(l.label)}</span><br>${escapeHtml(l.text)}</p>`
        : `<p style="margin:0 0 16px${l.lead ? ';font-size:20px;font-weight:600;line-height:1.3' : ''}">${escapeHtml(l.text)}</p>`,
  )
  .join('\n')}
<p style="margin:22px 0 0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#466a7e;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:999px">${escapeHtml(linkLabel)}</a></p>
</div></div>`;
  const res = await fetch(env.EMAIL_API_URL || RESEND_URL, {
    method: 'POST',
    // Resend can refuse requests that arrive without a User-Agent.
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json', 'user-agent': 'naturamed-review-portal' },
    body: JSON.stringify({ from: env.NOTIFY_EMAIL_FROM || DEFAULT_FROM, to: recipients(env), subject, text, html }),
  });
  if (!res.ok) {
    let detail = '';
    try {
      const body = await res.json();
      detail = body.message || body.name || '';
    } catch {
      /* no body */
    }
    throw new Error(`The email service answered ${res.status}${detail ? `: ${detail}` : ''}`);
  }
}

async function describe(env, post, note) {
  const [batch, counts, media] = (
    await env.DB.batch([
      env.DB.prepare('SELECT title FROM batches WHERE id = ?').bind(post.batch_id),
      env.DB.prepare('SELECT status, COUNT(*) AS n FROM posts WHERE batch_id = ? AND hidden = 0 GROUP BY status').bind(post.batch_id),
      env.DB.prepare('SELECT id FROM media WHERE post_id = ? ORDER BY position, created_at').bind(post.id),
    ])
  ).map((r) => r.results);
  const tally = { pending: 0, approved: 0, changes: 0 };
  for (const row of counts) tally[row.status] = row.n;
  const total = tally.pending + tally.approved + tally.changes;
  const slide = note.media_id ? media.findIndex((m) => m.id === note.media_id) + 1 : 0;
  return { round: batch[0] ? batch[0].title : '', tally, total, slide };
}

// Called after the client approves, requests edits or leaves a note, or reopens a post the team
// already marked as scheduled or posted. `publish` is that mark, if there is one.
export function notify(context, { event, post, note, publish = null }) {
  const { env, request } = context;
  const status = notificationStatus(env);
  if (!status.email && !status.webhook) return;

  const who = env.CLIENT_NAME || 'Your client';
  const url = `${new URL(request.url).origin}/#/post/${post.id}`;
  const edits = Array.isArray(note.edits) ? note.edits : [];
  const summary = `${who} ${edits.length ? `rewrote ${edits.length} ${edits.length === 1 ? 'paragraph' : 'paragraphs'} in` : VERBS[event]} "${post.title}"`;

  const work = (async () => {
    const jobs = [];
    if (status.webhook) {
      jobs.push(
        fetch(env.NOTIFY_WEBHOOK_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            event,
            summary,
            text: `${summary}${note.body ? `: ${note.body}` : ''}`,
            post: { id: post.id, title: post.title, type: post.type, version: post.version },
            note: { body: note.body, timecode: note.timecode, caption_suggestion: note.caption_suggestion, edits },
            publish,
            url,
            at: now(),
          }),
        }),
      );
    }
    if (status.email) {
      const info = await describe(env, post, note);
      const done = event !== 'note' && info.total > 0 && info.tally.pending === 0;
      const lines = [{ text: `${summary}.`, lead: true }];
      const heads = publishLine(post, publish);
      if (heads) lines.push(heads);
      if (note.body) lines.push({ text: note.body, quote: true });
      if (info.slide) lines.push({ label: 'About', text: `Slide ${info.slide}` });
      if (note.timecode != null) lines.push({ label: 'About', text: `${clock(note.timecode)} in the video` });
      if (note.caption_suggestion) lines.push({ label: 'Suggested caption', text: note.caption_suggestion });
      lines.push(...editLines(edits));
      lines.push({ label: 'Post', text: `${TYPE_NAMES[post.type] || 'Post'}${post.version > 1 ? `, version ${post.version}` : ''}${info.round ? `, in ${info.round}` : ''}` });
      lines.push({
        label: 'Round so far',
        text: done
          ? `Everything is reviewed: ${info.tally.approved} approved, ${info.tally.changes} with edits requested.`
          : `${info.tally.pending} of ${info.total} still to review, ${info.tally.approved} approved, ${info.tally.changes} with edits requested.`,
      });
      jobs.push(sendEmail(env, { subject: done ? `${summary} (round finished)` : summary, lines, link: url, linkLabel: 'Open the post' }));
    }
    const results = await Promise.allSettled(jobs);
    for (const r of results) if (r.status === 'rejected') console.error('notify failed', r.reason);
  })().catch((err) => console.error('notify failed', err));

  context.waitUntil(work);
}

// Team only: send a test email now and report exactly what happened.
export async function sendTestEmail(env, request) {
  const missing = [];
  if (!env.RESEND_API_KEY) missing.push('RESEND_API_KEY');
  if (!recipients(env).length) missing.push('NOTIFY_EMAIL_TO');
  if (missing.length) throw new HttpError(400, `Email alerts are not set up yet. Still needed in Cloudflare: ${missing.join(' and ')}.`);
  try {
    await sendEmail(env, {
      subject: 'Test from the NaturaMed review portal',
      lines: [
        { text: 'Email alerts are working.', lead: true },
        { text: `You will get a message like this whenever ${env.CLIENT_NAME || 'your client'} approves a post, requests edits or leaves a note.` },
      ],
      link: new URL(request.url).origin,
      linkLabel: 'Open the portal',
    });
  } catch (err) {
    throw new HttpError(502, `The test email was not sent. ${err.message}`);
  }
  return json({ ok: true, to: recipients(env).length });
}
