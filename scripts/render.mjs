// Render every <section class="post"> in a batch to PNG.
//
//   node scripts/render.mjs posts/2026-11-test-drive
//
// Writes into <batch>/export/:
//   <id>.png             one per post, at the post's CSS size (1080 × 1350 feed, 1080 × 1920 reel cover)
//   _contact-sheet.png   every post side by side at 25%, labeled
//   _grid-preview.png    posts marked data-grid, cropped to the 3:4 profile grid tile from the center
//
// Before writing anything it checks the page: every text element must render in Playfair Display
// or Inter (no Georgia or system fallback) and nothing may be set below 20 px. It stops on failure.

import { chromium } from "playwright";
import sharp from "sharp";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ALLOWED_FONTS = ["Playfair Display", "Inter"];
const MIN_FONT_PX = 20;

const batchArg = process.argv[2];
if (!batchArg) {
  console.error("Usage: node scripts/render.mjs <batch folder>, for example posts/2026-11-test-drive");
  process.exit(1);
}
const batchDir = path.resolve(batchArg);
const htmlPath = path.join(batchDir, "posts.html");
const exportDir = path.join(batchDir, "export");
if (!existsSync(htmlPath)) {
  console.error(`No posts.html in ${batchDir}`);
  process.exit(1);
}

const browser = await chromium.launch(
  // PLAYWRIGHT_CHROMIUM_PATH lets a machine point at a Chromium it already has.
  process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {}
);

try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 1500 }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
  await waitForAssets(page);

  await checkFonts(page);
  await checkTextSizes(page);

  await rm(exportDir, { recursive: true, force: true });
  await mkdir(exportDir, { recursive: true });

  const posts = await page.$$eval(".post", (els) =>
    els.map((el) => ({ id: el.id, grid: el.hasAttribute("data-grid") }))
  );
  if (posts.some((p) => !p.id)) throw new Error("Every .post needs an id; it becomes the file name.");

  const files = [];
  for (const { id, grid } of posts) {
    const el = page.locator(`#${id}`);
    const box = await el.boundingBox();
    const file = path.join(exportDir, `${id}.png`);
    await el.screenshot({ path: file, animations: "disabled" });

    const meta = await sharp(file).metadata();
    if (meta.width !== Math.round(box.width) || meta.height !== Math.round(box.height)) {
      throw new Error(`${id}.png is ${meta.width} × ${meta.height}, expected ${box.width} × ${box.height}`);
    }
    files.push({ id, file, grid, width: meta.width, height: meta.height });
    console.log(`  ${path.relative(ROOT, file)}  ${meta.width} × ${meta.height}`);
  }

  await contactSheet(page, files);
  await gridPreview(files.filter((f) => f.grid));
} finally {
  await browser.close();
}

// ---------------------------------------------------------------------------

async function waitForAssets(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((img) => img.decode().catch(() => {
      throw new Error(`Image failed to load: ${img.getAttribute("src")}`);
    })));
  });
}

// Ask Chromium which font files actually painted each text element.
async function checkFonts(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
  const { nodeIds } = await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: ".post *" });

  // familyName is the font file's full name ("Inter SemiBold"); isCustomFont means it came from
  // the @fontsource files rather than the system.
  const used = new Map();
  const bad = new Set();
  for (const nodeId of nodeIds) {
    const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
    for (const f of fonts) {
      used.set(f.familyName, (used.get(f.familyName) ?? 0) + f.glyphCount);
      if (!f.isCustomFont || !ALLOWED_FONTS.some((name) => f.familyName.startsWith(name))) {
        bad.add(`${f.familyName}${f.isCustomFont ? "" : " (system)"}`);
      }
    }
  }
  await cdp.detach();

  console.log(`Fonts used: ${[...used].map(([n, g]) => `${n} (${g} glyphs)`).join(", ")}`);
  if (bad.size) throw new Error(`Fallback fonts rendered: ${[...bad].join(", ")}`);
}

async function checkTextSizes(page) {
  const small = await page.$$eval(".post *", (els, min) => {
    const out = [];
    for (const el of els) {
      const hasText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
      if (!hasText) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size < min) out.push(`${el.closest(".post").id}: "${el.textContent.trim().slice(0, 40)}" at ${size}px`);
    }
    return out;
  }, MIN_FONT_PX);
  if (small.length) throw new Error(`Text below ${MIN_FONT_PX}px:\n  ${small.join("\n  ")}`);
}

// All posts side by side at 25%, each labeled with its id.
async function contactSheet(page, files) {
  const thumbs = await Promise.all(files.map(async (f) => {
    const w = Math.round(f.width / 4);
    const h = Math.round(f.height / 4);
    const buf = await sharp(f.file).resize(w, h, { kernel: "lanczos3" }).png().toBuffer();
    return { id: f.id, w, h, src: `data:image/png;base64,${buf.toString("base64")}` };
  }));

  const font = (weight) =>
    pathToFileURL(path.join(ROOT, `node_modules/@fontsource/inter/files/inter-latin-${weight}-normal.woff2`)).href;

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    @font-face { font-family: "Inter"; font-weight: 600; src: url("${font(600)}") format("woff2"); }
    * { margin: 0; box-sizing: border-box; }
    body { background: #FFFFFF; }
    .sheet { display: inline-flex; align-items: flex-start; gap: 24px; padding: 32px; background: #FFFFFF; }
    figure { display: flex; flex-direction: column; gap: 10px; }
    figcaption { font: 600 20px/1 "Inter", sans-serif; letter-spacing: 0.08em; color: #5C6669; }
    img { display: block; outline: 1px solid #A7B1B8; }
  </style></head><body><div class="sheet">
    ${thumbs.map((t) => `<figure><figcaption>${t.id}</figcaption><img src="${t.src}" width="${t.w}" height="${t.h}"></figure>`).join("")}
  </div></body></html>`;

  const tmp = path.join(tmpdir(), `naturamed-contact-${process.pid}.html`);
  await writeFile(tmp, html);
  try {
    await page.goto(pathToFileURL(tmp).href, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const file = path.join(exportDir, "_contact-sheet.png");
    await page.locator(".sheet").screenshot({ path: file });
    const meta = await sharp(file).metadata();
    console.log(`  ${path.relative(ROOT, file)}  ${meta.width} × ${meta.height}`);
  } finally {
    await rm(tmp, { force: true });
  }
}

// Instagram's profile grid shows feed posts as 3:4 tiles cut from the center: 1012 × 1350 of 1080 × 1350.
async function gridPreview(files) {
  if (!files.length) return;
  const GAP = 4;
  const tiles = await Promise.all(files.map(async (f) => {
    const tileW = Math.round((f.height * 3) / 4);
    const left = Math.floor((f.width - tileW) / 2);
    const input = await sharp(f.file).extract({ left, top: 0, width: tileW, height: f.height }).toBuffer();
    return { input, width: tileW, height: f.height };
  }));

  const width = tiles.reduce((sum, t) => sum + t.width, 0) + GAP * (tiles.length - 1);
  const height = Math.max(...tiles.map((t) => t.height));
  let x = 0;
  const composites = tiles.map((t) => {
    const c = { input: t.input, left: x, top: 0 };
    x += t.width + GAP;
    return c;
  });

  const file = path.join(exportDir, "_grid-preview.png");
  await sharp({ create: { width, height, channels: 3, background: "#FFFFFF" } })
    .composite(composites)
    .png()
    .toFile(file);
  console.log(`  ${path.relative(ROOT, file)}  ${width} × ${height}  (${files.map((f) => f.id).join(", ")})`);
}
