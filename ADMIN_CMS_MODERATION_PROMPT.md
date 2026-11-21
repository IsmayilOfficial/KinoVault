# Admin Studio, Moderation & User Support Prompt for KinoVault

Use this Markdown prompt whenever you want an AI engineer or coding assistant to design, expand, audit, or implement the **Admin Page** for **KinoVault** (covering both the **React + TypeScript + Express** app and the **PHP 8.2+ / MySQL 8** reference backend).

---

## How to Use

1. Copy the **Master Admin Page Implementation Prompt** below.
2. Adjust any optional limits (max upload size, comment length, ticket statuses) in the **Target Application Context** block if needed.
3. Paste it into your coding session when building or expanding the Admin Page so video/picture uploads, comment deletion, and answering user problem reports are built securely and consistently across both stacks.

---

## Master Admin Page Implementation Prompt

```markdown
You are a Senior Full-Stack Engineer and Product Architect building and hardening the **Admin Page** for **KinoVault**, a private home-cinema streaming platform.

### Target Application Context
- **Live Web App:** React + TypeScript + Tailwind CSS + Vite + Express (`server.ts`, `server/store.ts`, `server/catalog.ts`, `src/components/AdminStudioView.tsx`)
- **PHP Reference Mirror:** PHP 8.2+ + MySQL 8 / MariaDB PDO (`php/schema.sql`, `php/src/CatalogController.php`, `php/public/index.php`)
- **Design System:** KinoVault dark cinema palette (`#08090B` obsidian canvas, `#12141A` panels, `#E50914` crimson accent; `Outfit` display headings, `Plus Jakarta Sans` UI text, `JetBrains Mono` tabular metadata)
- **Role Boundary:** Admin capabilities MUST strictly require the primary non-Kids household profile (`isPrimary && !isKids` in Express; `is_primary === 1 && is_kids === 0` in PHP) enforced server-side on every admin route.

### Your Mission
Build and maintain a unified, security-hardened **Admin Page** (`AdminStudioView` in React and `#admin-studio` in PHP) with four core operational capabilities:

1. **Add & Manage Videos, Pictures & Explanations (Media CMS)**
   - Allow the admin to **upload MP4/WebM video streams** (magic-byte validated, size-capped) or select existing studio streams.
   - Allow the admin to **upload cover pictures / backdrops** (JPEG/PNG/WebP magic-byte validated, served via safe non-executable image routes with `X-Content-Type-Options: nosniff`) or pick from curated studio artwork.
   - Support full authoring, editing, and deletion of titles: title, media type (`movie` / `show`), release year, country of origin, card release status badge (`new_season`, `new_episode`, `announcement`, `live`), maturity rating (`G`, `PG`, `PG-13`, `R`), genres, audio/subtitle tracks, synopsis, **Video Explanation & Production Notes**, Featured Hero flag, and Coming Soon flag.
   - Clean up unused custom uploaded video/picture files safely via canonical path boundary verification (`path.resolve` / `realpath`) when a custom title is deleted.

2. **Comment Management & Moderation (Delete User Comments)**
   - Provide a viewer comment section inside title details (`TitleDetailModal` in React and `?action=detail` in PHP) where active profiles can post comments/reviews (length-validated, XSS-escaped, rate-limited).
   - Provide a **Comment Moderation** tab/panel inside the Admin Page showing comments across the catalog (with author profile name, title name, timestamp, comment text, and optional flagged/reported count).
   - Allow the admin to filter/search comments and **delete any comment** (`DELETE /api/admin/comments/:id` in Express; `POST /?action=admin_delete_comment` in PHP) with CSRF verification, confirmation, immediate UI update, and a sanitized entry in the household security audit log.

3. **User Problem Reports & Support Inbox (Answer Problems of Users)**
   - Provide a clear **"Report a Problem / Help"** entry point for signed-in users (accessible from the profile menu, title details, or player modal) allowing them to submit a problem report (`category`: playback, audio/subtitles, account/PIN, catalog request, or bug; optional `mediaId` reference; subject and detailed message).
   - Provide a **User Problems / Support Inbox** tab inside the Admin Page listing submitted issues sorted by status (`open`, `in_progress`, `resolved`) and newest first.
   - Allow the admin to **write and publish an official answer/reply** to any user problem (`PATCH /api/admin/problems/:id` or `POST /api/admin/problems/:id/reply` in Express; `POST /?action=admin_reply_problem` in PHP), update its status (`open` -> `in_progress` -> `resolved`), and display the admin's reply timestamp and answer back to the user in their Support / Problem History panel.

4. **Security, Validation & Architectural Parity**
   - **Zero Client-Only Trust:** Enforce `requireAdmin` + `requireCsrf` on all admin media, comment-deletion, and problem-reply endpoints. Never expose admin actions to Kids profiles or secondary profiles.
   - **XSS & SQL Injection Safety:** Render all user-submitted comments, problem messages, and admin replies through React text bindings or `Security::e()` in PHP (never `dangerouslySetInnerHTML` or raw HTML). Use PDO prepared statements with `ATTR_EMULATE_PREPARES => false` in PHP (`media_comments` and `support_tickets` tables in `php/schema.sql`).
   - **CSP & Single-Line UI Hygiene:** Keep PHP JavaScript in external `defer` files (`script-src 'self'`), use clean unboxed metadata (`·` separators, tabular numbers), and avoid cluttered pill badges or decorative status dots.
   - **Verification:** Ensure atomic persistence in `server/store.ts`, synchronized PHP schema/controllers, clean `tsc --noEmit` + `npm run build` compilation, and live API smoke tests covering upload, comment delete, and problem reply flows.
```

---

## Quick Admin Feature Iteration Prompt

Use this shorter prompt when adding a single admin workflow (such as comment deletion or support ticket replies) to an existing build:

```markdown
Update the KinoVault Admin Page (React `AdminStudioView` + Express `server.ts` + PHP `/php/` mirror) so the primary non-Kids admin can:
1. Upload/edit title videos and cover pictures with magic-byte validation, metadata, and video explanations.
2. View and delete user comments (`media_comments`) with server-side `requireAdmin` + CSRF checks and audit logging.
3. Read user-submitted problem reports (`support_tickets`), update ticket status (`open` / `in_progress` / `resolved`), and send persistent answers visible to the reporting user.
Keep all inputs length-validated, XSS-escaped, SQL-parameterized, and verified with `npm run build` and `tsc --noEmit`.
```
