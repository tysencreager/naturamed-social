// End-to-end check of the portal against a local dev server.
//
//   npm run dev            (in one terminal)
//   npm test               (in another)
//
// It drives a real browser through the whole loop: the team uploads a carousel,
// a reel and a static post, shares the round, the client reviews on a phone-sized
// screen, and the team sends a revision. Sample slides and a sample reel are
// generated on the fly (nothing binary lives in the repo). The data it creates
// stays in the local database so you can click around afterwards.
//
// Needs Playwright (npm i -D playwright) and ffmpeg on the machine.
// Options: --base http://localhost:8788   --shots <folder for screenshots>

import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const BASE = arg('base', 'http://localhost:8788');
const SHOTS = arg('shots', null);
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const vars = Object.fromEntries(
  readFileSync(join(root, existsSync(join(root, '.dev.vars')) ? '.dev.vars' : '.dev.vars.example'), 'utf8')
    .split('\n')
    .filter((line) => line.includes('=') && !line.startsWith('#'))
    .map((line) => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()]),
);

// A stand-in for the email service, so the test can read what would have been sent.
const emails = [];
const mailbox = createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    emails.push({ auth: req.headers.authorization, ...JSON.parse(body || '{}') });
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"test"}');
  });
});
const mailPort = vars.EMAIL_API_URL ? Number(new URL(vars.EMAIL_API_URL).port) : 0;
if (mailPort) await new Promise((ok) => mailbox.listen(mailPort, '127.0.0.1', ok));
async function nextEmail(match, label) {
  for (let i = 0; i < 40; i++) {
    const found = emails.find(match);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`FAILED: no email arrived for: ${label}`);
}

let passed = 0;
function check(condition, label) {
  if (!condition) throw new Error(`FAILED: ${label}`);
  passed += 1;
  console.log(`  ok  ${label}`);
}

/* ---------- sample content ---------- */

const fonts = pathToFileURL(join(root, 'public/assets/fonts')).href;
const logo = pathToFileURL(join(root, 'public/assets/brand/NM_PRI_HORIZ_SKY_RGB.png')).href;
const accent = (text) => text.replace(/\*(.+?)\*/g, '<em>$1</em>');

const baseCss = `
@font-face{font-family:"Playfair Display";font-weight:600;src:url("${fonts}/playfair-display-latin-600-normal.woff2")}
@font-face{font-family:"Playfair Display";font-weight:400;src:url("${fonts}/playfair-display-latin-400-normal.woff2")}
@font-face{font-family:"Playfair Display";font-weight:400;font-style:italic;src:url("${fonts}/playfair-display-latin-400-italic.woff2")}
@font-face{font-family:"Inter";font-weight:400;src:url("${fonts}/inter-latin-400-normal.woff2")}
@font-face{font-family:"Inter";font-weight:500;src:url("${fonts}/inter-latin-500-normal.woff2")}
@font-face{font-family:"Inter";font-weight:600;src:url("${fonts}/inter-latin-600-normal.woff2")}
*{box-sizing:border-box;margin:0}
body{font-family:Inter;color:#444F52}
.post{position:relative;width:1080px;background:#F0ECDE;overflow:hidden;padding:72px 88px}
.post.deep{background:#466A7E;color:#F0ECDE}
.row{display:flex;justify-content:space-between;font:600 21px Inter;letter-spacing:.16em;text-transform:uppercase;color:#5C6669}
.deep .row{color:#D7E4EA}
.eyebrow{font:600 24px Inter;letter-spacing:.16em;text-transform:uppercase;color:#466A7E;margin-top:96px}
h1{font:600 92px/1.04 "Playfair Display";letter-spacing:-.015em;margin-top:24px}
h1 em{font-weight:400;font-style:italic;color:#466A7E}
.deep h1 em{color:#D7E4EA}
.sub{font:400 46px/1.2 "Playfair Display";margin-top:28px}
.body{font:400 38px/1.4 Inter;margin-top:60px}
.num{font:600 260px/.9 "Playfair Display";color:#466A7E;font-variant-numeric:lining-nums;margin-top:56px}
.num small{font:600 72px Inter;margin-left:16px}
.callout{background:#D7E4EA;border-radius:24px;padding:32px 40px;font:400 34px/1.4 Inter;margin-top:48px}
.list{margin-top:56px;display:grid;gap:32px}
.list div{display:flex;align-items:center;gap:28px;font:500 36px/1.3 Inter}
.list i{width:88px;height:88px;border-radius:50%;background:#D7E4EA;flex:none}
.foot{position:absolute;left:88px;right:88px;bottom:60px;border-top:2px solid #A7B1B8;padding-top:20px;display:flex;justify-content:space-between;align-items:center;font:600 20px Inter;letter-spacing:.16em;text-transform:uppercase;color:#5C6669}
.deep .foot{border-color:#D7E4EA;color:#D7E4EA}
.foot img{height:64px;margin:-12px 0 -12px -18px}
.tall{display:flex;flex-direction:column}.tall .mid{margin:auto 0;padding-bottom:120px}.tall .eyebrow{margin-top:0}
.demo{position:absolute;right:88px;bottom:150px;font:600 20px Inter;letter-spacing:.16em;color:#5C6669;border:2px dashed #C9963B;padding:8px 14px;border-radius:12px}
`;

