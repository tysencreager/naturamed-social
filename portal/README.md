# NaturaMed content review portal

A private page where Karolina reviews each month's social posts (reels, carousels and static posts),
approves them or asks for edits, and where Tysen uploads the content and sends revisions.

It runs on Cloudflare: Pages serves the site, R2 stores the images and video, D1 stores the posts and notes.
There is no build step. Everything in `public/` is served as it is.

> This folder is the one thing in `naturamed-social` that deploys. The rest of the repo is still content only.

## What it does

**For Karolina (client passcode)**

- One link, one passcode, works on her phone. No account to create.
- Each post is shown in a feed-style frame: swipe a carousel, play a reel, read the caption underneath.
- **Approve** or **Request edits** on every post. On a phone the two buttons stay pinned to the bottom of the screen.
- Notes can be pinned to a specific slide or to a moment in a reel. Pinned moments show as dots on the
  scrub bar, and tapping a note jumps back to that slide or second.
- She can rewrite the caption herself and send it as a suggestion.
- A progress bar shows what is left, and a "Profile grid" view shows how the posts sit together.
- A calendar strip shows the posts on the days they are planned, and a "What we post about, and why"
  section explains the content pillars. Both are read only for her.

**For Tysen (team passcode)**

- Create a review round (usually one a month), add posts, then share the round when it is ready.
- Upload by drag and drop. Reels upload in chunks with a progress bar, so large files are fine (up to 1 GB).
  Reels take a designed cover image alongside the video; without one, a frame from the video is used.
- See every note in one place, mark notes done, and apply a suggested caption with one click.
- Send a revised version: the post goes back to "ready for review" as version 2, and earlier notes are settled.
- Set the content pillars once (start from a drafted set or write your own), then tag each post with one.
- "Copy invite" writes the text message for you.
- Optional: get a ping (Zapier, Slack, email through a webhook) whenever Karolina approves or leaves a note.

## Set it up on Cloudflare (about 15 minutes, once)

You need a Cloudflare account. The free plan covers this portal. R2 may ask you to add a payment
method before it turns on, even though normal use stays inside the free allowance (10 GB of storage,
no download fees).

Menu names below are as of November 2026. Cloudflare moves things around now and then, so if a label
is slightly different, look for the closest match.

1. **Create the database.** In the Cloudflare dashboard, open D1 (under storage and databases) and create a database. Name it
   `naturamed-portal`. Leave it empty; the portal creates its own tables the first time it runs.
2. **Create the bucket.** R2 > Create bucket. Name it `naturamed-portal-media`. Keep it private
   (the default). Do not turn on public access.
3. **Create the Pages project.** Workers & Pages > Create application > Pages > Connect to Git.
   Pick the `naturamed-social` repo, then:
   - Production branch: `main`
   - Build command: leave blank (if Cloudflare insists on one, use `exit 0`)
   - Build output directory: `public`
   - Root directory (advanced): `portal`
   - Save and Deploy. The first deploy will show a "setup" screen. That is expected.
4. **Connect storage.** In the Pages project: Settings > Bindings > Add.
   - D1 database: variable name `DB`, database `naturamed-portal`
   - R2 bucket: variable name `MEDIA`, bucket `naturamed-portal-media`
5. **Add the passcodes.** Settings > Variables and Secrets > Add. Choose "Encrypt" for each one.

   | Name | What to enter |
   | --- | --- |
   | `CLIENT_PASSCODE` | Karolina's passcode. Something easy to type on a phone, for example three words with dashes. |
   | `ADMIN_PASSCODE` | Your passcode. Make it longer, four words or more. It must differ from hers. |
   | `SESSION_SECRET` | A long random string, 32 characters or more. A password generator works. Nobody types this. |
   | `CLIENT_NAME` | Optional, not secret. `Karolina`. Used in notification messages. |
   | `NOTIFY_WEBHOOK_URL` | Optional. A Zapier "Catch Hook" or Slack webhook URL. See "Notifications" below. |

   Passcodes are not case sensitive. If the settings page shows separate Production and Preview
   tabs, add the bindings and secrets to Production (and to Preview only if you want preview links to work).
6. **Redeploy.** Open the Deployments tab and retry the latest deployment (or push any commit).
   Bindings and secrets only apply to new deployments.
7. **Open the site** (the `something.pages.dev` address) and sign in with your team passcode.
   If anything is missing, the page lists exactly which setting it still needs.
