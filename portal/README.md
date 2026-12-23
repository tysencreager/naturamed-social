# NaturaMed content review portal

A private page where Karolina reviews each month's social posts (reels, carousels and static posts),
approves them or asks for edits, and where Tysen uploads the content and sends revisions.

It runs on Cloudflare: Pages serves the site, R2 stores the images and video, D1 stores the posts and notes.
There is no build step. Everything in `public/` is served as it is.

> This folder is the one thing in `naturamed-social` that deploys. The rest of the repo is still content only.

## What it does

**For Karolina (client passcode)**

- Reviews Instagram and Facebook posts, the monthly Google Business Profile posts, and written drafts
  (blog posts and location pages) in one place.

- One link, one passcode, works on her phone. No account to create.
- Each post is shown in a feed-style frame: swipe a carousel, play a reel, read the caption underneath.
- **Approve** or **Request edits** on every post. On a phone the two buttons stay pinned to the bottom of the screen.
- Notes can be pinned to a specific slide or to a moment in a reel. Pinned moments show as dots on the
  scrub bar, and tapping a note jumps back to that slide or second.
- She can rewrite the caption herself and send it as a suggestion.
- On a written draft, **Edit the text** turns each paragraph into a box she can rewrite in place (a list
  is one box with a line per point). Headings and tables stay as they are. Only the paragraphs she
  changed are sent, each with the wording before and after, and she can add a note as well.
- A note can run to 20,000 characters. An unsent note, and unsent edits to a draft, are kept in her
  browser, so a refresh or a closed tab does not lose them.
- From the growth report she arrives already signed in (see "Signing in from the growth report").
- A progress bar shows what is left, and a "Profile grid" view shows how the posts sit together.
- A calendar strip shows the posts on the days they are planned, and a "Pillars" section explains
  the content pillars. Both are read only for her.

**For Tysen (team passcode)**

- Create a review round (usually one a month), add posts, then share the round when it is ready.
- Upload by drag and drop. Reels upload in chunks with a progress bar, so large files are fine (up to 1 GB).
  Reels take a designed cover image alongside the video; without one, a frame from the video is used.
- See every note in one place, mark notes done, and apply a suggested caption with one click.
- Send a revised version: the post goes back to "ready for review" as version 2, and earlier notes are settled.
- Set the content pillars once (start from a drafted set or write your own), then tag each post with one.
- "Copy invite" writes the text message for you.
- Get an email whenever Karolina approves a post, requests edits or leaves a note (see "Email alerts").
- Once a post is approved, mark it **Scheduled** or **Posted** (**Published** for a written draft) with
  one click on the post. Only the team sees these marks; Karolina keeps seeing "Approved". Each round and
  the rounds list show how many approved posts are still to schedule, scheduled and posted.
- If Karolina reopens a marked post, asks for edits on it, or you send a revised version, the post shows
  "Check the scheduler" (or "Check the live post") until you clear the mark or mark the new version.
  Her alert email for that post says it was marked, so you know to update or pause it.
- Upload a written draft (a Word file or a PDF) for a blog post or location page. A Word file is shown as a
  readable page; Karolina can select a sentence and quote it in a note. Content pillars, the calendar and
  the profile grid only cover the social and Google posts, so a round of drafts shows none of them.
- Paragraphs Karolina rewrote show under her note as Was and Now, with the heading each one sits under,
  a link that jumps to it in the draft and a button that copies the new wording. The alert email lists
  them too. If she takes the request back, the edits return to her browser as unsent.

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
   | `RESEND_API_KEY`, `NOTIFY_EMAIL_TO` | Optional. Turn on email alerts. See "Email alerts" below. |
   | `PORTAL_LINK_SECRET` | Optional. Lets the growth report sign Karolina in. See "Signing in from the growth report". |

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
   - Google post: for the Google Business Profile posts. One photo, the post text (up to 1,500
     characters) and, if you want one, a button (Book, Learn more, Sign up or Call now) with its link.
     Karolina sees it as a Google post and can check where the button goes.
   - Written draft: for a blog post or location page. Pick what it is, then drop in the Word file
     (from Google Docs: File > Download > Microsoft Word) or a PDF. A Word file is read in the browser
     and shown as a page, with headings, lists, links and tables; images show as "[Image]", and the
     original file stays downloadable. The post name fills in from the first heading. The planned
     date is when it goes live.
   - Give each social or Google post a planned date and a content pillar. Posts with dates appear on the
     calendar strip, one row per week, Monday to Sunday. Drafts have no pillar and stay off the calendar.
3. **Share with Karolina**, then **Copy invite** and text or email it to her. Send the passcode
   separately the first time. She stays signed in for 30 days.
4. When she asks for edits: open the post, **Edit and send revision**, swap the files or fix the
   caption, say what changed, save. She sees "Revised, ready for review".
