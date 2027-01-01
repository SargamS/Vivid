# VIVID account syncing and desktop notifications

## Coding profiles (website/backend only)

Users connect public usernames in Settings. The backend stores a normalized profile snapshot and refreshes linked accounts every 2 hours (the scheduler checks every 30 minutes). Manual sync is available from Save Profile. No Chrome extension or coding-platform password is required.

Profile snapshots include only fields exposed by the source: display name, profile URL, avatar, rating/max rating, rank, solved totals/difficulty breakdown, contest count, badges, reputation and contribution points. Missing values remain null; VIVID does not invent profile statistics.

Current adapter coverage:

| Platform | Profile source | Problem-level activity | Limitations |
|---|---|---|---|
| Codeforces | Official public API | Latest 1,000 submissions | Submission history is recent-only; contest participation is inferred from submissions. |
| LeetCode | Public, undocumented GraphQL | Latest 20 accepted submissions | Undocumented endpoint can change; aggregate profile stats are available. |
| CodeChef | Community public-profile stats service | Not currently available | Aggregate profile/rating only; third-party service availability is not guaranteed. |
| AtCoder | Public rating history + AtCoder Problems API | Paginated public submissions (bounded to 50,000 per sync) | Community-maintained API; contest activity inferred from submissions and matched to VIVID contest URLs. |
| GeeksforGeeks | Community profile/stats service | Public solved-problem list where returned | No trustworthy submission timestamps in the current source; progress can match catalogue problems by slug. |
| HackerRank | Community public-profile stats service | Recent submissions where returned and parseable | Third-party source and recent activity only; schema can change. |
| Topcoder | Public Topcoder Member API | Not currently available | Profile/rating fields only; Topcoder problem archive is separate from member submissions. |
| Code360 | Public profile-page structured data (JSON-LD / Next data) | Not currently available | Depends on profile page exposing public structured data; no session/private endpoints used. |

A profile can sync successfully even when a platform does not expose individual submissions. Settings shows profile sync time, profile errors and the separate problem-history/contest-detection capability. `profile_data`, `profile_sync_at` and `profile_sync_error` are stored on `platform_accounts`.

Problem progress is marked only when an accepted/solved record can be matched to a VIVID problem catalogue entry. Aggregate solved counts are never used to mark individual POTDs as solved. Contest participation is inferred from public submissions only (currently Codeforces and AtCoder where a contest can be matched); it is not official attendance and cannot detect participation without a public submission.

The database migration is `backend/drizzle/0005_platform_profile_sync.sql`. It is included in the Drizzle journal and runs through the existing Render `npm run db:migrate` build step.

## Desktop notifications

The website registers `frontend/public/sw.js`, requests browser permission from a user click, creates a Web Push subscription and sends it to the backend. The backend queues Web Push deliveries using VAPID and processes them through the scheduler. The Settings page includes a test-notification action.

Required Render environment variables:

- `ENABLE_SCHEDULER=true`
- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT=mailto:vivid.7lemon@gmail.com`

The private VAPID key must remain server-side. The browser tab can be closed after subscription; the browser itself generally must remain running and system notification permission must remain enabled. OS/browser battery-saving modes and notification settings can still suppress delivery.

**Important for the current Render Free service:** Render spins a free web service down after 15 minutes without inbound traffic. When it sleeps, its in-process scheduler also stops, so queued reminders cannot be delivered on time. To keep the scheduler active without upgrading, create a free monitor/cron request at [cron-job.org](https://cron-job.org/) every 10 minutes:

- URL: `https://vivid-46cm.onrender.com/internal/jobs/tick`
- Method: `POST`
- Header: `x-cron-secret: <the exact CRON_SECRET value from Render>`
- Body: empty

The endpoint is already implemented and validates the secret. Keep `ENABLE_SCHEDULER=true`. Never share the secret publicly. A paid, always-on Render service is the more reliable production option. If cron-job.org misses a request, the free service may sleep and notifications can be delayed until it wakes again.

Existing jobs create contest alerts, POTD reminders, user reminders and announcement notifications. `deliveries` records queue state, attempts and errors; expired push subscriptions are removed after 404/410 responses. The endpoint `POST /api/v1/notifications/push/test` queues a test notification for the signed-in user's registered devices.

## Deployment and verification

1. Replace the listed source files and add the migration.
2. Push to the repository; Render's configured build runs TypeScript compilation, migrations and seed.
3. Confirm the Render environment contains VAPID keys and `ENABLE_SCHEDULER=true`.
4. In VIVID Settings, connect one or more public handles and save. Review each profile's sync time/error and available data.
5. Configure the cron ping above if the backend is still on Render Free.
6. In Settings → Notifications, enable desktop notifications and click **Send test notification**.
7. Create a test reminder or wait for a scheduled contest/POTD alert; close the VIVID tab and verify delivery while the browser remains running.

Do not describe all eight platforms as having complete submission history: all eight have a backend profile adapter, but problem-level history and contest participation vary by the public data each platform exposes. Third-party community APIs and undocumented endpoints may change or become unavailable.


## Eight-platform profile sync clarification (2027-01-02)

All eight supported handles now resolve to a backend profile adapter: LeetCode, Codeforces, CodeChef, AtCoder, GeeksforGeeks, HackerRank, Topcoder and Code360. The sync service resolves profile and submission adapters independently, so a separate activity source can be added without changing profile retrieval.

Profile snapshots are not the same as complete submission history. Individual accepted-problem tracking remains limited to platforms exposing a public submission source. GFG now uses its current public profile/stats routes and the public practice submissions POST endpoint (`/api/v1/user/problems/submissions/`) rather than the legacy `/solved-problems` path. CodeChef, Topcoder and Code360 profile snapshots do not imply that every historical submission is publicly retrievable. HackerRank activity may be incomplete for some accounts.

The automated test asserts that each of the eight platform slugs has a configured profile adapter. A full TypeScript build and live upstream account tests still need to be run in the deployment environment; this workspace could not finish dependency installation, so no clean build is claimed.


## Account sync correction (2027-01-02)

- GFG individual submissions are grouped by difficulty under `result`; the parser now recursively extracts only identifiable problem records (`slug`/problem URL plus a problem title) and reads `user_subtime`.
- CodeChef profile lookup uses the documented community endpoint path `/profile/{handle}`.
- HackerRank heatmap/profile data is not an individual accepted-submission feed, so it is not advertised as problem-level solve sync.
- `/platform-accounts/status` returns linked accounts with per-platform capabilities. Updating a handle clears stale profile and sync state.
- Profile sync and individual submission sync are reported separately; unsupported activity feeds are labelled `not_exposed`, not falsely successful.
- Profile snapshots are available for all eight platforms when their public source responds. Individual problem matching remains available only where a public submission feed exists and matches VIVID's catalogue.
