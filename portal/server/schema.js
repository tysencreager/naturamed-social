// Database tables. They are created on first request, so a fresh D1 database
// needs no manual setup. Keep every statement idempotent (IF NOT EXISTS).

const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS batches (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    due TEXT,
    status TEXT NOT NULL DEFAULT 'draft',
    created_at TEXT NOT NULL,
    shared_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    batch_id TEXT NOT NULL,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    platforms TEXT NOT NULL DEFAULT 'instagram',
    scheduled_for TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    version INTEGER NOT NULL DEFAULT 1,
    hidden INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    decided_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    r2_key TEXT NOT NULL,
    poster_key TEXT,
    content_type TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    width INTEGER,
    height INTEGER,
    duration REAL,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    author TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'note',
    body TEXT NOT NULL DEFAULT '',
    media_id TEXT,
    timecode REAL,
    caption_suggestion TEXT,
    resolved INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS login_attempts (
    ip TEXT NOT NULL,
    at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS posts_batch ON posts (batch_id)`,
  `CREATE INDEX IF NOT EXISTS media_post ON media (post_id)`,
  `CREATE INDEX IF NOT EXISTS notes_post ON notes (post_id)`,
  `CREATE INDEX IF NOT EXISTS attempts_ip ON login_attempts (ip, at)`,
  `CREATE TABLE IF NOT EXISTS pillars (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT '',
    frequency TEXT NOT NULL DEFAULT '',
    examples TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  // Kept as its own table so tagging posts needs no change to the posts table.
  `CREATE TABLE IF NOT EXISTS post_pillars (
    post_id TEXT PRIMARY KEY,
    pillar_id TEXT NOT NULL
  )`,
  // The button on a Google Business Profile post.
  `CREATE TABLE IF NOT EXISTS post_buttons (
    post_id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    url TEXT NOT NULL DEFAULT ''
  )`,
  // A written draft (blog post or page): what kind it is and its text, converted from the Word file.
  `CREATE TABLE IF NOT EXISTS post_docs (
    post_id TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'blog',
    html TEXT NOT NULL DEFAULT '',
    words INTEGER NOT NULL DEFAULT 0
  )`,
  // Paragraphs of a written draft that the reviewer rewrote in place, kept with the note that sent them.
  `CREATE TABLE IF NOT EXISTS note_edits (
    note_id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    edits TEXT NOT NULL DEFAULT '[]'
  )`,
  // Team only: an approved post the team has scheduled or posted, and which version that was.
  `CREATE TABLE IF NOT EXISTS post_publish (
    post_id TEXT PRIMARY KEY,
    state TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    marked_at TEXT NOT NULL
  )`,
  // Sign-in links from the growth report that have been used, so each one works once.
  `CREATE TABLE IF NOT EXISTS sso_links (
    signature TEXT PRIMARY KEY,
    expires INTEGER NOT NULL
  )`,
];

let ready = null;

export function ensureSchema(env) {
  if (!ready) {
    ready = env.DB.batch(STATEMENTS.map((sql) => env.DB.prepare(sql))).catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}
