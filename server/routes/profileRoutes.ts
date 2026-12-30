import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import {
  ALL_GENRES,
  MATURITY_LEVELS,
  type MaturityRating,
} from '../catalog.ts';
import {
  findAccountMediaById,
  findAnyAccountMediaById,
  getEffectiveDailyWatchSeconds,
  getTodayDateKey,
  requireActiveProfile,
  requireAuth,
  requireCsrf,
  sanitizeProfile,
  syncDailyWatchDate,
} from '../context.ts';
import {
  hashSecret,
  PIN_LOCKOUT_MS,
  PIN_MAX_FAILURES,
  sanitizeDisplayText,
  validatePinFormat,
  verifySecret,
} from '../security.ts';
import {
  ALLOWED_AVATARS,
  appendAuditLog,
  loadStore,
  saveStore,
  type AvatarKey,
  type ProfileRecord,
  type StoreSchema,
} from '../store.ts';

function verifyKidsExitPinGuard(
  req: Request,
  res: Response,
  store: StoreSchema,
  accountId: string,
  currentProfile: ProfileRecord
): boolean {
  if (!currentProfile.isKids || !currentProfile.kidsExitPinRequired) {
    return true;
  }

  const now = Date.now();
  if ((currentProfile.kidsExitPinLockedUntil ?? 0) > now) {
    const lockedSeconds = Math.ceil(((currentProfile.kidsExitPinLockedUntil ?? 0) - now) / 1000);
    res.status(429).json({
      error: `Kids exit PIN locked after repeated failed attempts. Try again in ${lockedSeconds}s.`,
      kidsExitPinRequired: true,
      lockedSeconds,
    });
    return false;
  }

  const exitPin = validatePinFormat(req.body?.kidsExitPin ?? req.body?.pin);
  if (!exitPin) {
    res.status(403).json({
      error: 'Enter the 4–6 digit Kids Exit PIN to leave this Kids profile.',
      kidsExitPinRequired: true,
    });
    return false;
  }

  const primaryProfile = store.profiles.find((p) => p.accountId === accountId && p.isPrimary);
  const expectedHash = currentProfile.kidsExitPinHash || primaryProfile?.pinHash || null;
  if (!expectedHash) {
    return true;
  }

  if (!verifySecret(exitPin, expectedHash)) {
    const failures = (currentProfile.failedKidsExitPinAttempts ?? 0) + 1;
    if (failures >= PIN_MAX_FAILURES) {
      currentProfile.kidsExitPinLockedUntil = now + PIN_LOCKOUT_MS;
      currentProfile.failedKidsExitPinAttempts = 0;
      appendAuditLog(
        store,
        accountId,
        'KIDS_EXIT_PIN_LOCKOUT',
        `Kids exit PIN locked for 5m on "${currentProfile.name}".`
      );
      saveStore(store);
      res.status(429).json({
        error: 'Too many incorrect Kids Exit PIN attempts. Locked for 5 minutes.',
        kidsExitPinRequired: true,
        lockedSeconds: Math.ceil(PIN_LOCKOUT_MS / 1000),
      });
      return false;
    }

    currentProfile.failedKidsExitPinAttempts = failures;
    const attemptsRemaining = PIN_MAX_FAILURES - failures;
    appendAuditLog(store, accountId, 'KIDS_EXIT_PIN_FAILED', `Incorrect Kids Exit PIN on "${currentProfile.name}".`);
    saveStore(store);
    res.status(403).json({
      error: `Incorrect Kids Exit PIN. ${attemptsRemaining} attempt${attemptsRemaining === 1 ? '' : 's'} remaining.`,
      kidsExitPinRequired: true,
      attemptsRemaining,
    });
    return false;
  }

  currentProfile.failedKidsExitPinAttempts = 0;
  currentProfile.kidsExitPinLockedUntil = 0;
  appendAuditLog(store, accountId, 'KIDS_LOCK_UNLOCKED', `Exited Kids Lock from "${currentProfile.name}".`);
  return true;
}

