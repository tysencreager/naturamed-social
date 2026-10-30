# naturamed-social

Social content for NaturaMed (Dr. Karolina Skrzypek, @naturasmed on Instagram, plus Facebook): static
posts and reel covers built as plain HTML and CSS, rendered to PNG with Playwright. The website lives in
the separate `NaturaMed` repo.

## Rules

- Social content only. No website files, and nothing in this repo deploys.
- Never commit video files or originals from the brand shoot. Video lives in the shared iCloud album
  "Natura"; full-size photos live in the Drive folder "Regular sized Photos."
- Never commit anything with patient information, including screenshots of labs, charts or messages.
- Exports are 1080 × 1350 PNGs (feed) or 1080 × 1920 (reel covers), rendered by `scripts/render.mjs`.
- Brand rules come from the NaturaMed Brand Guide (https://claude.ai/artifact/8XJqhWifThcWzZh597wGhy).

## Layout

```
brand/
  tokens.css        colors, type and layout tokens; loads the fonts from node_modules
  social.css        post components (frame, header, footer, list rows, chips, callouts, badge, CTA...)
  logos/            the real logo SVGs, copied unchanged from the site repo
photos/             approved source photos (web sizes only) and the site's photo notes
scripts/
  render.mjs        screenshots each .post in a batch to PNG, plus a contact sheet and grid preview
  crop.mjs          square crops (headshots) with sharp
posts/
  2026-11-test-drive/
    posts.html      every post in the batch, one <section class="post" id="..."> each
    img/            crops and frames made for this batch
    export/         the PNGs
docs/briefs/        the briefs each batch was built from
```

Each month gets its own folder under `posts/` (for example `posts/2026-12/`) and reuses `brand/`.

## Render

```bash
npm install
```

First time on a machine only, download Playwright's Chromium:

```bash
npx playwright install chromium
```

```bash
node scripts/render.mjs posts/2026-11-test-drive
```

Each `<section class="post" id="...">` becomes `export/<id>.png` at its CSS size. Add `data-grid` to the
posts that should appear in `_grid-preview.png` (the 3:4 profile grid crop). `_contact-sheet.png` shows
every post at 25%.

Before it writes anything, the script checks that every piece of text rendered in Playfair Display or
Inter from the local `@fontsource` files (no Georgia or system fallback) and that nothing is set below
20 px. It stops if either check fails.

To use a Chromium that's already installed instead, set `PLAYWRIGHT_CHROMIUM_PATH=/path/to/chrome`.

## Building a new batch

1. Copy the previous batch's `posts.html` into a new folder under `posts/` and replace the sections.
2. Use the components in `brand/social.css`; don't restyle them per post. Put one-off tweaks inline on the
   element so the shared CSS stays the same for every month.
3. Copy text into the HTML word for word from the brief. Mark anything still to come with
   `<span class="placeholder">[like this]</span>` so it shows a dashed amber outline.
4. Crop headshots with `node scripts/crop.mjs <src> <dest> <left> <top> <size> [outSize]` and check the
   result is centered and sharp.
5. Render, then check the contact sheet and grid preview before handing off.

Icons are inline SVG from Lucide (ISC license), drawn as a sprite at the top of `posts.html`.
