import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import path from 'path';
import {
  getAnyMediaById,
  getBuiltInEpisodesForMedia,
  getMediaById,
  isRatingAllowed,
  MEDIA_CATALOG,
  resolveAudioTracks,
  resolveSubtitleTracks,
  UPCOMING_CATALOG,
  type MediaItem,
} from './catalog.ts';
import {
  generateRandomToken,
  getClientIpHash,
  hashSecret,
  hashToken,
  parseCookies,
  sanitizeDisplayText,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  setSessionCookie,
  SlidingRateLimiter,
  timingSafeStringEqual,
} from './security.ts';
import {
  loadStore,
  saveStore,
  type AccountRecord,
  type CollectionRecord,
  type CustomMediaRecord,
  type ProfileRecord,
  type SessionRecord,
  type StoreSchema,
} from './store.ts';

export interface AuthContext {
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

export const MEDIA_ROOT = path.resolve(process.cwd(), 'server', 'media');
export const COVERS_ROOT = path.resolve(process.cwd(), 'server', 'data', 'covers');

export const authRateLimiter = new SlidingRateLimiter(15, 15 * 60 * 1000);
export const apiRateLimiter = new SlidingRateLimiter(240, 60 * 1000);
export const commentRateLimiter = new SlidingRateLimiter(12, 60 * 1000);

export const DUMMY_PASSWORD_HASH = hashSecret('TimingNormalizationDummy!99');

export function getTodayDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function syncDailyWatchDate(profile: ProfileRecord): boolean {
  const today = getTodayDateKey();
  if (profile.dailyWatchDate !== today) {
    profile.dailyWatchDate = today;
    profile.dailyWatchSeconds = 0;
    return true;
  }
  if (typeof profile.dailyWatchSeconds !== 'number' || !Number.isFinite(profile.dailyWatchSeconds) || profile.dailyWatchSeconds < 0) {
    profile.dailyWatchSeconds = 0;
    return true;
  }
  return false;
}

export function getEffectiveDailyWatchSeconds(profile: ProfileRecord): number {
  const today = getTodayDateKey();
  if (profile.dailyWatchDate !== today) return 0;
  return Math.max(0, Math.round(profile.dailyWatchSeconds ?? 0));
}

export function isDailyLimitReached(profile: ProfileRecord): boolean {
  if (typeof profile.dailyLimitMinutes !== 'number' || profile.dailyLimitMinutes <= 0) {
    return false;
  }
  return getEffectiveDailyWatchSeconds(profile) >= profile.dailyLimitMinutes * 60;
}

export function isMediaAllowedForProfile(media: MediaItem, profile: ProfileRecord): boolean {
  if (!isRatingAllowed(media.maturityRating, profile.maxRating)) {
    return false;
  }
  const blockedIds = Array.isArray(profile.blockedMediaIds) ? profile.blockedMediaIds : [];
  if (blockedIds.includes(media.id)) {
    return false;
  }
  const blockedGenres = Array.isArray(profile.blockedGenres) ? profile.blockedGenres : [];
  if (blockedGenres.length > 0 && media.genres.some((g) => blockedGenres.includes(g))) {
    return false;
  }
  return true;
}

export function customRecordToMediaItem(rec: CustomMediaRecord): MediaItem {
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

export function applyMediaOverride(accountId: string, item: MediaItem, store: StoreSchema): MediaItem {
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

export function getAccountCatalog(accountId: string, store: StoreSchema): MediaItem[] {
  const customReleased = store.customMedia
    .filter((m) => m.accountId === accountId && !m.isUpcoming)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(customRecordToMediaItem);
  return [...customReleased, ...MEDIA_CATALOG].map((m) => applyMediaOverride(accountId, m, store));
}

export function getAccountUpcoming(accountId: string, store: StoreSchema): MediaItem[] {
  const customUpcoming = store.customMedia
    .filter((m) => m.accountId === accountId && m.isUpcoming)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(customRecordToMediaItem);
  return [...customUpcoming, ...UPCOMING_CATALOG].map((m) => applyMediaOverride(accountId, m, store));
}

export function findAccountMediaById(accountId: string, mediaId: string, store: StoreSchema): MediaItem | undefined {
  const custom = store.customMedia.find((m) => m.accountId === accountId && m.id === mediaId && !m.isUpcoming);
  if (custom) return applyMediaOverride(accountId, customRecordToMediaItem(custom), store);
  const builtIn = getMediaById(mediaId);
  return builtIn ? applyMediaOverride(accountId, builtIn, store) : undefined;
}

export function findAnyAccountMediaById(accountId: string, mediaId: string, store: StoreSchema): MediaItem | undefined {
  const custom = store.customMedia.find((m) => m.accountId === accountId && m.id === mediaId);
  if (custom) return applyMediaOverride(accountId, customRecordToMediaItem(custom), store);
  const builtIn = getAnyMediaById(mediaId);
  return builtIn ? applyMediaOverride(accountId, builtIn, store) : undefined;
}

export function getAccountEpisodes(accountId: string, mediaId: string, store: StoreSchema) {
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
}

export function summarizeRatingsForMedia(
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

export function sanitizeProfile(profile: ProfileRecord) {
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
    blockedGenres: Array.isArray(profile.blockedGenres) ? profile.blockedGenres : [],
    blockedMediaIds: Array.isArray(profile.blockedMediaIds) ? profile.blockedMediaIds : [],
    dailyLimitMinutes:
      typeof profile.dailyLimitMinutes === 'number' && profile.dailyLimitMinutes > 0
        ? profile.dailyLimitMinutes
        : null,
    dailyWatchSeconds: getEffectiveDailyWatchSeconds(profile),
    dailyWatchDate: getTodayDateKey(),
    kidsExitPinRequired: Boolean(profile.isKids && profile.kidsExitPinRequired),
    hasKidsExitPin: Boolean(profile.kidsExitPinHash),
    autoSkipIntro: Boolean(profile.autoSkipIntro),
    autoPlayTrailers: Boolean(profile.autoPlayTrailers),
  };
}

export function serializeCollectionForProfile(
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
    .filter((m): m is MediaItem => Boolean(m && isMediaAllowedForProfile(m, profile)))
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

export function summarizeUserAgent(ua: string | undefined): string {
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

export function verifySameOriginForAuth(req: Request): boolean {
  const forwardedHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '';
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

export function createSessionForAccount(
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

export function buildAuthPayload(account: AccountRecord, session: SessionRecord, rawSessionToken?: string) {
  const store = loadStore();
  const profiles = store.profiles
    .filter((p) => p.accountId === account.id)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(sanitizeProfile);

  const activeProfile = session.activeProfileId
    ? profiles.find(
        (p) => p.id === session.activeProfileId && (!p.hasPin || session.pinUnlockedProfileIds.includes(p.id))
      ) ?? null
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

export function attachAuthContext(req: Request, _res: Response, next: NextFunction): void {
  const cookies = parseCookies(req.headers.cookie);
  const authHeader = req.headers.authorization;
  const bearerToken =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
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
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  next();
}

export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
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

export function requireActiveProfile(req: Request, res: Response, next: NextFunction): void {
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

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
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