8. **Optional: a nicer address.** In the Pages project: Custom domains > Set up a domain, for example
   `review.naturamed.org`. Add the domain here first, then add the CNAME it shows you.

After this, every push to `main` that touches `portal/` redeploys the site on its own.

## Each month

1. Sign in with the team passcode. **New round**, for example "December 2026". Add a note for
   Karolina and a review-by date if you like.
2. **Add post** for each piece. Pick the format, drop in the files, paste the caption exactly as it will
   be posted, set the planned date.
   - Carousel: 2 to 20 slides. Use the arrows to reorder.
   - Reel: one video. MP4 (H.264) plays everywhere. MOV usually works in Safari but may not in Chrome.
     Add the cover image at the same time (choose or drop both together, or use "Add cover").
     Karolina gets a Video / Cover switch so she can look at the cover on its own.
   - Static: one image. iPhone HEIC photos need exporting as JPG first.
   - Give each post a planned date and a content pillar. Posts with dates appear on the calendar strip,
     one row per week, Monday to Sunday.
3. **Share with Karolina**, then **Copy invite** and text or email it to her. Send the passcode
   separately the first time. She stays signed in for 30 days.
4. When she asks for edits: open the post, **Edit and send revision**, swap the files or fix the
   caption, say what changed, save. She sees "Revised, ready for review".
5. Approved posts are yours to schedule. The portal does not post anything.

## Notifications (optional)

Set `NOTIFY_WEBHOOK_URL` and the portal sends a small JSON message whenever Karolina approves a post,
requests edits or leaves a note. It never fires for your own actions.

```json
{
  "event": "changes_requested",
  "text": "Karolina requested edits on \"How much water do you actually need?\": Swap the second photo.",
  "post": { "id": "…", "title": "…", "type": "carousel", "version": 1 },
  "note": { "body": "…", "timecode": null, "caption_suggestion": null },
  "url": "https://your-portal/#/post/…"
}
```

In Zapier: Webhooks by Zapier > Catch Hook as the trigger, then email or text yourself the `text` and
`url` fields. A Slack incoming webhook works without Zapier, because Slack reads the `text` field.

## Privacy and safety

- Nothing is public. Every page, image and video needs a passcode, and search engines are told not to index it.
- The client passcode can only view shared rounds, decide and leave notes. Uploading, editing and
  deleting need the team passcode.
- Eight wrong passcodes from one address lock sign-in for 15 minutes.
- Changing a passcode in Cloudflare (then redeploying) signs out everyone who used the old one.
- Same rules as the rest of this repo: no patient information in anything you upload. Video lives in
  R2, never in git.

## Run it on your own computer

```bash
cd portal
```

```bash
npm install
```

```bash
cp .dev.vars.example .dev.vars
```

```bash
npm run dev
```

Open http://localhost:8788. The passcodes are in `.dev.vars`. Local data lives in `.wrangler/` and
never touches the real site.

`npm test` (with the dev server running) drives a real browser through the whole loop: upload a
carousel, a reel and a static post, share, review on a phone-sized screen, send a revision. It needs
Playwright (`npm i -D playwright`) and ffmpeg, and it clears local rounds before it starts, so only
run it against localhost. The sample slides it creates are generated on the fly and marked SAMPLE.

## How it is put together

```
portal/
  public/                 the site itself (plain HTML, CSS and JavaScript modules)
    assets/js/config.js   names and labels (client, team, handle). Edit to reuse for another client.
    assets/styles.css     brand tokens from the NaturaMed Brand Guide
    assets/brand/         logo files, copied unchanged from the Brand Guide
    assets/fonts/         Playfair Display and Inter (SIL Open Font License), served locally
    _headers              security headers
  functions/              Cloudflare Pages Functions: thin entry points
  server/
    api.js                rounds, posts, notes, decisions, chunked uploads
    media.js              streams files from R2 with byte ranges (needed for video on iPhone)
    auth.js               passcodes, signed session cookie, sign-in throttle
    pillars.js            content pillars, and the drafted starting set
    types.js              accepted file types
    schema.js             database tables, created automatically
  scripts/smoke-test.mjs  the end-to-end check
```

Limits worth knowing: images up to 30 MB, video up to 1 GB, 20 files per post. Cloudflare's free plan
allows 100,000 requests to the API a day, far more than a review portal uses.
