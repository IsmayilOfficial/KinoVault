import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  ALL_GENRES,
  ALLOWED_RELEASE_STATUSES,
  CURATED_BACKDROPS,
  getAnyMediaById,
  getBuiltInEpisodesForMedia,
  getChaptersForMedia,
  getMediaById,
  isRatingAllowed,
  MATURITY_LEVELS,
  MEDIA_CATALOG,
  resolveAudioTracks,
  resolveSubtitleTracks,
  scoreAndFilterCatalog,
  SERIES_EPISODES,
  STUDIO_MEDIA_FILES,
  UPCOMING_CATALOG,
  type AudioTrackOption,
  type CatalogSort,
  type MaturityRating,
  type MediaItem,
  type ReleaseStatus,
  type SubtitleTrackOption,
} from './server/catalog.ts';
import {
  clearSessionCookie,
  createSignedStreamTicket,
  generateRandomToken,
  getClientIpHash,
  hashSecret,
  hashToken,
  parseCookies,
  PIN_LOCKOUT_MS,
  PIN_MAX_FAILURES,
  RESET_TOKEN_TTL_MS,
  resolveSafeMediaPath,
  sanitizeDisplayText,
  securityHeadersMiddleware,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  setSessionCookie,
  SlidingRateLimiter,
  STREAM_TICKET_TTL_SEC,
  stripDangerousKeys,
  timingSafeStringEqual,
  validateCoverBackdropUrl,
  validateEmail,
  validatePasswordStrength,
  validatePinFormat,
  verifySecret,
  verifySignedStreamTicket,
} from './server/security.ts';
import {
  ALLOWED_AVATARS,
  appendAuditLog,
  appendMediaActivity,
  ensureDemoHousehold,
  loadStore,
  saveStore,
  type AccountRecord,
  type AvatarKey,
  type CollectionRecord,
  type CustomEpisodeRecord,
  type CustomMediaRecord,
  type IssueCategory,
  type IssueStatus,
  type MediaActivityAction,
  type MediaActivityFieldDiff,
  type MediaActivityRecord,
  type MediaCommentRecord,
  type ProfileRecord,
  type SessionRecord,
  type StoreSchema,
  type UserIssueRecord,
} from './server/store.ts';

dotenv.config();