const footer = `<div class="foot"><img src="${logo}"><span>NATURAMED.ORG · MAITLAND, FL</span></div>`;
const slide = ({ counter, eyebrow, headline, body = '', deep = false, height = 1350 }) =>
  `<style>${baseCss}</style><div class="post${deep ? ' deep' : ''}${height > 1350 ? ' tall' : ''}" style="height:${height}px"><div class="row"><span>NATURAMED.ORG</span><span>${counter}</span></div><div class="mid">${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ''}<h1>${accent(headline)}</h1>${body}</div><span class="demo">SAMPLE</span>${deep ? `<div class="foot"><span>NATURAMED.ORG · MAITLAND, FL</span></div>` : footer}</div>`;

const SLIDES = [
  slide({ counter: '01 / 05', eyebrow: 'Hydration', headline: 'How much water do you *actually* need?', body: '<p class="sub">It depends on your day.</p>' }),
  slide({ counter: '02 / 05', eyebrow: 'The starting point', headline: 'Start with the *baseline.*', body: '<p class="num">11.5<small>cups</small></p><p class="body">of total water a day for most women (about 2.7 L)</p>' }),
  slide({ counter: '03 / 05', eyebrow: 'Then adjust', headline: 'Some days *ask for more.*', body: '<div class="list"><div><i></i>You worked out or sweated a lot</div><div><i></i>It\'s hot and humid</div><div><i></i>You have a fever</div></div>' }),
  slide({ counter: '04 / 05', eyebrow: 'One more thing', headline: 'More isn\'t *always better.*', body: '<p class="body">Drinking far more than you need can dilute the sodium in your blood.</p><p class="callout">Ask your provider if your number may be different.</p>' }),
  slide({ counter: '05 / 05', headline: 'Your day, *your number.*', body: '<p class="body">Save this for the next hot day.</p>', deep: true }),
];
const REVISED_SLIDE = slide({ counter: '03 / 05', eyebrow: 'Then adjust', headline: 'Some days *ask for more.*', body: '<div class="list"><div><i></i>You worked out or sweated a lot</div><div><i></i>It\'s hot and humid (hello, Central Florida)</div><div><i></i>You have a fever</div></div>' });
const STATIC = slide({ counter: 'THYROID BASICS', headline: 'How much iodine do you *need* in a day?', body: '<p class="num">150<small>mcg</small></p><p class="body">for most adults</p><p class="callout">Pregnant: <b>220 mcg</b> &nbsp; Breastfeeding: <b>290 mcg</b></p>' });
const REEL_FRAMES = [
  slide({ counter: 'REEL', eyebrow: 'Dr. Karolina Skrzypek, MD', headline: 'Is your 2 p.m. crash *normal?*', height: 1920 }),
  slide({ counter: 'REEL', eyebrow: 'What to look at', headline: 'Sleep, lunch, and *your labs.*', height: 1920 }),
  slide({ counter: 'REEL', headline: 'Test, *then decide.*', body: '<p class="body">Save this for later.</p>', deep: true, height: 1920 }),
];

async function makeFixtures(browser) {
  const dir = mkdtempSync(join(tmpdir(), 'nm-portal-'));
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  const shoot = async (html, name) => {
    writeFileSync(join(dir, 'slide.html'), `<!doctype html><meta charset="utf-8">${html}`);
    await page.goto(pathToFileURL(join(dir, 'slide.html')).href);
    await page.evaluate(() => document.fonts.ready);
    const path = join(dir, name);
    await page.locator('.post').screenshot({ path, type: name.endsWith('.jpg') ? 'jpeg' : 'png', quality: name.endsWith('.jpg') ? 88 : undefined });
    return path;
  };
  const out = { slides: [], frames: [] };
  for (const [i, html] of SLIDES.entries()) out.slides.push(await shoot(html, `water-0${i + 1}.jpg`));
  out.revised = await shoot(REVISED_SLIDE, 'water-03-v2.jpg');
  out.static = await shoot(STATIC, 'iodine-01.png');
  for (const [i, html] of REEL_FRAMES.entries()) out.frames.push(await shoot(html, `frame-${i}.png`));
  out.cover = await shoot(REEL_FRAMES[0], 'crash-reel-cover.jpg');
  out.cover2 = await shoot(REEL_FRAMES[2], 'crash-reel-cover-v2.jpg');
  await page.close();
  out.reel = join(dir, 'crash-reel.mp4');
  execFileSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', ...out.frames.flatMap((f) => ['-loop', '1', '-t', '3', '-i', f]), '-f', 'lavfi', '-t', '9', '-i', 'sine=frequency=220:sample_rate=44100',
      '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0,scale=720:1280,format=yuv420p[v]', '-map', '[v]', '-map', '3:a', '-c:v', 'libx264', '-preset', 'veryfast', '-r', '30', '-c:a', 'aac', '-b:a', '64k', '-af', 'volume=0.05', '-movflags', '+faststart', '-shortest', out.reel],
  );
  return out;
}

/* ---------- helpers ---------- */

async function signIn(page, passcode) {
  await page.goto(BASE);
  await page.getByLabel('Passcode', { exact: true }).fill(passcode);
  await page.getByRole('button', { name: 'Open my review' }).click();
  await page.locator('.topbar').waitFor();
}

const shot = async (page, name, opts = {}) => {
  if (!SHOTS) return;
  await page.waitForTimeout(450);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), ...opts });
};

async function state(context) {
  return (await context.request.get(`${BASE}/api/state`)).json();
}

