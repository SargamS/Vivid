# VIVID backend

REST API for the VIVID website and Chrome extension: Node 22, TypeScript, Express 5, PostgreSQL, Drizzle.
This repository has no website and no extension; it is the service both of them call.

## Run locally

```bash
npm ci
docker compose up -d                 # or point DATABASE_URL at any PostgreSQL 16
cp .env.example .env                 # set SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD
npm run build
node --env-file=.env dist/db/migrate.js
node --env-file=.env dist/db/seed.js
npm run dev
```

API docs: `http://localhost:4000/docs` (Swagger UI), raw spec at `/openapi.json` and `docs/openapi.json`.
Without SMTP or Brevo settings, development mode prints verification and reset links to the log.

Tests wipe the target database, so its name must end in `_test`:

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/vivid_test npm test
```

## Layout

| Path | Contents |
|---|---|
| `src/common` | route helper (validation, access levels, OpenAPI), errors, crypto, time, mail |
| `src/db`, `drizzle/` | schema, migrations, seed |
| `src/integrations` | platform adapters |
| `src/modules/*` | auth, users, platforms, contests, potd (problems, progress, streaks), dashboard, calendar (and reminders), notifications, themes (and studio), extension, admin, jobs |

## Conventions

- Base path `/api/v1`. Success: `{success:true,data,meta?}`. Failure: `{success:false,error:{code,message,details?}}`.
- Lists take `page` and `limit` (max 100).
- Auth: `Authorization: Bearer <token>` or the `vivid_session` HttpOnly cookie. Cookie writes need an allowed `Origin`.
- Roles: USER, ADMIN, SUPER_ADMIN. Roles, releases and system settings need SUPER_ADMIN.
- All timestamps are stored in UTC.

## What each platform integration does

| Platform | Contests | Problem catalogue | Solved sync |
|---|---|---|---|
| Codeforces | official API | official API | official API, public handle |
| AtCoder | CLIST (key) | AtCoder Problems (community) | AtCoder Problems |
| LeetCode | CLIST (key) | manual / user-added | manual |
| CodeChef | CLIST (key) | manual / user-added | manual |
| GeeksforGeeks | CLIST (key) | manual / user-added | manual |
| HackerRank | CLIST (key) | manual / user-added | manual |

- LeetCode is not scraped: its terms of service forbid crawling and scraping.
- "Problem of the day": no official POTD is fetched for any platform. VIVID picks a daily problem from the Codeforces and AtCoder catalogues and labels it `vivid_pick`. Admins can enter official POTDs (`PUT /admin/potd`), labelled `official`.
- **The adapters have not been run against the live services.** Tests use mocked responses. After deploying, run `sync-contests` and `sync-problems` from `POST /api/v1/admin/jobs/{name}/run` and check `GET /api/v1/admin/integrations`.
- Check the terms of CLIST, AtCoder Problems and Codeforces before public or commercial use. CLIST allows 10 requests per minute by default.

## Website to extension flow

1. A super admin uploads the extension zip (`POST /admin/releases`, multipart: `version`, `notes`, `file`; `manifest.json` at the zip root, Manifest V3, matching version), then publishes it.
2. The Themes tab calls `GET /extension/install-info` and renders the button, steps and SHA-256.
3. For public distribution, list the extension on the Chrome Web Store (one-time developer registration fee) and create a release with `webStoreUrl`. Chrome does not let a website install extensions silently; the zip route is "Load unpacked", for testing.
4. Signed-in website: `POST /extension/pairing-code` returns a 5-minute, single-use code.
5. Extension: `POST /extension/pair` `{code, installId, name, extensionVersion}` returns a device token.

## Contract for the extension

- `GET /extension/sync?version=x.y.z` with `If-None-Match` returns themes (global and per platform), custom themes, preferences and the platform registry, or `304`. Cache the body for offline use.
- `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/read`. Show no native alert while `quietNow` is true.
- `POST /notifications/connected` relays notifications seen on a supported site. Off until the user enables `connectedNotifications`.
- Web Push: `GET /notifications/push/public-key`, then `POST /notifications/push/subscriptions`.
- Apply only the token fields in `GET /themes/studio/schema`. Never execute anything from a theme.
- Set `EXTENSION_IDS` so CORS allows the extension. Store only the device token; no server keys.

## Behaviour worth knowing

- Contest alerts use `contestOffsets` (minutes before; default 1440, 60, 15). After downtime only the closest passed offset is sent.
- Quiet hours delay push and email. A contest alert that would arrive after the start is dropped.
- A public theme returns to review when edited, and is hidden from other users until approved.
- Google Calendar: subscribe to the URL from `POST /calendar/feed` ("Other calendars" > "From URL"). Google refreshes subscriptions on its own schedule, so it is not suitable for last-minute alerts.
- Uploads and release zips live in PostgreSQL, because free hosts have temporary disks. Watch database size.

## Deploy on free tiers

1. **Database (Supabase):** create a project and use the *session pooler* connection string. For TLS verification download the project's CA certificate and append `?sslmode=verify-full&sslrootcert=/path/to/ca.crt`. RLS is enabled with no policies, so Supabase's public API keys cannot read VIVID tables.
2. **API (Render):** deploy with `render.yaml`. Set the unfilled variables. Add `SUPERADMIN_*` for the first build, then remove them.
3. **Email:** Render's free web services block SMTP ports 25, 465 and 587. Set `BREVO_API_KEY` and a verified `MAIL_FROM` sender.
4. **Scheduling:** free instances sleep when idle. Add `API_URL` and `CRON_SECRET` as GitHub Actions secrets for `.github/workflows/cron.yml`, or use an external cron service for steadier timing. Reminders are only as punctual as this trigger.
5. **Web Push:** `npx web-push generate-vapid-keys`.

Free-tier limits change; check each provider before relying on them. Run one API instance: rate limits are held in memory.

## Checklist

### Implemented (covered by automated tests or a local boot)
- [x] Registration, login, logout, email verification, password reset, password change, sessions, account deletion, roles, suspension
- [x] Contests, problems, VIVID daily pick, progress, bookmarks, notes, streaks, dashboard
- [x] Calendar month/week/day, personal and recurring events, reminders, contest alerts, .ics export/import/feed
- [x] Notification history, unread counts, grouping, retries, duplicate prevention, announcements
- [x] 60 theme presets in 10 categories, studio CRUD, versions, sharing, review, import/export, image uploads, previews, favourites, popular, recent
- [x] Releases, checksummed download, version check, pairing, device revocation, sync with ETag
- [x] Admin APIs, audit log, database-locked jobs, cron trigger, OpenAPI

### Written but not verified against a real external service
- [ ] Codeforces, CLIST and AtCoder Problems adapters
- [ ] SMTP and Brevo email, Web Push delivery, Google sign-in
- [ ] Deployment files (Dockerfile, render.yaml, GitHub workflows)

### Not built
- [ ] Google Calendar two-way API sync (only the subscription feed)
- [ ] Gmail and WhatsApp Web integrations. WhatsApp Web has no official API for this; Gmail's API needs OAuth scopes with Google's app review. Native desktop notifications cannot be intercepted.
- [ ] Changing the account email address, and two-factor authentication
- [ ] The website and the Chrome extension themselves

### External setup you need to do
- [ ] Supabase project, API host, email provider and verified sender
- [ ] CLIST API key, VAPID keys, optional Google OAuth client ID
- [ ] Build the extension, upload a release, register on the Chrome Web Store
