# VIVID development preview

The workspace opens on the populated dashboard. The VIVID logo opens the public landing page. From the account menu, sign out and choose **Demo admin** on the login screen to exercise the administration views.

## How preview data works

`src/vivid-service.ts` owns the typed preview domain, relative fixture dates, date/time utilities, and browser repository. The React workspace shares that state across the dashboard, detail pages, calendar, inbox, theme tools, and console. Browser storage is for a single development workspace; demo profiles are not genuine separate accounts or authorization boundaries. Use test data only. Sign-up does not store passwords. No requests are sent to a VIVID backend.

Contests, archived problems, progress, and users shown in the workspace are sample records; official platform links are provided separately. Local reminders are evaluated while VIVID is open. There is no background scheduling, push, email, native notification interception, or cross-device synchronization. The extension guide and preference controls do not imply that a browser extension has been installed, registered, released, or synced.

## Required for a live integration

No API base URL, authenticated service, OpenAPI document, supported extension adapter list, or official extension listing was attached. The browser repository and domain types are preview-specific, **not** assumptions about the production endpoints or schemas. To replace the preview:

- Supply API documentation, base URLs for each environment, and an authentication test environment. Implement actual sign-up, verification, password reset, OAuth if configured, session refresh and expiry, protected routes, role enforcement, and user-scoped data.
- Supply the contest and POTD provider contracts, registration URLs, archive scope, and synchronization semantics. Replace preview counts with contest, progress, and analytics responses.
- Supply contracts for bookmarks, notes, preferences, recurring events, reminder scheduling, quiet hours, notifications, delivery channels, and pagination. Put reminder execution on the backend and only use realtime if supported.
- Supply the theme schema, media upload policy, publication and moderation contracts, extension listing and developer packages if available, supported adapters, release versions, device registration/revocation, and authoritative synchronization status.
- Supply protected admin endpoints for users and roles, records and integrations, theme review and categories, releases and adapters, announcement delivery, and system metrics/logs. Client-side preview checks do not substitute for authorization.

This implementation runs in the supplied React/Vite/Tailwind workspace. The PDF’s Next.js App Router, shadcn/ui, TanStack Query, React Hook Form/Zod, Framer Motion, Lucide, and Recharts choices are not present; the preview uses responsive React views, native form validation, SVG artwork and charts, and CSS transitions. When connecting the existing backend, introduce the documented transport and a query cache with pagination, cancellation, retry/error states, and authoritative mutations rather than reusing the preview repository as a production service.
