# Bulk Circuit — Gilbert + Scottsdale flyer route app

Shows, right now, which Scottsdale area and/or Gilbert zone has bulk-trash
collection live or in its early-placement "scouting window," with candidate
destinations and one-tap Google Maps drive links. Installs to your iPhone
home screen as a PWA and pushes a notification once a day so you don't have
to remember to check.

## What's here

- `public/index.html` — the app itself (combined multi-city view).
- `public/schedule.js` — the date-math logic (shared by the browser and the
  server-side cron job, so there's one source of truth).
- `public/pickup-schedule-data.json` — the schedule + destination data.
  Confirmed through Dec 2026; anything past that is a best-effort projection
  and gets a `PROJECTED` flag in the UI.
- `public/manifest.json`, `public/sw.js`, `public/icons/` — PWA install +
  push notification plumbing.
- `api/send-notification.js` — serverless function, triggered daily by
  Vercel Cron, that computes today's status and sends the push.
- `vercel.json` — cron schedule: `30 12 * * *` UTC = **5:30 AM Phoenix time**
  (Arizona doesn't observe DST, so this offset is fixed year-round — no
  adjustment needed twice a year).

## One-time setup

### 1. Push keys (already generated for you)

These are the VAPID keys used to authorize this app to send you push
notifications. They're already wired into `public/index.html` (public key)
and need to go into Vercel as env vars (private key):

```
VAPID_PUBLIC_KEY=BOKodG2dGG3TWk5d0iBh-1RUV6BSa4giJfM-7eeNXI6TsQZZu6lvWm8rm8ZjuPu5vS489XVXstlPUkHhtfPyPoo
VAPID_PRIVATE_KEY=Hf_aY9CW2eE_l0Bp6GhGvvXSDCKQ-pUBi_ukuAEEtQ0
```

Treat `VAPID_PRIVATE_KEY` like a password (don't commit it to git, don't post
it publicly) — it's what lets your server sign push messages as "you."

### 2. Deploy to Vercel

You don't need Node installed locally — Vercel builds in the cloud. Easiest
path:

1. Push this folder to a new GitHub repo.
2. Go to vercel.com → **Add New Project** → import that repo.
3. Before/after the first deploy, go to **Settings → Environment Variables**
   and add:
   - `VAPID_PUBLIC_KEY` = (value above)
   - `VAPID_PRIVATE_KEY` = (value above)
   - `VAPID_SUBJECT` = `mailto:austeeny29@gmail.com`
   - `CRON_SECRET` = any random string you make up (optional but recommended —
     stops randoms from hitting the send-notification URL and spamming you)
4. Deploy.

### 3. Install the PWA and subscribe (do this on your iPhone)

iOS only allows push notifications for **installed** PWAs, not for a page
open in a regular Safari tab.

1. Open your deployed URL in **Safari** on the iPhone.
2. Tap the Share icon → **Add to Home Screen**.
3. Open the app from the **home screen icon** (not from Safari).
4. Tap **Enable morning alert**, allow notifications when prompted.
5. A box pops up with a block of JSON (your push subscription) — tap
   **Copy**.
6. In the Vercel dashboard: **Settings → Environment Variables** → add
   `PUSH_SUBSCRIPTION`, paste the JSON as the value.
7. Redeploy (Vercel → Deployments → ⋯ → Redeploy) so the cron function can
   see the new env var.

This is a one-time step. You'd only repeat it if you ever reinstall the PWA
or the subscription otherwise expires.

### 4. Test it without waiting for 5:30 AM

Hit the endpoint manually:

```
curl -H "Authorization: Bearer <your CRON_SECRET>" https://<your-app>.vercel.app/api/send-notification
```

You should get a push on your phone and a JSON response describing what it
sent.

## Known gaps in the data (carried over from the original brief)

- Gilbert's Val Vista Lakes / Morrison Ranch zone assignment is inferred from
  a map screenshot, not live-tested (`"verified": false` in the JSON).
- Gilbert zones B, C, and D currently have **no destinations logged** —
  you'll see "no candidate destinations logged for this zone yet" when one
  of those is live. Add addresses + lat/lon to
  `public/pickup-schedule-data.json` as you scout them.
- Most non-primary Scottsdale destinations per area are alternates that
  haven't been individually re-verified (only one per area was tested
  against the city's lookup tool).
- Schedule data is hardcoded/confirmed only through Dec 2026. Past that,
  `schedule.js` projects forward using the known pattern rules (Scottsdale:
  nth-Monday with a Thanksgiving/Christmas shift for Area 1; Gilbert: 5-week
  round robin in fixed zone order D→E→A→B→C, skipping Thanksgiving/Christmas
  weeks) — flagged `PROJECTED` in the UI. Re-verify against the official
  lookup tools once each city publishes real 2027 dates, and update the
  `confirmed_dates_2026`-style arrays in the JSON (worth renaming the key
  once you add a real 2027 array).
