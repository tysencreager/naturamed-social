// Which files the portal accepts, and how to recognise one from its stored name.

// Upload rules. Anything not listed here is refused.
export const MEDIA_TYPES = {
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/png': { ext: 'png', kind: 'image' },
  'image/webp': { ext: 'webp', kind: 'image' },
  'image/gif': { ext: 'gif', kind: 'image' },
  'video/mp4': { ext: 'mp4', kind: 'video' },
  'video/x-m4v': { ext: 'm4v', kind: 'video', serveAs: 'video/mp4' },
  'video/quicktime': { ext: 'mov', kind: 'video' },
  'video/webm': { ext: 'webm', kind: 'video' },
  // Written drafts (blog posts, location pages). A Word file is shown inline; a PDF opens on its own.
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: 'docx', kind: 'doc' },
  'application/pdf': { ext: 'pdf', kind: 'doc' },
};

const BY_EXTENSION = Object.fromEntries(
  Object.entries(MEDIA_TYPES).map(([type, info]) => [info.ext, { kind: info.kind, contentType: info.serveAs || type }]),
);

// The server names every stored file itself (…/<id>.<ext>), so the extension is
// the reliable record of what a file is. Storage does not always report the
// content type back (a finished multipart upload on Cloudflare R2 does not).
export function describeKey(key) {
  const dot = typeof key === 'string' ? key.lastIndexOf('.') : -1;
  return dot < 0 ? null : BY_EXTENSION[key.slice(dot + 1).toLowerCase()] || null;
}
