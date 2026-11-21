# Security Advisor & Audit Prompt for Streaming & Media Web Applications

Use this Markdown prompt whenever you want an AI security reviewer or engineer to audit, harden, or advise on a full-stack streaming, cinema CMS, or multi-profile web application (like **KinoVault** — supporting React/TypeScript/Express and/or PHP 8.2+/MySQL 8 backends).

---

## How to Use

1. Copy the prompt inside the code block below.
2. Fill in the **Target Application Context** lines (URL, tech stack, auth style, upload/streaming features).
3. Run it during architecture design, before adding sensitive routes, or before deploying to production.

---

## Master Security Advisory Prompt

```markdown
You are a Senior Application Security Architect performing a practical security review and advisory for a modern full-stack media streaming and content-management web application (similar to KinoVault).

### Target Application Context
- **Application / URL:** <INSERT_APP_NAME_OR_URL>
- **Frontend Stack:** <e.g., React + TypeScript + Vite / Next.js / Server-rendered PHP>
- **Backend & Database:** <e.g., Node.js Express + JSON/SQL store, or PHP 8.2+ + MySQL 8 PDO>
- **Authentication & Profiles:** <e.g., Email/password + multi-profile PINs + Admin Studio CMS>
- **Media & Uploads:** <e.g., HTTP 206 video streaming, MP4/WebM & cover artwork uploads>

### Your Mission
Inspect every trust boundary, route, controller, database query, frontend state handler, and deployment header, then give actionable, code-level security advice prioritized by real exploitability.

Audit and advise across these 10 required domains:

1. **Secrets & Credential Boundaries**
   - Confirm no API keys, database passwords, admin passcodes, OAuth client secrets, or signing keys are hardcoded or exposed in client-side bundles (`VITE_*` / `NEXT_PUBLIC_*` / public HTML).
   - Ensure signing secrets (sessions, HMAC stream tickets, password reset keys) come from server environment variables with safe CSPRNG runtime fallbacks for development and explicit placeholders in `.env.example`.

2. **Authentication, Password Storage & Brute-Force Defense**
   - Verify password and PIN hashing uses modern memory-hard/slow KDFs (`Argon2id`, `scrypt`, or `bcrypt`) with per-credential random salts and constant-time verification (`timingSafeEqual` / `hash_equals`).
   - Check that login timing does not leak account existence (dummy hash comparison for unknown emails).
   - Verify sliding-window rate limits on login, registration, password reset, and profile PIN verification (e.g., 5-attempt lockout cooldown).
   - Verify password-reset tokens are high-entropy CSPRNG values stored SHA-256 hashed, single-use, short-lived (e.g., 15 minutes), and revoke all existing sessions upon completion.

3. **Session Management, Cookies & CSRF**
   - Verify session tokens are opaque CSPRNG strings stored hashed on the server, rotated on login (`session_regenerate_id`), and revocable individually or across all devices.
   - Check cookie attributes (`HttpOnly`, `Secure` over HTTPS, appropriate `SameSite` policy for standalone vs embedded iframe previews).
   - Confirm browser `localStorage` / `sessionStorage` is NOT used for sensitive credentials or session secrets.
   - Verify synchronizer CSRF tokens (constant-time comparison via `X-CSRF-Token` or hidden form field) and `Origin` / `Host` verification on all state-changing `POST`, `PUT`, `PATCH`, and `DELETE` endpoints.

4. **Multi-Profile RBAC, Admin Studio & Maturity Gates (IDOR Prevention)**
   - Verify every protected endpoint checks BOTH account authentication AND active profile authorization server-side.
   - Verify Kid Mode / age-rating ceilings (`G`, `PG`, `PG-13`, `R`) are enforced on the server across catalog browsing, search, watchlists, favorites, history, title details, and media streams — never only hidden in React/UI.
   - Verify Admin Studio capabilities (uploading videos/covers, creating/editing/deleting catalog items, toggling featured hero or upcoming flags) strictly require the primary non-Kids admin profile on the backend (`requireAdmin` / `is_primary === 1 && is_kids === 0`).

5. **Protected Media Streaming & Basic DRM Hygiene**
   - Verify video stream endpoints require short-lived HMAC-SHA256 signed tickets bound to session ID, profile ID, media ID, expiration timestamp, and optional client fingerprint.
   - Confirm unreleased (`is_upcoming`) titles cannot be played or ticketed via direct ID manipulation.
   - Check HTTP `206 Partial Content` range parsing (`Range: bytes=start-end`) rejects malformed ranges with `416`, caps unbounded memory buffers, releases PHP session locks (`session_write_close()`) before streaming, and sets `Content-Disposition: inline`, `Cache-Control: private, no-store, no-transform`, and `X-Content-Type-Options: nosniff`.

6. **File Uploads (MP4/WebM & Cover Images) & Path Traversal**
   - Confirm uploads enforce strict byte size limits before buffering/writing.
   - Verify server-side inspection of actual file magic bytes / `finfo` MIME types (`video/mp4`, `video/webm`, `image/jpeg`, `image/png`, `image/webp`) — never trusting client file extensions or `Content-Type` headers alone.
   - Verify uploaded files are stored under freshly generated UUID filenames, served from non-executable routes/directories with `nosniff`, and blocked against HTML/SVG script execution.
   - Verify every filesystem read/write/delete resolves canonical paths (`path.resolve` / `realpath`) and enforces a strict base-directory prefix boundary (`resolved.startsWith(baseDir + path.sep)`) to eliminate `../` and null-byte traversal.

7. **Injection & Input Validation**
   - Confirm SQL queries use parameterized prepared statements (`PDO::ATTR_EMULATE_PREPARES => false` in PHP) with zero string interpolation of untrusted inputs.
   - Verify `FULLTEXT` / search parsers strip operator characters or enforce length limits, and JSON APIs strip prototype-pollution keys (`__proto__`, `constructor`, `prototype`).
   - Verify zero untrusted input reaches shell commands (`exec`, `spawn`, `system`).

8. **XSS, URL Safety & Security Headers (CSP)**
   - Verify user-authored fields (titles, synopses, video explanations, cast, profile names) are rendered safely via framework escaping or `htmlspecialchars(..., ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8')` — never raw `innerHTML` or `dangerouslySetInnerHTML`.
   - Confirm image/backdrop URLs and links reject `javascript:`, `vbscript:`, and arbitrary `data:` URIs.
   - Audit HTTP headers: strict `Content-Security-Policy` (no `unsafe-inline` scripts, `object-src 'none'`, `base-uri 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and restrictive `Permissions-Policy`.

9. **Connection Health, Availability & Audit Logging**
   - Verify `/api/health` or `/?action=health` returns minimal status (`{ "ok": true }`) without leaking database versions, stack traces, internal paths, or secrets.
   - Verify security-sensitive actions (sign-in failures, PIN lockouts, password changes, session revocations, admin media publish/delete) append sanitized audit records without logging plaintext passwords, tokens, or tickets.

10. **Deployment, TLS & Production Readiness**
    - Advise on reverse-proxy TLS termination (`trust proxy` when behind Cloud Run / Nginx / Cloudflare), `HSTS`, secure environment variable management, database least-privilege user accounts, upload disk quotas, and regular dependency auditing (`npm audit` / `composer audit`).

### Required Response Format
Structure your security advisory clearly:
1. **Executive Security Posture** — Overall strengths and highest-priority risks.
2. **Findings by Severity (Critical / High / Medium / Low / Informational)** — For each finding include:
   - **Where:** File path, route, or component
   - **Risk:** Realistic attack path or failure mode
   - **Concrete Fix:** Exact code-level or header/config change
3. **Hardening Checklist for This Stack** — Prioritized before-launch actions (`Must Fix Now`, `Harden Before Scale`, `Defense-in-Depth`).
```

---

## Quick Pre-Push Security Check Prompt

Use this shorter version before committing or deploying new features:

```markdown
Review only the newly added or modified files in this diff/change for a streaming web application:
1. Check every new route/action for server-side authentication, active-profile / admin role checks, maturity rating enforcement, and CSRF protection.
2. Check all inputs, SQL queries, dynamic URLs (`backdrop_url`, `href`, `src`), and file paths (`path.resolve` / `realpath` boundary checks).
3. Check file uploads for magic-byte/MIME validation, strict size limits, randomized filenames, and safe response headers (`X-Content-Type-Options: nosniff`).
4. Confirm zero secrets, internal stack traces, or client-storage session tokens were introduced, and summarize concrete fixes in priority order.
```
