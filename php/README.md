# KinoVault — PHP 8.2+ Home Cinema Reference Implementation

This directory contains a complete, production-structured **PHP 8.2+ / MySQL 8** implementation of the KinoVault home cinema platform.

## Architecture
- `schema.sql` — MySQL 8 / MariaDB relational schema with `FULLTEXT` search index (`ft_media_search` incl. `country`), `country` & `release_status` (`new_season`, `new_episode`, `announcement`, `live`) columns, editorial `explanation` & `is_custom` columns, `backdrop_url VARCHAR(512)`, popularity & upcoming columns (`popularity_score`, `view_count`, `trending_rank`, `is_upcoming`, `release_date_label`), per-title `audio_tracks_json` / `subtitle_tracks_json`, `users`, `user_profiles`, `password_resets`, `watch_history`, `watchlist`, `favorites` (distinct from `watchlist`), `user_issues` (viewer tickets + admin replies/resolution), and `security_audit_log`.
- `src/Database.php` — Hardened PDO connection (`ATTR_EMULATE_PREPARES => false`, `utf8mb4`).
- `src/Security.php` — Argon2id password hashing, hardened `HttpOnly`/`Secure`/`SameSite` sessions, CSRF synchronizer tokens, HMAC-SHA256 signed 120s stream tickets bound to IP & session, `displayAgeRating()` formatter (`TV-*` for shows), `validateCoverBackdropUrl()` (`https://` public-host & `/assets/` guard), and `realpath()` canonical path traversal checks.
- `src/AuthController.php` — User registration, login with `session_regenerate_id(true)` and timing-normalized checks, logout, and hashed token password reset.
- `src/ProfileController.php` — Profile switching with 5-attempt PIN lockout, profile updates, and chronological watch history management.
- `src/CatalogController.php` — Indexed `FULLTEXT` boolean relevance search across titles, directors, cast, synopses, and countries, with multi-facet `browseWithPagination()` (`type`, `genre`, `country`, `year`, `status`, allowlisted `sort`, `page`, `limit`), `getFacetOptions()`, `getPopular()`, `getTrending()`, `getUpcoming()`, `resolveMediaTracks()`, profile-scoped `toggleFavorite()` / `toggleWatchlist()`, `listUserIssues()` / `submitUserIssue()` / `resolveUserIssue()`, primary-admin `createMedia()` / `deleteCustomMedia()` with `finfo` MIME validation (`video/mp4`, `video/webm`), and server-side maturity rating gating.
- `src/StreamController.php` — Authenticated HTTP `206 Partial Content` range streaming (`video/mp4` and `video/webm`, `session_write_close()` before streaming), unreleased `is_upcoming` title blocking, and an AES-128 HLS key delivery endpoint illustrating basic DRM key protection.
- `public/index.php`, `public/browse-shortcuts.js` & `public/connection.js` — Front controller featuring CSS-only **Movies**, **Series**, and **Animation** Navbar mega-menus (strictly CSP-compliant), multi-facet Browse filter bar & 3-column `.grid-browse` layout with card status badges + `(i)` quick-info links + Load More/numbered pagination + CSP-compliant Browse keyboard shortcuts (`Arrows`, `Enter`, `I`, `L`, `F`, `/`, `Esc`), `?action=health`, `?action=catalog`, `?action=detail`, `?action=upcoming` / `?action=popular` endpoints, CSRF-protected `?action=toggle_favorite` (Heart), `?action=toggle_watchlist` (`+ My List` / `Remind Me`), viewer `#support-issues` (`?action=submit_issue`, `?action=issues`), primary-admin **Admin Studio** (`?action=admin_create_media` / `?action=admin_delete_media`) & `#admin-issues` (`?action=admin_resolve_issue`), **Video Explanation & Production Notes**, `country` & `release_status` authoring, a CSP-compliant Navbar backend connection monitor, and streaming player template with Audio & Subtitles selector, `controlslist="nodownload"`, `disablepictureinpicture`, and forensic session watermark.

## Running on a PHP 8.2+ Server
```bash
mysql -u root -p < php/schema.sql
export DB_DSN="mysql:host=127.0.0.1;port=3306;dbname=kinovault;charset=utf8mb4"
export DB_USER="kinovault_app"
export DB_PASS="your-strong-password"
export STREAM_SIGNING_SECRET="$(openssl rand -hex 32)"
php -S 127.0.0.1:8080 -t php/public
```