async function addPost(page, { type, title, caption, date, files, rows = files.length, pillar, button }) {
  await page.getByRole('link', { name: /Add (the first )?post/ }).first().click();
  await page.getByRole('heading', { name: 'Add a post' }).waitFor();
  await page.getByRole('button', { name: type, exact: true }).click();
  await page.getByLabel('Post name').fill(title);
  await page.locator('#file-input').setInputFiles(files);
  await page.locator('.file-row').nth(rows - 1).waitFor();
  await page.getByLabel('Caption').fill(caption);
  await page.getByLabel(/Planned date/).fill(date);
  if (pillar) await page.getByLabel(/Content pillar/).selectOption({ label: pillar });
  if (button) {
    await page.getByLabel(/^Button\s*Optional$/).selectOption({ label: button.label });
    await page.getByLabel('Button link').fill(button.url);
  }
  return page;
}

/* ---------- the run ---------- */

const browser = await chromium.launch();
try {
  console.log('Generating sample slides and a sample reel…');
  const fx = await makeFixtures(browser);

  // ----- team: build and share a round -----
  console.log('Team: create a round and upload three posts');
  const team = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
  const admin = await team.newPage();
  admin.on('pageerror', (err) => {
    throw err;
  });
  await admin.goto(BASE);
  await shot(admin, '01-sign-in');
  await admin.getByLabel('Passcode', { exact: true }).fill('not-the-passcode');
  await admin.getByRole('button', { name: 'Open my review' }).click();
  await admin.getByText('That passcode did not match').waitFor();
  check(true, 'a wrong passcode is refused');
  await signIn(admin, vars.ADMIN_PASSCODE);

  // start clean so the run is repeatable
  for (const batch of (await state(team)).batches) await team.request.delete(`${BASE}/api/batches/${batch.id}`, { headers: { origin: BASE } });
  await admin.reload();
  await admin.getByRole('heading', { name: 'No rounds yet' }).waitFor();

  await admin.getByRole('button', { name: 'New round' }).click();
  await admin.getByLabel('Round name').fill('November 2026');
  await admin.getByLabel(/Note to/).fill('Two test-drive posts and one reel. The carousel copy is the final draft, so a close read of the numbers would help most.');
  await admin.getByLabel(/Review by/).fill('2026-11-14');
  await admin.getByRole('button', { name: 'Create round' }).click();
  await admin.getByRole('heading', { name: 'No posts yet' }).waitFor();

  // the strategy: start from the drafted pillars, then edit one
  for (const p of (await state(team)).pillars) await team.request.delete(`${BASE}/api/pillars/${p.id}`, { headers: { origin: BASE } });
  await admin.reload();
  await admin.getByRole('heading', { name: 'No content pillars yet' }).waitFor();
  await admin.getByRole('button', { name: 'Start with drafted pillars' }).click();
  await admin.locator('.pillar').nth(4).waitFor();
  check((await admin.locator('.pillar').count()) === 5, 'the team can start from five drafted content pillars');
  await admin.getByRole('button', { name: 'Edit pillars' }).click();
  await admin.locator('.pillar-editor .file-row').nth(1).getByRole('button', { name: 'Edit' }).click();
  await admin.getByLabel('How often').fill('About 2 posts a month');
  await admin.getByRole('button', { name: 'Save pillar' }).click();
  await admin.getByRole('button', { name: 'Move Timely topics later' }).click();
  await admin.locator('.pillar-editor .file-row').nth(2).getByText('Timely topics').waitFor();
  await shot(admin, '02a-team-pillar-editor');
  await admin.getByRole('button', { name: 'Done' }).click();
  await admin.locator('.pillar').nth(2).getByText('About 2 posts a month').waitFor();
  check((await admin.locator('.pillar-name').nth(2).textContent()) === 'Timely topics', 'pillars can be edited and reordered');
  check(await admin.getByRole('heading', { name: 'Pillars', exact: true }).isVisible(), 'the section is headed "Pillars"');
  const before = (await state(team)).pillars;
  await team.request.patch(`${BASE}/api/pillars/${before[0].id}`, { data: { purpose: 'My own wording.' }, headers: { origin: BASE } });
  await team.request.post(`${BASE}/api/pillars/suggested`, { data: { refresh: true }, headers: { origin: BASE } });
  const after = (await state(team)).pillars;
  check(after[0].id === before[0].id && after[0].purpose.startsWith('The questions you hear from patients') && after.length === 5, 'the drafted wording can be reloaded in place without changing which pillar is which');

  await addPost(admin, {
    type: 'Carousel',
    title: 'How much water do you actually need?',
    caption: 'How much water do you actually need? It depends on your day.\n\n1️⃣ Start with the baseline: about 11.5 cups of total water a day for most women.\n2️⃣ Add more when you sweat, when it is hot, or when you are sick.\n3️⃣ More is not always better.\n\nSave this for the next hot day, and share it with your workout buddy.\n\nThis is for education only and is not medical advice. Talk with your provider.\n\n#functionalmedicine #womenshealth #hydration #maitlandfl',
    date: '2026-11-17',
    files: fx.slides,
    pillar: 'Clear answers',
  });
  await shot(admin, '02-team-editor', { fullPage: true });
  await admin.getByRole('button', { name: 'Add to round' }).click();
  await admin.locator('.post-view').waitFor({ timeout: 60000 });
  check((await admin.locator('.dot').count()) === 5, 'carousel uploaded with five slides');
  await admin.locator('.back-link').click();

  await addPost(admin, {
    type: 'Reel',
    title: 'Is your 2 p.m. crash normal?',
    caption: 'That 2 p.m. crash is common. It is not always "normal."\n\nHere is what I look at first with patients.\n\nThis is for education only and is not medical advice. Talk with your provider.\n\n#functionalmedicine #womenshealth #hormonehealth',
    date: '2026-11-19',
    files: [fx.reel, fx.cover], // the video and its cover chosen together
    rows: 1,
    pillar: 'Clear answers',
  });
  await admin.locator('.cover-row', { hasText: 'crash-reel-cover.jpg' }).waitFor();
  check((await admin.locator('.file-row').count()) === 1, 'a reel takes the video and a cover image in one go');
  await admin.getByRole('button', { name: 'Add to round' }).click();
  await admin.locator('.post-view .reel').waitFor({ timeout: 60000 });
  await admin.locator('.back-link').click();

  await addPost(admin, {
    type: 'Static post',
    title: 'How much iodine do you need in a day?',
    caption: 'How much iodine do you need in a day? For most adults, 150 mcg.\n\nThis is for education only and is not medical advice. Talk with your provider.\n\n#thyroidhealth #functionalmedicine #womenshealth',
    date: '2026-11-21',
    files: [fx.static],
    pillar: 'How care works here',
  });
  await admin.getByRole('button', { name: 'Add to round' }).click();
  await admin.locator('.post-view').waitFor({ timeout: 60000 });
  await admin.locator('.back-link').click();
  await admin.locator('.post-card').nth(2).waitFor();

  // a Google Business Profile post: one photo, text and a button
  await addPost(admin, {
    type: 'Google post',
    title: 'November Google post: iodine basics',
    caption: 'How much iodine do you need in a day? For most adults, 150 mcg. Dr. Skrzypek explains where it comes from and when to ask about testing.',
    date: '2026-11-22',
    files: [fx.static],
    button: { label: 'Learn more', url: 'https://naturamed.org/thyroid' },
  });
  check(!(await admin.getByText('Platforms', { exact: true }).isVisible()), 'a Google post has no Instagram or Facebook choice');
  await shot(admin, '02b-team-google-editor', { fullPage: true });
  await admin.getByRole('button', { name: 'Add to round' }).click();
  await admin.locator('.post-view-gbp').waitFor({ timeout: 60000 });
  await admin.locator('.back-link').click();
  await admin.locator('.post-card').nth(3).waitFor();

  let s = await state(team);
  const round = s.batches[0];
  const google = round.posts.find((p) => p.type === 'gbp');
  check(google && google.platforms.join() === 'google' && google.button.label === 'Learn more' && google.button.url === 'https://naturamed.org/thyroid', 'the Google post is saved with its photo, text and button');
  check(s.notifications && s.notifications.email === true, 'the team view reports that email alerts are set up');
  check(round.posts.length === 4 && round.posts.every((p) => !p.hidden), 'four posts saved and visible to the team');
  check(s.pillars.length === 5 && round.posts.filter((p) => p.type !== 'gbp').every((p) => s.pillars.some((pl) => pl.id === p.pillar_id)), 'each social post is tagged with a content pillar');
  const reel = round.posts.find((p) => p.type === 'reel');
  check(reel.media[0].kind === 'video' && reel.media[0].duration > 8, 'reel has a video and a duration');
  check(reel.media[0].custom_cover && reel.media[0].poster.includes('/cover-'), 'the uploaded image is saved as the reel cover');
  const coverFile = await team.request.get(`${BASE}${reel.media[0].poster}`);
  check(coverFile.status() === 200 && Number(coverFile.headers()['content-length']) === statSync(fx.cover).size, 'the cover file is the one that was uploaded, not a video frame');
  const media = await team.request.get(`${BASE}${reel.media[0].url}`, { headers: { range: 'bytes=0-1023' } });
  check(media.status() === 206 && media.headers()['content-range'].startsWith('bytes 0-1023/'), 'video streams with byte ranges (needed by Safari on iPhone)');

  // ----- client cannot see a draft round -----
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  const client = await phone.newPage();
  client.on('pageerror', (err) => {
    throw err;
  });
  await signIn(client, vars.CLIENT_PASSCODE);
  await client.getByRole('heading', { name: 'Nothing to review right now.' }).waitFor();
  check(true, 'the client sees nothing until the round is shared');
  check((await phone.request.post(`${BASE}/api/batches`, { data: { title: 'x' }, headers: { origin: BASE } })).status() === 403, 'the client passcode cannot create or upload');
  check((await phone.request.post(`${BASE}/api/pillars`, { data: { name: 'x' }, headers: { origin: BASE } })).status() === 403, 'or change the content pillars');
  const anon = await browser.newContext();
  check((await anon.request.get(`${BASE}${reel.media[0].url}`)).status() === 401, 'media is not reachable without signing in');
  await anon.close();

  await admin.getByRole('button', { name: /Share with/ }).click();
  await admin.getByRole('button', { name: 'Share round' }).click();
  await admin.getByRole('button', { name: 'Copy invite' }).first().waitFor();
  await shot(admin, '03-team-round');

  // ----- client review on a phone -----
  console.log('Client: review on a phone-sized screen');
  await client.reload();
  await client.getByRole('heading', { name: /Four posts are ready/ }).waitFor();
  check((await state(phone)).notifications === undefined, 'alert settings are not shown to the client');
  check((await client.locator('.cal-week').count()) === 1 && (await client.locator('.cal-day').count()) === 7, 'the client sees the posts laid out on one Monday to Sunday week');
  check((await client.locator('.cal-post').count()) === 4 && (await client.locator('.cal-day.is-empty').count()) === 3, 'with four posting days and three rest days');
  check((await client.locator('.cal-day').nth(1).locator('.cal-post').getAttribute('aria-label')).startsWith('Tue 17: How much water'), 'each post sits on its planned day');
  check((await client.locator('.pillar').count()) === 5 && (await client.getByRole('button', { name: 'Edit pillars' }).count()) === 0, 'and reads the five pillars, with no way to edit them');
  check((await client.locator('.post-card .pillar-chip').count()) === 3, 'post cards carry their pillar tag');
  await shot(client, '04-client-home-phone', { fullPage: true });
  await client.getByRole('link', { name: 'Start reviewing' }).click();
  await client.locator('.post-view').waitFor();
  await shot(client, '05-client-carousel-phone');

  // go to slide 3 and request an edit pinned to it
  await client.getByRole('button', { name: 'Go to slide 3' }).click();
  await client.locator('.carousel-counter', { hasText: '3 / 5' }).waitFor();
  check(await client.locator('.decision.is-pending').evaluate((el) => el.getBoundingClientRect().bottom <= window.innerHeight + 1 && el.getBoundingClientRect().top > window.innerHeight / 2), 'on a phone the Approve and Request edits bar stays pinned to the bottom of the screen');
  await client.getByRole('button', { name: 'Request edits' }).click();
  await client.getByRole('button', { name: 'Slide 3', exact: true }).waitFor();
  check((await client.getByRole('button', { name: 'Slide 3', exact: true }).getAttribute('aria-pressed')) === 'true', 'edit request is pinned to the slide on screen');
  await client.getByRole('textbox', { name: 'What should change' }).fill('Can the second line say "hot and humid (hello, Central Florida)"? It sounds more like me.');
  await client.locator('.suggest summary').click();
  const cap = client.getByLabel('Suggested caption');
  await cap.fill((await cap.inputValue()).replace('share it with your workout buddy', 'send it to your walking buddy'));
  await shot(client, '06-client-request-edits-phone');
  await client.getByRole('button', { name: /Send to/ }).click();
  await client.getByText('Edits requested').first().waitFor();
  await client.locator('.dot.has-note').waitFor();
  check(true, 'edits requested, and the slide is marked on the carousel dots');
  if (mailPort) {
    const mail = await nextEmail((m) => /requested edits on "How much water/.test(m.subject || ''), 'the edit request');
    check(mail.auth === `Bearer ${vars.RESEND_API_KEY}` && mail.to.join() === vars.NOTIFY_EMAIL_TO, 'an edit request emails the team');
    check(mail.text.includes('hot and humid (hello, Central Florida)') && mail.text.includes('About: Slide 3') && mail.text.includes('walking buddy') && mail.text.includes('/#/post/'), 'the email carries her note, the slide, her caption suggestion and a link');
    check(mail.text.includes('3 of 4 still to review'), 'and says how much of the round is left');
  }

  // reel: play, pause, pin a note to the timestamp
  await client.getByRole('link', { name: /Next to review/ }).click();
  await client.locator('.reel').waitFor();
  await client.getByRole('button', { name: 'Cover', exact: true }).click();
  check((await client.locator('.reel-cover').isVisible()) && !(await client.locator('.reel-controls').isVisible()), 'the client can look at the reel cover on its own');
  await shot(client, '07b-client-reel-cover-phone');
  await client.getByRole('button', { name: 'Video', exact: true }).click();
  check(!(await client.locator('.reel-cover').isVisible()), 'and switch back to the video');
  await client.getByRole('button', { name: 'Play' }).first().click();
  await client.waitForFunction(() => document.querySelector('.reel video').currentTime > 3.2, null, { timeout: 20000 });
  await client.evaluate(() => document.querySelector('.reel video').pause());
  check(true, 'the reel plays');
  await client.getByRole('button', { name: /Pin to 0:0\d/ }).click();
  await client.getByLabel('Add a note').fill('The caption on screen here goes by a little fast.');
  await client.getByRole('button', { name: 'Add note' }).click();
  await client.locator('.reel-marker').waitFor();
  await client.locator('.anchor-chip').waitFor();
  check(true, 'a note pinned to a timestamp shows on the scrub bar');
  if (mailPort) check((await nextEmail((m) => /left a note on "Is your 2 p.m. crash/.test(m.subject || ''), 'the reel note')).text.match(/About: 0:0\d in the video/), 'a note on a reel emails the team with its timestamp');
  await client.locator('.frame').scrollIntoViewIfNeeded();
  await shot(client, '07-client-reel-phone');
  await client.getByRole('button', { name: 'Approve', exact: true }).click();
  await client.getByText('Approved. Thank you.').waitFor();

  // static: approve, undo, approve again
  await client.getByRole('link', { name: /Next to review/ }).click();
  await client.locator('.post-view-static').waitFor();
  await client.getByRole('button', { name: 'Approve', exact: true }).click();
  await client.locator('.decision.is-approved').waitFor();
  await client.locator('.decision').getByRole('button', { name: 'Undo' }).click();
  await client.locator('.decision.is-pending').waitFor();
  await client.getByRole('button', { name: 'Approve', exact: true }).click();
  await client.locator('.decision.is-approved').waitFor();
  check(true, 'approve, undo and approve again');
  await shot(client, '08-client-approved-phone');
  // the Google post is the last one left
  await client.getByRole('link', { name: /Next to review/ }).click();
  await client.locator('.post-view-gbp').waitFor();
  check((await client.locator('.frame-handle').textContent()) === 'NaturaMed' && (await client.locator('.frame-actions').count()) === 0, 'a Google post previews as a Google post, without the Instagram chrome');
  check((await client.locator('a.google-button').getAttribute('href')) === 'https://naturamed.org/thyroid' && (await client.locator('.button-line').textContent()).includes('Learn more opens https://naturamed.org/thyroid'), 'and shows its button and where it leads');
  await client.locator('.frame').scrollIntoViewIfNeeded();
  await shot(client, '08b-client-google-phone');
  await client.getByRole('button', { name: 'Approve', exact: true }).click();
  await client.locator('.decision.is-approved').waitFor();
  if (mailPort) check((await nextEmail((m) => /approved "November Google post.*\(round finished\)/.test(m.subject || ''), 'the last approval')).text.includes('Everything is reviewed: 3 approved, 1 with edits requested'), 'the last decision of a round says the round is finished');
  await client.getByRole('link', { name: /All caught up/ }).click();
  await client.getByRole('heading', { name: /All reviewed/ }).waitFor();
  await shot(client, '09-client-done-phone', { fullPage: true });
  await client.getByRole('tab', { name: 'Profile grid' }).click();
  await client.locator('.profile-tile').nth(2).waitFor();
  await shot(client, '10-client-grid-phone', { fullPage: true });

  s = await state(phone);
  const t = s.batches[0].posts.map((p) => p.status).sort().join(',');
  check(t === 'approved,approved,approved,changes', 'statuses saved: three approved, one with edits requested');
  const carousel = s.batches[0].posts.find((p) => p.type === 'carousel');
  const request = carousel.notes.find((n) => n.kind === 'changes');
  check(request.media_id === carousel.media[2].id && request.caption_suggestion.includes('walking buddy'), 'the edit request kept its slide and its caption suggestion');

  // ----- desktop views for the client -----
  const desk = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2, storageState: await phone.storageState() });
  const wide = await desk.newPage();
  await wide.goto(BASE);
  await wide.getByRole('tab', { name: 'Posts' }).click();
  await wide.locator('.post-card').nth(2).waitFor();
  await shot(wide, '11-client-home-desktop', { fullPage: true });
  await wide.locator('.cal-day').nth(3).locator('.cal-post').click();
  await wide.locator('.post-view .reel').waitFor();
  check(await wide.locator('.post-meta .pillar-chip', { hasText: 'Clear answers' }).isVisible(), 'a calendar tile opens its post, which shows the pillar');
  await wide.goto(`${BASE}/#/post/${carousel.id}`);
  await wide.locator('.post-view').waitFor();
  await wide.getByRole('button', { name: 'Slide 3', exact: true }).click();
  await wide.locator('.carousel-counter', { hasText: '3 / 5' }).waitFor();
  await shot(wide, '12-client-carousel-desktop');
  await wide.goto(`${BASE}/#/post/${reel.id}`);
  await wide.locator('.reel').waitFor();
  await wide.locator('.anchor-chip').click();
  await shot(wide, '13-client-reel-desktop');
  await desk.close();

  // ----- team: act on the feedback and send a revision -----
  console.log('Team: apply the feedback and send version 2');
  const emailsBeforeTeam = emails.length;
  await admin.goto(`${BASE}/#/post/${carousel.id}`);
  await admin.getByRole('button', { name: 'Use this caption' }).click();
  await admin.getByText('Caption updated.').waitFor();
  await shot(admin, '14-team-feedback');
  await admin.getByRole('link', { name: 'Edit and send revision' }).click();
  await admin.getByRole('heading', { name: 'Edit post' }).waitFor();
  await admin.getByRole('button', { name: 'Remove Image' }).nth(2).click();
  await admin.locator('#file-input').setInputFiles(fx.revised);
  await admin.locator('.file-row').nth(4).waitFor();
  await admin.getByRole('button', { name: 'Move slide 5 earlier' }).click();
  await admin.getByRole('button', { name: 'Move slide 4 earlier' }).click();
  await admin.getByLabel(/What changed/).fill('Slide 3 now uses your wording, and the caption has your edit.');
  await admin.getByRole('button', { name: 'Save changes' }).click();
  await admin.locator('.post-view').waitFor({ timeout: 60000 });
  await admin.getByText('Version 2', { exact: true }).waitFor();

  s = await state(team);
  const v2 = s.batches[0].posts.find((p) => p.id === carousel.id);
  check(v2.version === 2 && v2.status === 'pending', 'revision sent: version 2, ready for review again');
  check(v2.media.length === 5 && v2.media[2].id !== carousel.media[2].id && v2.media[3].id === carousel.media[3].id, 'the replaced slide sits in position 3');
  check(v2.caption.includes('walking buddy'), 'the suggested caption was applied');
  check(v2.notes.filter((n) => n.kind !== 'version').every((n) => n.resolved), 'earlier notes were settled by the revision');
  check((await team.request.get(`${BASE}${carousel.media[2].url}`)).status() === 404, 'the replaced file was deleted from storage');

  // swap the reel's cover on an existing post
  await admin.goto(`${BASE}/#/post/${reel.id}/edit`);
  await admin.locator('.cover-row', { hasText: 'Uploaded' }).waitFor();
  await shot(admin, '16-team-reel-editor', { fullPage: true });
  await admin.locator('.cover-row').getByRole('button', { name: 'Change cover' }).click().catch(() => {});
  await admin.locator('input[type=file]').nth(1).setInputFiles(fx.cover2);
  await admin.locator('.cover-row', { hasText: 'crash-reel-cover-v2.jpg' }).waitFor();
  await admin.getByRole('button', { name: 'Save changes' }).click();
  await admin.locator('.post-view .reel').waitFor({ timeout: 60000 });
  s = await state(team);
  const reel2 = s.batches[0].posts.find((p) => p.id === reel.id);
  check(reel2.media[0].id === reel.media[0].id && reel2.media[0].custom_cover && reel2.media[0].poster !== reel.media[0].poster, 'the cover can be replaced later without re-uploading the video');
  check((await team.request.get(`${BASE}${reel.media[0].poster}`)).status() === 404, 'the old cover was deleted from storage');

  await client.goto(`${BASE}/#/post/${carousel.id}`);
  await client.getByText('Revised and ready for another look').waitFor({ state: 'attached' });
  await client.locator('.note-divider').scrollIntoViewIfNeeded();
  await shot(client, '15-client-revision-phone');

  if (mailPort) {
    await new Promise((r) => setTimeout(r, 1500));
    check(emails.length === emailsBeforeTeam, "the team's own actions send no emails");
    await admin.goto(`${BASE}/#/`);
    await admin.getByText('Email alerts are on.').waitFor();
    await shot(admin, '17-team-home-alerts');
    await admin.getByRole('button', { name: 'Send a test email' }).click();
    await admin.getByText(/Test email sent to 1 address/).waitFor();
    check((await nextEmail((m) => m.subject === 'Test from the NaturaMed review portal', 'the test email')).text.includes('Email alerts are working.'), 'the team can send themselves a test email');
    check((await phone.request.post(`${BASE}/api/notify/test`, { headers: { origin: BASE } })).status() === 403, 'the client cannot trigger emails');
  }

  // ----- a written draft: rewrite paragraphs in place, long notes -----
  console.log('Client: edit the text of a written draft');
  const post = (ctx, path, data) => ctx.request.post(`${BASE}/api/${path}`, { data, headers: { origin: BASE } });
  const DRAFT_HTML = [
    '<h2>Hormone care near Winter Park</h2>',
    '<p>NaturaMed is a functional medicine clinic in Maitland, just up the road from <a href="https://example.com/">Winter Park</a>.</p>',
    '<h3>Getting here</h3>',
    '<p>Take US 17-92 north into Maitland.</p>',
    '<ul><li>Park on the side facing the street</li><li>Use the stairs in the middle</li></ul>',
    '<table><tbody><tr><td><p>Title tag</p></td><td><p>Functional medicine near Winter Park</p></td></tr></tbody></table>',
    '<p>Questions before your first visit? Call or email us.</p>',
  ].join('');
  const draftRound = (await (await post(team, 'batches', { title: 'December drafts' })).json()).id;
  const draftId = (await (await post(team, 'posts', { batch_id: draftRound, type: 'doc', title: 'Winter Park location page', doc: { kind: 'location', html: DRAFT_HTML, words: 60 } })).json()).id;
  await team.request.patch(`${BASE}/api/posts/${draftId}`, { data: { hidden: false }, headers: { origin: BASE } });
  await team.request.patch(`${BASE}/api/batches/${draftRound}`, { data: { status: 'shared' }, headers: { origin: BASE } });
  const draftOf = async (ctx) => (await state(ctx)).batches.find((b) => b.id === draftRound).posts.find((p) => p.id === draftId);
  check((await draftOf(phone)).doc.html.includes('Getting here'), 'a written draft reaches the client with its text');

  await client.goto(`${BASE}/#/post/${draftId}`);
  await client.getByRole('button', { name: 'Edit the text' }).click();
  await client.locator('.doc-edit-area').first().waitFor();
  check((await client.locator('.doc-edit-area').count()) === 4, 'Edit the text turns each paragraph and list into a box');
  check((await client.locator('.doc-edit h2, .doc-edit h3, .doc-edit table').count()) === 3, 'headings and tables stay as they are');
  check((await client.locator('.doc-edit-area').nth(2).inputValue()) === 'Park on the side facing the street\nUse the stairs in the middle', 'a list is one box with a line per point');
  await client.locator('.doc-edit-area').nth(1).fill('From Winter Park, take US 17-92 (Orlando Avenue) north into Maitland.');
  await client.locator('.doc-edit-area').nth(2).fill('Park on the side facing the street\nUse the stairs in the middle\nGo down the left hallway to Suite 205');
  await client.locator('.doc-edit-area').nth(3).fill('Questions before your first visit?   Call or email us.');
  await client.getByText('2 paragraphs changed.').waitFor();
  check(true, 'only real changes are counted, not extra spaces');
  await shot(client, '18-client-edit-text-phone');

  await client.reload();
  await client.getByRole('button', { name: /Keep editing the text \(2 unsent\)/ }).click();
  check((await client.locator('.doc-edit-area').nth(1).inputValue()).startsWith('From Winter Park'), 'unsent edits are kept on the device across a refresh');
  await client.locator('.doc-edit-field.is-changed').nth(1).getByRole('button', { name: 'Put the original back' }).click();
  await client.getByText('1 paragraph changed.').waitFor();
  await client.locator('.doc-edit-area').nth(2).fill('Park on the side facing the street\nUse the stairs in the middle\nGo down the left hallway to Suite 205');
  await client.getByRole('button', { name: 'Send my edits' }).click();
  await client.getByLabel('Anything else that should change').fill('The first heading could mention Maitland too.');
  await shot(client, '19-client-send-edits-phone');
  await client.getByRole('button', { name: 'Send to Tysen' }).click();
  await client.locator('.decision.is-changes').waitFor();
  let draft = await draftOf(team);
  const sent = draft.notes.find((n) => n.kind === 'changes');
  check(draft.status === 'changes' && sent.edits.length === 2 && sent.body.includes('Maitland too'), 'the rewritten paragraphs are saved with the request');
  check(sent.edits[0].i === 3 && sent.edits[0].under === 'Getting here' && sent.edits[0].was === 'Take US 17-92 north into Maitland.' && sent.edits[0].now.startsWith('From Winter Park'), 'each one carries its heading and the wording before and after');
  check(sent.edits[1].now.split('\n').length === 3, 'a rewritten list keeps one point per line');
  if (mailPort) {
    const mail = await nextEmail((m) => /rewrote 2 paragraphs in "Winter Park location page"/.test(m.subject || ''), 'the rewritten paragraphs');
    check(mail.text.includes('Rewrote, under "Getting here": Was: Take US 17-92 north into Maitland.') && mail.text.includes('Now: From Winter Park, take US 17-92'), 'the email lists each rewritten paragraph, before and after');
  }
  await client.locator('.note-rewrites summary').click();
  await client.locator('.rewrite').nth(1).waitFor();
  await shot(client, '20-client-rewrites-phone');

  await admin.goto(`${BASE}/#/post/${draftId}`);
  await admin.locator('.rewrite').nth(1).waitFor();
  check((await admin.locator('.rewrite-now').first().innerText()).includes('From Winter Park'), 'the team sees the wording before and after in the notes');
  await admin.locator('.rewrite').first().getByRole('button', { name: 'Show in the draft' }).click();
  await admin.locator('.doc-body > .is-flash').waitFor();
  await shot(admin, '21-team-rewrites');

  // taking the request back puts the edits back on the device as unsent
  await client.getByRole('button', { name: 'Undo' }).click();
  await client.getByRole('button', { name: /Keep editing the text \(2 unsent\)/ }).waitFor();
  draft = await draftOf(team);
  check(draft.status === 'pending' && draft.notes.every((n) => !n.edits.length) && draft.notes.some((n) => n.kind === 'note' && n.body.includes('Maitland too')), 'taking the request back returns the edits to the device and keeps the note');

  // long notes
  const longNote = 'Please rework this section. '.repeat(600).trim();
  check((await post(phone, `posts/${draftId}/notes`, { body: longNote })).status() === 200 && longNote.length > 16000, 'a note can run to 20,000 characters');
  check((await post(phone, `posts/${draftId}/notes`, { body: 'x'.repeat(20001) })).status() === 400, 'and no further');
  check((await post(phone, `posts/${draftId}/decision`, { decision: 'changes', edits: [{ i: 1, under: '', was: 'Same', now: 'Same' }] })).status() === 400, 'edits that change nothing are not a request');
  check((await post(phone, `posts/${carousel.id}/decision`, { decision: 'changes', edits: [{ i: 1, under: '', was: 'One', now: 'Two' }] })).status() === 400, 'only a written draft takes rewritten paragraphs');
  await client.getByRole('button', { name: 'Request edits' }).click();
  await client.getByRole('textbox', { name: 'What should change' }).fill('Half a thought about the intro');
  await client.reload();
  await client.getByRole('button', { name: 'Request edits' }).click();
  check((await client.getByRole('textbox', { name: 'What should change' }).inputValue()) === 'Half a thought about the intro', 'an unsent note is kept on the device too');
  await client.keyboard.press('Escape');

  // ----- signing in from the growth report -----
  if (vars.PORTAL_LINK_SECRET) {
    console.log('Client: arrive from the growth report without the passcode');
    const { createHmac, randomBytes } = await import('node:crypto');
    const link = (secret, seconds = 120) => {
      const expires = Math.floor(Date.now() / 1000) + seconds;
      const nonce = randomBytes(16).toString('hex');
      return `${BASE}/sso?t=${expires}.${nonce}.${createHmac('sha256', secret).update(`nm-portal-handoff:${expires}.${nonce}`).digest('hex')}`;
    };
    const arrive = async (url) => {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto(url);
      await page.locator('.topbar, .login').first().waitFor();
      const me = await ctx.request.get(`${BASE}/api/me`);
      const out = { status: me.status(), role: me.status() === 200 ? (await me.json()).role : null, url: page.url() };
      await ctx.close();
      return out;
    };
    const good = link(vars.PORTAL_LINK_SECRET);
    const first = await arrive(good);
    check(first.role === 'client' && !first.url.includes('sso'), 'a signed link from the report opens the portal as the reviewer, no passcode');
    check((await arrive(good)).status === 401, 'the same link does not work a second time');
    check((await arrive(link('not-the-shared-secret-0123456789'))).status === 401, 'a link signed with another secret is refused');
    check((await arrive(link(vars.PORTAL_LINK_SECRET, -5))).status === 401, 'an expired link is refused');
    check((await arrive(link(vars.PORTAL_LINK_SECRET, 3600))).status === 401, 'so is one that claims to last an hour');
    await admin.goto(link(vars.PORTAL_LINK_SECRET));
    await admin.locator('.topbar').waitFor();
    check((await (await team.request.get(`${BASE}/api/me`)).json()).role === 'admin', 'the team stays signed in as the team when following a link');
  }

  await team.close();
  await phone.close();
  console.log(`\nAll ${passed} checks passed.`);
} finally {
  mailbox.close();
  await browser.close();
}
