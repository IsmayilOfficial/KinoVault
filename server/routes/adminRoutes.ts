import crypto from 'crypto';
import express, { type Express, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  ALL_GENRES,
  ALLOWED_RELEASE_STATUSES,
  CURATED_BACKDROPS,
  getAnyMediaById,
  getChaptersForMedia,
  MATURITY_LEVELS,
  resolveAudioTracks,
  resolveSubtitleTracks,
  SERIES_EPISODES,
  STUDIO_MEDIA_FILES,
  type AudioTrackOption,
  type MaturityRating,
  type ReleaseStatus,
  type SubtitleTrackOption,
} from '../catalog.ts';
import {
  COVERS_ROOT,
  customRecordToMediaItem,
  findAnyAccountMediaById,
  getAccountCatalog,
  getAccountEpisodes,
  getAccountUpcoming,
  MEDIA_ROOT,
  requireAdmin,
  requireAuth,
  requireCsrf,
  summarizeRatingsForMedia,
} from '../context.ts';
import {
  resolveSafeMediaPath,
  sanitizeDisplayText,
  validateCoverBackdropUrl,
} from '../security.ts';
import {
  buildDefaultTimedVtt,
  convertSrtOrVttToWebVtt,
  parseWebVttCues,
} from '../subtitles.ts';
import {
  appendAuditLog,
  appendMediaActivity,
  loadStore,
  saveStore,
  type CustomEpisodeRecord,
  type CustomMediaRecord,
  type IssueStatus,
  type MediaActivityAction,
  type MediaActivityFieldDiff,
  type MediaActivityRecord,
  type MediaCommentRecord,
  type ProfileRecord,
  type UserIssueRecord,
} from '../store.ts';

const ALLOWED_ACTIVITY_ACTIONS: MediaActivityAction[] = [
  'added',
  'updated',
  'deleted',
  'image_changed',
  'video_uploaded',
  'comment_deleted',
];

const ALLOWED_ISSUE_STATUSES: IssueStatus[] = ['open', 'in_progress', 'resolved'];

function hasValidVideoMagicBytes(buf: Buffer, isWebm: boolean): boolean {
  if (isWebm) {
    return buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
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
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

function normalizeAdminMediaInput(
  body: Record<string, unknown>,
  existing?: CustomMediaRecord
): { ok: true; data: Omit<CustomMediaRecord, 'id' | 'accountId' | 'createdAt'> } | { ok: false; error: string } {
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
}

function summarizeActivityCounts(entries: MediaActivityRecord[]) {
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
}

function summarizeIssueCounts(issues: UserIssueRecord[]) {
  return {
    open: issues.filter((i) => i.status === 'open').length,
    inProgress: issues.filter((i) => i.status === 'in_progress').length,
    resolved: issues.filter((i) => i.status === 'resolved').length,
    total: issues.length,
  };
}

function serializeAdminComment(c: MediaCommentRecord, activeProfile: ProfileRecord) {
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
}

export function registerAdminRoutes(app: Express): void {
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
      .map((c) => serializeAdminComment(c, activeProfile!));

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
