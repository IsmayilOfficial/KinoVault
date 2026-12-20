# KinoVault — Private Home Cinema Streaming Platform

> 🚀 **Live App URL:** [https://kinovault-2667.ai.studio/](https://kinovault-2667.ai.studio/)

**KinoVault** is a Netflix-inspired home cinema streaming web application built with a defense-in-depth security architecture, multi-profile parental controls, signed short-lived media streaming licenses, and fast category/search browsing.

The repository includes two complete, aligned implementations:
1. **Live Web Application (React + TypeScript + Express + Vite)** — Hosted live at [https://kinovault-2667.ai.studio/](https://kinovault-2667.ai.studio/) and runs locally on port `3000` with generated 720p H.264 cinema streams and atomic JSON persistence.
2. **PHP 8.2+ & MySQL 8 Reference Backend (`/php`)** — Production-structured PHP controllers, PDO prepared statements, MySQL `FULLTEXT` search schema, Argon2id hashing, and HLS AES-128 key delivery.

---

## Table of Contents

- [Video Walkthrough](#video-walkthrough)
- [Screenshots](#screenshots)
- [Core Features](#core-features)
- [Repository Structure](#repository-structure)
- [Security & Basic DRM Architecture](#security--basic-drm-architecture)
- [Quick Start (Node.js + React Live App)](#quick-start-nodejs--react-live-app)
- [Deploying the PHP 8.2+ / MySQL 8 Backend](#deploying-the-php-82--mysql-8-backend)
- [API Reference](#api-reference)
- [Pushing This Repository to GitHub](#pushing-this-repository-to-github)

---

## Video Walkthrough

A 23-second guided walkthrough covering authentication, multi-profile maturity gates, the hero showcase, title details, signed-license video playback, multi-facet catalog browsing, Admin Studio cover preview & live search highlighting, user issue triage, and the library activity log with visual diffs.

[![KinoVault App Walkthrough](./docs/media/kinovault-walkthrough.gif)](./docs/media/kinovault-walkthrough.mp4)

> **HD Video:** [Play or download `kinovault-walkthrough.mp4` (1280×720 H.264, ~1.0 MB)](./docs/media/kinovault-walkthrough.mp4)

---

## Screenshots

### Streaming & Viewer Experience

| Sign In & Demo Household | Multi-Profile Selector ("Who's Watching?") |
| :---: | :---: |
| ![Sign In & Demo Household](./docs/screenshots/01-auth-gate.png) | ![Who's Watching Profile Gate](./docs/screenshots/02-profile-gate.png) |
| **Featured Hero & Curated Rows** | **Title Details, Notes & Report Issue** |
| ![Featured Hero Showcase](./docs/screenshots/03-home-showcase.png) | ![Title Detail Modal](./docs/screenshots/04-title-detail.png) |
| **Signed-License Video Player & Watermark** | **Multi-Facet Browse Catalog & Shortcuts** |
| ![Custom Video Player](./docs/screenshots/05-video-player.png) | ![Multi-Facet Browse Catalog](./docs/screenshots/06-browse-catalog.png) |

### Admin Studio CMS, Support & Activity Log

| Live Cover Preview & Search Highlighting | User Issues & Feedback Inbox |
| :---: | :---: |
| ![Admin Studio Media Library](./docs/screenshots/07-admin-media-studio.png) | ![Admin Studio User Issues](./docs/screenshots/08-admin-issues.png) |

![Admin Studio Activity Log](./docs/screenshots/09-admin-activity-log.png)
*Library Activity Log tracking additions, metadata updates, cover image swaps, uploads, and deletions with timestamps, copyable account IDs, before/after cover previews, and changed-field diffs.*

---

## Core Features

### 1. Streaming Interface & Custom Video Player
- **Featured Hero Showcase** with multi-stop contrast scrims, unboxed cinema metadata, and one-click resume/play.
- **Navbar Category Mega-Menus**: Hover/click **Movies**, **Series**, and **Animation** mega-menus in the top navigation bar with curated collections (*New Seasons*, *New Episodes*, *Popular Now*, *Coming Soon*), genres, release years, and countries of origin.
- **Curated Horizontal Rows & 3-Column Browse Grid**: *Continue Watching* (with progress bars), *Popular*, *Trending in Your Household*, *My List*, *Feature Films*, *Series & Limited Shows*, *Documentary & Family Cinema*, and *Coming Soon*, plus a responsive 3-column Browse catalog grid with **Load More** and numbered pagination.
- **Card Metadata, Status Badges & Quick Actions**: Visual age rating badges (`G`/`PG`/`PG-13`/`R` for films, `TV-G`/`TV-PG`/`TV-14`/`TV-MA` for shows) respecting the active profile maturity cap, release status badges (`New Season`, `New Episode`, `Announcement`), centered hover Play trigger, `(i)` quick-info trigger, and a distinct **Heart** favorite toggle alongside **My List**.
- **Custom HTML5 Player**: Play/pause, `-5s` / `+5s` seek, scrubbable timeline, volume & mute, playback speed (`0.75x`, `1x`, `1.25x`, `1.5x`), fullscreen, keyboard shortcuts (`Space`/`K`, `M`, `F`, `ArrowLeft`/`ArrowRight`, `Escape`), Audio Language & Subtitle track selectors, and automatic playback progress sync.
- **Navbar Connection Monitor**: Real-time backend health indicator (`Online` / `Reconnecting...` / `Offline · Retry`) polling `/api/health` (`/?action=health` in PHP) with an inline offline warning banner and manual retry trigger.

### 1b. Admin Studio CMS & Viewer Support (Primary Admin & Household Viewers)
- **Video & Cover Authoring**: Primary non-Kids household admins (`isPrimary && !isKids`) can upload `.mp4` / `.webm` video files (up to 50 MB), upload JPEG/PNG/WebP cover artwork (up to 5 MB), paste validated `https://` cover image URLs (with SSRF/private-IP & scheme guards plus live 16:9 preview), or select existing studio media & backdrops.
- **Video Explanation & Production Notes**: Dedicated `explanation` field for director notes, context, key timestamps, and technical breakdowns, displayed inside title details (`TitleDetailModal`) and the PHP detail/player notes panel.
- **Catalog Authoring & Lifecycle**: Configure synopsis, cast, director, country of origin, release year, card release status badge (`New Season`, `New Episode`, `Announcement`, `Live`), maturity rating, genres (including `Animation`), audio & subtitle track lists, Featured Hero showcase, High Popularity, and Coming Soon flags, plus edit or delete custom titles.
- **Viewer Issue Reporting & Admin Resolution**: Household viewers (including Kids profiles, scoped to rating-allowed titles) can submit playback, subtitle/audio, catalog, or account issues and view official replies via **Profile Menu → Report Issue & Support** or **Title Details → Report Issue**. Primary admins triage, search, reply to, mark `In Progress` / `Resolved`, or delete tickets in the **User Issues & Feedback** tab inside `AdminStudioView` (`#admin-issues` in PHP).

### 2. Multi-Facet Category Browsing, Pagination & Relevance Search
- **Multi-Facet Browse Filtering & Sorting**: Filter across Format (`All`, `Movies`, `Shows`), **Sort** (`Featured`, `Popular`, `Newest`, `Title A–Z`), **Country**, **Genre** (`Sci-Fi`, `Thriller & Noir`, `Drama`, `Documentary`, `Family`, `Animation`), **Release Year** (including `2023 & Older`), and **Release Status** (`All`, `New Season`, `New Episode`, `Coming Soon`), with server-backed **Load More** & numbered pagination (`page` / `limit`).
- **Browse Grid Global Keyboard Shortcuts**: Navigate the responsive 1/2/3-column grid with `Arrow` keys, trigger playback (or upcoming detail preview) with `Enter`, open details/explanation with `I`, toggle My List with `L`, toggle Favorites with `F`, jump to search with `/`, and clear selection with `Escape` (automatically suspended inside inputs and modals).
- **Indexed CMS Search**:
  - **Express (`server/catalog.ts`)**: Multi-token scored relevance ranking prioritizing exact/prefix title matches over director, cast, country, genre, and synopsis matches.
  - **PHP / MySQL (`php/schema.sql`, `php/src/CatalogController.php`)**: `FULLTEXT INDEX` across `(title, director, cast_list, synopsis, country)` queried using `MATCH(...) AGAINST(... IN BOOLEAN MODE)` with `media_genres` joins and allowlisted `ORDER BY` sorting.

### 3. Authentication, Profiles & Watch History
- **Account Authentication**: Registration, Sign In, Sign Out, and single-use **Forgot Password / Reset Password** flow.
- **Demo Household**: One-click sandboxed demo household (`Alex`, `Guest`, `Kids`, and PIN-locked `Private Vault` with PIN `1984`) without hardcoding admin passwords in client code.
- **Multi-Profile Viewer Gate ("Who's Watching?")**: Up to 6 household profiles with avatar tones, Kids Mode (`PG` ceiling), custom maturity limits (`G`, `PG`, `PG-13`, `R`), and 4–6 digit PIN locks.
- **Profile & Watch History View**: Update viewer name, avatar, and household display name; browse, resume, remove, or clear chronological watch history.
- **Security Center & Connection Monitor**: Inspect and revoke active browser sessions, rotate account passwords (auto-revoking all other sessions), review the household security audit log, and monitor real-time backend connectivity directly from the Navbar (`Online` / `Reconnecting` / `Offline` alert banner).
- **Admin Studio CMS (Primary Admin)**: Upload MP4/WebM videos and custom cover artwork, author **Video Explanations & Production Notes**, manage credits, audio/subtitle tracks, maturity ratings, and Coming Soon / Featured Hero flags. See [`SECURITY_ADVISOR_PROMPT.md`](./SECURITY_ADVISOR_PROMPT.md) for a reusable security audit prompt and [`ADMIN_CMS_MODERATION_PROMPT.md`](./ADMIN_CMS_MODERATION_PROMPT.md) for an Admin CMS, comment moderation, and user support prompt tailored to this architecture.

---

## Repository Structure

```text
.
├── docs/
│   ├── screenshots/                # README screenshots (1280×720 PNG)
│   └── media/                      # Compact app walkthrough (GIF preview + H.264 MP4)
├── server.ts                       # Express + Vite server, API routes, session/CSRF/stream middleware
├── server/
│   ├── catalog.ts                  # Media catalog, maturity rating enforcement, scored CMS search
│   ├── security.ts                 # scrypt KDF, timing-safe checks, HMAC stream tickets, CSP, rate limiter
│   ├── store.ts                    # Atomic file-backed persistence & demo household provisioning
│   └── media/                      # Self-contained H.264 MP4 preview streams (served via HTTP 206)
├── src/
│   ├── App.tsx                     # Root application state & routing (Home, Browse, My List, History, Security)
│   ├── types.ts                    # Shared TypeScript interfaces
│   ├── lib/api.ts                  # Credentials-included fetch client with in-memory CSRF token
│   ├── assets/images/              # Generated 16:9 cinema backdrop artwork
│   ├── hooks/
│   │   └── useBackendConnection.ts # Periodic /api/health monitor & offline recovery hook
│   └── components/
│       ├── AuthGate.tsx            # Sign In, Create Account, Forgot/Reset Password & Demo entry
│       ├── ProfileGate.tsx         # "Who's Watching?" profile selector, PIN modal & profile editor
│       ├── Navbar.tsx              # 3-zone top bar with category mega-menus, search, connection monitor & profile dropdown
│       ├── HeroBanner.tsx          # Featured cinema hero showcase
│       ├── CinemaRow.tsx           # Horizontal scrollable carousel row
│       ├── CinemaCard.tsx          # 16:9 card (`row` & `browse` variants) with status badges, (i) info & quick actions
│       ├── TitleDetailModal.tsx    # Film/series synopsis, country, video explanation, credits, tracks & Report Issue modal
│       ├── SupportIssuesModal.tsx  # Viewer issue/feedback submission form & official admin reply tracker
│       ├── VideoPlayerModal.tsx    # Ticket-authenticated HTML5 player with audio/subtitles & forensic watermark
│       ├── ProfileHistoryView.tsx  # Profile info editor & chronological watch history manager
│       ├── SecurityCenterView.tsx  # Session revocation, password update & security audit log
│       └── AdminStudioView.tsx     # Primary-admin CMS for videos, cover URLs/uploads, explanations & issue resolution
└── php/
    ├── README.md                   # PHP deployment notes
    ├── schema.sql                  # MySQL 8 / MariaDB schema + country/release_status columns + FULLTEXT index
    ├── public/
    │   ├── index.php               # Front controller, mega-menus, multi-facet Browse grid, ?action=catalog & ?action=detail
    │   ├── browse-shortcuts.js     # CSP-compliant Browse grid keyboard navigation & quick-action shortcuts
    │   └── connection.js           # CSP-compliant Navbar backend connection monitor (/?action=health)
    └── src/
        ├── Database.php            # Hardened PDO connection (native prepares, utf8mb4)
        ├── Security.php            # Argon2id, CSRF, HMAC stream tickets, age-rating formatter, realpath guard
        ├── AuthController.php      # Register, login, logout & hashed password reset tokens
        ├── ProfileController.php   # Profile CRUD, PIN lockout & watch history queries
        ├── CatalogController.php   # FULLTEXT CMS search, multi-facet paginated browse, Admin Studio CRUD, favorites & watchlist
        └── StreamController.php    # HTTP 206 byte-range streaming (MP4/WebM), upcoming-release block & AES-128 DRM key endpoint
```

---

## Security & Basic DRM Architecture

| Control Area | Implementation Details |
| :--- | :--- |
| **Password & PIN KDF** | **Express:** `crypto.scryptSync` (`N=16384, r=8, p=1`, 64-byte key, 16-byte random salt). **PHP:** `PASSWORD_ARGON2ID`. Both verify with constant-time comparison (`crypto.timingSafeEqual` / `hash_equals`) and normalize timing for unknown emails. |
| **Session Management** | 256-bit CSPRNG opaque tokens stored **SHA-256 hashed** on the server; transmitted exclusively via `HttpOnly` cookies (`SameSite=None; Secure` over HTTPS, `SameSite=Lax` over local HTTP). PHP regenerates session IDs on login (`session_regenerate_id(true)`). |
| **CSRF Defense** | Synchronizer Token Pattern: per-session CSPRNG CSRF token kept in memory (never `localStorage`) and verified in constant time via `X-CSRF-Token` on every `POST`, `PUT`, `PATCH`, and `DELETE` route. Auth entrypoints also check `Origin` / `Host` alignment. |
| **Password Reset** | 256-bit random token stored SHA-256 hashed with a **15-minute TTL** and single-use enforcement (`usedAt`). Completing a reset invalidates all active sessions for the account. |
| **Brute-Force Protection** | Sliding-window rate limiters on auth and API endpoints, plus a **5-attempt / 5-minute lockout** on profile PIN verification. |
| **Server-Side Maturity Gate** | Kids mode (`PG` max) and profile rating caps (`G`, `PG`, `PG-13`, `R`) are enforced server-side across catalog queries, watchlists, progress tracking, security routes, and video streams (preventing IDOR or direct URL bypass). |
| **Signed Stream Licenses (Basic DRM)** | Playing a title first requests a **120-second HMAC-SHA256 signed ticket** bound to `(sessionId, profileId, mediaId, exp)` (plus client IP fingerprint in PHP). Shared or expired stream URLs return `403 Forbidden`. |
| **Download Deterrence & Path Safety** | Streams use `Content-Disposition: inline`, `Cache-Control: private, no-store, no-transform`, `X-Content-Type-Options: nosniff`, `controlsList="nodownload"`, `disablePictureInPicture`, blocked context menus, canonical `path.resolve` / `realpath` path traversal guards, and a translucent forensic session watermark (`PROFILE-SESSIONID`). |
| **Security Headers** | Strict `Content-Security-Policy` (`object-src 'none'`, `base-uri 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`. |

---

## Quick Start (Node.js + React Live App)

> 💡 **Try it Live:** Access the hosted application instantly at [https://kinovault-2667.ai.studio/](https://kinovault-2667.ai.studio/).

**Prerequisites:** Node.js `20+` and `npm`

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment (optional for local dev):**
   ```bash
   cp .env.example .env
   ```
   Set `STREAM_SIGNING_SECRET` to a random 64-character hex string in production (`openssl rand -hex 32`).

3. **Run in development mode (Express + Vite on port 3000):**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000` in your browser.

4. **Build and run for production:**
   ```bash
   npm run build
   npm start
   ```

5. **Type-check:**
   ```bash
   npm run lint
   ```

---

## Deploying the PHP 8.2+ / MySQL 8 Backend

**Prerequisites:** PHP `8.2+` (with `pdo_mysql`, `mbstring`, `openssl`), MySQL `8.0+` or MariaDB `10.6+`.

1. **Create the database and tables:**
   ```bash
   mysql -u root -p < php/schema.sql
   ```

2. **Place MP4 media files in `php/media/`** (matching `media_filename` rows in `media_items`).

3. **Set environment variables and start PHP:**
   ```bash
   export DB_DSN="mysql:host=127.0.0.1;port=3306;dbname=kinovault;charset=utf8mb4"
   export DB_USER="kinovault_app"
   export DB_PASS="your-strong-database-password"
   export STREAM_SIGNING_SECRET="$(openssl rand -hex 32)"
   export DRM_KEY_MASTER_SECRET="$(openssl rand -hex 32)"

   php -S 127.0.0.1:8080 -t php/public
   ```

---

## API Reference

| Method | Endpoint | Auth / Guard | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/auth/me` | Cookie | Returns current authenticated account, profiles, active profile & CSRF token |
| `POST` | `/api/auth/register` | Rate limit + Origin | Registers household account and primary/kids profiles |
| `POST` | `/api/auth/login` | Rate limit + Origin | Authenticates user with `scrypt` + timing-safe check |
| `POST` | `/api/auth/demo` | Rate limit + Origin | Starts isolated Demo Household session |
| `POST` | `/api/auth/forgot-password` | Rate limit + Origin | Generates 15-minute SHA-256 hashed password reset token |
| `POST` | `/api/auth/reset-password` | Rate limit + Origin | Consumes single-use reset token and revokes all sessions |
| `POST` | `/api/auth/logout` | Auth + CSRF | Destroys current session and clears `HttpOnly` cookie |
| `POST` | `/api/profiles/:id/select` | Auth + CSRF | Activates profile; validates PIN & lockout policy if PIN-locked |
| `POST` | `/api/profiles` | Auth + CSRF | Creates viewer profile (blocked for Kids profiles) |
| `PATCH` | `/api/account/profile` | Active Profile + CSRF | Updates current profile name, avatar tone, and household display name |
| `GET` | `/api/catalog` | Active Profile | Filters by `type`, `genre`, `country`, `year`, `status`, `sort`, `q`, `page`, `limit`, enforcing maturity limit (`/?action=catalog` in PHP) |
| `GET` | `/api/catalog/upcoming` | Active Profile | Returns upcoming releases filtered by profile maturity limit (`/?action=upcoming` in PHP) |
| `POST` | `/api/watchlist/:mediaId` | Active Profile + CSRF | Toggles My List / Remind Me entry for active profile (`/?action=toggle_watchlist` in PHP) |
| `POST` | `/api/favorites/:mediaId` | Active Profile + CSRF | Toggles Heart favorite status distinct from My List (`/?action=toggle_favorite` in PHP) |
| `POST` | `/api/stream/:id/ticket` | Active Profile + CSRF | Issues 120-second HMAC-SHA256 signed stream license ticket |
| `GET` | `/api/stream/:id?ticket=...` | Active Profile + Ticket | Streams MP4 via HTTP `206 Partial Content` after signature verification |
| `GET` | `/api/history` | Active Profile | Returns chronological watch history for the active profile |
| `DELETE` | `/api/history/:mediaId` | Active Profile + CSRF | Removes an entry from watch history and resume progress |
| `GET` | `/api/health` | Public | Lightweight backend connection health check (`/?action=health` in PHP) |
| `GET` | `/api/security/overview` | Auth (Non-Kids) | Lists active sessions, enforced controls, and security audit log |
| `DELETE` | `/api/security/sessions/:id` | Auth + CSRF | Revokes another active session belonging to the account |
| `GET` | `/api/admin/media` | Primary Admin | Lists studio files, backdrop presets, and custom catalog entries |
| `POST` | `/api/admin/media/upload` | Primary Admin + CSRF | Uploads an MP4/WebM stream (max 50 MB) with magic-byte verification to `server/media/` |
| `POST` | `/api/admin/media/upload-cover` | Primary Admin + CSRF | Uploads cover artwork (JPEG/PNG/WebP, max 5 MB) with magic-byte verification served via `/api/covers/:filename` |
| `POST` | `/api/admin/media` | Primary Admin + CSRF | Publishes custom title with video explanation, validated `https://` or uploaded cover, metadata & track lists (`/?action=admin_create_media` in PHP) |
| `PATCH` | `/api/admin/media/:id` | Primary Admin + CSRF | Updates metadata, cover URL, video explanation, or release flags for a custom title |
| `DELETE` | `/api/admin/media/:id` | Primary Admin + CSRF | Deletes a custom title and cleans up custom uploaded files (`/?action=admin_delete_media` in PHP) |
| `GET` | `/api/issues` | Active Profile | Lists household issue reports visible to the active profile (`/?action=issues` in PHP) |
| `POST` | `/api/issues` | Active Profile + CSRF | Submits a playback, subtitle, catalog, or account issue (`/?action=submit_issue` in PHP) |
| `GET` | `/api/admin/issues` | Primary Admin | Filters (`status`, `q`) all household viewer issue reports and summary counts |
| `PATCH` | `/api/admin/issues/:id` | Primary Admin + CSRF | Posts an official admin reply and updates ticket status (`open`, `in_progress`, `resolved`) (`/?action=admin_resolve_issue` in PHP) |
| `DELETE` | `/api/admin/issues/:id` | Primary Admin + CSRF | Removes an issue ticket from the household inbox |

---

## Pushing This Repository to GitHub

This workspace is initialized as a Git repository on the `main` branch. To publish it to your GitHub account:

1. Create a new empty repository on GitHub (e.g., `kinovault-home-cinema`) **without** initializing a README or `.gitignore`.
2. Add your GitHub remote and push:
   ```bash
   git remote add origin https://github.com/<your-username>/kinovault-home-cinema.git
   git push -u origin main
   ```
3. After future edits, verify TypeScript/Vite build (and `php -l` when PHP is installed), stage, commit, and push in one command:
   ```bash
   npm run verify:push -- "feat: describe your change"
   ```
