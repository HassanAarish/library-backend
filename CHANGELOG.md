# Changelog

All notable changes to the LibraryHub API. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[semantic versioning](https://semver.org) (see CONTRIBUTING.md › Versions and releases).

## [Unreleased]

### Fixed
- Someone could register a reader's email with their own password, keep that
  unverified sign-up alive by re-sending codes, and take the account once the
  real owner linked Google or Facebook to it. Now Google/Facebook sign-in takes
  an unverified account over and wipes its password, codes and 2FA; a password
  reset on an unverified account verifies it (the link proved the inbox) and
  wipes earlier codes and 2FA; and unverified accounts are removed after 24
  hours whatever codes are re-sent.
- Google or Facebook sign-in without its settings is now refused (503). Before,
  Google without `GOOGLE_CLIENT_ID` skipped the audience check and would accept
  a token minted for any app.
- A password change or reset now stops push notifications to the account's
  phones. It signs them all out, and a signed-out phone can't remove itself.
  The phones are removed once the change is saved, so a phone registering at
  that moment can't make the change fail.
- On Render every request looked like it came from Render's own internal address
  (10.x), so per-IP rate limits, the reader's network check and the activity logs
  couldn't tell readers apart. Requests arrive reader → Cloudflare → Render →
  app; `req.ip` now uses Cloudflare's `CF-Connecting-IP` when present, otherwise
  skips Render's internal hops and exactly one Cloudflare hop, so the reader's
  real address is used, for live-update (socket) flood logs too.
  `GET /admin/ip-check` (admin only) shows the address the server sees.
- A used or expired password-reset link now says so in plain words and points to
  “Forgot password”.

### Security
- `package-lock.json` is now committed, so every install (and Render) gets the
  tested versions. `npm audit` is clean: nodemon's `minimatch` is pinned to the
  fixed 11.x (development tool only).

### Added
- `/health` reports the server's uptime. Server start and stop (with its uptime) are
  recorded in the admin Logs page as `system.server.start` / `system.server.stop`.
- Deploying to Render: `render.yaml` Blueprint (see README › Deploying) and
  `scripts/make-admin.js` for the first admin account.
- `EMAIL_USER`: the SMTP login when it isn't the From address, so sending services
  such as Brevo or Resend work.
- Account deletion: `GET`/`POST /user/deletion`. Blocked while a rental, payment or
  refund is in progress; unused credits must be given up. The account closes at once
  (sessions end, `account:closed` socket event, email), signing in within 14 days
  cancels it, and an hourly job then anonymises it while keeping payment, rental,
  review and request records.
- Push notifications to the mobile app: `POST`/`DELETE /notification/devices` save
  and remove a phone's Expo push token, and every reader notification is also pushed
  (through Expo's push service) unless the reader turned push off. Push text never
  mentions payments or renting (Google Play rule). Optional `EXPO_ACCESS_TOKEN`.

### Changed
- A wrong current password on password change is now a 400 instead of a 401, so
  the website no longer signs the reader out for a typo.
- Reader anti-scraping limits now come from private environment variables, which
  are required in production.

## [0.1.0] - not yet released

The first version of the rebuilt API.

### Added
- **Security and activity logging:** request IDs, an audit log of admin and
  security actions, per-request logs (kept 90 days), rate limits, helmet, and
  environment checks at start-up.
- **Accounts:** email sign-up with one-time code, sign-in, Google and Facebook
  sign-in, two-step verification, password reset, profile and preferences,
  admin blocking (signs the user out everywhere at once).
- **Catalogue:** books with categories, draft/published/archived states, PDF
  upload with page count, Open Library lookup and cover import.
- **Reader:** page-by-page JPEGs watermarked with the reader's ID, access
  checked on every page, scraping detection flagged for admin review.
- **Rentals:** one copy per book with a queue, book now or up to 60 days
  ahead, one free 7-day extension, return early, unpaid holds released
  automatically.
- **Plans:** 3/5/10-book packages valid for a year, credit reminders.
- **Payments:** Easypaisa transfers with proof upload and admin review,
  refund requests and resolution, behind a provider interface for future
  gateways.
- **Book requests and category suggestions** with follow, admin status
  notes, fulfil and merge.
- **Notifications:** in-app inbox and live Socket.IO events (availability,
  notifications, account blocked), plus emails.
- **Admin:** dashboard stats (`GET /admin/stats`), user, payment, rental,
  request and log management.
- **SEO:** public sitemap of pages and published books (`GET /seo/sitemap.xml`).
- Validation on every endpoint (zod) and a Vitest suite against an in-memory
  MongoDB.

[Unreleased]: https://github.com/HassanAarish/library-backend/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/HassanAarish/library-backend/releases/tag/v0.1.0
