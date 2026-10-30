# NaturaMed social test drive: static posts brief (for Claude Code)

- **Status:** Draft 2, October 30, 2026 (moved to its own repo). Owner: Tysen (EGS).
- **Repo:** `naturamed-social` (new and empty). It holds NaturaMed's social content only. The website stays in
  the `NaturaMed` repo, and nothing here deploys anywhere.
- **What it's for:** two free "test drive" static posts for Dr. Karolina Skrzypek's Instagram (@naturasmed) and
  Facebook: a 7-slide carousel on water intake and a single-image post on iodine. Two reels ship alongside
  them (edited separately); their covers are an optional extra in section 7.
- **Brand source:** the "NaturaMed Brand Guide" design system
  (https://claude.ai/artifact/8XJqhWifThcWzZh597wGhy). Everything you need from it is repeated in sections
  2 to 4, so you don't need to open it.
- **Copy:** final draft, in sections 5 and 6. Use it word for word. Karolina still approves the medical claims
  before anything is posted.

**Before you start (Tysen):** upload this file to the new repo at `docs/briefs/social-test-drive-statics.md`
(on GitHub: Add file, then Upload files), or paste it into Claude Code directly.

**Kickoff prompt for Claude Code** (Tysen pastes this in the `naturamed-social` repo):

> This repo is new. Read `docs/briefs/social-test-drive-statics.md`. Do section 0 first (set up the repo and
> copy the brand files from the NaturaMed site repo), then build and export the posts the brief describes.
> Ask me before deciding anything the brief leaves open, and finish with the acceptance checklist in section 9.

---

## 0. Set up the repo

### Layout

```
naturamed-social/
  README.md                     what this repo is, the rules below, how to render
  package.json                  playwright, sharp, @fontsource/playfair-display, @fontsource/inter
  .gitignore                    node_modules/, .DS_Store, *.mp4, *.mov, *.m4v
  brand/
    tokens.css                  section 2, shared by every month
    social.css                  section 4 components, shared by every month
    logos/                      copied from the site repo (below)
  photos/                       approved source photos (below)
  scripts/
    render.mjs                  screenshots each .post to PNG
  posts/
    2026-11-test-drive/
      posts.html                every post in this batch
      img/                      crops and frames made for this batch
      export/                   the PNGs
  docs/
    briefs/social-test-drive-statics.md
```

Each future month gets its own folder under `posts/` (for example `posts/2026-12/`) and reuses `brand/`.

### Files to copy from the NaturaMed site repo

Source: `github.com/tysencreager/NaturaMed`, branch `main`. Copy these files as they are (don't redraw,
re-export or rename the logos):

| From the site repo | To this repo |
| --- | --- |
| `public/assets/brand/naturamed-logo-sky.svg` | `brand/logos/naturamed-logo-sky.svg` |
| `public/assets/brand/naturamed-logo-white.svg` | `brand/logos/naturamed-logo-white.svg` |
| `public/assets/brand/naturamed-monogram-sky.svg` | `brand/logos/naturamed-monogram-sky.svg` |
| `public/assets/img/home/hero-1600.webp` | `photos/hero-1600.webp` |
| `scripts/photos/generated.json` | `photos/site-photos.json` (for the photo notes and alt text only) |

If you can't reach the site repo, stop and ask Tysen to add these files. Don't make stand-ins.

### Rules (put these in `README.md`)

- Social content only. No website files, and nothing in this repo deploys.
- Never commit video files or originals from the brand shoot. Video lives in the shared iCloud album
  "Natura"; full-size photos live in the Drive folder "Regular sized Photos."
- Never commit anything with patient information, including screenshots of labs, charts or messages.
- Exports are 1080 × 1350 PNGs (feed) or 1080 × 1920 (reel covers), rendered by `scripts/render.mjs`.
- Brand rules come from the NaturaMed Brand Guide (link above).

## 1. What to build

| # | Path | What it is |
| --- | --- | --- |
| 1 | `brand/tokens.css` | The tokens in section 2. |
| 2 | `brand/social.css` | The components in section 4. Write it to be reused every month. |
| 3 | `posts/2026-11-test-drive/posts.html` | Every post as its own `<section class="post" id="...">`, 1080 × 1350. Links both CSS files. |
| 4 | `scripts/render.mjs` | Playwright script that screenshots each `.post` to PNG. Takes the batch folder as an argument. |
| 5 | `posts/2026-11-test-drive/export/` | The PNGs (section 8), a contact sheet and a grid preview. |

Build rules:

- Plain HTML and CSS. No framework, no JavaScript in `posts.html` beyond what rendering needs.
- Load fonts from the local `@fontsource/playfair-display` and `@fontsource/inter` files in `node_modules`, not
  Google Fonts, so renders don't depend on the network. Weights: Playfair 400, 600, 400 italic; Inter 400,
  500, 600. Wait for `document.fonts.ready` before each screenshot.
- Render at `deviceScaleFactor: 1` with a 1080 × 1350 element, so each PNG is exactly 1080 × 1350.

## 2. Tokens

Put these in `brand/tokens.css`.

```css
:root {
  /* Color */
  --cloud: #F0ECDE;          /* default post ground (warm cream) */
  --white: #FFFFFF;          /* pills, panels */
  --graphite: #444F52;       /* headlines, body text */
  --graphite-deep: #343D40;  /* dark grounds */
  --deep: #466A7E;           /* italic accent, eyebrows, badges, CTA ground */
  --muted: #5C6669;          /* header row, footer, disclaimer */
  --glacier: #D7E4EA;        /* highlight, chips, icon wells */
  --ice: #DDEAE4;            /* alternate soft panel */
  --sky: #7A99AC;            /* logo and decoration only, never text on light grounds */
  --steel: #A7B1B8;          /* hairline rules, decoration only */

  /* Type */
  --serif: "Playfair Display", Georgia, serif;
  --sans: "Inter", system-ui, sans-serif;

  /* Layout (1080 × 1350 canvas) */
  --mx: 88px;   /* left and right margin */
  --my: 72px;   /* top and bottom margin */
  --r-chip: 12px;
  --r-card: 24px;
  --r-pill: 999px;
}
```

Contrast (WCAG 2.1, checked): Graphite on Cloud 7.14; Deep on Cloud 4.90; Muted on Cloud 4.99; Graphite on
Glacier 6.51; Cloud on Deep 4.90; White on Deep 5.80; Glacier on Deep 4.46 (large text only); Sky on Cloud
2.54 (never text); Steel on Cloud 1.85 (never text).

## 3. Type

| Element | Font | Size | Notes |
| --- | --- | --- | --- |
| Cover headline | Playfair 600 | 104 px | Line height 1.0, letter spacing -0.015em, Graphite. |
| Slide headline | Playfair 600 | 88 to 92 px | Line height 1.04, letter spacing -0.015em. |
| Italic accent | Playfair 400 italic | inherit | Deep (Glacier on the Deep slide). The words in `*asterisks*` in sections 5 and 6. |
| Subhead | Playfair 400 | 46 px | Cover only. |
| Big number | Playfair 600 | 240 to 280 px | Deep, `font-variant-numeric: lining-nums` (Playfair defaults to old-style figures). Unit in Inter 600 at about 72 px. |
| Eyebrow | Inter 600 | 24 px | Uppercase, letter spacing 0.16em, Deep. |
| Body | Inter 400 | 36 to 38 px | Line height 1.4, Graphite. |
| List row | Inter 500 | 36 px | Line height 1.3. |
| Chip | Inter 500 | 30 px | Glacier pill, Graphite text, bold part Inter 600. |
| Header row, footer URL | Inter 600 | 20 to 21 px | Uppercase, letter spacing 0.16em, Muted. |
| Disclaimer, source | Inter 400 | 22 px | Muted. |

Nothing smaller than 20 px anywhere. On a phone the post shows at about a third of its size.

## 4. Components

Build these once in `brand/social.css`; every post uses them.

- **Post frame:** 1080 × 1350, Cloud ground, `position: relative`, `overflow: hidden`.
- **Header row:** at `top: var(--my)`, `left/right: var(--mx)`. `NATURAMED.ORG` left; slide counter
  (`02 / 07`) or topic (`THYROID BASICS`) right.
- **Footer:** at `bottom: 60px`. A 2 px Steel rule, then the logo left (`brand/logos/naturamed-logo-sky.svg`,
  40 px tall, width from the 766.94 × 216.89 viewBox) and `NATURAMED.ORG · MAITLAND, FL` right, then the
  disclaimer line: "Educational only, not medical advice. Talk with your provider." Use the logo as `<img>`.
- **Eyebrow + headline + block:** content starts at `top: 190px`. 24 px from eyebrow to headline, 56 to
  64 px from headline to block.
- **List row:** an 88 px Glacier circle (icon well) with a 44 px line icon inside (2 px stroke, Deep, round
  caps; Lucide-style inline SVG, `aria-hidden`), 28 px gap, then the text. 32 px between rows.
- **Chip:** Glacier, `--r-pill`, padding 16 px 28 px.
- **Callout:** Glacier panel, `--r-card`, padding 32 px 40 px, Inter 400 34 px.
- **Number badge:** 200 px Deep circle, Cloud numerals (Playfair 600, 64 px, lining figures) over a tiny
  uppercase label (Inter 600 18 px, letter spacing 0.12em, Glacier).
- **Credential pill:** White, `--r-pill`, padding 16 px 28 px, Inter 600 20 px, letter spacing 0.14em,
  uppercase, Graphite: `DR. KAROLINA SKRZYPEK, MD · MAITLAND, FL`.
- **Swipe cue:** `SWIPE` and a 72 px thin arrow, Inter 600 22 px, letter spacing 0.16em, Deep.
- **CTA variant:** Deep ground, Cloud text, Glacier italic accent and rule, white logo
  (`brand/logos/naturamed-logo-white.svg`), disclaimer in Glacier.

Look and feel: calm, spacious, quietly premium. One idea per slide. No gradients, no drop shadows on text,
no stock icons with fills, no emoji on the graphics.

## 5. Post A: carousel, "How much water do you actually need?" (7 slides)

Placeholders stay in `[brackets]`; show them with a dashed amber outline so they're easy to spot.

### A1. Cover (`water-01`)

*Layout: photo panel full-bleed across the top 700 px. Credential pill bottom left on the photo (88 px from
the left, 32 px above the panel's bottom edge). No header row on this slide. Below the panel on Cloud: the
headline at `top: 764px`, the subhead under it, the swipe cue bottom left and the Sky logo bottom right. No
disclaimer on the cover.*

- Photo: `photos/hero-1600.webp` (Dr. Skrzypek in a white coat in an exam room). It's a 2:3 portrait, so it
  crops hard into a 1080 × 700 band: start at `object-position: 50% 24%` and check that her face and shoulders
  sit in the band with headroom. If the crop looks cramped, ask Tysen for a landscape original from the Drive
  folder "Regular sized Photos."
- Headline: How much water do you *actually* need?
- Subhead: It depends on your day.
- Swipe cue: SWIPE →

### A2. The baseline (`water-02`)

- Header: NATURAMED.ORG | 02 / 07
- Eyebrow: THE STARTING POINT
- Headline: Start with the *baseline.*
- Big number: **11.5** with unit **cups**
- Line under the number (Inter 500, 36 px): of total water a day for most women (about 2.7 L)
- Body: That counts everything: water, tea, coffee, soup, even fruit and vegetables.
- Callout: Food covers about 20%, so the drinking part is closer to 9 cups.
- Source line above the footer rule (Inter 400, 22 px, Muted): Source: National Academies of Sciences,
  Engineering, and Medicine. Men: about 15.5 cups (3.7 L).

### A3. Then adjust (`water-03`)

- Header: NATURAMED.ORG | 03 / 07
- Eyebrow: THEN ADJUST
- Headline: Some days *ask for more.*
- List (icon, text):
  - drop: You worked out or sweated a lot
  - sun: It's hot and humid (hello, Central Florida)
  - thermometer: You have a fever, vomiting or diarrhea
  - heart: You're pregnant or breastfeeding (about 3 L and 3.8 L total a day)

### A4. After a workout (`water-04`)

*Number badge top right, level with the eyebrow.*

- Header: NATURAMED.ORG | 04 / 07
- Eyebrow: AFTER A SWEATY WORKOUT
- Headline: Weigh in, then *top up.*
- Badge: **2-3** over the label CUPS PER LB
- Body: Step on the scale before and after. For every pound you lose, drink about 2 to 3 cups (16 to 24 oz)
  over the next few hours.
- Callout: Long, sweaty session? Add a salty snack or an electrolyte drink, not just plain water.

### A5. Check the signs (`water-05`)

- Header: NATURAMED.ORG | 05 / 07
- Eyebrow: CHECK THE SIGNS
- Headline: You may *need more* if you notice:
- List (icon, text), tighter rows (24 px gap, 76 px wells) so five fit:
  - drop: Dark yellow urine
  - clock: Peeing less often than usual
  - cup: Thirst or a dry mouth
  - battery-low: A headache or fatigue
  - waves or a simple "dizzy" swirl: Feeling lightheaded when you stand
- Callout: Aim for pale yellow. B vitamins can turn urine bright yellow, so color isn't the whole story.

### A6. More isn't better (`water-06`)

*Text-led slide. Optionally an Ice panel behind the two paragraphs.*

- Header: NATURAMED.ORG | 06 / 07
- Eyebrow: ONE MORE THING
- Headline: More isn't *always better.*
- Body paragraph 1: Drinking far more than you need, especially during long endurance events, can dilute the
  sodium in your blood.
- Body paragraph 2: If you have heart or kidney concerns, or take medicines that affect fluid, your number may
  be different. Ask your provider.

### A7. Close (`water-07`, CTA variant)

*Deep ground. Header row in Glacier. Two action rows with 72 px Cloud-outline icon wells.*

- Header: NATURAMED.ORG | 07 / 07
- Headline (Cloud): Your day, *your number.* (accent in Glacier)
- Body (Cloud, Inter 400 38 px): Hydration is one small piece of how we look at energy, digestion and
  hormones at NaturaMed.
- Action row 1 (bookmark icon): Save this for the next hot day
- Action row 2 (paper-plane icon): Share it with your workout buddy
- Footer: white logo left, `NATURAMED.ORG · MAITLAND, FL` right (Glacier), disclaimer in Glacier.

## 6. Post B: single image, "How much iodine do you need in a day?" (`iodine-01`)

*Layout follows the NumberPost template: header row, headline, big number, chips, facts under a Steel rule,
then a footer row with her headshot.*

- Header: NATURAMED.ORG | THYROID BASICS
- Headline: How much iodine do you *need* in a day?
- Big number: **150** with unit **mcg**
- Qualifier (Inter 500, 38 px): for most adults
- Chips: Pregnant: **220 mcg** | Breastfeeding: **290 mcg**
- Facts (Inter 400, 34 px, 20 px apart, under a 2 px Steel rule):
  - Iodized salt, dairy, eggs and seafood are the main food sources.
  - Sea, kosher and pink salts usually aren't iodized.
  - Kelp and high-dose iodine supplements can push you too high.
- Footer row: a 96 px round headshot of Dr. Skrzypek, then "Dr. Karolina Skrzypek, MD, MBA, ABOIM" (Inter
  600, 22 px) over "Educational only, not medical advice. Source: NIH Office of Dietary Supplements." (Inter
  400, 20 px, Muted), then the Sky logo on the right.
- Headshot: crop a square around her face from `photos/hero-1600.webp` (her face sits around 50% across,
  20 to 30% down). Save the crop as `posts/2026-11-test-drive/img/karolina-headshot.webp` (400 × 400) with
  `sharp`, then show it at 96 px. Check that it's centered on her face and not soft.

## 7. Optional: reel covers (1080 × 1920)

Build these only if Tysen has dropped the frames into `posts/2026-11-test-drive/img/`. Otherwise skip and
mention it in your summary.

| File | Frame | Hook headline |
| --- | --- | --- |
| `reel-iron-cover` | `iron-frame.jpg` (a still from Karolina's new iron video) | Your ferritin is low. *Now what?* |
| `reel-crash-cover` | `crash-frame.jpg` (a still from the July 2 clip) | Is your 2 p.m. crash *normal?* |

*Layout: the frame full-bleed (`object-fit: cover`). A Cloud panel, `--r-card` corners, 904 px wide, centered
horizontally with its center at y = 960, holding the eyebrow `DR. KAROLINA SKRZYPEK, MD` and the headline at
96 px. Keep all text between y = 300 and y = 1500 so it survives Instagram's 3:4 grid crop and the reel
interface.*

## 8. Export

All paths are inside `posts/2026-11-test-drive/export/`.

- `water-01.png` to `water-07.png`, and `iodine-01.png`: 1080 × 1350, sRGB PNG.
- `_contact-sheet.png`: all eight side by side at 25%, labeled.
- `_grid-preview.png`: `water-01` and `iodine-01` cropped to 3:4 from the center (1012 × 1350) and shown side
  by side, to check how they sit in the profile grid.
- Optional: `reel-iron-cover.png` and `reel-crash-cover.png`, 1080 × 1920.
- Run with something like `npm install && node scripts/render.mjs posts/2026-11-test-drive`.

## 9. Acceptance checklist

- [ ] Section 0 is done: layout in place, `README.md` and `.gitignore` written, logos and photo copied from the
      site repo unchanged.
- [ ] Every PNG is exactly the size in section 8.
- [ ] Fonts are Playfair Display and Inter in every render (no Georgia or system fallbacks). Zoom in on a
      headline to check.
- [ ] Big numbers use lining figures.
- [ ] Nothing important within 88 px of the left or right edge, or 60 px of the top or bottom.
- [ ] No text below 20 px. Body text is Graphite or Muted, never Sky, Steel or Deep below 56 px on Glacier.
- [ ] Copy matches sections 5 and 6 exactly: no added words, no em dashes, no exclamation marks.
- [ ] None of these words appear: cure, fix, reverse, heal, guarantee, telehealth, online, virtual, free.
- [ ] No supplement or product brand names anywhere.
- [ ] The disclaimer is on every slide except the cover, and on the single image.
- [ ] Logos are the real SVGs in `brand/logos/`, never retyped or redrawn, with clear space around them.
- [ ] The cover photo crop keeps her face whole and in the upper part of the band; the headshot is sharp.
- [ ] `grep -n "\[" posts/2026-11-test-drive/posts.html` lists any placeholders left; include the list in your
      summary.
- [ ] No video files, brand-shoot originals or patient information committed.
- [ ] Commit to `main`, push, and report the export paths.

## 10. Out of scope

- Captions, hashtags and posting (Tysen handles these; they're in the test-drive plan).
- Editing the reels.
- Canva files or any other format.
- Any change to the NaturaMed site repo (read-only for this job).
