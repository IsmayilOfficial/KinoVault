import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import fs from 'fs';
import {
  findAccountMediaById,
  findAnyAccountMediaById,
  getAccountEpisodes,
  isDailyLimitReached,
  isMediaAllowedForProfile,
  MEDIA_ROOT,
  requireActiveProfile,
  requireCsrf,
  serializeCollectionForProfile,
  syncDailyWatchDate,
} from '../context.ts';
import {
  createSignedStreamTicket,
  resolveSafeMediaPath,
  sanitizeDisplayText,
  STREAM_TICKET_TTL_SEC,
  verifySignedStreamTicket,
} from '../security.ts';
import {
  appendAuditLog,
  loadStore,
  saveStore,
  type CollectionRecord,
  type IssueCategory,
  type IssueStatus,
  type UserIssueRecord,
} from '../store.ts';

const ALLOWED_ISSUE_CATEGORIES: IssueCategory[] = ['playback', 'subtitles_audio', 'catalog', 'account', 'feedback'];

function summarizeIssueCounts(issues: UserIssueRecord[]) {
  return {
    open: issues.filter((i) => i.status === 'open').length,
    inProgress: issues.filter((i) => i.status === 'in_progress').length,
    resolved: issues.filter((i) => i.status === 'resolved').length,
    total: issues.length,
  };
}