5. Approved posts are yours to schedule. The portal does not post anything. When a post is in the
   scheduler, open it and choose **Mark scheduled**; when it is live, **Mark posted**. Karolina never
   sees these marks.

## Email alerts

The portal can email you whenever Karolina approves a post, requests edits or leaves a note. Each
email has her note, which slide or second of video it is about, any caption she suggested, how much
of the round is left, and a link straight to the post. Your own actions never send email.

It sends through [Resend](https://resend.com), which is free at this volume (100 emails a day).

**Quick setup (emails go to you only), about 5 minutes**

1. Create a Resend account using the email address where you want the alerts.
2. In Resend, open **API keys**, choose **Create API Key**, pick **Sending access**, and copy the
   key. It is shown only once.
3. In Cloudflare, open the Pages project: Settings > Variables and Secrets > Add.
   - `RESEND_API_KEY`: paste the key. Choose "Encrypt".
   - `NOTIFY_EMAIL_TO`: the same email address you used for Resend.
4. Redeploy (Deployments tab, retry the latest deployment).
5. Sign in to the portal with the team passcode. The "Review rounds" page shows "Email alerts are
   on". Press **Send a test email**. The first one may land in spam: mark it "not spam".

With this setup Resend only delivers to the address that owns the Resend account. That is enough
for alerts to yourself.

**To alert more people (for example a teammate)**

1. In Resend, open **Domains**, choose **Add Domain**, and enter a subdomain you do not use for
   anything else, for example `notify.elevategrowth.solutions`.
2. Resend shows a few DNS records on the domain's **Records** tab. Add each one in Cloudflare under
   DNS for `elevategrowth.solutions`, exactly as shown. If any of them is a CNAME, set it to
   "DNS only" (grey cloud). These records are on the subdomain, so your normal email is not affected.
3. Wait for Resend to show the domain as verified (usually minutes).
4. In Cloudflare, add `NOTIFY_EMAIL_FROM`, for example
   `NaturaMed Review <portal@notify.elevategrowth.solutions>`, and put every recipient in
   `NOTIFY_EMAIL_TO`, separated by commas. Redeploy, then send a test email.

If the test fails, the portal shows the reason Resend gave.

**Other alert channels (optional)**

Set `NOTIFY_WEBHOOK_URL` to a Zapier "Catch Hook" or a Slack incoming webhook and the portal also
sends a small JSON message for the same events (`event`, `text`, `post`, `note`, `url`). Slack reads
the `text` field directly.

## Signing in from the growth report

Karolina is already signed in to the growth report, so its "Review this month's content" button can
bring her here without the passcode screen.

1. Make one long random string, 32 characters or more (a password generator works). Nobody types it.
2. Add it as a secret named `PORTAL_LINK_SECRET` on **both** Cloudflare Pages projects: this portal
   and the growth report. The value must be exactly the same in both.
3. Redeploy both projects.

How it works: the report's button goes to the report's own `/review` address, which checks she is
signed in there, then sends her to this portal's `/sso` address with a signed link. The link works
once, for two minutes, and only ever opens the reviewer's view, never the team's. If you are signed
in here with the team passcode when you follow it, you stay signed in as the team.

Without the secret, or if the link is old or does not check out, the portal opens on the passcode
screen as before, so nothing breaks while this is being set up. Worth knowing: once this is on,
anyone who has the report password can open the reviewer's view of the portal.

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
    assets/js/docx.js     reads a Word file into simple HTML, and shows that HTML safely
    assets/js/rewrite.js  "Edit the text": rewrite a draft's paragraphs in place
    assets/styles.css     brand tokens from the NaturaMed Brand Guide, matched to the growth report
    assets/brand/         logo files, copied unchanged from the Brand Guide
    assets/fonts/         Playfair Display and Inter (SIL Open Font License), served locally
    _headers              security headers
  functions/              Cloudflare Pages Functions: thin entry points
  server/
    api.js                rounds, posts, notes, decisions, chunked uploads
    media.js              streams files from R2 with byte ranges (needed for video on iPhone)
    auth.js               passcodes, signed session cookie, sign-in throttle
    sso.js                the signed sign-in link from the growth report
    notify.js             email alerts and the optional webhook
    pillars.js            content pillars, and the drafted starting set
    types.js              accepted file types
    schema.js             database tables, created automatically
  scripts/smoke-test.mjs  the end-to-end check
```

Limits worth knowing: images, Word files and PDFs up to 30 MB, video up to 1 GB, 20 files per post. A draft's
converted text is kept up to about 600,000 characters (a long article is around 60,000). A note holds up to
20,000 characters, one rewritten paragraph up to 6,000, and one request up to 150 rewritten paragraphs. Cloudflare's free plan
allows 100,000 requests to the API a day, far more than a review portal uses.
