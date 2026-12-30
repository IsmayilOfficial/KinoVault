import type { Express, Request, Response } from 'express';
import {
  findAccountMediaById,
  getAccountEpisodes,
  isDailyLimitReached,
  isMediaAllowedForProfile,
  requireActiveProfile,
  requireCsrf,
} from '../context.ts';
import { loadStore, saveStore, type WatchPartyRoomRecord } from '../store.ts';
import {
  cleanupStaleWatchParties,
  closeWatchPartyConnections,
  generateWatchPartyCode,
  normalizePartyCode,
  serializeWatchPartyRoom,
} from '../watchParty.ts';

export function registerWatchPartyRoutes(app: Express): void {
  // List active Watch Party rooms in the household visible to the active profile
  app.get('/api/watch-party', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    if (cleanupStaleWatchParties(store)) {
      saveStore(store);
    }

    const rooms = store.watchParties
      .filter((r) => {
        if (r.accountId !== account.id) return false;
        const media = findAccountMediaById(account.id, r.mediaId, store);
        return Boolean(media && isMediaAllowedForProfile(media, profile!));
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((r) => serializeWatchPartyRoom(r, store));

    res.json({ rooms });
  });

  // Create a new Watch Party room for a movie or episode
  app.post('/api/watch-party', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    cleanupStaleWatchParties(store);

    const dbProfile = store.profiles.find((p) => p.id === profile!.id && p.accountId === account.id);
    if (!dbProfile) {
      res.status(403).json({ error: 'Profile not authorized.' });
      return;
    }
    if (isDailyLimitReached(dbProfile)) {
      res.status(403).json({ error: 'Daily screen-time limit reached for this profile.' });
      return;
    }

    const mediaId = typeof req.body?.mediaId === 'string' ? req.body.mediaId.trim() : '';
    const media = findAccountMediaById(account.id, mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isMediaAllowedForProfile(media, dbProfile)) {
      res.status(403).json({ error: 'This title is blocked by parental controls for this profile.' });
      return;
    }

    const requestedEpId = typeof req.body?.episodeId === 'string' ? req.body.episodeId.trim() : '';
    let validEpId: string | null = null;
    let maxDur = media.durationSeconds;
    if (requestedEpId) {
      const ep = getAccountEpisodes(account.id, media.id, store).find((e) => e.id === requestedEpId);
      if (!ep) {
        res.status(404).json({ error: 'Episode not found for this series.' });
        return;
      }
      validEpId = ep.id;
      maxDur = ep.durationSeconds;
    }

    const rawStartPos = Number(req.body?.positionSec);
    const startPos =
      Number.isFinite(rawStartPos) && rawStartPos >= 0
        ? Math.min(maxDur, Number(rawStartPos.toFixed(2)))
        : 0;

    // Limit stale rooms per account to prevent unbounded growth
    const existingAccountRooms = store.watchParties.filter((r) => r.accountId === account.id);
    if (existingAccountRooms.length >= 12) {
      const oldest = existingAccountRooms.sort((a, b) => a.updatedAt - b.updatedAt)[0];
      if (oldest) {
        store.watchParties = store.watchParties.filter((r) => r.code !== oldest.code);
        closeWatchPartyConnections(oldest.code, 'Room recycled due to household room limit.');
      }
    }

    const existingCodes = new Set(store.watchParties.map((r) => r.code));
    const code = generateWatchPartyCode(existingCodes);
    const now = Date.now();

    const room: WatchPartyRoomRecord = {
      code,
      accountId: account.id,
      hostProfileId: dbProfile.id,
      hostProfileName: dbProfile.name,
      mediaId: media.id,
      episodeId: validEpId,
      playing: Boolean(req.body?.playing),
      positionSec: startPos,
      playbackRate: 1,
      hostOnlyControl: Boolean(req.body?.hostOnlyControl),
      reactions: [],
      createdAt: now,
      updatedAt: now,
    };

    store.watchParties.unshift(room);
    saveStore(store);

    res.status(201).json({
      room: serializeWatchPartyRoom(room, store),
    });
  });

  // Lookup a Watch Party room by 6-character invite code
  app.get('/api/watch-party/:code', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const code = normalizePartyCode(req.params.code);
    if (!code) {
      res.status(400).json({ error: 'Valid Watch Party code is required.' });
      return;
    }

    const store = loadStore();
    if (cleanupStaleWatchParties(store)) {
      saveStore(store);
    }

    const room = store.watchParties.find((r) => r.code === code && r.accountId === account.id);
    if (!room) {
      res.status(404).json({ error: 'Watch Party room not found or has ended.' });
      return;
    }

    const media = findAccountMediaById(account.id, room.mediaId, store);
    if (!media || !isMediaAllowedForProfile(media, profile!)) {
      res.status(403).json({ error: 'This Watch Party title is restricted by your profile parental controls.' });
      return;
    }

    res.json({ room: serializeWatchPartyRoom(room, store) });
  });

  // End/close a Watch Party room
  app.delete('/api/watch-party/:code', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const code = normalizePartyCode(req.params.code);
    const store = loadStore();
    const room = store.watchParties.find((r) => r.code === code && r.accountId === account.id);
    if (!room) {
      res.status(404).json({ error: 'Watch Party room not found.' });
      return;
    }

    const isAdmin = Boolean(profile!.isPrimary && !profile!.isKids);
    if (room.hostProfileId !== profile!.id && !isAdmin) {
      res.status(403).json({ error: 'Only the Watch Party host or household admin can end this room.' });
      return;
    }

    store.watchParties = store.watchParties.filter((r) => r.code !== room.code);
    saveStore(store);
    closeWatchPartyConnections(room.code, `${profile!.name} ended the Watch Party.`);

    res.json({ ok: true });
  });
}