export function registerProfileRoutes(app: Express): void {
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

    if (dbSession.activeProfileId && dbSession.activeProfileId !== profile.id) {
      const currentProfile = store.profiles.find(
        (p) => p.id === dbSession.activeProfileId && p.accountId === account.id
      );
      if (currentProfile && !verifyKidsExitPinGuard(req, res, store, account.id, currentProfile)) {
        return;
      }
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
          appendAuditLog(
            store,
            account.id,
            'PIN_LOCKOUT',
            `Profile "${profile.name}" locked for 5m after failed PIN attempts.`
          );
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

    syncDailyWatchDate(profile);
    dbSession.activeProfileId = profile.id;
    saveStore(store);

    const sanitized = sanitizeProfile(profile);
    res.json({
      ok: true,
      activeProfile: sanitized,
      profile: sanitized,
    });
  });

  app.post('/api/profiles/lock', requireAuth, requireCsrf, (req: Request, res: Response) => {
    const store = loadStore();
    const { account, session } = req.auth!;
    const dbSession = store.sessions.find((s) => s.id === session.id);
    if (dbSession) {
      if (dbSession.activeProfileId) {
        const currentProfile = store.profiles.find(
          (p) => p.id === dbSession.activeProfileId && p.accountId === account.id
        );
        if (currentProfile && !verifyKidsExitPinGuard(req, res, store, account.id, currentProfile)) {
          return;
        }
      }
      dbSession.activeProfileId = null;
      dbSession.pinUnlockedProfileIds = [];
      saveStore(store);
    }
    res.json({ ok: true });
  });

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

    if (typeof req.body?.autoSkipIntro === 'boolean') {
      dbProfile.autoSkipIntro = req.body.autoSkipIntro;
    }

    if (typeof req.body?.autoPlayTrailers === 'boolean') {
      dbProfile.autoPlayTrailers = req.body.autoPlayTrailers;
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

  // Per-profile watch statistics & Top Genres breakdown
  app.get('/api/account/profile/stats', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const profile = store.profiles.find((p) => p.id === activeProfile!.id && p.accountId === account.id);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    const history = store.watchHistory.filter((h) => h.profileId === profile.id);
    const uniqueTitles = new Set<string>();
    const completedTitles = new Set<string>();
    let totalWatchSeconds = 0;

    const genreStats = new Map<string, { titles: Set<string>; watchSeconds: number }>();

    for (const entry of history) {
      uniqueTitles.add(entry.mediaId);
      if (entry.completed) {
        completedTitles.add(entry.mediaId);
      }
      const entrySeconds = entry.completed
        ? Math.max(entry.durationSeconds || 0, entry.lastPositionSeconds || 0)
        : Math.max(0, entry.lastPositionSeconds || 0);
      totalWatchSeconds += entrySeconds;

      const media = findAccountMediaById(account.id, entry.mediaId, store);
      if (media) {
        for (const genre of media.genres) {
          const cur = genreStats.get(genre) ?? { titles: new Set<string>(), watchSeconds: 0 };
          cur.titles.add(media.id);
          cur.watchSeconds += entrySeconds;
          genreStats.set(genre, cur);
        }
      }
    }

    const inProgressCount = Array.from(uniqueTitles).filter((id) => !completedTitles.has(id)).length;
    const totalGenreWeight = Math.max(
      1,
      Array.from(genreStats.values()).reduce((sum, g) => sum + Math.max(1, g.watchSeconds), 0)
    );
    const topGenres = Array.from(genreStats.entries())
      .map(([genre, data]) => ({
        genre,
        titlesCount: data.titles.size,
        watchSeconds: data.watchSeconds,
        sharePercent: Math.max(8, Math.round((Math.max(1, data.watchSeconds) / totalGenreWeight) * 100)),
      }))
      .sort((a, b) => b.watchSeconds - a.watchSeconds || b.titlesCount - a.titlesCount)
      .slice(0, 5);

    res.json({
      totalWatched: uniqueTitles.size,
      completedCount: completedTitles.size,
      inProgressCount,
      totalWatchSeconds,
      ratingsCount: store.ratings.filter((r) => r.accountId === account.id && r.profileId === profile.id).length,
      commentsCount: store.comments.filter((c) => c.accountId === account.id && c.profileId === profile.id).length,
      bookmarksCount: store.bookmarks.filter((b) => b.accountId === account.id && b.profileId === profile.id).length,
      watchlistCount: store.watchlist.filter((w) => w.profileId === profile.id).length,
      favoritesCount: store.favorites.filter((f) => f.profileId === profile.id).length,
      dailyLimitMinutes:
        typeof profile.dailyLimitMinutes === 'number' && profile.dailyLimitMinutes > 0
          ? profile.dailyLimitMinutes
          : null,
      dailyWatchSeconds: getEffectiveDailyWatchSeconds(profile),
      dailyWatchDate: getTodayDateKey(),
      topGenres,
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
      blockedGenres: [],
      blockedMediaIds: [],
      dailyLimitMinutes: null,
      dailyWatchSeconds: 0,
      dailyWatchDate: getTodayDateKey(),
      kidsExitPinRequired: false,
      kidsExitPinHash: null,
      autoSkipIntro: Boolean(req.body?.autoSkipIntro),
      autoPlayTrailers: Boolean(req.body?.autoPlayTrailers),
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
      } else {
        profile.kidsExitPinRequired = false;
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

    if (typeof req.body?.autoSkipIntro === 'boolean') {
      profile.autoSkipIntro = req.body.autoSkipIntro;
    }

    if (typeof req.body?.autoPlayTrailers === 'boolean') {
      profile.autoPlayTrailers = req.body.autoPlayTrailers;
    }

    saveStore(store);
    res.json({ profile: sanitizeProfile(profile) });
  });

  // Parental Controls per profile: maturity cap, blocked genres, blocked titles, daily watch limit, and Kids Exit PIN
  app.patch('/api/profiles/:id/parental', requireAuth, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    if (!activeProfile || !activeProfile.isPrimary || activeProfile.isKids) {
      res.status(403).json({ error: 'Only the primary household admin profile can manage parental controls.' });
      return;
    }

    const store = loadStore();
    const target = store.profiles.find((p) => p.id === req.params.id && p.accountId === account.id);
    if (!target) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    const changes: string[] = [];

    if (req.body?.maxRating !== undefined && !target.isKids) {
      const r = req.body.maxRating as MaturityRating;
      if (!Object.prototype.hasOwnProperty.call(MATURITY_LEVELS, r)) {
        res.status(400).json({ error: 'Invalid maturity rating.' });
        return;
      }
      target.maxRating = r;
      changes.push(`Rating cap ${r}`);
    }

    if (req.body?.blockedGenres !== undefined) {
      if (!Array.isArray(req.body.blockedGenres)) {
        res.status(400).json({ error: 'blockedGenres must be an array.' });
        return;
      }
      const allowedGenres = new Set<string>(ALL_GENRES.filter((g) => g !== 'All Titles'));
      const cleanGenres = Array.from(
        new Set(
          req.body.blockedGenres
            .map((g: unknown) => sanitizeDisplayText(g, 40))
            .filter((g: string) => allowedGenres.has(g))
        )
      ) as string[];
      target.blockedGenres = cleanGenres;
      changes.push(cleanGenres.length > 0 ? `${cleanGenres.length} genre(s) blocked` : 'no genres blocked');
    }

    if (req.body?.blockedMediaIds !== undefined) {
      if (!Array.isArray(req.body.blockedMediaIds)) {
        res.status(400).json({ error: 'blockedMediaIds must be an array.' });
        return;
      }
      const cleanIds: string[] = [];
      for (const rawId of req.body.blockedMediaIds) {
        if (typeof rawId !== 'string') continue;
        const clean = rawId.trim();
        if (clean && !cleanIds.includes(clean) && findAnyAccountMediaById(account.id, clean, store)) {
          cleanIds.push(clean);
        }
        if (cleanIds.length >= 100) break;
      }
      target.blockedMediaIds = cleanIds;
      changes.push(`${cleanIds.length} blocked title(s)`);
    }

    if (req.body?.dailyLimitMinutes !== undefined) {
      const rawLimit = req.body.dailyLimitMinutes;
      if (rawLimit === null || rawLimit === '' || rawLimit === 0) {
        target.dailyLimitMinutes = null;
        changes.push('unlimited daily screen time');
      } else {
        const parsed = Math.round(Number(rawLimit));
        if (!Number.isFinite(parsed) || parsed < 5 || parsed > 720) {
          res.status(400).json({ error: 'Daily limit must be between 5 and 720 minutes, or unlimited.' });
          return;
        }
        target.dailyLimitMinutes = parsed;
        changes.push(`${parsed}m daily limit`);
      }
    }

    if (req.body?.resetDailyWatch === true) {
      target.dailyWatchSeconds = 0;
      target.dailyWatchDate = getTodayDateKey();
      changes.push('daily timer reset');
    }

    if (req.body?.kidsExitPin !== undefined) {
      if (req.body.kidsExitPin === null || String(req.body.kidsExitPin).trim() === '') {
        target.kidsExitPinHash = null;
        target.kidsExitPinRequired = false;
        target.failedKidsExitPinAttempts = 0;
        target.kidsExitPinLockedUntil = 0;
      } else {
        if (!target.isKids) {
          res.status(400).json({ error: 'Kids Exit PIN applies only to Kids profiles.' });
          return;
        }
        const validExitPin = validatePinFormat(req.body.kidsExitPin);
        if (!validExitPin) {
          res.status(400).json({ error: 'Kids Exit PIN must be 4 to 6 digits.' });
          return;
        }
        target.kidsExitPinHash = hashSecret(validExitPin);
        target.failedKidsExitPinAttempts = 0;
        target.kidsExitPinLockedUntil = 0;
        changes.push('Kids Exit PIN updated');
      }
    }

    if (req.body?.kidsExitPinRequired !== undefined) {
      const enabled = Boolean(req.body.kidsExitPinRequired);
      if (enabled && !target.isKids) {
        res.status(400).json({ error: 'Kids Lock can only be enabled on Kids profiles.' });
        return;
      }
      if (enabled && !target.kidsExitPinHash && !activeProfile.pinHash) {
        res.status(400).json({ error: 'Set a 4–6 digit Kids Exit PIN before enabling Kids Lock.' });
        return;
      }
      target.kidsExitPinRequired = enabled;
      changes.push(enabled ? 'Kids Lock enabled' : 'Kids Lock disabled');
    }

    syncDailyWatchDate(target);
    appendAuditLog(
      store,
      account.id,
      'PARENTAL_CONTROLS_UPDATED',
      `Updated parental controls for "${target.name}"${changes.length > 0 ? `: ${changes.join(', ')}` : ''}.`
    );
    saveStore(store);

    const allProfiles = store.profiles
      .filter((p) => p.accountId === account.id)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(sanitizeProfile);

    res.json({
      profile: sanitizeProfile(target),
      profiles: allProfiles,
    });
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
}
