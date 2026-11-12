// Talks to /api and keeps the latest copy of everything in `store`.

export class ApiError extends Error {
  constructor(status, message, data = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export const store = {
  role: null, // 'client' | 'admin'
  batches: [],
  pillars: [],
  notifications: null, // team only: which alerts are set up
};

let onSignedOut = () => {};
export const setSignedOutHandler = (fn) => (onSignedOut = fn);

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api/${path}`, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'No connection. Check your internet and try again.');
  }
  // The site's own firewall can step in front of a request with a browser check.
  // Reloading lets the browser complete it; the guard stops a reload loop.
  if (res.headers.get('cf-mitigated') === 'challenge') {
    if (reloadForBrowserCheck()) await new Promise(() => {});
    throw new ApiError(403, 'A security check is blocking this page. Wait a minute and reload, or try another connection.');
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) {
    const err = new ApiError(res.status, data.error || 'Something went wrong. Please try again.', data);
    if (res.status === 401 && path !== 'login' && path !== 'me') onSignedOut();
    throw err;
  }
  return data;
}

const CHECK_KEY = 'nm-browser-check';

function reloadForBrowserCheck() {
  try {
    const last = Number(sessionStorage.getItem(CHECK_KEY) || 0);
    if (Date.now() - last < 60000) return false;
    sessionStorage.setItem(CHECK_KEY, String(Date.now()));
  } catch {
    return false;
  }
  location.reload();
  return true;
}

export async function refresh() {
  const data = await api('state');
  store.role = data.role;
  store.batches = data.batches;
  store.pillars = data.pillars || [];
  store.notifications = data.notifications || null;
  return store;
}

export const isAdmin = () => store.role === 'admin';

export const findPillar = (id) => store.pillars.find((p) => p.id === id) || null;

export function findBatch(id) {
  return store.batches.find((b) => b.id === id) || null;
}

export function findPost(id) {
  for (const batch of store.batches) {
    const post = batch.posts.find((p) => p.id === id);
    if (post) return { post, batch };
  }
  return null;
}

// Posts a reviewer can act on (the team also sees ones still uploading).
export const visiblePosts = (batch) => batch.posts.filter((p) => isAdmin() || !p.hidden);

export function tally(batch) {
  const posts = batch.posts.filter((p) => !p.hidden);
  return {
    total: posts.length,
    approved: posts.filter((p) => p.status === 'approved').length,
    changes: posts.filter((p) => p.status === 'changes').length,
    pending: posts.filter((p) => p.status === 'pending').length,
  };
}
