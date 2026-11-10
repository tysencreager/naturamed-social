// Entry point: sign-in, the page shell, and the router.

import { CONFIG } from './config.js';
import { api, refresh, setSignedOutHandler, isAdmin } from './api.js';
import { h, icon, clear, busy, toast } from './dom.js';
import { homeView, roundView } from './rounds.js';
import { postView } from './post.js';
import { editorView } from './editor.js';
import { notice } from './ui.js';

const app = document.getElementById('app');
let cleanup = null;
let main = null;

const ROUTES = [
  [/^\/?$/, homeView],
  [/^\/round\/(\w+)$/, roundView],
  [/^\/round\/(\w+)\/new$/, (ctx, batchId) => editorView(ctx, { batchId })],
  [/^\/post\/(\w+)$/, postView],
  [/^\/post\/(\w+)\/edit$/, (ctx, postId) => editorView(ctx, { postId })],
];

const logo = (cls = 'logo') => h('img', { class: cls, src: '/assets/brand/NM_PRI_HORIZ_SKY_RGB.png', alt: CONFIG.brand, width: '3197', height: '904' });

/* ---------- sign-in ---------- */

function showLogin(message) {
  teardown();
  const input = h('input', {
    class: 'input input-lg',
    type: 'password',
    name: 'passcode',
    autocomplete: 'current-password',
    autocapitalize: 'none',
    autocorrect: 'off',
    spellcheck: false,
    required: true,
    placeholder: 'Passcode',
    'aria-label': 'Passcode',
  });
  const reveal = h(
    'button',
    {
      class: 'input-reveal',
      type: 'button',
      'aria-label': 'Show passcode',
      onclick: () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        reveal.replaceChildren(icon(show ? 'eyeOff' : 'eye', 18));
        reveal.setAttribute('aria-label', show ? 'Hide passcode' : 'Show passcode');
      },
    },
    icon('eye', 18),
  );
  const error = h('p', { class: 'form-error', role: 'alert', hidden: !message }, message || '');
  const submit = h('button', { class: 'btn btn-primary btn-lg btn-block', type: 'submit' }, 'Open my review', icon('arrowRight', 18));
  const form = h(
    'form',
    {
      class: 'login-form',
      onsubmit: (event) => {
        event.preventDefault();
        error.hidden = true;
        busy(submit, async () => {
          try {
            await api('login', { method: 'POST', body: { passcode: input.value } });
          } catch (err) {
            error.textContent = err.message;
            error.hidden = false;
            input.select();
            return;
          }
          await start();
        });
      },
    },
    h('div', { class: 'input-wrap' }, input, reveal),
    error,
    submit,
  );

  clear(app).append(
    h(
      'div',
      { class: 'login' },
      h(
        'div',
        { class: 'login-card' },
        logo('logo login-logo'),
        h('p', { class: 'eyebrow' }, 'Content review'),
        h('h1', { class: 'display' }, 'Your posts, ', h('em', {}, 'ready when you are.')),
        h('p', { class: 'lede' }, `Enter the passcode ${CONFIG.teamName} sent you to see what is planned for ${CONFIG.brand}.`),
        form,
      ),
      h('p', { class: 'login-foot' }, `Prepared for ${CONFIG.brand} by ${CONFIG.agency}`),
    ),
  );
  input.focus();
}

function showSetup(items) {
  teardown();
  clear(app).append(
    h(
      'div',
      { class: 'login' },
      h(
        'div',
        { class: 'login-card' },
        logo('logo login-logo'),
        h('p', { class: 'eyebrow' }, 'Setup'),
        h('h1', { class: 'display' }, 'Almost ', h('em', {}, 'there.')),
        h('p', { class: 'lede' }, 'The portal is deployed, but Cloudflare still needs a few settings. Add these in the Pages project, then redeploy:'),
        h('ul', { class: 'setup-list' }, items.map((item) => h('li', {}, item))),
        h('p', { class: 'field-hint' }, 'Step-by-step instructions are in portal/README.md.'),
      ),
    ),
  );
}

/* ---------- shell ---------- */

function buildShell() {
  main = h('main', { class: 'main', id: 'main' });
  const header = h(
    'header',
    { class: 'topbar' },
    h('a', { class: 'topbar-brand', href: '#/', 'aria-label': `${CONFIG.brand} content review, home` }, logo(), h('span', { class: 'topbar-tag' }, 'Content review')),
    h(
      'div',
      { class: 'topbar-right' },
      isAdmin() && h('span', { class: 'pill pill-draft' }, 'Team view'),
      h(
        'button',
        {
          class: 'btn btn-quiet btn-sm',
          type: 'button',
          onclick: async () => {
            await api('logout', { method: 'POST' }).catch(() => {});
            showLogin();
          },
        },
        icon('logout', 16),
        'Sign out',
      ),
    ),
  );
  const footer = h(
    'footer',
    { class: 'footer' },
    h('span', {}, CONFIG.site),
    h('span', {}, `Prepared by ${CONFIG.agency}`),
  );
  clear(app).append(header, main, footer);
}

function teardown() {
  if (cleanup) {
    try {
      cleanup();
    } catch {
      /* ignore */
    }
  }
  cleanup = null;
  main = null;
}

/* ---------- router ---------- */

let renderToken = 0;

async function render() {
  if (!main) return;
  const token = ++renderToken;
  const path = location.hash.replace(/^#/, '') || '/';
  if (cleanup) {
    try {
      cleanup();
    } catch {
      /* ignore */
    }
    cleanup = null;
  }
  try {
    await refresh();
  } catch (err) {
    if (err.status === 401) return;
    if (token !== renderToken) return;
    clear(main).append(notice('We could not load your posts.', err.message, { label: 'Try again', onclick: render }));
    return;
  }
  if (token !== renderToken) return;

  const ctx = { navigate, rerender: render };
  let view = null;
  for (const [pattern, handler] of ROUTES) {
    const match = pattern.exec(path);
    if (match) {
      view = await handler(ctx, ...match.slice(1));
      break;
    }
  }
  if (token !== renderToken) return;
  if (!view) view = { el: notice('That page is not here.', 'It may have been removed, or the link is incomplete.', { label: 'Back to overview', href: '#/' }) };
  cleanup = view.cleanup || null;
  clear(main).append(view.el);
  window.scrollTo(0, 0);
}

function navigate(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

async function start() {
  try {
    await refresh();
  } catch (err) {
    if (err.data && err.data.setup) return showSetup(err.data.setup);
    if (err.status === 401) return showLogin();
    return showLogin(err.message);
  }
  buildShell();
  await render();
}

setSignedOutHandler(() => {
  if (main) {
    showLogin('Your session ended. Please enter the passcode again.');
  }
});
window.addEventListener('hashchange', render);
window.addEventListener('unhandledrejection', (event) => {
  if (event.reason && event.reason.status === 401) return;
  console.error(event.reason);
});
// Pick up changes made elsewhere when the tab comes back into view (overview screens only).
document.addEventListener('visibilitychange', () => {
  const path = location.hash.replace(/^#/, '') || '/';
  if (document.visibilityState === 'visible' && main && (/^\/?$/.test(path) || /^\/round\/\w+$/.test(path)) && !document.querySelector('dialog[open]')) {
    render();
  }
});

start().catch((err) => {
  console.error(err);
  toast('Something went wrong while loading. Please refresh the page.', { tone: 'warn' });
});