interface AuthContext {
  account: AccountRecord;
  session: SessionRecord;
  activeProfile: ProfileRecord | null;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const MEDIA_ROOT = path.resolve(process.cwd(), 'server', 'media');
const COVERS_ROOT = path.resolve(process.cwd(), 'server', 'data', 'covers');

function customRecordToMediaItem(rec: CustomMediaRecord): MediaItem {
  return {
    id: rec.id,
    mediaType: rec.mediaType,
    seasonsLabel: rec.seasonsLabel,
    title: rec.title,
    tagline: rec.tagline,
    synopsis: rec.synopsis,
    explanation: rec.explanation,
    director: rec.director,
    cast: rec.cast,
    year: rec.year,
    country: rec.country || 'United States',
    durationLabel: rec.durationLabel,
    durationSeconds: rec.durationSeconds,
    maturityRating: rec.maturityRating,
    genres: rec.genres,
    quality: rec.quality,
    audio: rec.audio,
    audioTracks: rec.audioTracks,
    subtitleTracks: rec.subtitleTracks,
    backdropUrl: rec.backdropUrl,
    mediaFilename: rec.mediaFilename,
    featured: rec.featured,
    trendingRank: rec.trendingRank,
    viewCount: rec.viewCount,
    popularityScore: rec.popularityScore,
    isUpcoming: rec.isUpcoming,
    releaseDateLabel: rec.releaseDateLabel,
    releaseStatus: rec.releaseStatus ?? (rec.isUpcoming ? 'announcement' : null),
    isCustom: true,
  };
}

function applyMediaOverride(accountId: string, item: MediaItem, store: StoreSchema): MediaItem {
  const ov = store.mediaOverrides.find(
    (o) => o.accountId === accountId && o.mediaId === item.id && !o.episodeId
  );
  if (!ov) return item;
  return {
    ...item,
    featured: ov.featured !== undefined ? ov.featured : item.featured,
    maturityRating: ov.maturityRating !== undefined ? ov.maturityRating : item.maturityRating,
    introStartSec: ov.introStartSec !== undefined ? ov.introStartSec : item.introStartSec,
    introEndSec: ov.introEndSec !== undefined ? ov.introEndSec : item.introEndSec,
    recapEndSec: ov.recapEndSec !== undefined ? ov.recapEndSec : item.recapEndSec,
  };
}

function getAccountCatalog(accountId: string, store: StoreSchema): MediaItem[] {
  const customReleased = store.customMedia
    .filter((m) => m.accountId === accountId && !m.isUpcoming)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(customRecordToMediaItem);
  return [...customReleased, ...MEDIA_CATALOG].map((m) => applyMediaOverride(accountId, m, store));
}

function getAccountUpcoming(accountId: string, store: StoreSchema): MediaItem[] {
  const customUpcoming = store.customMedia
    .filter((m) => m.accountId === accountId && m.isUpcoming)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(customRecordToMediaItem);
  return [...customUpcoming, ...UPCOMING_CATALOG].map((m) => applyMediaOverride(accountId, m, store));
}

function findAccountMediaById(accountId: string, mediaId: string, store: StoreSchema): MediaItem | undefined {
  const custom = store.customMedia.find((m) => m.accountId === accountId && m.id === mediaId && !m.isUpcoming);
  if (custom) return applyMediaOverride(accountId, customRecordToMediaItem(custom), store);
  const builtIn = getMediaById(mediaId);
  return builtIn ? applyMediaOverride(accountId, builtIn, store) : undefined;
}

function findAnyAccountMediaById(accountId: string, mediaId: string, store: StoreSchema): MediaItem | undefined {
  const custom = store.customMedia.find((m) => m.accountId === accountId && m.id === mediaId);
  if (custom) return applyMediaOverride(accountId, customRecordToMediaItem(custom), store);
  const builtIn = getAnyMediaById(mediaId);
  return builtIn ? applyMediaOverride(accountId, builtIn, store) : undefined;
}

const authRateLimiter = new SlidingRateLimiter(15, 15 * 60 * 1000);
const apiRateLimiter = new SlidingRateLimiter(240, 60 * 1000);
const commentRateLimiter = new SlidingRateLimiter(12, 60 * 1000);

function summarizeRatingsForMedia(
  store: StoreSchema,
  accountId: string,
  mediaId: string,
  profileId?: string
): { averageRating: number | null; ratingCount: number; userRating: number | null } {
  const entries = store.ratings.filter((r) => r.accountId === accountId && r.mediaId === mediaId);
  if (entries.length === 0) {
    return { averageRating: null, ratingCount: 0, userRating: null };
  }
  const sum = entries.reduce((acc, r) => acc + r.rating, 0);
  const averageRating = Math.round((sum / entries.length) * 10) / 10;
  const mine = profileId ? entries.find((r) => r.profileId === profileId)?.rating ?? null : null;
  return { averageRating, ratingCount: entries.length, userRating: mine };
}

const DUMMY_PASSWORD_HASH = hashSecret('TimingNormalizationDummy!99');

function sanitizeProfile(profile: ProfileRecord) {
  return {
    id: profile.id,
    name: profile.name,
    avatarKey: profile.avatarKey,
    isKids: profile.isKids,
    maxRating: profile.maxRating,
    hasPin: profile.pinHash !== null,
    isPrimary: profile.isPrimary,
    pinLockedUntil: profile.pinLockedUntil > Date.now() ? profile.pinLockedUntil : 0,
    defaultSubtitleCode: profile.defaultSubtitleCode ?? null,
  };
}

function summarizeUserAgent(ua: string | undefined): string {
  if (!ua) return 'Browser Session';
  const clean = sanitizeDisplayText(ua, 180);
  const browser = /Edg\//.test(clean)
    ? 'Edge'
    : /Chrome\//.test(clean)
      ? 'Chrome'
      : /Firefox\//.test(clean)
        ? 'Firefox'
        : /Safari\//.test(clean)
          ? 'Safari'
          : 'Web Client';
  const os = /Windows/.test(clean)
    ? 'Windows'
    : /Mac OS X|Macintosh/.test(clean)
      ? 'macOS'
      : /Linux/.test(clean)
        ? 'Linux'
        : /Android/.test(clean)
          ? 'Android'
          : /iPhone|iPad/.test(clean)
            ? 'iOS'
            : 'Desktop';
  return `${browser} on ${os}`;
}

function verifySameOriginForAuth(req: Request): boolean {
  const forwardedHost = typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'].split(',')[0].trim() : '';
  const host = forwardedHost || req.headers.host;
  if (!host) return true;

  const origin = req.headers.origin;
  if (origin) {
    try {
      const parsed = new URL(origin);
      return parsed.host === host;
    } catch {
      return false;
    }
  }

  const referer = req.headers.referer;
  if (referer) {
    try {
      const parsed = new URL(referer);
      return parsed.host === host;
    } catch {
      return false;
    }
  }

  return true;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(securityHeadersMiddleware(IS_PROD));
  app.use(express.json({ limit: '32kb' }));

  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.body && typeof req.body === 'object') {
      req.body = stripDangerousKeys(req.body);
    }
    next();
  });

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const ipHash = getClientIpHash(req);
    const limit = apiRateLimiter.check(`api:${ipHash}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({ error: 'Too many requests. Please slow down.' });
      return;
    }
    next();
  });

  app.use('/api', (req: Request, _res: Response, next: NextFunction) => {
    const cookies = parseCookies(req.headers.cookie);
    const authHeader = req.headers.authorization;
    const bearerToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';
    const rawToken = cookies[SESSION_COOKIE_NAME] || bearerToken;
    if (!rawToken) {
      next();
      return;
    }

    const tokenHash = hashToken(rawToken);
    const store = loadStore();
    const now = Date.now();
    const session = store.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > now);
    if (!session) {
      next();
      return;
    }

    const account = store.accounts.find((a) => a.id === session.accountId);
    if (!account) {
      next();
      return;
    }

    let activeProfile: ProfileRecord | null = null;
    if (session.activeProfileId) {
      const found = store.profiles.find((p) => p.id === session.activeProfileId && p.accountId === account.id);
      if (found) {
        if (found.pinHash === null || session.pinUnlockedProfileIds.includes(found.id)) {
          activeProfile = found;
        }
      }
    }

    if (now - session.lastSeenAt > 60_000) {
      session.lastSeenAt = now;
      saveStore(store);
    }

    req.auth = { account, session, activeProfile };
    next();
  });

  function requireAuth(req: Request, res: Response, next: NextFunction): void {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    next();
  }

  function requireCsrf(req: Request, res: Response, next: NextFunction): void {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const headerToken = req.headers['x-csrf-token'];
    if (typeof headerToken !== 'string' || !timingSafeStringEqual(headerToken, req.auth.session.csrfToken)) {
      res.status(403).json({ error: 'Invalid or missing CSRF token.' });
      return;
    }
    next();
  }

  function requireActiveProfile(req: Request, res: Response, next: NextFunction): void {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!req.auth.activeProfile) {
      res.status(403).json({ error: 'Select a profile first.' });
      return;
    }
    next();
  }

  function requireAdmin(req: Request, res: Response, next: NextFunction): void {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!req.auth.activeProfile || !req.auth.activeProfile.isPrimary || req.auth.activeProfile.isKids) {
      res.status(403).json({ error: 'Primary household admin profile required.' });
      return;
    }
    next();
  }

  function createSessionForAccount(
    req: Request,
    res: Response,
    accountId: string,
    activeProfileId: string | null
  ): { session: SessionRecord; rawToken: string } {
    const store = loadStore();
    const now = Date.now();
    store.sessions = store.sessions.filter((s) => s.expiresAt > now);

    const rawToken = generateRandomToken(32);
    const csrfToken = generateRandomToken(32);
    const session: SessionRecord = {
      id: crypto.randomUUID(),
      tokenHash: hashToken(rawToken),
      accountId,
      activeProfileId,
      pinUnlockedProfileIds: [],
      csrfToken,
      userAgent: summarizeUserAgent(req.headers['user-agent']),
      ipHash: getClientIpHash(req),
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
      lastSeenAt: now,
    };

    store.sessions.push(session);
    saveStore(store);
    setSessionCookie(res, req, rawToken);
    return { session, rawToken };
  }

  function buildAuthPayload(account: AccountRecord, session: SessionRecord, rawSessionToken?: string) {
    const store = loadStore();
    const profiles = store.profiles
      .filter((p) => p.accountId === account.id)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(sanitizeProfile);

    const activeProfile = session.activeProfileId
      ? profiles.find((p) => p.id === session.activeProfileId && (!p.hasPin || session.pinUnlockedProfileIds.includes(p.id))) ?? null
      : null;

    return {
      authenticated: true,
      csrfToken: session.csrfToken,
      ...(rawSessionToken ? { sessionToken: rawSessionToken } : {}),
      sessionWatermarkId: session.id.slice(0, 8).toUpperCase(),
      account: {
        id: account.id,
        email: account.email,
        displayName: account.displayName,
        isDemo: account.isDemo,
      },
      profiles,
      activeProfile,
    };
  }

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    if (!req.auth) {
      res.json({ authenticated: false });
      return;
    }
    res.json(buildAuthPayload(req.auth.account, req.auth.session));
  });

  app.post('/api/auth/register', (req: Request, res: Response) => {
    if (!verifySameOriginForAuth(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }

    const ipHash = getClientIpHash(req);
    const rate = authRateLimiter.check(`register:${ipHash}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ error: `Too many registration attempts. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const email = validateEmail(req.body?.email);
    const displayName = sanitizeDisplayText(req.body?.displayName, 40);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (displayName.length < 2) {
      res.status(400).json({ error: 'Household name must be at least 2 characters.' });
      return;
    }
    const pwdError = validatePasswordStrength(password);
    if (pwdError) {
      res.status(400).json({ error: pwdError });
      return;
    }

    const store = loadStore();
    if (store.accounts.some((a) => a.email === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const now = Date.now();
    const accountId = crypto.randomUUID();
    const account: AccountRecord = {
      id: accountId,
      email,
      displayName,
      passwordHash: hashSecret(password),
      isDemo: false,
      createdAt: now,
    };

    const primaryProfile: ProfileRecord = {
      id: crypto.randomUUID(),
      accountId,
      name: displayName.split(' ')[0] || 'Owner',
      avatarKey: 'crimson',
      isKids: false,
      maxRating: 'R',
      pinHash: null,
      failedPinAttempts: 0,
      pinLockedUntil: 0,
      isPrimary: true,
      createdAt: now,
    };

    const kidsProfile: ProfileRecord = {
      id: crypto.randomUUID(),
      accountId,
      name: 'Kids',
      avatarKey: 'amber',
      isKids: true,
      maxRating: 'PG',
      pinHash: null,
      failedPinAttempts: 0,
      pinLockedUntil: 0,
      isPrimary: false,
      createdAt: now + 1,
    };

    store.accounts.push(account);
    store.profiles.push(primaryProfile, kidsProfile);
    appendAuditLog(store, accountId, 'ACCOUNT_REGISTERED', `Household created for ${email}.`);
    saveStore(store);

    const { session, rawToken } = createSessionForAccount(req, res, accountId, null);
    res.status(201).json(buildAuthPayload(account, session, rawToken));
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    if (!verifySameOriginForAuth(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }

    const email = validateEmail(req.body?.email) ?? '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const ipHash = getClientIpHash(req);
    const rate = authRateLimiter.check(`login:${ipHash}:${email || 'anon'}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ error: `Too many sign-in attempts. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    if (!email || !password || password.length > 128) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const store = loadStore();
    const account = store.accounts.find((a) => a.email === email && !a.isDemo);
    const valid = account
      ? verifySecret(password, account.passwordHash)
      : verifySecret(password, DUMMY_PASSWORD_HASH) && false;

    if (!account || !valid) {
      if (account) {
        appendAuditLog(store, account.id, 'LOGIN_FAILED', 'Incorrect password attempt.');
        saveStore(store);
      }
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    appendAuditLog(store, account.id, 'SIGN_IN', `Signed in from ${summarizeUserAgent(req.headers['user-agent'])}.`);
    saveStore(store);

    const { session, rawToken } = createSessionForAccount(req, res, account.id, null);
    res.json(buildAuthPayload(account, session, rawToken));
  });

  // Password Reset Request (single-use CSPRNG token stored SHA-256 hashed, 15m TTL)
  app.post('/api/auth/forgot-password', (req: Request, res: Response) => {
    if (!verifySameOriginForAuth(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }

    const ipHash = getClientIpHash(req);
    const rate = authRateLimiter.check(`forgot:${ipHash}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ error: `Too many reset requests. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const email = validateEmail(req.body?.email);
    if (!email) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const store = loadStore();
    const now = Date.now();
    store.passwordResets = store.passwordResets.filter((r) => r.expiresAt > now && r.usedAt === null);

    const account = store.accounts.find((a) => a.email === email && !a.isDemo);

    if (account) {
      // Invalidate any prior unused reset tokens for this account
      store.passwordResets = store.passwordResets.filter((r) => r.accountId !== account.id);
      const rawResetToken = generateRandomToken(24);
      store.passwordResets.push({
        id: crypto.randomUUID(),
        accountId: account.id,
        tokenHash: hashToken(rawResetToken),
        expiresAt: now + RESET_TOKEN_TTL_MS,
        usedAt: null,
        createdAt: now,
      });
      appendAuditLog(store, account.id, 'PASSWORD_RESET_REQUESTED', 'Single-use password reset token issued (15m TTL).');
      saveStore(store);
      // Security: Never expose reset tokens in HTTP responses; dispatch strictly out-of-band via configured mailer.
    }

    res.json({
      ok: true,
      message: 'If an account matches that email, a single-use reset token has been generated (expires in 15 minutes).',
    });
  });

  // Complete Password Reset
  app.post('/api/auth/reset-password', (req: Request, res: Response) => {
    if (!verifySameOriginForAuth(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }

    const ipHash = getClientIpHash(req);
    const rate = authRateLimiter.check(`reset:${ipHash}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ error: `Too many reset attempts. Retry in ${rate.retryAfterSec}s.` });
      return;
    }

    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!/^[a-f0-9]{48}$/i.test(token)) {
      res.status(400).json({ error: 'Invalid or malformed reset token.' });
      return;
    }

    const pwdError = validatePasswordStrength(newPassword);
    if (pwdError) {
      res.status(400).json({ error: pwdError });
      return;
    }

    const store = loadStore();
    const now = Date.now();
    const tokenHash = hashToken(token);
    const record = store.passwordResets.find(
      (r) => timingSafeStringEqual(r.tokenHash, tokenHash) && r.usedAt === null && r.expiresAt > now
    );

    if (!record) {
      res.status(400).json({ error: 'Reset token is invalid or has expired.' });
      return;
    }

    const account = store.accounts.find((a) => a.id === record.accountId && !a.isDemo);
    if (!account) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    record.usedAt = now;
    account.passwordHash = hashSecret(newPassword);
    // Revoke all active sessions for security on password reset
    store.sessions = store.sessions.filter((s) => s.accountId !== account.id);
    appendAuditLog(store, account.id, 'PASSWORD_RESET_COMPLETED', 'Password updated via reset token; all sessions revoked.');
    saveStore(store);

    res.json({ ok: true, message: 'Password updated. You can now sign in with your new password.' });
  });

  app.post('/api/auth/demo', (req: Request, res: Response) => {
    if (!verifySameOriginForAuth(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }

    const ipHash = getClientIpHash(req);
    const rate = authRateLimiter.check(`demo:${ipHash}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ error: `Please wait ${rate.retryAfterSec}s before starting another demo session.` });
      return;
    }

    const store = loadStore();
    const demoAccount = ensureDemoHousehold(store);
    appendAuditLog(store, demoAccount.id, 'DEMO_SESSION', 'Demo household session started.');
    saveStore(store);

    const { session, rawToken } = createSessionForAccount(req, res, demoAccount.id, null);
    res.json(buildAuthPayload(demoAccount, session, rawToken));
  });

  app.post('/api/auth/logout', requireAuth, requireCsrf, (req: Request, res: Response) => {
    const store = loadStore();
    const { account, session } = req.auth!;
    store.sessions = store.sessions.filter((s) => s.id !== session.id);
    appendAuditLog(store, account.id, 'SIGN_OUT', 'Session terminated by user.');
    saveStore(store);
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  app.post('/api/profiles/:id/select', requireAuth, requireCsrf, (req: Request, res: Response) => {
    const profileId = req.params.id;
    const store = loadStore();
    const { account, session } = req.auth!;

    const profile = store.profiles.find((p) => p.id === profileId && p.accountId === account.id);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    const dbSession = store.sessions.find((s) => s.id === session.id);
    if (!dbSession) {
      res.status(401).json({ error: 'Session expired.' });
      return;
    }

    const now = Date.now();
    if (profile.pinHash !== null && !dbSession.pinUnlockedProfileIds.includes(profile.id)) {
      if (profile.pinLockedUntil > now) {
        const lockedSeconds = Math.ceil((profile.pinLockedUntil - now) / 1000);
        res.status(429).json({
          error: `PIN locked after repeated failed attempts. Try again in ${lockedSeconds}s.`,
          pinRequired: true,
          lockedSeconds,
        });
        return;
      }

      const pin = validatePinFormat(req.body?.pin);
      if (!pin) {
        res.status(403).json({
          error: 'Profile PIN is required (4–6 digits).',
          pinRequired: true,
        });
        return;
      }

      const validPin = verifySecret(pin, profile.pinHash);
      if (!validPin) {
        profile.failedPinAttempts += 1;
        if (profile.failedPinAttempts >= PIN_MAX_FAILURES) {
          profile.pinLockedUntil = now + PIN_LOCKOUT_MS;
          profile.failedPinAttempts = 0;
          appendAuditLog(store, account.id, 'PIN_LOCKOUT', `Profile "${profile.name}" locked for 5m after failed PIN attempts.`);
          saveStore(store);
          res.status(429).json({
            error: 'Too many incorrect PIN attempts. Profile locked for 5 minutes.',
            pinRequired: true,
            lockedSeconds: Math.ceil(PIN_LOCKOUT_MS / 1000),
          });
          return;
        }
        const attemptsRemaining = PIN_MAX_FAILURES - profile.failedPinAttempts;
        appendAuditLog(store, account.id, 'PIN_FAILED', `Incorrect PIN for profile "${profile.name}".`);
        saveStore(store);
        res.status(403).json({
          error: `Incorrect PIN. ${attemptsRemaining} attempt${attemptsRemaining === 1 ? '' : 's'} remaining.`,
          pinRequired: true,
          attemptsRemaining,
        });
        return;
      }

      profile.failedPinAttempts = 0;
      profile.pinLockedUntil = 0;
      dbSession.pinUnlockedProfileIds.push(profile.id);
      appendAuditLog(store, account.id, 'PIN_UNLOCKED', `Profile "${profile.name}" unlocked via PIN.`);
    }

    dbSession.activeProfileId = profile.id;
    saveStore(store);

    res.json({
      activeProfile: sanitizeProfile(profile),
    });
  });

  app.post('/api/profiles/lock', requireAuth, requireCsrf, (req: Request, res: Response) => {
    const store = loadStore();
    const dbSession = store.sessions.find((s) => s.id === req.auth!.session.id);
    if (dbSession) {
      dbSession.activeProfileId = null;
      dbSession.pinUnlockedProfileIds = [];
      saveStore(store);
    }
    res.json({ ok: true });
  });

  // Update active viewer's own basic profile info (name, avatarKey, and displayName if primary)
  app.patch('/api/account/profile', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const dbProfile = store.profiles.find((p) => p.id === activeProfile!.id && p.accountId === account.id);
    const dbAccount = store.accounts.find((a) => a.id === account.id);
    if (!dbProfile || !dbAccount) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    if (req.body?.name !== undefined) {
      const cleanName = sanitizeDisplayText(req.body.name, 24);
      if (cleanName.length < 1) {
        res.status(400).json({ error: 'Profile name cannot be empty.' });
        return;
      }
      dbProfile.name = cleanName;
    }

    if (req.body?.avatarKey !== undefined && ALLOWED_AVATARS.includes(req.body.avatarKey)) {
      dbProfile.avatarKey = req.body.avatarKey;
    }

    if (req.body?.displayName !== undefined && dbProfile.isPrimary) {
      const cleanHousehold = sanitizeDisplayText(req.body.displayName, 40);
      if (cleanHousehold.length < 2) {
        res.status(400).json({ error: 'Household name must be at least 2 characters.' });
        return;
      }
      dbAccount.displayName = cleanHousehold;
    }

    if (req.body?.defaultSubtitleCode !== undefined) {
      const rawSub = req.body.defaultSubtitleCode;
      if (rawSub === null || rawSub === '' || rawSub === 'off') {
        dbProfile.defaultSubtitleCode = rawSub === 'off' ? 'off' : null;
      } else if (typeof rawSub === 'string') {
        const cleaned = rawSub.trim().toLowerCase();
        if (!/^[a-z]{2,3}(-[a-z]{2})?$/.test(cleaned)) {
          res.status(400).json({ error: 'Invalid subtitle language code.' });
          return;
        }
        dbProfile.defaultSubtitleCode = cleaned;
      } else {
        res.status(400).json({ error: 'Invalid subtitle language code.' });
        return;
      }
    }

    saveStore(store);
    res.json({
      activeProfile: sanitizeProfile(dbProfile),
      account: {
        id: dbAccount.id,
        email: dbAccount.email,
        displayName: dbAccount.displayName,
        isDemo: dbAccount.isDemo,
      },
    });
  });

  app.post('/api/profiles', requireAuth, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    if (activeProfile && (!activeProfile.isPrimary || activeProfile.isKids)) {
      res.status(403).json({ error: 'Only the primary household profile can create viewer profiles.' });
      return;
    }

    const store = loadStore();
    const existing = store.profiles.filter((p) => p.accountId === account.id);
    if (existing.length >= 6) {
      res.status(400).json({ error: 'Maximum of 6 profiles per household reached.' });
      return;
    }

    const name = sanitizeDisplayText(req.body?.name, 24);
    if (name.length < 1) {
      res.status(400).json({ error: 'Profile name is required.' });
      return;
    }

    const rawAvatar = req.body?.avatarKey;
    const avatarKey: AvatarKey = ALLOWED_AVATARS.includes(rawAvatar) ? rawAvatar : 'silver';
    const isKids = Boolean(req.body?.isKids);

    const requestedRating = req.body?.maxRating as MaturityRating;
    const maxRating: MaturityRating = isKids
      ? 'PG'
      : Object.prototype.hasOwnProperty.call(MATURITY_LEVELS, requestedRating)
        ? requestedRating
        : 'R';

    let pinHash: string | null = null;
    if (req.body?.pin !== undefined && req.body?.pin !== null && String(req.body.pin).trim() !== '') {
      if (isKids) {
        res.status(400).json({ error: 'Kids profiles do not require a PIN lock.' });
        return;
      }
      const validPin = validatePinFormat(req.body.pin);
      if (!validPin) {
        res.status(400).json({ error: 'Profile PIN must be 4 to 6 digits.' });
        return;
      }
      pinHash = hashSecret(validPin);
    }

    const newProfile: ProfileRecord = {
      id: crypto.randomUUID(),
      accountId: account.id,
      name,
      avatarKey,
      isKids,
      maxRating,
      pinHash,
      failedPinAttempts: 0,
      pinLockedUntil: 0,
      isPrimary: false,
      createdAt: Date.now(),
    };

    store.profiles.push(newProfile);
    appendAuditLog(store, account.id, 'PROFILE_CREATED', `Created profile "${name}" (max rating ${maxRating}).`);
    saveStore(store);

    res.status(201).json({ profile: sanitizeProfile(newProfile) });
  });

  app.patch('/api/profiles/:id', requireAuth, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile, session } = req.auth!;
    if (activeProfile && (!activeProfile.isPrimary || activeProfile.isKids)) {
      res.status(403).json({ error: 'Only the primary household profile can modify profile settings.' });
      return;
    }

    const store = loadStore();
    const profile = store.profiles.find((p) => p.id === req.params.id && p.accountId === account.id);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    const touchesRestrictedFields =
      req.body?.pin !== undefined || req.body?.maxRating !== undefined || req.body?.isKids !== undefined;
    const isPinVerifiedForTarget =
      session.pinUnlockedProfileIds.includes(profile.id) ||
      (() => {
        const currentPin = validatePinFormat(req.body?.currentPin);
        return Boolean(currentPin && profile.pinHash && verifySecret(currentPin, profile.pinHash));
      })();

    if (profile.pinHash !== null && (req.body?.pin !== undefined || (touchesRestrictedFields && !isPinVerifiedForTarget))) {
      const currentPin = validatePinFormat(req.body?.currentPin);
      if (!currentPin || !verifySecret(currentPin, profile.pinHash)) {
        res.status(403).json({ error: 'Current 4–6 digit PIN is required to modify protected profile controls.' });
        return;
      }
    }

    if (req.body?.name !== undefined) {
      const name = sanitizeDisplayText(req.body.name, 24);
      if (name.length < 1) {
        res.status(400).json({ error: 'Profile name cannot be empty.' });
        return;
      }
      profile.name = name;
    }

    if (req.body?.avatarKey !== undefined && ALLOWED_AVATARS.includes(req.body.avatarKey)) {
      profile.avatarKey = req.body.avatarKey;
    }

    if (req.body?.isKids !== undefined && !profile.isPrimary) {
      profile.isKids = Boolean(req.body.isKids);
      if (profile.isKids) {
        profile.maxRating = 'PG';
      }
    }

    if (req.body?.maxRating !== undefined && !profile.isKids) {
      const r = req.body.maxRating as MaturityRating;
      if (Object.prototype.hasOwnProperty.call(MATURITY_LEVELS, r)) {
        profile.maxRating = r;
      }
    }

    if (req.body?.pin !== undefined) {
      if (req.body.pin === null || String(req.body.pin).trim() === '') {
        profile.pinHash = null;
        profile.failedPinAttempts = 0;
        profile.pinLockedUntil = 0;
        appendAuditLog(store, account.id, 'PIN_REMOVED', `Removed PIN lock from "${profile.name}".`);
      } else {
        const validPin = validatePinFormat(req.body.pin);
        if (!validPin) {
          res.status(400).json({ error: 'PIN must be 4 to 6 digits.' });
          return;
        }
        profile.pinHash = hashSecret(validPin);
        profile.failedPinAttempts = 0;
        profile.pinLockedUntil = 0;
        const dbSession = store.sessions.find((s) => s.id === session.id);
        if (dbSession && !dbSession.pinUnlockedProfileIds.includes(profile.id)) {
          dbSession.pinUnlockedProfileIds.push(profile.id);
        }
        appendAuditLog(store, account.id, 'PIN_UPDATED', `Enabled or updated PIN lock on "${profile.name}".`);
      }
    }

    saveStore(store);
    res.json({ profile: sanitizeProfile(profile) });
  });

  app.delete('/api/profiles/:id', requireAuth, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    if (activeProfile && (!activeProfile.isPrimary || activeProfile.isKids)) {
      res.status(403).json({ error: 'Only the primary household profile can delete viewer profiles.' });
      return;
    }

    const store = loadStore();
    const profile = store.profiles.find((p) => p.id === req.params.id && p.accountId === account.id);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    if (profile.isPrimary) {
      res.status(400).json({ error: 'Cannot delete the primary household profile.' });
      return;
    }

    store.profiles = store.profiles.filter((p) => p.id !== profile.id);
    store.watchlist = store.watchlist.filter((w) => w.profileId !== profile.id);
    store.favorites = store.favorites.filter((f) => f.profileId !== profile.id);
    store.progress = store.progress.filter((pr) => pr.profileId !== profile.id);
    store.watchHistory = store.watchHistory.filter((h) => h.profileId !== profile.id);
    for (const s of store.sessions) {
      if (s.activeProfileId === profile.id) s.activeProfileId = null;
      s.pinUnlockedProfileIds = s.pinUnlockedProfileIds.filter((id) => id !== profile.id);
    }

    appendAuditLog(store, account.id, 'PROFILE_DELETED', `Deleted profile "${profile.name}".`);
    saveStore(store);
    res.json({ ok: true });
  });

  // Catalog with Movie/Show type, multi-facet filters (country, year, genre, status), sort, scored search & pagination
  app.get('/api/catalog', requireActiveProfile, (req: Request, res: Response) => {
    const profile = req.auth!.activeProfile!;
    const store = loadStore();

    const genreFilter = typeof req.query.genre === 'string' ? req.query.genre.trim() : 'All Titles';
    const mediaTypeFilter = typeof req.query.type === 'string' ? req.query.type.trim() : 'all';
    const countryFilter = typeof req.query.country === 'string' ? sanitizeDisplayText(req.query.country, 64) : 'all';
    const yearFilter = typeof req.query.year === 'string' ? sanitizeDisplayText(req.query.year, 16) : 'all';
    const statusFilter = typeof req.query.status === 'string' ? sanitizeDisplayText(req.query.status, 32) : 'all';
    const rawSort = typeof req.query.sort === 'string' ? req.query.sort.trim() : 'featured';
    const sortMode: CatalogSort =
      rawSort === 'popular' || rawSort === 'newest' || rawSort === 'title' ? rawSort : 'featured';
    const searchQuery = typeof req.query.q === 'string' ? sanitizeDisplayText(req.query.q, 80) : '';

    const watchlistIds = new Set(
      store.watchlist.filter((w) => w.profileId === profile.id).map((w) => w.mediaId)
    );
    const favoriteIds = new Set(
      store.favorites.filter((f) => f.profileId === profile.id).map((f) => f.mediaId)
    );
    const progressMap = new Map(
      store.progress
        .filter((p) => p.profileId === profile.id)
        .map((p) => [p.mediaId, { positionSeconds: p.positionSeconds, durationSeconds: p.durationSeconds, updatedAt: p.updatedAt }])
    );

    const combinedReleased = getAccountCatalog(req.auth!.account.id, store);
    const combinedUpcoming = getAccountUpcoming(req.auth!.account.id, store);
    const includeUpcoming = statusFilter === 'upcoming' || statusFilter === 'announcement' || req.query.includeUpcoming === '1';

    const allowedReleased = combinedReleased.filter((item) => isRatingAllowed(item.maturityRating, profile.maxRating));
    const allowedUpcoming = combinedUpcoming.filter((item) => isRatingAllowed(item.maturityRating, profile.maxRating));
    const allowedCatalog = includeUpcoming ? [...allowedReleased, ...allowedUpcoming] : allowedReleased;

    const facetPool = [...allowedReleased, ...allowedUpcoming];
    const countries = Array.from(new Set(facetPool.map((item) => item.country).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b)
    );
    const years = Array.from(new Set(facetPool.map((item) => item.year))).sort((a, b) => b - a);

    const filtered = scoreAndFilterCatalog(allowedCatalog, {
      genre: genreFilter,
      mediaType: mediaTypeFilter,
      country: countryFilter || 'all',
      year: yearFilter || 'all',
      releaseStatus: statusFilter || 'all',
      sort: sortMode,
      query: searchQuery,
    });

    const parsedPage = typeof req.query.page === 'string' ? Number.parseInt(req.query.page, 10) : 1;
    const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
    const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : NaN;
    const pageSize =
      Number.isFinite(rawLimit) && rawLimit >= 1
        ? Math.min(100, rawLimit)
        : Math.max(1, filtered.length);
    const offset = (page - 1) * pageSize;
    const paginated = filtered.slice(offset, offset + pageSize);

    const serializeItem = (item: MediaItem) => {
      const prog = progressMap.get(item.id);
      const ratingStats = summarizeRatingsForMedia(store, req.auth!.account.id, item.id, profile.id);
      const builtInEpCount = item.mediaType === 'show' ? getBuiltInEpisodesForMedia(item.id).length : 0;
      const customEpCount =
        item.mediaType === 'show'
          ? store.episodes.filter((ep) => ep.accountId === req.auth!.account.id && ep.mediaId === item.id).length
          : 0;
      return {
        id: item.id,
        mediaType: item.mediaType,
        seasonsLabel: item.seasonsLabel ?? null,
        title: item.title,
        tagline: item.tagline,
        synopsis: item.synopsis,
        explanation: item.explanation ?? '',
        director: item.director,
        cast: item.cast,
        year: item.year,
        country: item.country,
        durationLabel: item.durationLabel,
        durationSeconds: item.durationSeconds,
        maturityRating: item.maturityRating,
        genres: item.genres,
        quality: item.quality,
        audio: item.audio,
        audioTracks: resolveAudioTracks(item),
        subtitleTracks: resolveSubtitleTracks(item),
        backdropUrl: item.backdropUrl,
        featured: item.featured,
        trendingRank: item.trendingRank ?? null,
        viewCount: item.viewCount ?? 0,
        popularityScore: item.popularityScore ?? 0,
        inWatchlist: watchlistIds.has(item.id),
        isFavorite: favoriteIds.has(item.id),
        progressSeconds: prog?.positionSeconds ?? 0,
        lastWatchedAt: prog?.updatedAt ?? 0,
        isUpcoming: Boolean(item.isUpcoming),
        releaseDateLabel: item.releaseDateLabel ?? null,
        releaseStatus: item.releaseStatus ?? null,
        isCustom: Boolean(item.isCustom),
        averageRating: ratingStats.averageRating,
        ratingCount: ratingStats.ratingCount,
        episodeCount: builtInEpCount + customEpCount,
        introStartSec: item.introStartSec ?? (item.mediaType === 'movie' ? 1 : 2),
        introEndSec: item.introEndSec ?? (item.mediaType === 'movie' ? 5 : 7),
        recapEndSec: item.recapEndSec ?? null,
      };
    };

    res.json({
      genres: ALL_GENRES,
      countries,
      years,
      items: paginated.map(serializeItem),
      totalAllowedCount: allowedReleased.length,
      totalCount: filtered.length,
      page,
      pageSize,
      hasMore: offset + paginated.length < filtered.length,
    });
  });

  // Upcoming releases endpoint filtered by active profile maturity rating
  app.get('/api/catalog/upcoming', requireActiveProfile, (req: Request, res: Response) => {
    const profile = req.auth!.activeProfile!;
    const store = loadStore();

    const watchlistIds = new Set(
      store.watchlist.filter((w) => w.profileId === profile.id).map((w) => w.mediaId)
    );
    const favoriteIds = new Set(
      store.favorites.filter((f) => f.profileId === profile.id).map((f) => f.mediaId)
    );
    const reminderIds = new Set(
      store.reminders.filter((r) => r.profileId === profile.id).map((r) => r.mediaId)
    );

    const combinedUpcoming = getAccountUpcoming(req.auth!.account.id, store);
    const allowedUpcoming = combinedUpcoming.filter((item) =>
      isRatingAllowed(item.maturityRating, profile.maxRating)
    );

    const items = allowedUpcoming.map((item) => {
      const ratingStats = summarizeRatingsForMedia(store, req.auth!.account.id, item.id, profile.id);
      return {
        id: item.id,
        mediaType: item.mediaType,
        seasonsLabel: item.seasonsLabel ?? null,
        title: item.title,
        tagline: item.tagline,
        synopsis: item.synopsis,
        explanation: item.explanation ?? '',
        director: item.director,
        cast: item.cast,
        year: item.year,
        country: item.country,
        durationLabel: item.durationLabel,
        durationSeconds: item.durationSeconds,
        maturityRating: item.maturityRating,
        genres: item.genres,
        quality: item.quality,
        audio: item.audio,
        audioTracks: resolveAudioTracks(item),
        subtitleTracks: resolveSubtitleTracks(item),
        backdropUrl: item.backdropUrl,
        featured: false,
        trendingRank: null,
        viewCount: item.viewCount ?? 0,
        popularityScore: item.popularityScore ?? 0,
        inWatchlist: watchlistIds.has(item.id),
        isFavorite: favoriteIds.has(item.id),
        reminderSet: reminderIds.has(item.id),
        progressSeconds: 0,
        lastWatchedAt: 0,
        isUpcoming: true,
        releaseDateLabel: item.releaseDateLabel ?? 'Coming Soon',
        releaseStatus: item.releaseStatus ?? 'announcement',
        isCustom: Boolean(item.isCustom),
        averageRating: ratingStats.averageRating,
        ratingCount: ratingStats.ratingCount,
      };
    });

    res.json({
      items,
      totalAllowedCount: allowedUpcoming.length,
    });
  });

  // Personalized "Because you watched..." recommendations scoped by active profile maturity
  app.get('/api/catalog/recommendations', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const allowed = getAccountCatalog(account.id, store).filter((item) =>
      isRatingAllowed(item.maturityRating, profile!.maxRating)
    );
    if (allowed.length === 0) {
      res.json({ basisTitle: null, reason: 'Explore popular picks in your vault', items: [] });
      return;
    }

    const byId = new Map(allowed.map((item) => [item.id, item]));
    const profileHistory = store.watchHistory
      .filter((h) => h.profileId === profile!.id && byId.has(h.mediaId))
      .sort((a, b) => b.watchedAt - a.watchedAt);
    const profileFavorites = store.favorites
      .filter((f) => f.profileId === profile!.id && byId.has(f.mediaId))
      .sort((a, b) => b.favoritedAt - a.favoritedAt);
    const topRatings = store.ratings
      .filter((r) => r.profileId === profile!.id && r.rating >= 4 && byId.has(r.mediaId))
      .sort((a, b) => b.rating - a.rating || b.updatedAt - a.updatedAt);

    let basisItem: MediaItem | null = null;
    let reason = 'Curated from popular titles in your vault';
    if (profileHistory.length > 0) {
      basisItem = byId.get(profileHistory[0].mediaId) ?? null;
      if (basisItem) reason = `Because you watched ${basisItem.title}`;
    } else if (profileFavorites.length > 0) {
      basisItem = byId.get(profileFavorites[0].mediaId) ?? null;
      if (basisItem) reason = `Because you favorited ${basisItem.title}`;
    } else if (topRatings.length > 0) {
      basisItem = byId.get(topRatings[0].mediaId) ?? null;
      if (basisItem) reason = `Because you rated ${basisItem.title} highly`;
    }

    const watchedIds = new Set(profileHistory.map((h) => h.mediaId));
    const watchlistIds = new Set(
      store.watchlist.filter((w) => w.profileId === profile!.id).map((w) => w.mediaId)
    );
    const favoriteIds = new Set(
      store.favorites.filter((f) => f.profileId === profile!.id).map((f) => f.mediaId)
    );
    const progressByMedia = new Map(
      store.progress
        .filter((p) => p.profileId === profile!.id && !p.episodeId)
        .map((p) => [p.mediaId, p])
    );

    const basisGenres = new Set(basisItem?.genres ?? []);
    const scored = allowed
      .filter((item) => !basisItem || item.id !== basisItem.id)
      .map((item) => {
        const sharedGenres = basisItem
          ? item.genres.filter((g) => basisGenres.has(g)).length
          : 0;
        const sameDirector = basisItem && item.director === basisItem.director ? 3 : 0;
        const sameType = basisItem && item.mediaType === basisItem.mediaType ? 1 : 0;
        const unwatchedBoost = watchedIds.has(item.id) ? -2 : 2;
        const popBoost = (item.popularityScore ?? 0) / 100;
        const score = sharedGenres * 4 + sameDirector + sameType + unwatchedBoost + popBoost;
        return { item, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

    const items = scored.map(({ item }) => {
      const prog = progressByMedia.get(item.id);
      const ratingStats = summarizeRatingsForMedia(store, account.id, item.id, profile!.id);
      return {
        id: item.id,
        mediaType: item.mediaType,
        seasonsLabel: item.seasonsLabel ?? null,
        title: item.title,
        tagline: item.tagline,
        synopsis: item.synopsis,
        explanation: item.explanation ?? '',
        director: item.director,
        cast: item.cast,
        year: item.year,
        country: item.country,
        durationLabel: item.durationLabel,
        durationSeconds: item.durationSeconds,
        maturityRating: item.maturityRating,
        genres: item.genres,
        quality: item.quality,
        audio: item.audio,
        audioTracks: resolveAudioTracks(item),
        subtitleTracks: resolveSubtitleTracks(item),
        backdropUrl: item.backdropUrl,
        featured: item.featured,
        trendingRank: item.trendingRank ?? null,
        viewCount: item.viewCount ?? 0,
        popularityScore: item.popularityScore ?? 0,
        inWatchlist: watchlistIds.has(item.id),
        isFavorite: favoriteIds.has(item.id),
        progressSeconds: prog?.positionSeconds ?? 0,
        lastWatchedAt: prog?.updatedAt ?? 0,
        isUpcoming: false,
        releaseStatus: item.releaseStatus ?? null,
        isCustom: Boolean(item.isCustom),
        averageRating: ratingStats.averageRating,
        ratingCount: ratingStats.ratingCount,
      };
    });

    res.json({
      basisTitle: basisItem?.title ?? null,
      reason,
      items,
    });
  });

  // Chapters for playback timeline scrubbing and chapter picker drawer
  app.get('/api/media/:mediaId/chapters', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isRatingAllowed(media.maturityRating, profile!.maxRating)) {
      res.status(403).json({ error: 'Title restricted for this profile.' });
      return;
    }

    const episodeId = typeof req.query.episodeId === 'string' && req.query.episodeId.trim()
      ? req.query.episodeId.trim()
      : null;
    let durationSec = media.durationSeconds || 24;
    let chapterKey = media.id;

    if (episodeId) {
      const episodes = getAccountEpisodes(account.id, media.id, store);
      const matched = episodes.find((ep) => ep.id === episodeId);
      if (matched) {
        durationSec = matched.durationSeconds || durationSec;
        chapterKey = matched.id;
      }
    }

    const customChapters = store.chapters
      .filter((c) => c.accountId === account.id && c.mediaId === media.id && (c.episodeId ?? null) === episodeId)
      .sort((a, b) => a.startSec - b.startSec)
      .map((c) => ({
        id: c.id,
        title: c.title,
        startSec: c.startSec,
        description: c.description,
      }));

    const chapters = customChapters.length > 0 ? customChapters : getChaptersForMedia(chapterKey, durationSec);
    res.json({
      mediaId: media.id,
      episodeId,
      chapters,
    });
  });

  // Admin: Fetch chapters & skip-intro/recap markers for a film or episode
  app.get('/api/admin/media/:mediaId/chapters', requireAdmin, (req: Request, res: Response) => {
    const { account } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    const episodeId = typeof req.query.episodeId === 'string' && req.query.episodeId.trim()
      ? req.query.episodeId.trim()
      : null;

    let durationSec = media.durationSeconds || 24;
    let chapterKey = media.id;
    let introStartSec: number | null = media.introStartSec ?? (media.mediaType === 'movie' ? 1 : 2);
    let introEndSec: number | null = media.introEndSec ?? (media.mediaType === 'movie' ? 5 : 7);
    let recapEndSec: number | null = media.recapEndSec ?? null;

    if (episodeId) {
      const episodes = getAccountEpisodes(account.id, media.id, store);
      const ep = episodes.find((e) => e.id === episodeId);
      if (!ep) {
        res.status(404).json({ error: 'Episode not found.' });
        return;
      }
      durationSec = ep.durationSeconds || durationSec;
      chapterKey = ep.id;
      introStartSec = ep.introStartSec ?? null;
      introEndSec = ep.introEndSec ?? null;
      recapEndSec = ep.recapEndSec ?? null;
    }

    const customRows = store.chapters
      .filter((c) => c.accountId === account.id && c.mediaId === media.id && (c.episodeId ?? null) === episodeId)
      .sort((a, b) => a.startSec - b.startSec);

    const chapters = customRows.length > 0
      ? customRows.map((c) => ({ id: c.id, title: c.title, startSec: c.startSec, description: c.description }))
      : getChaptersForMedia(chapterKey, durationSec);

    res.json({
      mediaId: media.id,
      episodeId,
      durationSeconds: durationSec,
      isCustom: customRows.length > 0,
      introStartSec,
      introEndSec,
      recapEndSec,
      chapters,
    });
  });

  // Admin: Save Skip Intro / Recap timestamps for a film or episode
  app.patch('/api/admin/media/:mediaId/markers', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    const episodeId = typeof req.body?.episodeId === 'string' && req.body.episodeId.trim()
      ? req.body.episodeId.trim()
      : null;

    let maxDur = media.durationSeconds || 36000;
    if (episodeId) {
      const episodes = getAccountEpisodes(account.id, media.id, store);
      const ep = episodes.find((e) => e.id === episodeId);
      if (!ep) {
        res.status(404).json({ error: 'Episode not found.' });
        return;
      }
      maxDur = ep.durationSeconds || maxDur;
    }

    const parseSec = (val: unknown): number | null => {
      if (val === null || val === undefined || val === '') return null;
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0) return null;
      return Math.min(maxDur, Math.round(n));
    };

    const introStartSec = parseSec(req.body?.introStartSec);
    const introEndSec = parseSec(req.body?.introEndSec);
    const recapEndSec = parseSec(req.body?.recapEndSec);

    if (introStartSec !== null && introEndSec !== null && introEndSec < introStartSec) {
      res.status(400).json({ error: 'Intro end time must be after or equal to intro start time.' });
      return;
    }

    let existing = store.mediaOverrides.find(
      (o) => o.accountId === account.id && o.mediaId === media.id && (o.episodeId ?? null) === episodeId
    );
    if (!existing) {
      existing = { accountId: account.id, mediaId: media.id, episodeId, updatedAt: Date.now() };
      store.mediaOverrides.push(existing);
    }
    existing.introStartSec = introStartSec;
    existing.introEndSec = introEndSec;
    existing.recapEndSec = recapEndSec;
    existing.updatedAt = Date.now();

    if (episodeId) {
      const customEp = store.episodes.find(
        (e) => e.accountId === account.id && e.mediaId === media.id && e.id === episodeId
      );
      if (customEp) {
        customEp.introStartSec = introStartSec;
        customEp.introEndSec = introEndSec;
        customEp.recapEndSec = recapEndSec;
      }
    }

    appendMediaActivity(store, {
      accountId: account.id,
      adminAccountId: account.id,
      adminProfileName: activeProfile?.name || 'Admin',
      action: 'updated',
      mediaId: media.id,
      mediaTitle: media.title,
      summary: episodeId
        ? `Updated skip markers for an episode of "${media.title}".`
        : `Updated skip intro/recap markers for "${media.title}".`,
      changedFields: [
        { field: 'markers', label: 'Skip Timestamps', previousValue: '—', nextValue: `Intro ${introStartSec ?? 'off'}–${introEndSec ?? 'off'}s, Recap ${recapEndSec ?? 'off'}s` },
      ],
      imageChanged: false,
      previousImageUrl: null,
      nextImageUrl: null,
    });
    saveStore(store);
    res.json({ ok: true, introStartSec, introEndSec, recapEndSec });
  });

  // Admin: Replace or append chapters for a film or episode
  app.put('/api/admin/media/:mediaId/chapters', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    const episodeId = typeof req.body?.episodeId === 'string' && req.body.episodeId.trim()
      ? req.body.episodeId.trim()
      : null;
    let maxDur = media.durationSeconds || 36000;
    if (episodeId) {
      const episodes = getAccountEpisodes(account.id, media.id, store);
      const ep = episodes.find((e) => e.id === episodeId);
      if (!ep) {
        res.status(404).json({ error: 'Episode not found.' });
        return;
      }
      maxDur = ep.durationSeconds || maxDur;
    }

    const rawChapters = Array.isArray(req.body?.chapters) ? req.body.chapters : null;
    if (!rawChapters) {
      res.status(400).json({ error: 'chapters array is required.' });
      return;
    }

    const sanitized = rawChapters
      .slice(0, 40)
      .map((entry: any) => {
        const title = sanitizeDisplayText(entry?.title ?? '', 80);
        const description = sanitizeDisplayText(entry?.description ?? '', 180);
        const startSec = Math.max(0, Math.min(maxDur, Math.round(Number(entry?.startSec) || 0)));
        if (title.length < 2) return null;
        return {
          id: typeof entry?.id === 'string' && entry.id.trim() ? entry.id.trim().slice(0, 64) : crypto.randomUUID(),
          accountId: account.id,
          mediaId: media.id,
          episodeId,
          title,
          description: description || undefined,
          startSec,
        };
      })
      .filter((x: any): x is NonNullable<typeof x> => x !== null)
      .sort((a: any, b: any) => a.startSec - b.startSec);

    store.chapters = store.chapters.filter(
      (c) => !(c.accountId === account.id && c.mediaId === media.id && (c.episodeId ?? null) === episodeId)
    );
    store.chapters.push(...sanitized);

    appendMediaActivity(store, {
      accountId: account.id,
      adminAccountId: account.id,
      adminProfileName: activeProfile?.name || 'Admin',
      action: 'updated',
      mediaId: media.id,
      mediaTitle: media.title,
      summary: sanitized.length === 0
        ? `Reset chapters on "${media.title}" to studio defaults.`
        : `Saved ${sanitized.length} timeline chapter${sanitized.length === 1 ? '' : 's'} on "${media.title}".`,
      changedFields: [
        { field: 'chapters', label: 'Chapters', previousValue: '—', nextValue: `${sanitized.length} chapter(s)` },
      ],
      imageChanged: false,
      previousImageUrl: null,
      nextImageUrl: null,
    });
    saveStore(store);

    res.json({
      ok: true,
      chapters: sanitized.map((c: { id: string; title: string; startSec: number; description?: string }) => ({
        id: c.id,
        title: c.title,
        startSec: c.startSec,
        description: c.description,
      })),
      isCustom: sanitized.length > 0,
    });
  });

  // Safe static cover serving for Admin uploaded backdrops
  app.get('/api/covers/:filename', requireAuth, (req: Request, res: Response) => {
    const filePath = resolveSafeMediaPath(COVERS_ROOT, req.params.filename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Cover artwork not found.' });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const mime =
      ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    const coverStream = fs.createReadStream(filePath);
    coverStream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    res.on('close', () => {
      if (!coverStream.destroyed) coverStream.destroy();
    });
    coverStream.pipe(res);
  });

  // Admin Studio CMS: Overview + Upload Video + Upload Cover + Create/Update/Delete Media
  app.get('/api/admin/media', requireAdmin, (req: Request, res: Response) => {
    const accountId = req.auth!.account.id;
    const store = loadStore();
    const combined = [...getAccountCatalog(accountId, store), ...getAccountUpcoming(accountId, store)];

    res.json({
      items: combined.map((item) => ({
        id: item.id,
        title: item.title,
        mediaType: item.mediaType,
        seasonsLabel: item.seasonsLabel ?? null,
        tagline: item.tagline,
        synopsis: item.synopsis,
        explanation: item.explanation ?? '',
        director: item.director,
        cast: item.cast,
        year: item.year,
        country: item.country,
        durationLabel: item.durationLabel,
        durationSeconds: item.durationSeconds,
        maturityRating: item.maturityRating,
        genres: item.genres,
        quality: item.quality,
        audio: item.audio,
        audioTracks: resolveAudioTracks(item),
        subtitleTracks: resolveSubtitleTracks(item),
        backdropUrl: item.backdropUrl,
        mediaFilename: item.mediaFilename ?? null,
        featured: item.featured,
        popularityScore: item.popularityScore ?? 0,
        viewCount: item.viewCount ?? 0,
        isUpcoming: Boolean(item.isUpcoming),
        releaseDateLabel: item.releaseDateLabel ?? null,
        releaseStatus: item.releaseStatus ?? null,
        isCustom: Boolean(item.isCustom),
      })),
      genres: ALL_GENRES.filter((g) => g !== 'All Titles'),
      studioVideos: STUDIO_MEDIA_FILES,
      curatedBackdrops: CURATED_BACKDROPS,
    });
  });

  function hasValidVideoMagicBytes(buf: Buffer, isWebm: boolean): boolean {
    if (isWebm) {
      // EBML header: 1A 45 DF A3
      return buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    }
    // ISO Base Media / MP4 'ftyp' box at offset 4
    return buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }

  function hasValidImageMagicBytes(buf: Buffer, ext: '.jpg' | '.png' | '.webp'): boolean {
    if (ext === '.jpg') {
      return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (ext === '.png') {
      return (
        buf.length >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      );
    }
    // WebP: RIFF....WEBP
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }

  app.post(
    '/api/admin/media/upload',
    requireAdmin,
    requireCsrf,
    express.raw({ type: ['video/mp4', 'video/webm'], limit: '50mb' }),
    (req: Request, res: Response) => {
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length < 32) {
        res.status(400).json({ error: 'Valid MP4 or WebM video file required (max 50MB).' });
        return;
      }

      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      const isWebm = contentType.includes('video/webm');
      if (!hasValidVideoMagicBytes(buf, isWebm)) {
        res.status(400).json({ error: 'Uploaded file header does not match valid MP4 or WebM media.' });
        return;
      }

      const ext = isWebm ? '.webm' : '.mp4';
      if (!fs.existsSync(MEDIA_ROOT)) {
        fs.mkdirSync(MEDIA_ROOT, { recursive: true, mode: 0o755 });
      }

      const filename = `custom-${crypto.randomUUID()}${ext}`;
      const targetPath = resolveSafeMediaPath(MEDIA_ROOT, filename);
      if (!targetPath) {
        res.status(400).json({ error: 'Invalid upload path.' });
        return;
      }

      fs.writeFileSync(targetPath, buf, { mode: 0o644 });
      const store = loadStore();
      const sizeKb = Math.round(buf.length / 1024);
      appendAuditLog(
        store,
        req.auth!.account.id,
        'MEDIA_FILE_UPLOADED',
        `Uploaded studio stream ${filename} (${sizeKb} KB).`
      );
      appendMediaActivity(store, {
        accountId: req.auth!.account.id,
        adminAccountId: req.auth!.account.id,
        adminProfileName: req.auth!.activeProfile!.name,
        action: 'video_uploaded',
        mediaId: null,
        mediaTitle: filename,
        summary: `Uploaded ${isWebm ? 'WebM' : 'MP4'} studio video stream (${sizeKb} KB).`,
        changedFields: [
          {
            field: 'mediaFilename',
            label: 'Video File',
            previousValue: 'None',
            nextValue: filename,
          },
        ],
        imageChanged: false,
        previousImageUrl: null,
        nextImageUrl: null,
      });
      saveStore(store);

      res.status(201).json({ mediaFilename: filename, sizeBytes: buf.length });
    }
  );

  app.post(
    '/api/admin/media/upload-cover',
    requireAdmin,
    requireCsrf,
    express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }),
    (req: Request, res: Response) => {
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length < 32) {
        res.status(400).json({ error: 'Valid JPEG, PNG, or WebP cover image required (max 5MB).' });
        return;
      }

      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      const ext: '.jpg' | '.png' | '.webp' = contentType.includes('png')
        ? '.png'
        : contentType.includes('webp')
          ? '.webp'
          : '.jpg';
      if (!hasValidImageMagicBytes(buf, ext)) {
        res.status(400).json({ error: 'Uploaded cover file header does not match JPEG, PNG, or WebP.' });
        return;
      }

      if (!fs.existsSync(COVERS_ROOT)) {
        fs.mkdirSync(COVERS_ROOT, { recursive: true, mode: 0o750 });
      }

      const filename = `cover-${crypto.randomUUID()}${ext}`;
      const targetPath = resolveSafeMediaPath(COVERS_ROOT, filename);
      if (!targetPath) {
        res.status(400).json({ error: 'Invalid cover path.' });
        return;
      }

      fs.writeFileSync(targetPath, buf, { mode: 0o640 });
      const backdropUrl = `/api/covers/${encodeURIComponent(filename)}`;
      const sizeKb = Math.round(buf.length / 1024);
      const store = loadStore();
      appendAuditLog(
        store,
        req.auth!.account.id,
        'MEDIA_COVER_UPLOADED',
        `Uploaded cover artwork ${filename} (${sizeKb} KB).`
      );
      appendMediaActivity(store, {
        accountId: req.auth!.account.id,
        adminAccountId: req.auth!.account.id,
        adminProfileName: req.auth!.activeProfile!.name,
        action: 'image_changed',
        mediaId: null,
        mediaTitle: filename,
        summary: `Uploaded cover artwork image (${sizeKb} KB, ${ext.slice(1).toUpperCase()}).`,
        changedFields: [
          {
            field: 'backdropUrl',
            label: 'Cover Image',
            previousValue: 'None',
            nextValue: filename,
          },
        ],
        imageChanged: true,
        previousImageUrl: null,
        nextImageUrl: backdropUrl,
      });
      saveStore(store);

      res.status(201).json({ backdropUrl });
    }
  );

  const normalizeAdminMediaInput = (
    body: Record<string, unknown>,
    existing?: CustomMediaRecord
  ): { ok: true; data: Omit<CustomMediaRecord, 'id' | 'accountId' | 'createdAt'> } | { ok: false; error: string } => {
    const title = sanitizeDisplayText(body.title ?? existing?.title ?? '', 120);
    if (title.length < 2) {
      return { ok: false, error: 'Title must be at least 2 characters.' };
    }
    const tagline = sanitizeDisplayText(body.tagline ?? existing?.tagline ?? '', 220);
    const synopsis = sanitizeDisplayText(body.synopsis ?? existing?.synopsis ?? '', 1200);
    const explanation = sanitizeDisplayText(body.explanation ?? existing?.explanation ?? '', 2400);
    if (synopsis.length < 10) {
      return { ok: false, error: 'Synopsis must be at least 10 characters.' };
    }
    if (explanation.length < 10) {
      return { ok: false, error: 'Video explanation and production notes must be at least 10 characters.' };
    }

    const mediaType = (body.mediaType ?? existing?.mediaType) === 'show' ? 'show' : 'movie';
    const seasonsLabel =
      mediaType === 'show'
        ? sanitizeDisplayText(body.seasonsLabel ?? existing?.seasonsLabel ?? '1 Season', 60) || '1 Season'
        : undefined;
    const director = sanitizeDisplayText(body.director ?? existing?.director ?? 'In-House Studio', 100) || 'In-House Studio';

    const rawCast = body.cast ?? existing?.cast ?? [];
    const cast = Array.isArray(rawCast)
      ? rawCast.map((c) => sanitizeDisplayText(c, 60)).filter(Boolean).slice(0, 12)
      : String(rawCast)
          .split(',')
          .map((c) => sanitizeDisplayText(c, 60))
          .filter(Boolean)
          .slice(0, 12);

    const parsedYear = Number(body.year ?? existing?.year ?? new Date().getFullYear());
    const year = Number.isFinite(parsedYear) ? Math.min(2035, Math.max(1920, Math.round(parsedYear))) : 2026;
    const country = sanitizeDisplayText(body.country ?? existing?.country ?? 'United States', 64) || 'United States';

    const isUpcoming = Boolean(body.isUpcoming ?? existing?.isUpcoming ?? false);
    const releaseDateLabel = isUpcoming
      ? sanitizeDisplayText(body.releaseDateLabel ?? existing?.releaseDateLabel ?? 'Coming Soon', 32) || 'Coming Soon'
      : undefined;

    const rawReleaseStatus = typeof body.releaseStatus === 'string' ? body.releaseStatus.trim() : '';
    const releaseStatus: ReleaseStatus | null = isUpcoming
      ? 'announcement'
      : ALLOWED_RELEASE_STATUSES.includes(rawReleaseStatus as ReleaseStatus)
        ? (rawReleaseStatus as ReleaseStatus)
        : body.releaseStatus === null || body.releaseStatus === ''
          ? null
          : existing?.releaseStatus ?? null;

    const parsedDuration = Number(body.durationSeconds ?? existing?.durationSeconds ?? 24);
    const durationSeconds = isUpcoming
      ? 0
      : Number.isFinite(parsedDuration)
        ? Math.min(36000, Math.max(5, Math.round(parsedDuration)))
        : 24;
    const durationLabel =
      sanitizeDisplayText(body.durationLabel ?? existing?.durationLabel ?? `${durationSeconds}s`, 32) ||
      (isUpcoming ? 'TBA' : `${durationSeconds}s`);

    const rawRating = String(body.maturityRating ?? existing?.maturityRating ?? 'PG-13') as MaturityRating;
    const maturityRating: MaturityRating = Object.prototype.hasOwnProperty.call(MATURITY_LEVELS, rawRating)
      ? rawRating
      : 'PG-13';

    const allowedGenreSet = new Set<string>(ALL_GENRES.filter((g) => g !== 'All Titles'));
    const rawGenres = body.genres ?? existing?.genres ?? ['Drama'];
    const genres = (Array.isArray(rawGenres) ? rawGenres : [rawGenres])
      .map((g) => sanitizeDisplayText(g, 40))
      .filter((g) => allowedGenreSet.has(g));
    if (genres.length === 0) {
      genres.push('Drama');
    }

    const quality = (body.quality ?? existing?.quality) === '1080p HD' ? '1080p HD' : '4K HDR';
    const audio = (body.audio ?? existing?.audio) === '5.1 Surround' ? '5.1 Surround' : 'Dolby Atmos';

    const rawAudioTracks = Array.isArray(body.audioTracks) ? body.audioTracks : existing?.audioTracks;
    const audioTracks: AudioTrackOption[] =
      Array.isArray(rawAudioTracks) && rawAudioTracks.length > 0
        ? rawAudioTracks
            .map((t) => ({
              code: sanitizeDisplayText((t as AudioTrackOption)?.code, 16).toLowerCase(),
              label: sanitizeDisplayText((t as AudioTrackOption)?.label, 48),
              channelFormat: sanitizeDisplayText((t as AudioTrackOption)?.channelFormat, 32) || audio,
            }))
            .filter((t) => t.code && t.label)
            .slice(0, 8)
        : [
            { code: 'en', label: 'English [Original]', channelFormat: audio },
            { code: 'es', label: 'Español', channelFormat: '5.1 Surround' },
          ];

    const rawSubTracks = Array.isArray(body.subtitleTracks) ? body.subtitleTracks : existing?.subtitleTracks;
    const subtitleTracks: SubtitleTrackOption[] =
      Array.isArray(rawSubTracks) && rawSubTracks.length > 0
        ? rawSubTracks
            .map((t) => ({
              code: sanitizeDisplayText((t as SubtitleTrackOption)?.code, 16).toLowerCase(),
              label: sanitizeDisplayText((t as SubtitleTrackOption)?.label, 48),
            }))
            .filter((t) => t.code && t.label)
            .slice(0, 10)
        : [
            { code: 'en-cc', label: 'English [CC]' },
            { code: 'es', label: 'Español' },
          ];

    const rawBackdrop = typeof body.backdropUrl === 'string' ? body.backdropUrl.trim() : '';
    let validBackdrop = existing?.backdropUrl ?? CURATED_BACKDROPS[0].url;
    if (rawBackdrop !== '') {
      const checkedBackdrop = validateCoverBackdropUrl(rawBackdrop);
      if (!checkedBackdrop) {
        return {
          ok: false,
          error: 'Cover image URL must be a valid https:// image link or local studio backdrop.',
        };
      }
      validBackdrop = checkedBackdrop;
    }

    let mediaFilename: string | undefined = existing?.mediaFilename;
    if (!isUpcoming) {
      const candidate = String(body.mediaFilename ?? existing?.mediaFilename ?? STUDIO_MEDIA_FILES[0]).trim();
      const safeFile = resolveSafeMediaPath(MEDIA_ROOT, candidate);
      if (!safeFile || !fs.existsSync(safeFile)) {
        return { ok: false, error: 'Selected video file is unavailable. Upload an MP4/WebM or pick a studio stream.' };
      }
      mediaFilename = path.basename(safeFile);
    } else {
      mediaFilename = undefined;
    }

    const featured = Boolean(body.featured ?? existing?.featured ?? false) && !isUpcoming;
    const rawPop = Number(body.popularityScore ?? existing?.popularityScore ?? 88);
    const popularityScore = Number.isFinite(rawPop) ? Math.min(100, Math.max(0, Math.round(rawPop))) : 88;
    const viewCount = existing?.viewCount ?? (popularityScore >= 85 ? 115_000 : 25_000);

    return {
      ok: true,
      data: {
        mediaType,
        seasonsLabel,
        title,
        tagline: tagline || title,
        synopsis,
        explanation,
        director,
        cast: cast.length > 0 ? cast : ['Studio Ensemble'],
        year,
        country,
        durationLabel,
        durationSeconds,
        maturityRating,
        genres,
        quality,
        audio,
        audioTracks,
        subtitleTracks,
        backdropUrl: validBackdrop,
        mediaFilename,
        featured,
        viewCount,
        popularityScore,
        isUpcoming,
        releaseDateLabel,
        releaseStatus,
      },
    };
  };

  app.post('/api/admin/media', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const parsed = normalizeAdminMediaInput((req.body ?? {}) as Record<string, unknown>);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const store = loadStore();
    const record: CustomMediaRecord = {
      id: `custom-${crypto.randomUUID().slice(0, 12)}`,
      accountId: req.auth!.account.id,
      ...parsed.data,
      createdAt: Date.now(),
    };

    if (record.featured) {
      for (const m of store.customMedia) {
        if (m.accountId === req.auth!.account.id) m.featured = false;
      }
    }

    store.customMedia.unshift(record);
    appendAuditLog(
      store,
      req.auth!.account.id,
      'MEDIA_ADDED',
      `Published "${record.title}" (${record.maturityRating}${record.isUpcoming ? ', Coming Soon' : ''}).`
    );
    appendMediaActivity(store, {
      accountId: req.auth!.account.id,
      adminAccountId: req.auth!.account.id,
      adminProfileName: req.auth!.activeProfile!.name,
      action: 'added',
      mediaId: record.id,
      mediaTitle: record.title,
      summary: `Published ${record.mediaType === 'show' ? 'series' : 'film'} "${record.title}" (${record.year}, ${record.maturityRating}${record.isUpcoming ? ', Coming Soon' : ''}).`,
      changedFields: [
        { field: 'title', label: 'Title', previousValue: '—', nextValue: record.title },
        { field: 'genres', label: 'Genres', previousValue: '—', nextValue: record.genres.join(', ') },
        { field: 'maturityRating', label: 'Maturity Rating', previousValue: '—', nextValue: record.maturityRating },
        { field: 'backdropUrl', label: 'Cover Image', previousValue: '—', nextValue: record.backdropUrl },
      ],
      imageChanged: true,
      previousImageUrl: null,
      nextImageUrl: record.backdropUrl,
    });
    saveStore(store);

    res.status(201).json({ item: customRecordToMediaItem(record) });
  });

  // Admin: Bulk edit featured flag and/or maturity rating across selected titles
  app.post('/api/admin/media/bulk', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const rawIds: unknown[] = Array.isArray(req.body?.mediaIds) ? req.body.mediaIds : [];
    const mediaIds: string[] = Array.from(
      new Set<string>(
        rawIds
          .filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id) => id.trim())
      )
    ).slice(0, 60);

    if (mediaIds.length === 0) {
      res.status(400).json({ error: 'Select at least one title to update.' });
      return;
    }

    const hasFeatured = typeof req.body?.featured === 'boolean';
    const rawRating = typeof req.body?.maturityRating === 'string' ? req.body.maturityRating : '';
    const nextRating: MaturityRating | null =
      rawRating && Object.prototype.hasOwnProperty.call(MATURITY_LEVELS, rawRating)
        ? (rawRating as MaturityRating)
        : null;

    if (!hasFeatured && !nextRating) {
      res.status(400).json({ error: 'Specify featured status or maturity rating to update.' });
      return;
    }

    const store = loadStore();
    let updatedCount = 0;

    for (const mediaId of mediaIds) {
      const custom = store.customMedia.find((m) => m.accountId === account.id && m.id === mediaId);
      const builtIn = getAnyMediaById(mediaId);
      if (!custom && !builtIn) continue;

      if (custom) {
        if (hasFeatured && !custom.isUpcoming) custom.featured = Boolean(req.body.featured);
        if (nextRating) custom.maturityRating = nextRating;
      }

      let ov = store.mediaOverrides.find(
        (o) => o.accountId === account.id && o.mediaId === mediaId && !o.episodeId
      );
      if (!ov) {
        ov = { accountId: account.id, mediaId, updatedAt: Date.now() };
        store.mediaOverrides.push(ov);
      }
      if (hasFeatured && !(custom?.isUpcoming || builtIn?.isUpcoming)) {
        ov.featured = Boolean(req.body.featured);
      }
      if (nextRating) {
        ov.maturityRating = nextRating;
      }
      ov.updatedAt = Date.now();
      updatedCount++;
    }

    if (updatedCount > 0) {
      const parts: string[] = [];
      if (hasFeatured) parts.push(req.body.featured ? 'Featured on Home' : 'Removed from Home Hero');
      if (nextRating) parts.push(`Rating → ${nextRating}`);
      appendMediaActivity(store, {
        accountId: account.id,
        adminAccountId: account.id,
        adminProfileName: activeProfile?.name || 'Admin',
        action: 'updated',
        mediaId: null,
        mediaTitle: `${updatedCount} titles (Bulk Edit)`,
        summary: `Bulk updated ${updatedCount} title${updatedCount === 1 ? '' : 's'}: ${parts.join(', ')}.`,
        changedFields: [
          { field: 'bulk', label: 'Bulk Action', previousValue: 'Mixed', nextValue: parts.join(', ') },
        ],
        imageChanged: false,
        previousImageUrl: null,
        nextImageUrl: null,
      });
      saveStore(store);
    }

    res.json({ ok: true, updatedCount });
  });

  app.patch('/api/admin/media/:id', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const store = loadStore();
    const existing = store.customMedia.find(
      (m) => m.id === req.params.id && m.accountId === req.auth!.account.id
    );
    if (!existing) {
      res.status(404).json({ error: 'Custom media title not found.' });
      return;
    }

    const parsed = normalizeAdminMediaInput((req.body ?? {}) as Record<string, unknown>, existing);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    if (parsed.data.featured) {
      for (const m of store.customMedia) {
        if (m.accountId === req.auth!.account.id && m.id !== existing.id) m.featured = false;
      }
    }

    const formatDiffText = (value: string, max = 96): string => {
      const clean = value.trim();
      if (!clean) return 'Empty';
      return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
    };

    const previousSnapshot = structuredClone(existing);
    Object.assign(existing, parsed.data);

    const changedFields: MediaActivityFieldDiff[] = [];
    const pushDiff = (field: string, label: string, prevVal: string, nextVal: string) => {
      if (prevVal !== nextVal) {
        changedFields.push({
          field,
          label,
          previousValue: formatDiffText(prevVal),
          nextValue: formatDiffText(nextVal),
        });
      }
    };

    pushDiff('title', 'Title', previousSnapshot.title, existing.title);
    pushDiff('mediaType', 'Format', previousSnapshot.mediaType === 'show' ? 'Series' : 'Film', existing.mediaType === 'show' ? 'Series' : 'Film');
    pushDiff('seasonsLabel', 'Seasons', previousSnapshot.seasonsLabel ?? 'None', existing.seasonsLabel ?? 'None');
    pushDiff('tagline', 'Tagline', previousSnapshot.tagline, existing.tagline);
    pushDiff('synopsis', 'Synopsis', previousSnapshot.synopsis, existing.synopsis);
    pushDiff('explanation', 'Production Notes', previousSnapshot.explanation, existing.explanation);
    pushDiff('director', 'Director', previousSnapshot.director, existing.director);
    pushDiff('cast', 'Cast', previousSnapshot.cast.join(', '), existing.cast.join(', '));
    pushDiff('year', 'Year', String(previousSnapshot.year), String(existing.year));
    pushDiff('country', 'Country', previousSnapshot.country ?? 'United States', existing.country ?? 'United States');
    pushDiff('durationLabel', 'Runtime Label', previousSnapshot.durationLabel, existing.durationLabel);
    pushDiff('durationSeconds', 'Duration (s)', String(previousSnapshot.durationSeconds), String(existing.durationSeconds));
    pushDiff('maturityRating', 'Maturity Rating', previousSnapshot.maturityRating, existing.maturityRating);
    pushDiff('genres', 'Genres', previousSnapshot.genres.join(', '), existing.genres.join(', '));
    pushDiff('quality', 'Video Quality', previousSnapshot.quality, existing.quality);
    pushDiff('audio', 'Primary Audio', previousSnapshot.audio, existing.audio);
    pushDiff(
      'audioTracks',
      'Audio Languages',
      (previousSnapshot.audioTracks ?? []).map((t) => t.code).join(', '),
      (existing.audioTracks ?? []).map((t) => t.code).join(', ')
    );
    pushDiff(
      'subtitleTracks',
      'Subtitles',
      (previousSnapshot.subtitleTracks ?? []).map((t) => t.code).join(', '),
      (existing.subtitleTracks ?? []).map((t) => t.code).join(', ')
    );
    const imageChanged = previousSnapshot.backdropUrl !== existing.backdropUrl;
    if (imageChanged) {
      pushDiff('backdropUrl', 'Cover Image', previousSnapshot.backdropUrl, existing.backdropUrl);
    }
    pushDiff('mediaFilename', 'Video File', previousSnapshot.mediaFilename ?? 'None', existing.mediaFilename ?? 'None');
    pushDiff('featured', 'Featured Hero', previousSnapshot.featured ? 'Yes' : 'No', existing.featured ? 'Yes' : 'No');
    pushDiff('isUpcoming', 'Coming Soon', previousSnapshot.isUpcoming ? 'Yes' : 'No', existing.isUpcoming ? 'Yes' : 'No');
    pushDiff('releaseDateLabel', 'Release Date', previousSnapshot.releaseDateLabel ?? 'None', existing.releaseDateLabel ?? 'None');
    pushDiff('releaseStatus', 'Release Status', previousSnapshot.releaseStatus ?? 'None', existing.releaseStatus ?? 'None');
    pushDiff('popularityScore', 'Popularity Tier', previousSnapshot.popularityScore >= 85 ? 'High' : 'Standard', existing.popularityScore >= 85 ? 'High' : 'Standard');

    const onlyImageChanged = imageChanged && changedFields.length === 1;
    const summaryLabels = changedFields.map((d) => d.label);
    const activitySummary =
      changedFields.length === 0
        ? `Saved "${existing.title}" with no field changes.`
        : onlyImageChanged
          ? `Replaced cover image for "${existing.title}".`
          : `Updated ${summaryLabels.slice(0, 4).join(', ')}${summaryLabels.length > 4 ? ` +${summaryLabels.length - 4} more` : ''} on "${existing.title}".`;

    appendAuditLog(store, req.auth!.account.id, onlyImageChanged ? 'MEDIA_IMAGE_CHANGED' : 'MEDIA_UPDATED', activitySummary);
    appendMediaActivity(store, {
      accountId: req.auth!.account.id,
      adminAccountId: req.auth!.account.id,
      adminProfileName: req.auth!.activeProfile!.name,
      action: onlyImageChanged ? 'image_changed' : 'updated',
      mediaId: existing.id,
      mediaTitle: existing.title,
      summary: activitySummary,
      changedFields,
      imageChanged,
      previousImageUrl: imageChanged ? previousSnapshot.backdropUrl : null,
      nextImageUrl: imageChanged ? existing.backdropUrl : null,
    });
    saveStore(store);

    res.json({ item: customRecordToMediaItem(existing) });
  });

  app.delete('/api/admin/media/:id', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const accountId = req.auth!.account.id;
    const store = loadStore();
    const target = store.customMedia.find((m) => m.id === req.params.id && m.accountId === accountId);
    if (!target) {
      res.status(404).json({ error: 'Custom media title not found.' });
      return;
    }

    store.customMedia = store.customMedia.filter((m) => m.id !== target.id);
    store.watchlist = store.watchlist.filter((w) => w.mediaId !== target.id);
    store.favorites = store.favorites.filter((f) => f.mediaId !== target.id);
    store.progress = store.progress.filter((p) => p.mediaId !== target.id);
    store.watchHistory = store.watchHistory.filter((h) => h.mediaId !== target.id);

    // Delete uploaded custom media/cover files if unused by other items
    if (target.mediaFilename && target.mediaFilename.startsWith('custom-')) {
      const stillUsed = store.customMedia.some((m) => m.mediaFilename === target.mediaFilename);
      if (!stillUsed) {
        const safeVideo = resolveSafeMediaPath(MEDIA_ROOT, target.mediaFilename);
        if (safeVideo && fs.existsSync(safeVideo)) {
          fs.unlinkSync(safeVideo);
        }
      }
    }
    if (target.backdropUrl.startsWith('/api/covers/')) {
      const coverName = decodeURIComponent(target.backdropUrl.replace('/api/covers/', ''));
      const stillUsed = store.customMedia.some((m) => m.backdropUrl === target.backdropUrl);
      if (!stillUsed) {
        const safeCover = resolveSafeMediaPath(COVERS_ROOT, coverName);
        if (safeCover && fs.existsSync(safeCover)) {
          fs.unlinkSync(safeCover);
        }
      }
    }

    appendAuditLog(store, accountId, 'MEDIA_DELETED', `Deleted custom title "${target.title}".`);
    appendMediaActivity(store, {
      accountId,
      adminAccountId: accountId,
      adminProfileName: req.auth!.activeProfile!.name,
      action: 'deleted',
      mediaId: target.id,
      mediaTitle: target.title,
      summary: `Deleted "${target.title}" (${target.year}, ${target.maturityRating}) from the library.`,
      changedFields: [
        { field: 'title', label: 'Title', previousValue: target.title, nextValue: 'Deleted' },
        { field: 'mediaType', label: 'Format', previousValue: target.mediaType === 'show' ? 'Series' : 'Film', nextValue: 'Removed' },
        { field: 'backdropUrl', label: 'Cover Image', previousValue: target.backdropUrl, nextValue: 'Removed' },
      ],
      imageChanged: false,
      previousImageUrl: target.backdropUrl,
      nextImageUrl: null,
    });
    saveStore(store);
    res.json({ ok: true });
  });

  const ALLOWED_ACTIVITY_ACTIONS: MediaActivityAction[] = [
    'added',
    'updated',
    'deleted',
    'image_changed',
    'video_uploaded',
    'comment_deleted',
  ];

  const summarizeActivityCounts = (entries: MediaActivityRecord[]) => {
    const counts = {
      all: entries.length,
      added: 0,
      updated: 0,
      deleted: 0,
      image_changed: 0,
      video_uploaded: 0,
      comment_deleted: 0,
    };
    for (const entry of entries) {
      counts[entry.action] += 1;
    }
    return counts;
  };

  app.get('/api/admin/activity', requireAdmin, (req: Request, res: Response) => {
    const accountId = req.auth!.account.id;
    const store = loadStore();
    const rawAction = typeof req.query.action === 'string' ? req.query.action.trim() : 'all';
    const actionFilter: 'all' | MediaActivityAction = ALLOWED_ACTIVITY_ACTIONS.includes(rawAction as MediaActivityAction)
      ? (rawAction as MediaActivityAction)
      : 'all';
    const search = typeof req.query.q === 'string' ? sanitizeDisplayText(req.query.q, 80).toLowerCase() : '';

    const accountEntries = store.libraryActivity
      .filter((entry) => entry.accountId === accountId)
      .sort((a, b) => b.timestamp - a.timestamp);
    const counts = summarizeActivityCounts(accountEntries);

    const filtered = accountEntries.filter((entry) => {
      if (actionFilter !== 'all' && entry.action !== actionFilter) return false;
      if (search) {
        const diffText = entry.changedFields
          .map((d) => `${d.label} ${d.previousValue} ${d.nextValue}`)
          .join(' ');
        const haystack = `${entry.mediaTitle} ${entry.summary} ${entry.adminProfileName} ${entry.adminAccountId} ${entry.action} ${diffText}`.toLowerCase();
        return haystack.includes(search);
      }
      return true;
    });

    res.json({ entries: filtered, counts });
  });

  // Helper to return merged built-in + custom episodes for a show
  const getAccountEpisodes = (accountId: string, mediaId: string, store: StoreSchema) => {
    const builtIn = getBuiltInEpisodesForMedia(mediaId).map((ep) => ({
      ...ep,
      isCustom: false,
    }));
    const custom = store.episodes
      .filter((ep) => ep.accountId === accountId && ep.mediaId === mediaId)
      .map((ep) => ({
        id: ep.id,
        mediaId: ep.mediaId,
        seasonNumber: ep.seasonNumber,
        episodeNumber: ep.episodeNumber,
        title: ep.title,
        synopsis: ep.synopsis,
        durationLabel: ep.durationLabel,
        durationSeconds: ep.durationSeconds,
        thumbnailUrl: ep.thumbnailUrl,
        mediaFilename: ep.mediaFilename,
        introStartSec: ep.introStartSec ?? null,
        introEndSec: ep.introEndSec ?? null,
        recapEndSec: ep.recapEndSec ?? null,
        isCustom: true,
      }));
    return [...builtIn, ...custom]
      .map((ep) => {
        const ov = store.mediaOverrides.find(
          (o) => o.accountId === accountId && o.mediaId === mediaId && o.episodeId === ep.id
        );
        if (!ov) return ep;
        return {
          ...ep,
          introStartSec: ov.introStartSec !== undefined ? ov.introStartSec : ep.introStartSec,
          introEndSec: ov.introEndSec !== undefined ? ov.introEndSec : ep.introEndSec,
          recapEndSec: ov.recapEndSec !== undefined ? ov.recapEndSec : ep.recapEndSec,
        };
      })
      .sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber);
  };

  // Issue short-lived HMAC-SHA256 signed stream ticket bound to current session + profile + mediaId (+ optional episodeId)
  app.post('/api/stream/:id/ticket', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, session, activeProfile } = req.auth!;
    const store = loadStore();
    const media = findAccountMediaById(account.id, req.params.id, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isRatingAllowed(media.maturityRating, activeProfile!.maxRating)) {
      res.status(403).json({ error: 'This title exceeds the active profile maturity rating.' });
      return;
    }

    const requestedEpId = typeof req.body?.episodeId === 'string' ? sanitizeDisplayText(req.body.episodeId, 64) : '';
    let validEpId = '';
    if (requestedEpId) {
      const ep = getAccountEpisodes(account.id, media.id, store).find((e) => e.id === requestedEpId);
      if (!ep) {
        res.status(404).json({ error: 'Episode not found for this series.' });
        return;
      }
      validEpId = ep.id;
    }

    const ticketMediaKey = validEpId ? `${media.id}::${validEpId}` : media.id;
    const { ticket, expiresAt } = createSignedStreamTicket({
      sessionId: session.id,
      profileId: activeProfile!.id,
      mediaId: ticketMediaKey,
      ttlSeconds: STREAM_TICKET_TTL_SEC,
    });

    const epQuery = validEpId ? `&episodeId=${encodeURIComponent(validEpId)}` : '';
    res.json({
      ticket,
      expiresAt,
      streamUrl: `/api/stream/${encodeURIComponent(media.id)}?ticket=${encodeURIComponent(ticket)}${epQuery}`,
      watermark: `${activeProfile!.name.toUpperCase().slice(0, 8)}-${session.id.slice(0, 8).toUpperCase()}`,
    });
  });

  // Hardened HTTP 206 Partial Content Video Streaming Endpoint (Requires Signed Stream Ticket + Live Active Session)
  app.get('/api/stream/:id', (req: Request, res: Response) => {
    const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : '';
    const requestedEpId = typeof req.query.episodeId === 'string' ? sanitizeDisplayText(req.query.episodeId, 64) : '';
    const ticketMediaKey = requestedEpId ? `${req.params.id}::${requestedEpId}` : req.params.id;
    const verified = verifySignedStreamTicket({
      ticket,
      mediaId: ticketMediaKey,
      expectedSessionId: req.auth?.session.id,
      expectedProfileId: req.auth?.activeProfile?.id,
    });
    if (!verified.valid) {
      res.status(403).json({ error: 'Invalid or expired stream license ticket.' });
      return;
    }

    const store = loadStore();
    const now = Date.now();
    const session = store.sessions.find((s) => s.id === verified.sessionId && s.expiresAt > now);
    if (!session || session.activeProfileId !== verified.profileId) {
      res.status(401).json({ error: 'Active session required to stream.' });
      return;
    }

    const media = findAccountMediaById(session.accountId, req.params.id, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }

    const profile = store.profiles.find((p) => p.id === verified.profileId && p.accountId === session.accountId);
    if (!profile) {
      res.status(403).json({ error: 'Profile not authorized.' });
      return;
    }
    if (profile.pinHash !== null && !session.pinUnlockedProfileIds.includes(profile.id)) {
      res.status(403).json({ error: 'Profile PIN unlock required.' });
      return;
    }
    if (!isRatingAllowed(media.maturityRating, profile.maxRating)) {
      res.status(403).json({ error: 'This title exceeds the active profile maturity rating.' });
      return;
    }

    let resolvedFilename = media.mediaFilename;
    if (requestedEpId) {
      const ep = getAccountEpisodes(session.accountId, media.id, store).find((e) => e.id === requestedEpId);
      if (!ep) {
        res.status(404).json({ error: 'Episode not found.' });
        return;
      }
      resolvedFilename = ep.mediaFilename || media.mediaFilename;
    }

    const filePath = resolvedFilename ? resolveSafeMediaPath(MEDIA_ROOT, resolvedFilename) : null;
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Media stream unavailable.' });
      return;
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const rangeHeader = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', media.mediaFilename?.endsWith('.webm') ? 'video/webm' : 'video/mp4');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'private, no-store, no-transform');

    if (!rangeHeader) {
      res.setHeader('Content-Length', String(fileSize));
      res.status(200);
      const fullStream = fs.createReadStream(filePath);
      fullStream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
        else res.end();
      });
      res.on('close', () => {
        if (!fullStream.destroyed) fullStream.destroy();
      });
      fullStream.pipe(res);
      return;
    }

    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      res.status(416).end();
      return;
    }

    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
    const end = match[2] ? Math.min(Number.parseInt(match[2], 10), fileSize - 1) : Math.min(start + 1024 * 1024 - 1, fileSize - 1);

    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= fileSize || end < start) {
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      res.status(416).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(chunkSize));

    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    res.on('close', () => {
      if (!stream.destroyed) stream.destroy();
    });
    stream.pipe(res);
  });

  app.post('/api/watchlist/:mediaId', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isRatingAllowed(media.maturityRating, profile!.maxRating)) {
      res.status(403).json({ error: 'Title restricted for this profile.' });
      return;
    }

    const existingIdx = store.watchlist.findIndex((w) => w.profileId === profile!.id && w.mediaId === media.id);
    let inWatchlist = false;
    if (existingIdx >= 0) {
      store.watchlist.splice(existingIdx, 1);
      inWatchlist = false;
    } else {
      store.watchlist.push({ profileId: profile!.id, mediaId: media.id, addedAt: Date.now() });
      inWatchlist = true;
    }
    saveStore(store);
    res.json({ mediaId: media.id, inWatchlist });
  });

  app.get('/api/reminders', requireActiveProfile, (req: Request, res: Response) => {
    const profile = req.auth!.activeProfile!;
    const store = loadStore();
    const mediaIds = store.reminders
      .filter((r) => r.profileId === profile.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => r.mediaId);
    res.json({ mediaIds });
  });

  app.post('/api/reminders/:mediaId', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isRatingAllowed(media.maturityRating, profile!.maxRating)) {
      res.status(403).json({ error: 'Title restricted for this profile.' });
      return;
    }

    const existingIdx = store.reminders.findIndex((r) => r.profileId === profile!.id && r.mediaId === media.id);
    let reminderSet = false;
    if (existingIdx >= 0) {
      store.reminders.splice(existingIdx, 1);
      reminderSet = false;
    } else {
      store.reminders.push({ profileId: profile!.id, mediaId: media.id, createdAt: Date.now() });
      reminderSet = true;
    }
    saveStore(store);
    res.json({ mediaId: media.id, reminderSet });
  });

  // Helper to serialize a collection scoped to the active profile's maturity rating
  function serializeCollectionForProfile(
    col: CollectionRecord,
    accountId: string,
    profile: ProfileRecord,
    store: StoreSchema
  ) {
    const isAdmin = Boolean(profile.isPrimary && !profile.isKids);
    const released = getAccountCatalog(accountId, store);
    const upcoming = getAccountUpcoming(accountId, store);
    const byId = new Map<string, MediaItem>([...released, ...upcoming].map((m) => [m.id, m]));
    const watchlistIds = new Set(
      store.watchlist.filter((w) => w.profileId === profile.id).map((w) => w.mediaId)
    );
    const favoriteIds = new Set(
      store.favorites.filter((f) => f.profileId === profile.id).map((f) => f.mediaId)
    );
    const reminderIds = new Set(
      store.reminders.filter((r) => r.profileId === profile.id).map((r) => r.mediaId)
    );
    const progressByMedia = new Map(
      store.progress
        .filter((p) => p.profileId === profile.id && !p.episodeId)
        .map((p) => [p.mediaId, p])
    );

    const items = col.mediaIds
      .map((id) => byId.get(id))
      .filter((m): m is MediaItem => Boolean(m && isRatingAllowed(m.maturityRating, profile.maxRating)))
      .map((item) => {
        const prog = progressByMedia.get(item.id);
        const ratingStats = summarizeRatingsForMedia(store, accountId, item.id, profile.id);
        return {
          id: item.id,
          mediaType: item.mediaType,
          seasonsLabel: item.seasonsLabel ?? null,
          title: item.title,
          tagline: item.tagline,
          synopsis: item.synopsis,
          explanation: item.explanation ?? '',
          director: item.director,
          cast: item.cast,
          year: item.year,
          country: item.country,
          durationLabel: item.durationLabel,
          durationSeconds: item.durationSeconds,
          maturityRating: item.maturityRating,
          genres: item.genres,
          quality: item.quality,
          audio: item.audio,
          audioTracks: resolveAudioTracks(item),
          subtitleTracks: resolveSubtitleTracks(item),
          backdropUrl: item.backdropUrl,
          featured: item.featured,
          trendingRank: item.trendingRank ?? null,
          viewCount: item.viewCount ?? 0,
          popularityScore: item.popularityScore ?? 0,
          inWatchlist: watchlistIds.has(item.id),
          isFavorite: favoriteIds.has(item.id),
          reminderSet: reminderIds.has(item.id),
          progressSeconds: prog?.positionSeconds ?? 0,
          lastWatchedAt: prog?.updatedAt ?? 0,
          isUpcoming: Boolean(item.isUpcoming),
          releaseDateLabel: item.releaseDateLabel ?? null,
          releaseStatus: item.releaseStatus ?? null,
          isCustom: Boolean(item.isCustom),
          averageRating: ratingStats.averageRating,
          ratingCount: ratingStats.ratingCount,
        };
      });

    return {
      id: col.id,
      title: col.title,
      description: col.description,
      createdByProfileId: col.createdByProfileId,
      createdByName: col.createdByName,
      isShared: col.isShared,
      pinToHome: col.pinToHome,
      canEdit: col.createdByProfileId === profile.id || isAdmin,
      mediaIds: items.map((i) => i.id),
      items,
      createdAt: col.createdAt,
      updatedAt: col.updatedAt,
    };
  }

  app.get('/api/collections', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const visible = store.collections
      .filter(
        (c) =>
          c.accountId === account.id &&
          (c.isShared || c.createdByProfileId === profile!.id)
      )
      .sort((a, b) => Number(b.pinToHome) - Number(a.pinToHome) || b.updatedAt - a.updatedAt)
      .map((c) => serializeCollectionForProfile(c, account.id, profile!, store));
    res.json({ collections: visible });
  });

  app.post('/api/collections', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const title = sanitizeDisplayText(req.body?.title, 48);
    const description = sanitizeDisplayText(req.body?.description ?? '', 180);
    const isShared = Boolean(req.body?.isShared);
    const isAdmin = Boolean(profile!.isPrimary && !profile!.isKids);
    const pinToHome = Boolean(req.body?.pinToHome) && (isShared || isAdmin);
    if (title.length < 2) {
      res.status(400).json({ error: 'Collection title must be at least 2 characters.' });
      return;
    }

    const store = loadStore();
    const rawIds = Array.isArray(req.body?.mediaIds) ? req.body.mediaIds : [];
    const mediaIds: string[] = [];
    for (const rawId of rawIds) {
      if (typeof rawId !== 'string') continue;
      const m = findAnyAccountMediaById(account.id, rawId, store);
      if (m && isRatingAllowed(m.maturityRating, profile!.maxRating) && !mediaIds.includes(m.id)) {
        mediaIds.push(m.id);
      }
    }

    const now = Date.now();
    const record: CollectionRecord = {
      id: crypto.randomUUID(),
      accountId: account.id,
      createdByProfileId: profile!.id,
      createdByName: profile!.name,
      title,
      description,
      isShared,
      pinToHome,
      mediaIds: mediaIds.slice(0, 50),
      createdAt: now,
      updatedAt: now,
    };
    store.collections.unshift(record);
    saveStore(store);
    res.status(201).json({ collection: serializeCollectionForProfile(record, account.id, profile!, store) });
  });

  app.patch('/api/collections/:id', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const col = store.collections.find((c) => c.id === req.params.id && c.accountId === account.id);
    if (!col) {
      res.status(404).json({ error: 'Collection not found.' });
      return;
    }
    const isAdmin = Boolean(profile!.isPrimary && !profile!.isKids);
    if (col.createdByProfileId !== profile!.id && !isAdmin) {
      res.status(403).json({ error: 'Only the collection creator or primary admin can edit it.' });
      return;
    }

    if (typeof req.body?.title === 'string') {
      const nextTitle = sanitizeDisplayText(req.body.title, 48);
      if (nextTitle.length < 2) {
        res.status(400).json({ error: 'Collection title must be at least 2 characters.' });
        return;
      }
      col.title = nextTitle;
    }
    if (typeof req.body?.description === 'string') {
      col.description = sanitizeDisplayText(req.body.description, 180);
    }
    if (typeof req.body?.isShared === 'boolean') {
      col.isShared = req.body.isShared;
    }
    if (typeof req.body?.pinToHome === 'boolean') {
      col.pinToHome = req.body.pinToHome;
    }
    if (Array.isArray(req.body?.mediaIds)) {
      const nextIds: string[] = [];
      for (const rawId of req.body.mediaIds) {
        if (typeof rawId !== 'string') continue;
        const m = findAnyAccountMediaById(account.id, rawId, store);
        if (m && isRatingAllowed(m.maturityRating, profile!.maxRating) && !nextIds.includes(m.id)) {
          nextIds.push(m.id);
        }
      }
      col.mediaIds = nextIds.slice(0, 50);
    }
    col.updatedAt = Date.now();
    saveStore(store);
    res.json({ collection: serializeCollectionForProfile(col, account.id, profile!, store) });
  });

  app.post('/api/collections/:id/items', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const mediaId = typeof req.body?.mediaId === 'string' ? req.body.mediaId.trim() : '';
    if (!mediaId) {
      res.status(400).json({ error: 'mediaId is required.' });
      return;
    }
    const store = loadStore();
    const col = store.collections.find((c) => c.id === req.params.id && c.accountId === account.id);
    if (!col) {
      res.status(404).json({ error: 'Collection not found.' });
      return;
    }
    const isAdmin = Boolean(profile!.isPrimary && !profile!.isKids);
    if (col.createdByProfileId !== profile!.id && !isAdmin) {
      res.status(403).json({ error: 'Only the collection creator or primary admin can modify items.' });
      return;
    }
    const media = findAnyAccountMediaById(account.id, mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isRatingAllowed(media.maturityRating, profile!.maxRating)) {
      res.status(403).json({ error: 'Title restricted for this profile.' });
      return;
    }

    const idx = col.mediaIds.indexOf(media.id);
    let added = false;
    if (idx >= 0) {
      col.mediaIds.splice(idx, 1);
      added = false;
    } else if (col.mediaIds.length < 50) {
      col.mediaIds.push(media.id);
      added = true;
    }
    col.updatedAt = Date.now();
    saveStore(store);
    res.json({
      collection: serializeCollectionForProfile(col, account.id, profile!, store),
      added,
    });
  });

  app.delete('/api/collections/:id', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const idx = store.collections.findIndex((c) => c.id === req.params.id && c.accountId === account.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Collection not found.' });
      return;
    }
    const isAdmin = Boolean(profile!.isPrimary && !profile!.isKids);
    if (store.collections[idx].createdByProfileId !== profile!.id && !isAdmin) {
      res.status(403).json({ error: 'Only the collection creator or primary admin can delete it.' });
      return;
    }
    store.collections.splice(idx, 1);
    saveStore(store);
    res.json({ ok: true });
  });

  // Viewer Notification Drawer (active profile's Coming Soon reminders + admin issue replies)
  app.get('/api/notifications', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const lastReadAt = store.notificationReads[profile!.id] ?? 0;

    const notifications: {
      id: string;
      type: 'issue_reply' | 'reminder';
      title: string;
      message: string;
      mediaId: string | null;
      issueStatus?: IssueStatus;
      createdAt: number;
      unread: boolean;
    }[] = [];

    // Admin replies & status updates on issues reported by this profile
    const myIssues = store.userIssues.filter(
      (i) =>
        i.accountId === account.id &&
        i.profileId === profile!.id &&
        (i.adminReply.trim() !== '' || i.status !== 'open')
    );
    for (const issue of myIssues) {
      const ts = issue.updatedAt || issue.createdAt;
      const statusLabel =
        issue.status === 'resolved'
          ? 'Resolved'
          : issue.status === 'in_progress'
            ? 'In Progress'
            : 'Updated';
      notifications.push({
        id: `issue-${issue.id}-${ts}`,
        type: 'issue_reply',
        title: `${statusLabel}: ${issue.subject}`,
        message: issue.adminReply.trim()
          ? `${issue.resolvedByProfileName || 'Admin'}: "${issue.adminReply.trim()}"`
          : `Ticket status changed to ${statusLabel}.`,
        mediaId: issue.mediaId,
        issueStatus: issue.status,
        createdAt: ts,
        unread: ts > lastReadAt,
      });
    }

    // Active release reminders for Coming Soon titles
    const myReminders = store.reminders.filter((r) => r.profileId === profile!.id);
    for (const rem of myReminders) {
      const media = findAnyAccountMediaById(account.id, rem.mediaId, store);
      if (!media || !isRatingAllowed(media.maturityRating, profile!.maxRating)) continue;
      notifications.push({
        id: `rem-${rem.mediaId}`,
        type: 'reminder',
        title: `Reminder: ${media.title}`,
        message: media.isUpcoming
          ? `Premieres ${media.releaseDateLabel || 'Soon'} · ${media.maturityRating}`
          : 'Now available to watch in KinoVault!',
        mediaId: media.id,
        createdAt: rem.createdAt,
        unread: rem.createdAt > lastReadAt,
      });
    }

    notifications.sort((a, b) => b.createdAt - a.createdAt);
    const unreadCount = notifications.filter((n) => n.unread).length;

    res.json({
      notifications: notifications.slice(0, 30),
      unreadCount,
      remindersCount: myReminders.length,
      lastReadAt,
    });
  });

  app.post('/api/notifications/mark-read', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const profile = req.auth!.activeProfile!;
    const store = loadStore();
    const now = Date.now();
    store.notificationReads[profile.id] = now;
    saveStore(store);
    res.json({ ok: true, lastReadAt: now });
  });

  app.post('/api/favorites/:mediaId', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isRatingAllowed(media.maturityRating, profile!.maxRating)) {
      res.status(403).json({ error: 'Title restricted for this profile.' });
      return;
    }

    const existingIdx = store.favorites.findIndex((f) => f.profileId === profile!.id && f.mediaId === media.id);
    let isFavorite = false;
    if (existingIdx >= 0) {
      store.favorites.splice(existingIdx, 1);
      isFavorite = false;
    } else {
      store.favorites.push({ profileId: profile!.id, mediaId: media.id, favoritedAt: Date.now() });
      isFavorite = true;
    }
    saveStore(store);
    res.json({ mediaId: media.id, isFavorite });
  });

  app.put('/api/progress/:mediaId', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const media = findAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isRatingAllowed(media.maturityRating, profile!.maxRating)) {
      res.status(403).json({ error: 'Title restricted for this profile.' });
      return;
    }

    const rawPos = Number(req.body?.positionSeconds);
    if (!Number.isFinite(rawPos) || rawPos < 0) {
      res.status(400).json({ error: 'Invalid playback position.' });
      return;
    }

    const rawEpId = typeof req.body?.episodeId === 'string' ? sanitizeDisplayText(req.body.episodeId, 64) : '';
    let validEpisode: ReturnType<typeof getAccountEpisodes>[number] | null = null;
    if (rawEpId) {
      validEpisode = getAccountEpisodes(account.id, media.id, store).find((e) => e.id === rawEpId) ?? null;
      if (!validEpisode) {
        res.status(404).json({ error: 'Episode not found for this series.' });
        return;
      }
    }

    const targetDuration = validEpisode ? Math.max(1, validEpisode.durationSeconds) : Math.max(1, media.durationSeconds);
    const clamped = Math.min(Math.round(rawPos), targetDuration);
    const completed = clamped >= targetDuration - 1;
    const now = Date.now();

    // Update show/movie top-level progress so Continue Watching reflects latest activity
    const existing = store.progress.find((p) => p.profileId === profile!.id && p.mediaId === media.id && !p.episodeId);
    if (existing) {
      existing.positionSeconds = completed ? 0 : clamped;
      existing.durationSeconds = targetDuration;
      existing.updatedAt = now;
    } else {
      store.progress.push({
        profileId: profile!.id,
        mediaId: media.id,
        episodeId: null,
        positionSeconds: completed ? 0 : clamped,
        durationSeconds: targetDuration,
        updatedAt: now,
      });
    }

    // Track per-episode progress record when watching a series episode
    if (validEpisode) {
      const epProg = store.progress.find(
        (p) => p.profileId === profile!.id && p.mediaId === media.id && p.episodeId === validEpisode!.id
      );
      if (epProg) {
        epProg.positionSeconds = completed ? targetDuration : clamped;
        epProg.durationSeconds = targetDuration;
        epProg.updatedAt = now;
      } else {
        store.progress.push({
          profileId: profile!.id,
          mediaId: media.id,
          episodeId: validEpisode.id,
          positionSeconds: completed ? targetDuration : clamped,
          durationSeconds: targetDuration,
          updatedAt: now,
        });
      }
    }

    // Record persistent Watch History entry keyed by (profileId, mediaId, episodeId)
    const hist = store.watchHistory.find(
      (h) =>
        h.profileId === profile!.id &&
        h.mediaId === media.id &&
        (h.episodeId || '') === (validEpisode?.id || '')
    );
    if (hist) {
      hist.lastPositionSeconds = clamped;
      hist.durationSeconds = targetDuration;
      hist.completed = completed || hist.completed;
      hist.watchedAt = now;
    } else {
      store.watchHistory.push({
        profileId: profile!.id,
        mediaId: media.id,
        episodeId: validEpisode?.id ?? null,
        lastPositionSeconds: clamped,
        durationSeconds: targetDuration,
        completed,
        watchedAt: now,
      });
    }

    saveStore(store);
    res.json({
      mediaId: media.id,
      episodeId: validEpisode?.id ?? null,
      positionSeconds: completed ? 0 : clamped,
      completed,
    });
  });

  // Watch History endpoints scoped strictly to active profile
  app.get('/api/history', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();

    const entries = store.watchHistory
      .filter((h) => h.profileId === profile!.id)
      .sort((a, b) => b.watchedAt - a.watchedAt)
      .map((h) => {
        const media = findAccountMediaById(account.id, h.mediaId, store);
        if (!media || !isRatingAllowed(media.maturityRating, profile!.maxRating)) return null;
        const ep = h.episodeId
          ? getAccountEpisodes(account.id, media.id, store).find((e) => e.id === h.episodeId) ?? null
          : null;
        return {
          mediaId: media.id,
          episodeId: ep?.id ?? null,
          seasonNumber: ep?.seasonNumber ?? null,
          episodeNumber: ep?.episodeNumber ?? null,
          episodeTitle: ep?.title ?? null,
          title: media.title,
          mediaType: media.mediaType,
          year: media.year,
          durationLabel: ep?.durationLabel ?? media.durationLabel,
          maturityRating: media.maturityRating,
          backdropUrl: ep?.thumbnailUrl ?? media.backdropUrl,
          lastPositionSeconds: h.lastPositionSeconds,
          durationSeconds: h.durationSeconds,
          completed: h.completed,
          watchedAt: h.watchedAt,
        };
      })
      .filter(Boolean);

    res.json({ history: entries });
  });

  app.delete('/api/history/:mediaId', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const profile = req.auth!.activeProfile!;
    const store = loadStore();
    const episodeId = typeof req.query.episodeId === 'string' ? sanitizeDisplayText(req.query.episodeId, 64) : '';
    if (episodeId) {
      store.watchHistory = store.watchHistory.filter(
        (h) => !(h.profileId === profile.id && h.mediaId === req.params.mediaId && (h.episodeId || '') === episodeId)
      );
      store.progress = store.progress.filter(
        (p) => !(p.profileId === profile.id && p.mediaId === req.params.mediaId && (p.episodeId || '') === episodeId)
      );
    } else {
      store.watchHistory = store.watchHistory.filter(
        (h) => !(h.profileId === profile.id && h.mediaId === req.params.mediaId)
      );
      store.progress = store.progress.filter(
        (p) => !(p.profileId === profile.id && p.mediaId === req.params.mediaId)
      );
    }
    saveStore(store);
    res.json({ ok: true });
  });

  app.delete('/api/history', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const profile = req.auth!.activeProfile!;
    const store = loadStore();
    store.watchHistory = store.watchHistory.filter((h) => h.profileId !== profile.id);
    store.progress = store.progress.filter((p) => p.profileId !== profile.id);
    saveStore(store);
    res.json({ ok: true });
  });

  // Timestamped Bookmarks & Scene Notes scoped strictly to active profile
  app.get('/api/bookmarks', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const mediaIdFilter = typeof req.query.mediaId === 'string' ? sanitizeDisplayText(req.query.mediaId, 64) : '';
    const hasEpisodeFilter = typeof req.query.episodeId === 'string';
    const episodeIdFilter = hasEpisodeFilter ? sanitizeDisplayText(String(req.query.episodeId), 64) : '';

    const bookmarks = store.bookmarks
      .filter((b) => {
        if (b.profileId !== profile!.id || b.accountId !== account.id) return false;
        if (mediaIdFilter && b.mediaId !== mediaIdFilter) return false;
        if (hasEpisodeFilter && (b.episodeId || '') !== episodeIdFilter) return false;
        return true;
      })
      .sort((a, b) => (mediaIdFilter ? a.positionSec - b.positionSec : b.createdAt - a.createdAt))
      .map((b) => {
        const media = findAccountMediaById(account.id, b.mediaId, store);
        if (!media || !isRatingAllowed(media.maturityRating, profile!.maxRating)) return null;
        const ep = b.episodeId
          ? getAccountEpisodes(account.id, media.id, store).find((e) => e.id === b.episodeId) ?? null
          : null;
        return {
          id: b.id,
          mediaId: media.id,
          episodeId: ep?.id ?? null,
          title: media.title,
          mediaType: media.mediaType,
          backdropUrl: ep?.thumbnailUrl ?? media.backdropUrl,
          maturityRating: media.maturityRating,
          episodeTitle: ep?.title ?? null,
          seasonNumber: ep?.seasonNumber ?? null,
          episodeNumber: ep?.episodeNumber ?? null,
          positionSec: b.positionSec,
          note: b.note,
          createdAt: b.createdAt,
        };
      })
      .filter(Boolean);

    res.json({ bookmarks });
  });

  app.post('/api/bookmarks', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const mediaId = typeof req.body?.mediaId === 'string' ? sanitizeDisplayText(req.body.mediaId, 64) : '';
    const media = findAccountMediaById(account.id, mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isRatingAllowed(media.maturityRating, profile!.maxRating)) {
      res.status(403).json({ error: 'This title is restricted for the active profile.' });
      return;
    }

    const rawEpisodeId = typeof req.body?.episodeId === 'string' ? sanitizeDisplayText(req.body.episodeId, 64) : '';
    const validEpisode = rawEpisodeId
      ? getAccountEpisodes(account.id, media.id, store).find((e) => e.id === rawEpisodeId) ?? null
      : null;

    const existingCount = store.bookmarks.filter(
      (b) => b.profileId === profile!.id && b.accountId === account.id
    ).length;
    if (existingCount >= 100) {
      res.status(400).json({ error: 'Maximum of 100 bookmarks per profile reached.' });
      return;
    }

    const maxDur = validEpisode?.durationSeconds || media.durationSeconds || 36000;
    const rawPos = Number(req.body?.positionSec);
    if (!Number.isFinite(rawPos) || rawPos < 0) {
      res.status(400).json({ error: 'Valid timestamp position is required.' });
      return;
    }
    const positionSec = Math.max(0, Math.min(maxDur, Math.floor(rawPos)));
    const note = sanitizeDisplayText(req.body?.note ?? '', 180);

    const record = {
      id: crypto.randomUUID(),
      accountId: account.id,
      profileId: profile!.id,
      mediaId: media.id,
      episodeId: validEpisode?.id ?? null,
      positionSec,
      note,
      createdAt: Date.now(),
    };
    store.bookmarks.unshift(record);
    saveStore(store);

    res.status(201).json({
      bookmark: {
        id: record.id,
        mediaId: media.id,
        episodeId: validEpisode?.id ?? null,
        title: media.title,
        mediaType: media.mediaType,
        backdropUrl: validEpisode?.thumbnailUrl ?? media.backdropUrl,
        maturityRating: media.maturityRating,
        episodeTitle: validEpisode?.title ?? null,
        seasonNumber: validEpisode?.seasonNumber ?? null,
        episodeNumber: validEpisode?.episodeNumber ?? null,
        positionSec: record.positionSec,
        note: record.note,
        createdAt: record.createdAt,
      },
    });
  });

  app.delete('/api/bookmarks/:id', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const targetId = req.params.id;
    const idx = store.bookmarks.findIndex(
      (b) => b.id === targetId && b.profileId === profile!.id && b.accountId === account.id
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Bookmark not found.' });
      return;
    }
    store.bookmarks.splice(idx, 1);
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/security/overview', requireAuth, (req: Request, res: Response) => {
    const { account, session, activeProfile } = req.auth!;
    if (activeProfile?.isKids) {
      res.status(403).json({ error: 'Security controls are restricted for Kids profiles.' });
      return;
    }

    const store = loadStore();
    const now = Date.now();
    const sessions = store.sessions
      .filter((s) => s.accountId === account.id && s.expiresAt > now)
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .map((s) => ({
        id: s.id,
        isCurrent: s.id === session.id,
        device: s.userAgent,
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        expiresAt: s.expiresAt,
      }));

    const auditLogs = store.auditLogs
      .filter((l) => l.accountId === account.id)
      .slice(0, 20);

    res.json({
      sessions,
      auditLogs,
      controls: {
        passwordKdf: 'scrypt (N=16384, r=8, p=1, 64-byte key)',
        sessionCookie: 'HttpOnly + SHA-256 Server Hash + 256-bit CSPRNG',
        csrfProtection: 'Per-Session Timing-Safe Synchronizer Token',
        streamGuard: 'HMAC-SHA256 120s Signed Stream Ticket + HTTP 206 Path Guard',
        maturityGuard: 'Server-Enforced Profile Rating Gate',
        pinBruteForceLockout: `${PIN_MAX_FAILURES} attempts / 5m lockout`,
      },
    });
  });

  app.delete('/api/security/sessions/:sessionId', requireAuth, requireCsrf, (req: Request, res: Response) => {
    const { account, session, activeProfile } = req.auth!;
    if (activeProfile && (!activeProfile.isPrimary || activeProfile.isKids)) {
      res.status(403).json({ error: 'Primary household profile required to revoke sessions.' });
      return;
    }

    if (req.params.sessionId === session.id) {
      res.status(400).json({ error: 'Use Sign Out to end your current session.' });
      return;
    }

    const store = loadStore();
    const target = store.sessions.find((s) => s.id === req.params.sessionId && s.accountId === account.id);
    if (!target) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    store.sessions = store.sessions.filter((s) => s.id !== target.id);
    appendAuditLog(store, account.id, 'SESSION_REVOKED', `Revoked session (${target.userAgent}).`);
    saveStore(store);

    res.json({ ok: true });
  });

  app.post('/api/security/password', requireAuth, requireCsrf, (req: Request, res: Response) => {
    const { account, session, activeProfile } = req.auth!;
    if (activeProfile && (!activeProfile.isPrimary || activeProfile.isKids)) {
      res.status(403).json({ error: 'Primary household profile required to change account password.' });
      return;
    }
    if (account.isDemo) {
      res.status(400).json({ error: 'Demo household password cannot be changed. Create a personal account to customize credentials.' });
      return;
    }

    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!verifySecret(currentPassword, account.passwordHash)) {
      res.status(403).json({ error: 'Current password is incorrect.' });
      return;
    }

    const pwdError = validatePasswordStrength(newPassword);
    if (pwdError) {
      res.status(400).json({ error: pwdError });
      return;
    }

    const store = loadStore();
    const dbAccount = store.accounts.find((a) => a.id === account.id);
    if (!dbAccount) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    dbAccount.passwordHash = hashSecret(newPassword);
    const newCsrf = generateRandomToken(32);
    store.sessions = store.sessions.filter((s) => s.accountId !== account.id || s.id === session.id);
    const dbSession = store.sessions.find((s) => s.id === session.id);
    if (dbSession) {
      dbSession.csrfToken = newCsrf;
    }

    appendAuditLog(store, account.id, 'PASSWORD_CHANGED', 'Password updated; other active sessions revoked.');
    saveStore(store);

    res.json({ ok: true, csrfToken: newCsrf });
  });

  // User Issues & Feedback (Viewers report issues/feedback & read admin replies; Primary Admin triages & resolves)
  const ALLOWED_ISSUE_CATEGORIES: IssueCategory[] = ['playback', 'subtitles_audio', 'catalog', 'account', 'feedback'];
  const ALLOWED_ISSUE_STATUSES: IssueStatus[] = ['open', 'in_progress', 'resolved'];

  const summarizeIssueCounts = (issues: UserIssueRecord[]) => ({
    open: issues.filter((i) => i.status === 'open').length,
    inProgress: issues.filter((i) => i.status === 'in_progress').length,
    resolved: issues.filter((i) => i.status === 'resolved').length,
    total: issues.length,
  });

  app.get('/api/issues', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const visible = store.userIssues
      .filter((issue) => issue.accountId === account.id && (activeProfile!.isPrimary || issue.profileId === activeProfile!.id))
      .sort((a, b) => b.createdAt - a.createdAt);

    res.json({
      issues: visible,
      counts: summarizeIssueCounts(visible),
    });
  });

  app.post('/api/issues', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const rawCategory = typeof req.body?.category === 'string' ? req.body.category.trim() : 'feedback';
    const category: IssueCategory = ALLOWED_ISSUE_CATEGORIES.includes(rawCategory as IssueCategory)
      ? (rawCategory as IssueCategory)
      : 'feedback';
    const subject = sanitizeDisplayText(req.body?.subject, 120);
    const message = sanitizeDisplayText(req.body?.message, 1500);

    if (subject.length < 3) {
      res.status(400).json({ error: 'Please enter a short subject (at least 3 characters).' });
      return;
    }
    if (message.length < 8) {
      res.status(400).json({ error: 'Please describe the issue or feedback (at least 8 characters).' });
      return;
    }

    const store = loadStore();
    let mediaId: string | null = null;
    let mediaTitle: string | null = null;
    const requestedMediaId = typeof req.body?.mediaId === 'string' ? req.body.mediaId.trim() : '';
    if (requestedMediaId) {
      const media = findAnyAccountMediaById(account.id, requestedMediaId, store);
      if (media && isRatingAllowed(media.maturityRating, activeProfile!.maxRating)) {
        mediaId = media.id;
        mediaTitle = media.title;
      }
    }

    const now = Date.now();
    const issue: UserIssueRecord = {
      id: crypto.randomUUID(),
      accountId: account.id,
      profileId: activeProfile!.id,
      profileName: activeProfile!.name,
      mediaId,
      mediaTitle,
      category,
      subject,
      message,
      status: 'open',
      adminReply: '',
      resolvedByProfileName: null,
      createdAt: now,
      updatedAt: now,
      resolvedAt: null,
    };

    store.userIssues.unshift(issue);
    appendAuditLog(
      store,
      account.id,
      'ISSUE_REPORTED',
      `Profile "${activeProfile!.name}" submitted ${category} issue "${subject}".`
    );
    saveStore(store);

    res.status(201).json({ issue });
  });

  app.get('/api/admin/issues', requireAdmin, (req: Request, res: Response) => {
    const accountId = req.auth!.account.id;
    const store = loadStore();
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const search = typeof req.query.q === 'string' ? sanitizeDisplayText(req.query.q, 80).toLowerCase() : '';

    const allAccountIssues = store.userIssues.filter((i) => i.accountId === accountId);
    const counts = summarizeIssueCounts(allAccountIssues);

    const statusPriority: Record<IssueStatus, number> = { open: 0, in_progress: 1, resolved: 2 };
    const filtered = allAccountIssues
      .filter((issue) => {
        if (statusFilter !== 'all' && issue.status !== statusFilter) return false;
        if (search) {
          const hay = `${issue.subject} ${issue.message} ${issue.profileName} ${issue.mediaTitle ?? ''} ${issue.adminReply}`.toLowerCase();
          return hay.includes(search);
        }
        return true;
      })
      .sort((a, b) => statusPriority[a.status] - statusPriority[b.status] || b.updatedAt - a.updatedAt);

    res.json({ issues: filtered, counts });
  });

  app.patch('/api/admin/issues/:id', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const issue = store.userIssues.find((i) => i.id === req.params.id && i.accountId === account.id);
    if (!issue) {
      res.status(404).json({ error: 'Issue report not found.' });
      return;
    }

    const rawStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : issue.status;
    if (!ALLOWED_ISSUE_STATUSES.includes(rawStatus as IssueStatus)) {
      res.status(400).json({ error: 'Invalid issue status.' });
      return;
    }

    const nextStatus = rawStatus as IssueStatus;
    const nextReply =
      req.body?.adminReply !== undefined ? sanitizeDisplayText(req.body.adminReply, 1500) : issue.adminReply;

    const now = Date.now();
    issue.status = nextStatus;
    issue.adminReply = nextReply;
    issue.updatedAt = now;
    if (nextStatus === 'resolved') {
      issue.resolvedAt = now;
      issue.resolvedByProfileName = activeProfile!.name;
    } else {
      issue.resolvedAt = null;
      issue.resolvedByProfileName = nextReply ? activeProfile!.name : null;
    }

    appendAuditLog(
      store,
      account.id,
      'ISSUE_UPDATED',
      `Admin "${activeProfile!.name}" marked issue "${issue.subject}" as ${nextStatus}.`
    );
    saveStore(store);

    res.json({ issue });
  });

  app.delete('/api/admin/issues/:id', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const target = store.userIssues.find((i) => i.id === req.params.id && i.accountId === account.id);
    if (!target) {
      res.status(404).json({ error: 'Issue report not found.' });
      return;
    }

    store.userIssues = store.userIssues.filter((i) => i.id !== target.id);
    appendAuditLog(
      store,
      account.id,
      'ISSUE_DELETED',
      `Admin "${activeProfile!.name}" deleted issue "${target.subject}".`
    );
    saveStore(store);
    res.json({ ok: true });
  });

  // Household Viewer Comments, Ratings & Moderation (maturity-gated & CSRF-protected)
  const serializeComment = (c: MediaCommentRecord, activeProfile: ProfileRecord) => {
    const isAdmin = activeProfile.isPrimary && !activeProfile.isKids;
    return {
      id: c.id,
      mediaId: c.mediaId,
      mediaTitle: c.mediaTitle,
      profileId: c.profileId,
      profileName: c.profileName,
      avatarKey: c.avatarKey,
      body: c.body,
      flaggedCount: c.flaggedByProfileIds.length,
      hasFlagged: c.flaggedByProfileIds.includes(activeProfile.id),
      canDelete: isAdmin || c.profileId === activeProfile.id,
      createdAt: c.createdAt,
    };
  };

  app.get('/api/media/:mediaId/comments', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isRatingAllowed(media.maturityRating, activeProfile!.maxRating)) {
      res.status(403).json({ error: 'This title exceeds the active profile maturity rating.' });
      return;
    }

    const comments = store.comments
      .filter((c) => c.accountId === account.id && c.mediaId === media.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((c) => serializeComment(c, activeProfile!));
    const rating = summarizeRatingsForMedia(store, account.id, media.id, activeProfile!.id);
    res.json({ comments, rating });
  });

  app.post('/api/media/:mediaId/comments', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    if (!commentRateLimiter.check(`comment:${account.id}:${activeProfile!.id}`)) {
      res.status(429).json({ error: 'You are posting comments too quickly. Please wait a moment.' });
      return;
    }

    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isRatingAllowed(media.maturityRating, activeProfile!.maxRating)) {
      res.status(403).json({ error: 'This title exceeds the active profile maturity rating.' });
      return;
    }

    const body = sanitizeDisplayText(req.body?.body, 600);
    if (body.length < 2) {
      res.status(400).json({ error: 'Please write at least 2 characters for your comment.' });
      return;
    }

    const comment: MediaCommentRecord = {
      id: crypto.randomUUID(),
      accountId: account.id,
      mediaId: media.id,
      mediaTitle: media.title,
      profileId: activeProfile!.id,
      profileName: activeProfile!.name,
      avatarKey: activeProfile!.avatarKey,
      body,
      flaggedByProfileIds: [],
      createdAt: Date.now(),
    };
    store.comments.unshift(comment);
    saveStore(store);
    res.status(201).json({ comment: serializeComment(comment, activeProfile!) });
  });

  app.put('/api/media/:mediaId/rating', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isRatingAllowed(media.maturityRating, activeProfile!.maxRating)) {
      res.status(403).json({ error: 'This title exceeds the active profile maturity rating.' });
      return;
    }

    const rawRating = req.body?.rating;
    if (rawRating === null || rawRating === 0) {
      store.ratings = store.ratings.filter(
        (r) => !(r.accountId === account.id && r.profileId === activeProfile!.id && r.mediaId === media.id)
      );
      saveStore(store);
      res.json({ rating: summarizeRatingsForMedia(store, account.id, media.id, activeProfile!.id) });
      return;
    }

    const parsed = Number(rawRating);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 5) {
      res.status(400).json({ error: 'Rating must be an integer between 1 and 5.' });
      return;
    }

    const existing = store.ratings.find(
      (r) => r.accountId === account.id && r.profileId === activeProfile!.id && r.mediaId === media.id
    );
    if (existing) {
      existing.rating = parsed;
      existing.updatedAt = Date.now();
    } else {
      store.ratings.push({
        accountId: account.id,
        profileId: activeProfile!.id,
        mediaId: media.id,
        rating: parsed,
        updatedAt: Date.now(),
      });
    }
    saveStore(store);
    res.json({ rating: summarizeRatingsForMedia(store, account.id, media.id, activeProfile!.id) });
  });

  app.post('/api/media/:mediaId/comments/:commentId/flag', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media || !isRatingAllowed(media.maturityRating, activeProfile!.maxRating)) {
      res.status(403).json({ error: 'Not authorized to interact with this title.' });
      return;
    }

    const comment = store.comments.find(
      (c) => c.id === req.params.commentId && c.accountId === account.id && c.mediaId === media.id
    );
    if (!comment) {
      res.status(404).json({ error: 'Comment not found.' });
      return;
    }

    const idx = comment.flaggedByProfileIds.indexOf(activeProfile!.id);
    if (idx >= 0) {
      comment.flaggedByProfileIds.splice(idx, 1);
    } else {
      comment.flaggedByProfileIds.push(activeProfile!.id);
    }
    saveStore(store);
    res.json({ comment: serializeComment(comment, activeProfile!) });
  });

  app.delete('/api/media/:mediaId/comments/:commentId', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const comment = store.comments.find(
      (c) => c.id === req.params.commentId && c.accountId === account.id && c.mediaId === req.params.mediaId
    );
    if (!comment) {
      res.status(404).json({ error: 'Comment not found.' });
      return;
    }

    const isAdmin = activeProfile!.isPrimary && !activeProfile!.isKids;
    if (comment.profileId !== activeProfile!.id && !isAdmin) {
      res.status(403).json({ error: 'You can only delete your own comments.' });
      return;
    }

    store.comments = store.comments.filter((c) => c.id !== comment.id);
    if (isAdmin) {
      const snippet = comment.body.length > 96 ? `${comment.body.slice(0, 95)}…` : comment.body;
      appendAuditLog(
        store,
        account.id,
        'COMMENT_DELETED',
        `Admin "${activeProfile!.name}" deleted comment by "${comment.profileName}" on "${comment.mediaTitle}".`
      );
      appendMediaActivity(store, {
        accountId: account.id,
        adminAccountId: account.id,
        adminProfileName: activeProfile!.name,
        action: 'comment_deleted',
        mediaId: comment.mediaId,
        mediaTitle: comment.mediaTitle,
        summary: `Moderated and removed comment by "${comment.profileName}" on "${comment.mediaTitle}".`,
        changedFields: [
          { field: 'author', label: 'Author', previousValue: comment.profileName, nextValue: 'Removed' },
          { field: 'comment', label: 'Comment', previousValue: snippet, nextValue: 'Deleted' },
        ],
        imageChanged: false,
        previousImageUrl: null,
        nextImageUrl: null,
      });
    }
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/admin/comments', requireAdmin, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const filter = typeof req.query.filter === 'string' ? req.query.filter.trim() : 'all';
    const search = typeof req.query.q === 'string' ? sanitizeDisplayText(req.query.q, 80).toLowerCase() : '';

    const accountComments = store.comments.filter((c) => c.accountId === account.id);
    const counts = {
      all: accountComments.length,
      flagged: accountComments.filter((c) => c.flaggedByProfileIds.length > 0).length,
    };

    const filtered = accountComments
      .filter((c) => {
        if (filter === 'flagged' && c.flaggedByProfileIds.length === 0) return false;
        if (search) {
          const hay = `${c.mediaTitle} ${c.profileName} ${c.body}`.toLowerCase();
          return hay.includes(search);
        }
        return true;
      })
      .sort((a, b) => {
        if (filter !== 'all') return b.flaggedByProfileIds.length - a.flaggedByProfileIds.length || b.createdAt - a.createdAt;
        return b.createdAt - a.createdAt;
      })
      .map((c) => serializeComment(c, activeProfile!));

    res.json({ comments: filtered, counts });
  });

  app.delete('/api/admin/comments/:id', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const target = store.comments.find((c) => c.id === req.params.id && c.accountId === account.id);
    if (!target) {
      res.status(404).json({ error: 'Comment not found.' });
      return;
    }

    store.comments = store.comments.filter((c) => c.id !== target.id);
    const snippet = target.body.length > 96 ? `${target.body.slice(0, 95)}…` : target.body;
    appendAuditLog(
      store,
      account.id,
      'COMMENT_DELETED',
      `Admin "${activeProfile!.name}" deleted comment by "${target.profileName}" on "${target.mediaTitle}".`
    );
    appendMediaActivity(store, {
      accountId: account.id,
      adminAccountId: account.id,
      adminProfileName: activeProfile!.name,
      action: 'comment_deleted',
      mediaId: target.mediaId,
      mediaTitle: target.mediaTitle,
      summary: `Moderated and removed comment by "${target.profileName}" on "${target.mediaTitle}".`,
      changedFields: [
        { field: 'author', label: 'Author', previousValue: target.profileName, nextValue: 'Removed' },
        { field: 'comment', label: 'Comment', previousValue: snippet, nextValue: 'Deleted' },
        ...(target.flaggedByProfileIds.length > 0
          ? [{ field: 'flags', label: 'Flags', previousValue: `${target.flaggedByProfileIds.length} report(s)`, nextValue: 'Cleared' }]
          : []),
      ],
      imageChanged: false,
      previousImageUrl: null,
      nextImageUrl: null,
    });
    saveStore(store);
    res.json({ ok: true });
  });

  // Series Episodes Endpoints (viewer read + admin CRUD)
  app.get('/api/media/:mediaId/episodes', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isRatingAllowed(media.maturityRating, activeProfile!.maxRating)) {
      res.status(403).json({ error: 'Title restricted for this profile.' });
      return;
    }

    const rawEpisodes = getAccountEpisodes(account.id, media.id, store);
    const episodes = rawEpisodes.map((ep) => {
      const prog = store.progress.find(
        (p) => p.profileId === activeProfile!.id && p.mediaId === media.id && p.episodeId === ep.id
      );
      const hist = store.watchHistory.find(
        (h) => h.profileId === activeProfile!.id && h.mediaId === media.id && h.episodeId === ep.id
      );
      const completed = Boolean(hist?.completed);
      const pos = completed ? 0 : (prog?.positionSeconds ?? 0);
      return {
        ...ep,
        progressSeconds: pos,
        completed,
      };
    });

    const seasons = Array.from(new Set(episodes.map((e) => e.seasonNumber))).sort((a, b) => a - b);
    const inProgress = episodes.find((e) => (e.progressSeconds ?? 0) > 0 && !e.completed);
    const firstUnwatched = episodes.find((e) => !e.completed);
    const nextEpisode = inProgress ?? firstUnwatched ?? episodes[0] ?? null;

    res.json({
      mediaId: media.id,
      seasons,
      episodes,
      nextEpisode,
    });
  });

  app.post('/api/admin/media/:mediaId/episodes', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media || media.mediaType !== 'show') {
      res.status(404).json({ error: 'Series not found.' });
      return;
    }

    const seasonNumber = Math.max(1, Math.min(50, Math.round(Number(req.body?.seasonNumber) || 1)));
    const episodeNumber = Math.max(1, Math.min(200, Math.round(Number(req.body?.episodeNumber) || 1)));
    const title = sanitizeDisplayText(req.body?.title, 120);
    const synopsis = sanitizeDisplayText(req.body?.synopsis, 600) || `Season ${seasonNumber}, Episode ${episodeNumber} of ${media.title}.`;
    const durationLabel = sanitizeDisplayText(req.body?.durationLabel, 24) || '48m';
    const durationSeconds = Math.max(5, Math.min(36000, Math.round(Number(req.body?.durationSeconds) || 24)));
    const introStartSec = req.body?.introStartSec !== undefined && req.body?.introStartSec !== ''
      ? Math.max(0, Math.min(durationSeconds, Math.round(Number(req.body.introStartSec) || 0)))
      : 2;
    const introEndSec = req.body?.introEndSec !== undefined && req.body?.introEndSec !== ''
      ? Math.max(introStartSec, Math.min(durationSeconds, Math.round(Number(req.body.introEndSec) || 7)))
      : Math.min(durationSeconds, 7);
    const recapEndSec = req.body?.recapEndSec !== undefined && req.body?.recapEndSec !== '' && Number(req.body.recapEndSec) > 0
      ? Math.min(durationSeconds, Math.round(Number(req.body.recapEndSec)))
      : null;

    if (title.length < 2) {
      res.status(400).json({ error: 'Episode title must be at least 2 characters.' });
      return;
    }

    const rawThumb = typeof req.body?.thumbnailUrl === 'string' ? req.body.thumbnailUrl.trim() : '';
    let thumbnailUrl = media.backdropUrl;
    if (rawThumb) {
      const checked = validateCoverBackdropUrl(rawThumb);
      if (!checked) {
        res.status(400).json({ error: 'Thumbnail must be a valid https:// URL or studio asset path.' });
        return;
      }
      thumbnailUrl = checked;
    }

    const requestedFile = typeof req.body?.mediaFilename === 'string' ? path.basename(req.body.mediaFilename.trim()) : '';
    let mediaFilename = media.mediaFilename || STUDIO_MEDIA_FILES[0];
    if (requestedFile) {
      if (!/\.(mp4|webm)$/i.test(requestedFile) || !resolveSafeMediaPath(MEDIA_ROOT, requestedFile)) {
        res.status(400).json({ error: 'Select a valid MP4 or WebM stream filename.' });
        return;
      }
      mediaFilename = requestedFile;
    }

    const newEp: CustomEpisodeRecord = {
      id: `ep-${crypto.randomBytes(6).toString('hex')}`,
      accountId: account.id,
      mediaId: media.id,
      seasonNumber,
      episodeNumber,
      title,
      synopsis,
      durationLabel,
      durationSeconds,
      thumbnailUrl,
      mediaFilename,
      introStartSec,
      introEndSec,
      recapEndSec,
      createdAt: Date.now(),
    };

    store.episodes.push(newEp);
    appendAuditLog(
      store,
      account.id,
      'EPISODE_ADDED',
      `Admin "${activeProfile!.name}" added S${seasonNumber}E${episodeNumber} "${title}" to "${media.title}".`
    );
    appendMediaActivity(store, {
      accountId: account.id,
      adminAccountId: account.id,
      adminProfileName: activeProfile!.name,
      action: 'updated',
      mediaId: media.id,
      mediaTitle: media.title,
      summary: `Added S${seasonNumber} E${episodeNumber} "${title}" to "${media.title}".`,
      changedFields: [
        { field: 'episode', label: 'Episode Added', previousValue: '—', nextValue: `S${seasonNumber} E${episodeNumber}: ${title}` },
      ],
      imageChanged: false,
      previousImageUrl: null,
      nextImageUrl: null,
    });
    saveStore(store);
    res.status(201).json({ episode: { ...newEp, isCustom: true, progressSeconds: 0, completed: false } });
  });

  app.delete('/api/admin/media/:mediaId/episodes/:episodeId', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const ep = store.episodes.find(
      (e) => e.id === req.params.episodeId && e.mediaId === req.params.mediaId && e.accountId === account.id
    );
    if (!ep) {
      res.status(404).json({ error: 'Custom episode not found.' });
      return;
    }
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    store.episodes = store.episodes.filter((e) => e.id !== ep.id);
    store.progress = store.progress.filter((p) => p.episodeId !== ep.id);
    store.watchHistory = store.watchHistory.filter((h) => h.episodeId !== ep.id);

    appendAuditLog(
      store,
      account.id,
      'EPISODE_DELETED',
      `Admin "${activeProfile!.name}" removed S${ep.seasonNumber}E${ep.episodeNumber} "${ep.title}" from "${media?.title ?? ep.mediaId}".`
    );
    appendMediaActivity(store, {
      accountId: account.id,
      adminAccountId: account.id,
      adminProfileName: activeProfile!.name,
      action: 'updated',
      mediaId: ep.mediaId,
      mediaTitle: media?.title ?? ep.mediaId,
      summary: `Removed S${ep.seasonNumber} E${ep.episodeNumber} "${ep.title}" from "${media?.title ?? ep.mediaId}".`,
      changedFields: [
        { field: 'episode', label: 'Episode Removed', previousValue: `S${ep.seasonNumber} E${ep.episodeNumber}: ${ep.title}`, nextValue: 'Deleted' },
      ],
      imageChanged: false,
      previousImageUrl: null,
      nextImageUrl: null,
    });
    saveStore(store);
    res.json({ ok: true });
  });

  // Lightweight View & Rating Analytics for Admin Studio
  app.get('/api/admin/analytics', requireAdmin, (req: Request, res: Response) => {
    const { account } = req.auth!;
    const store = loadStore();
    const released = getAccountCatalog(account.id, store);
    const upcoming = getAccountUpcoming(account.id, store);
    const allMedia = [...released, ...upcoming];

    const accountProfileIds = new Set(
      store.profiles.filter((p) => p.accountId === account.id).map((p) => p.id)
    );
    const accountHistory = store.watchHistory.filter((h) => accountProfileIds.has(h.profileId));
    const accountRatings = store.ratings.filter((r) => r.accountId === account.id);
    const accountComments = store.comments.filter((c) => c.accountId === account.id);
    const accountIssues = store.userIssues.filter((i) => i.accountId === account.id);
    const sevenDaysAgo = Date.now() - 7 * 86400_000;
    const recentActivity7d = store.libraryActivity.filter(
      (a) => a.accountId === account.id && a.timestamp >= sevenDaysAgo
    ).length;

    const totalWatchSessions = accountHistory.length;
    const completedSessions = accountHistory.filter((h) => h.completed).length;
    const completionRate = totalWatchSessions > 0 ? Math.round((completedSessions / totalWatchSessions) * 100) : 0;
    const totalViews = allMedia.reduce((sum, m) => sum + (m.viewCount ?? 0), 0);
    const totalRatings = accountRatings.length;
    const averageRating =
      totalRatings > 0
        ? Math.round((accountRatings.reduce((sum, r) => sum + r.rating, 0) / totalRatings) * 10) / 10
        : null;

    const totalEpisodes =
      SERIES_EPISODES.length + store.episodes.filter((ep) => ep.accountId === account.id).length;

    const topWatched = released
      .map((item) => {
        const sessions = accountHistory.filter((h) => h.mediaId === item.id);
        const completed = sessions.filter((h) => h.completed).length;
        return {
          id: item.id,
          title: item.title,
          mediaType: item.mediaType,
          maturityRating: item.maturityRating,
          backdropUrl: item.backdropUrl,
          viewCount: item.viewCount ?? 0,
          watchSessions: sessions.length,
          completionRate: sessions.length > 0 ? Math.round((completed / sessions.length) * 100) : 0,
        };
      })
      .sort((a, b) => b.viewCount - a.viewCount || b.watchSessions - a.watchSessions)
      .slice(0, 6);

    const topRated = allMedia
      .map((item) => {
        const rs = summarizeRatingsForMedia(store, account.id, item.id, '');
        return {
          id: item.id,
          title: item.title,
          mediaType: item.mediaType,
          maturityRating: item.maturityRating,
          backdropUrl: item.backdropUrl,
          averageRating: rs.averageRating ?? 0,
          ratingCount: rs.ratingCount,
        };
      })
      .filter((x) => x.ratingCount > 0)
      .sort((a, b) => b.averageRating - a.averageRating || b.ratingCount - a.ratingCount)
      .slice(0, 6);

    const genreMap = new Map<string, { titleCount: number; viewCount: number }>();
    for (const item of released) {
      for (const g of item.genres) {
        const cur = genreMap.get(g) ?? { titleCount: 0, viewCount: 0 };
        cur.titleCount += 1;
        cur.viewCount += item.viewCount ?? 0;
        genreMap.set(g, cur);
      }
    }
    const maxGenreViews = Math.max(1, ...Array.from(genreMap.values()).map((v) => v.viewCount));
    const genreBreakdown = Array.from(genreMap.entries())
      .map(([genre, stats]) => ({
        genre,
        titleCount: stats.titleCount,
        viewCount: stats.viewCount,
        sharePercent: Math.round((stats.viewCount / maxGenreViews) * 100),
      }))
      .sort((a, b) => b.viewCount - a.viewCount);

    res.json({
      summary: {
        totalTitles: allMedia.length,
        moviesCount: allMedia.filter((m) => m.mediaType === 'movie').length,
        showsCount: allMedia.filter((m) => m.mediaType === 'show').length,
        upcomingCount: upcoming.length,
        customCount: allMedia.filter((m) => m.isCustom).length,
        totalEpisodes,
        totalViews,
        totalWatchSessions,
        completedSessions,
        completionRate,
        averageRating,
        totalRatings,
        totalComments: accountComments.length,
        flaggedComments: accountComments.filter((c) => c.flaggedByProfileIds.length > 0).length,
        openIssues: accountIssues.filter((i) => i.status === 'open').length,
        recentActivity7d,
      },
      topWatched,
      topRated,
      genreBreakdown,
    });
  });

  // Admin Bulk Export (Catalog, Analytics, Activity Audit Log) in CSV or JSON with formula-injection neutralization
  app.get('/api/admin/export', requireAdmin, (req: Request, res: Response) => {
    const { account } = req.auth!;
    const rawDataset = typeof req.query.dataset === 'string' ? req.query.dataset.trim().toLowerCase() : 'catalog';
    const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'csv';

    if (!['catalog', 'analytics', 'activity'].includes(rawDataset)) {
      res.status(400).json({ error: 'Invalid export dataset.' });
      return;
    }
    if (!['csv', 'json'].includes(rawFormat)) {
      res.status(400).json({ error: 'Invalid export format.' });
      return;
    }

    const escapeCsvCell = (value: unknown): string => {
      const str = value === null || value === undefined ? '' : String(value);
      const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };

    const store = loadStore();
    const dateStamp = new Date().toISOString().slice(0, 10);
    let rows: Record<string, string | number | boolean | null>[] = [];
    let headers: string[] = [];

    if (rawDataset === 'catalog') {
      const released = getAccountCatalog(account.id, store);
      const upcoming = getAccountUpcoming(account.id, store);
      const allMedia = [...released, ...upcoming];
      headers = [
        'id',
        'title',
        'mediaType',
        'year',
        'maturityRating',
        'country',
        'genres',
        'director',
        'durationLabel',
        'quality',
        'viewCount',
        'popularityScore',
        'isUpcoming',
        'isCustom',
      ];
      rows = allMedia.map((m) => ({
        id: m.id,
        title: m.title,
        mediaType: m.mediaType,
        year: m.year,
        maturityRating: m.maturityRating,
        country: m.country,
        genres: m.genres.join('; '),
        director: m.director,
        durationLabel: m.durationLabel,
        quality: m.quality,
        viewCount: m.viewCount ?? 0,
        popularityScore: m.popularityScore ?? 0,
        isUpcoming: Boolean(m.isUpcoming),
        isCustom: Boolean(m.isCustom),
      }));
    } else if (rawDataset === 'analytics') {
      const released = getAccountCatalog(account.id, store);
      const accountProfileIds = new Set(
        store.profiles.filter((p) => p.accountId === account.id).map((p) => p.id)
      );
      const accountHistory = store.watchHistory.filter((h) => accountProfileIds.has(h.profileId));
      headers = [
        'id',
        'title',
        'mediaType',
        'maturityRating',
        'viewCount',
        'watchSessions',
        'completedSessions',
        'completionRatePct',
        'averageRating',
        'ratingCount',
      ];
      rows = released.map((m) => {
        const sessions = accountHistory.filter((h) => h.mediaId === m.id);
        const completed = sessions.filter((h) => h.completed).length;
        const rs = summarizeRatingsForMedia(store, account.id, m.id, '');
        return {
          id: m.id,
          title: m.title,
          mediaType: m.mediaType,
          maturityRating: m.maturityRating,
          viewCount: m.viewCount ?? 0,
          watchSessions: sessions.length,
          completedSessions: completed,
          completionRatePct: sessions.length > 0 ? Math.round((completed / sessions.length) * 100) : 0,
          averageRating: rs.averageRating,
          ratingCount: rs.ratingCount,
        };
      });
    } else {
      const entries = store.libraryActivity
        .filter((a) => a.accountId === account.id)
        .sort((a, b) => b.timestamp - a.timestamp);
      headers = [
        'id',
        'timestamp',
        'action',
        'adminProfileName',
        'mediaTitle',
        'summary',
        'changedFieldsCount',
        'imageChanged',
      ];
      rows = entries.map((e) => ({
        id: e.id,
        timestamp: new Date(e.timestamp).toISOString(),
        action: e.action,
        adminProfileName: e.adminProfileName,
        mediaTitle: e.mediaTitle,
        summary: e.summary,
        changedFieldsCount: e.changedFields.length,
        imageChanged: e.imageChanged,
      }));
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    if (rawFormat === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="kinovault-${rawDataset}-${dateStamp}.json"`
      );
      res.send(JSON.stringify({ dataset: rawDataset, exportedAt: new Date().toISOString(), rows }, null, 2));
      return;
    }

    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((row) => headers.map((h) => escapeCsvCell(row[h])).join(',')),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="kinovault-${rawDataset}-${dateStamp}.csv"`
    );
    res.send(csvLines.join('\r\n'));
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint not found.' });
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const vite = await createViteServer({
      plugins: [
        {
          name: 'kinovault-disable-hmr-ws',
          enforce: 'post',
          transform(code, id) {
            if (id.replace(/\\/g, '/').endsWith('/vite/dist/client/client.mjs')) {
              return {
                code: code.replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket transport disabled in preview */'
                ),
                map: null,
              };
            }
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`KinoVault server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start KinoVault server:', err);
  process.exit(1);
});
