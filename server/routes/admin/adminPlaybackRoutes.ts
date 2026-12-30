import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import path from 'path';
import {
  getChaptersForMedia,
  resolveSubtitleTracks,
  STUDIO_MEDIA_FILES,
} from '../../catalog.ts';
import {
  findAnyAccountMediaById,
  getAccountEpisodes,
  MEDIA_ROOT,
  requireAdmin,
  requireCsrf,
} from '../../context.ts';
import {
  resolveSafeMediaPath,
  sanitizeDisplayText,
  validateCoverBackdropUrl,
} from '../../security.ts';
import {
  buildDefaultTimedVtt,
  convertSrtOrVttToWebVtt,
  parseWebVttCues,
} from '../../subtitles.ts';
import {
  appendAuditLog,
  appendMediaActivity,
  loadStore,
  saveStore,
  type CustomEpisodeRecord,
} from '../../store.ts';

export function registerAdminPlaybackRoutes(app: Express): void {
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
      .map((entry: Record<string, unknown>) => {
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
      .filter((x: { id: string; accountId: string; mediaId: string; episodeId: string | null; title: string; description: string | undefined; startSec: number } | null): x is { id: string; accountId: string; mediaId: string; episodeId: string | null; title: string; description: string | undefined; startSec: number } => x !== null)
      .sort((a: { startSec: number }, b: { startSec: number }) => a.startSec - b.startSec);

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

  app.get('/api/admin/media/:mediaId/subtitles', requireAdmin, (req: Request, res: Response) => {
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

    let epMatch: ReturnType<typeof getAccountEpisodes>[number] | null = null;
    if (episodeId) {
      epMatch = getAccountEpisodes(account.id, media.id, store).find((e) => e.id === episodeId) ?? null;
      if (!epMatch) {
        res.status(404).json({ error: 'Episode not found.' });
        return;
      }
    }

    const baseTracks = resolveSubtitleTracks(media);
    const customTracks = store.subtitles.filter(
      (s) => s.accountId === account.id && s.mediaId === media.id && (s.episodeId ?? null) === episodeId
    );

    const trackMap = new Map<string, { code: string; label: string }>();
    for (const t of baseTracks) {
      trackMap.set(t.code, t);
    }
    for (const ct of customTracks) {
      if (!trackMap.has(ct.code)) {
        trackMap.set(ct.code, { code: ct.code, label: ct.label });
      }
    }

    const tracks = Array.from(trackMap.values()).map((t) => {
      const existing = customTracks.find((ct) => ct.code === t.code);
      if (existing) {
        const cues = parseWebVttCues(existing.vttContent);
        return {
          code: t.code,
          label: existing.label || t.label,
          isCustom: true,
          cueCount: cues.length,
          updatedAt: existing.updatedAt,
          vttContent: existing.vttContent,
        };
      }
      const fallback = buildDefaultTimedVtt({
        media,
        episodeTitle: epMatch?.title ?? null,
        episodeSynopsis: epMatch?.synopsis ?? null,
        seasonNumber: epMatch?.seasonNumber ?? null,
        episodeNumber: epMatch?.episodeNumber ?? null,
        durationSeconds: epMatch?.durationSeconds || media.durationSeconds || 24,
        code: t.code,
      });
      return {
        code: t.code,
        label: t.label,
        isCustom: false,
        cueCount: fallback.cues.length,
        updatedAt: null,
        vttContent: fallback.vtt,
      };
    });

    res.json({
      mediaId: media.id,
      episodeId,
      tracks,
    });
  });

  app.put('/api/admin/media/:mediaId/subtitles/:code', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }

    const code = sanitizeDisplayText(req.params.code, 24).toLowerCase();
    if (!/^[a-z]{2,3}(-[a-z]{2,4})?$/.test(code)) {
      res.status(400).json({ error: 'Invalid subtitle language code.' });
      return;
    }

    const episodeId = typeof req.body?.episodeId === 'string' && req.body.episodeId.trim()
      ? req.body.episodeId.trim()
      : null;
    if (episodeId) {
      const ep = getAccountEpisodes(account.id, media.id, store).find((e) => e.id === episodeId);
      if (!ep) {
        res.status(404).json({ error: 'Episode not found.' });
        return;
      }
    }

    const rawContent = typeof req.body?.content === 'string' ? req.body.content : '';
    const converted = convertSrtOrVttToWebVtt(rawContent);
    if (!converted.ok) {
      res.status(400).json({ error: converted.error });
      return;
    }

    const baseTracks = resolveSubtitleTracks(media);
    const defaultLabel = baseTracks.find((t) => t.code === code)?.label || code.toUpperCase();
    const label = sanitizeDisplayText(req.body?.label ?? defaultLabel, 48) || defaultLabel;

    const existing = store.subtitles.find(
      (s) => s.accountId === account.id && s.mediaId === media.id && (s.episodeId ?? null) === episodeId && s.code === code
    );
    const now = Date.now();
    if (existing) {
      existing.label = label;
      existing.vttContent = converted.vtt;
      existing.updatedAt = now;
    } else {
      store.subtitles.push({
        id: `sub-${crypto.randomBytes(6).toString('hex')}`,
        accountId: account.id,
        mediaId: media.id,
        episodeId,
        code,
        label,
        vttContent: converted.vtt,
        updatedAt: now,
      });
    }

    if (media.isCustom) {
      const customRec = store.customMedia.find((m) => m.id === media.id && m.accountId === account.id);
      if (customRec) {
        const tracks = (customRec.subtitleTracks ??= []);
        if (!tracks.some((t) => t.code === code)) {
          tracks.push({ code, label });
        }
      }
    }

    appendAuditLog(
      store,
      account.id,
      'SUBTITLES_UPDATED',
      `Admin "${activeProfile!.name}" saved ${label} (${converted.cues.length} cues) for "${media.title}".`
    );
    appendMediaActivity(store, {
      accountId: account.id,
      adminAccountId: account.id,
      adminProfileName: activeProfile!.name,
      action: 'updated',
      mediaId: media.id,
      mediaTitle: media.title,
      summary: `Uploaded WebVTT subtitle track ${label} (${converted.cues.length} cues) for "${media.title}".`,
      changedFields: [
        {
          field: `subtitle_${code}`,
          label: `Subtitles (${label})`,
          previousValue: existing ? 'Custom track' : 'Studio default',
          nextValue: `${converted.cues.length} timed cues`,
        },
      ],
      imageChanged: false,
      previousImageUrl: null,
      nextImageUrl: null,
    });
    saveStore(store);

    res.json({
      track: {
        code,
        label,
        isCustom: true,
        cueCount: converted.cues.length,
        updatedAt: now,
        vttContent: converted.vtt,
      },
    });
  });

  app.delete('/api/admin/media/:mediaId/subtitles/:code', requireAdmin, requireCsrf, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }

    const code = sanitizeDisplayText(req.params.code, 24).toLowerCase();
    const episodeId = typeof req.query.episodeId === 'string' && req.query.episodeId.trim()
      ? req.query.episodeId.trim()
      : null;

    const beforeCount = store.subtitles.length;
    store.subtitles = store.subtitles.filter(
      (s) =>
        !(
          s.accountId === account.id &&
          s.mediaId === media.id &&
          (s.episodeId ?? null) === episodeId &&
          s.code === code
        )
    );

    if (store.subtitles.length === beforeCount) {
      res.status(404).json({ error: 'Custom subtitle track not found.' });
      return;
    }

    appendMediaActivity(store, {
      accountId: account.id,
      adminAccountId: account.id,
      adminProfileName: activeProfile!.name,
      action: 'updated',
      mediaId: media.id,
      mediaTitle: media.title,
      summary: `Reverted subtitle track "${code}" on "${media.title}" to studio defaults.`,
      changedFields: [
        {
          field: `subtitle_${code}`,
          label: `Subtitles (${code})`,
          previousValue: 'Custom VTT/SRT',
          nextValue: 'Studio default',
        },
      ],
      imageChanged: false,
      previousImageUrl: null,
      nextImageUrl: null,
    });
    saveStore(store);
    res.json({ ok: true });
  });
}