export function registerViewerRoutes(app: Express): void {
  // Issue short-lived HMAC-SHA256 signed stream ticket bound to current session + profile + mediaId (+ optional episodeId)
  app.post('/api/stream/:id/ticket', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, session, activeProfile } = req.auth!;
    const store = loadStore();
    const dbProfile = store.profiles.find((p) => p.id === activeProfile!.id && p.accountId === account.id);
    if (!dbProfile) {
      res.status(403).json({ error: 'Profile not authorized.' });
      return;
    }

    const media = findAccountMediaById(account.id, req.params.id, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isMediaAllowedForProfile(media, dbProfile)) {
      res.status(403).json({ error: 'This title is blocked by parental controls for this profile.' });
      return;
    }
    if (isDailyLimitReached(dbProfile)) {
      res.status(403).json({
        error: 'Daily screen-time limit reached for this profile. Ask the primary profile admin to extend or reset today’s limit.',
        dailyLimitReached: true,
      });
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
      profileId: dbProfile.id,
      mediaId: ticketMediaKey,
      ttlSeconds: STREAM_TICKET_TTL_SEC,
    });

    const epQuery = validEpId ? `&episodeId=${encodeURIComponent(validEpId)}` : '';
    res.json({
      ticket,
      expiresAt,
      streamUrl: `/api/stream/${encodeURIComponent(media.id)}?ticket=${encodeURIComponent(ticket)}${epQuery}`,
      watermark: `${dbProfile.name.toUpperCase().slice(0, 8)}-${session.id.slice(0, 8).toUpperCase()}`,
    });
  });

  // Hardened HTTP 206 Partial Content Video Streaming Endpoint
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
    if (!isMediaAllowedForProfile(media, profile)) {
      res.status(403).json({ error: 'This title is blocked by parental controls for this profile.' });
      return;
    }
    if (isDailyLimitReached(profile)) {
      res.status(403).json({
        error: 'Daily screen-time limit reached for this profile.',
        dailyLimitReached: true,
      });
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
    const end = match[2]
      ? Math.min(Number.parseInt(match[2], 10), fileSize - 1)
      : Math.min(start + 1024 * 1024 - 1, fileSize - 1);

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
    if (!isMediaAllowedForProfile(media, profile!)) {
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

  app.post('/api/watchlist/batch', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const rawIds = Array.isArray(req.body?.mediaIds) ? req.body.mediaIds : [];
    const action = req.body?.action === 'remove' ? 'remove' : req.body?.action === 'add' ? 'add' : '';
    if (!action || rawIds.length === 0) {
      res.status(400).json({ error: 'mediaIds array and action ("add" or "remove") are required.' });
      return;
    }

    const store = loadStore();
    const updatedIds: string[] = [];
    const now = Date.now();
    for (const rawId of rawIds.slice(0, 60)) {
      if (typeof rawId !== 'string') continue;
      const media = findAnyAccountMediaById(account.id, rawId.trim(), store);
      if (!media || !isMediaAllowedForProfile(media, profile!)) continue;
      const existingIdx = store.watchlist.findIndex((w) => w.profileId === profile!.id && w.mediaId === media.id);
      if (action === 'add') {
        if (existingIdx === -1) {
          store.watchlist.push({ profileId: profile!.id, mediaId: media.id, addedAt: now });
          updatedIds.push(media.id);
        }
      } else {
        if (existingIdx >= 0) {
          store.watchlist.splice(existingIdx, 1);
          updatedIds.push(media.id);
        }
      }
    }
    saveStore(store);
    res.json({ action, updatedIds, count: updatedIds.length });
  });

  app.get('/api/reminders', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const mediaIds = store.reminders
      .filter((r) => {
        if (r.profileId !== profile!.id) return false;
        const m = findAnyAccountMediaById(account.id, r.mediaId, store);
        return Boolean(m && isMediaAllowedForProfile(m, profile!));
      })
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
    if (!isMediaAllowedForProfile(media, profile!)) {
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
      if (m && isMediaAllowedForProfile(m, profile!) && !mediaIds.includes(m.id)) {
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
        if (m && isMediaAllowedForProfile(m, profile!) && !nextIds.includes(m.id)) {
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
    if (!isMediaAllowedForProfile(media, profile!)) {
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

  app.post('/api/collections/:id/items/batch', requireActiveProfile, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const rawIds = Array.isArray(req.body?.mediaIds) ? req.body.mediaIds : [];
    const action = req.body?.action === 'remove' ? 'remove' : 'add';
    if (rawIds.length === 0) {
      res.status(400).json({ error: 'mediaIds array is required.' });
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

    let changedCount = 0;
    for (const rawId of rawIds.slice(0, 60)) {
      if (typeof rawId !== 'string') continue;
      const media = findAnyAccountMediaById(account.id, rawId.trim(), store);
      if (!media || !isMediaAllowedForProfile(media, profile!)) continue;
      const idx = col.mediaIds.indexOf(media.id);
      if (action === 'add') {
        if (idx === -1 && col.mediaIds.length < 50) {
          col.mediaIds.push(media.id);
          changedCount += 1;
        }
      } else {
        if (idx >= 0) {
          col.mediaIds.splice(idx, 1);
          changedCount += 1;
        }
      }
    }
    col.updatedAt = Date.now();
    saveStore(store);
    res.json({
      collection: serializeCollectionForProfile(col, account.id, profile!, store),
      changedCount,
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

    const myReminders = store.reminders.filter((r) => r.profileId === profile!.id);
    for (const rem of myReminders) {
      const media = findAnyAccountMediaById(account.id, rem.mediaId, store);
      if (!media || !isMediaAllowedForProfile(media, profile!)) continue;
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
    if (!isMediaAllowedForProfile(media, profile!)) {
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
    const dbProfile = store.profiles.find((p) => p.id === profile!.id && p.accountId === account.id);
    if (!dbProfile) {
      res.status(403).json({ error: 'Profile not authorized.' });
      return;
    }

    const media = findAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isMediaAllowedForProfile(media, dbProfile)) {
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

    syncDailyWatchDate(dbProfile);
    const rawDelta = Number(req.body?.watchedDeltaSec);
    const safeDelta = Number.isFinite(rawDelta) ? Math.max(0, Math.min(15, Math.round(rawDelta))) : 0;
    if (safeDelta > 0) {
      dbProfile.dailyWatchSeconds = (dbProfile.dailyWatchSeconds ?? 0) + safeDelta;
    }

    const existing = store.progress.find((p) => p.profileId === dbProfile.id && p.mediaId === media.id && !p.episodeId);
    if (existing) {
      existing.positionSeconds = completed ? 0 : clamped;
      existing.durationSeconds = targetDuration;
      existing.updatedAt = now;
    } else {
      store.progress.push({
        profileId: dbProfile.id,
        mediaId: media.id,
        episodeId: null,
        positionSeconds: completed ? 0 : clamped,
        durationSeconds: targetDuration,
        updatedAt: now,
      });
    }

    if (validEpisode) {
      const epProg = store.progress.find(
        (p) => p.profileId === dbProfile.id && p.mediaId === media.id && p.episodeId === validEpisode!.id
      );
      if (epProg) {
        epProg.positionSeconds = completed ? targetDuration : clamped;
        epProg.durationSeconds = targetDuration;
        epProg.updatedAt = now;
      } else {
        store.progress.push({
          profileId: dbProfile.id,
          mediaId: media.id,
          episodeId: validEpisode.id,
          positionSeconds: completed ? targetDuration : clamped,
          durationSeconds: targetDuration,
          updatedAt: now,
        });
      }
    }

    const hist = store.watchHistory.find(
      (h) =>
        h.profileId === dbProfile.id &&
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
        profileId: dbProfile.id,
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
      dailyWatchSeconds: dbProfile.dailyWatchSeconds ?? 0,
      dailyLimitMinutes: dbProfile.dailyLimitMinutes ?? null,
      dailyLimitReached: isDailyLimitReached(dbProfile),
    });
  });

  app.get('/api/history', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();

    const entries = store.watchHistory
      .filter((h) => h.profileId === profile!.id)
      .sort((a, b) => b.watchedAt - a.watchedAt)
      .map((h) => {
        const media = findAccountMediaById(account.id, h.mediaId, store);
        if (!media || !isMediaAllowedForProfile(media, profile!)) return null;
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
        if (!media || !isMediaAllowedForProfile(media, profile!)) return null;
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
    if (!isMediaAllowedForProfile(media, profile!)) {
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
      if (media && isMediaAllowedForProfile(media, activeProfile!)) {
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
}
