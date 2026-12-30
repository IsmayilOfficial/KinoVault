import crypto from 'crypto';
import express, { type Express, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  ALL_GENRES,
  CURATED_BACKDROPS,
  getAnyMediaById,
  MATURITY_LEVELS,
  resolveAudioTracks,
  resolveSubtitleTracks,
  STUDIO_MEDIA_FILES,
  type MaturityRating,
} from '../../catalog.ts';
import {
  COVERS_ROOT,
  customRecordToMediaItem,
  getAccountCatalog,
  getAccountUpcoming,
  MEDIA_ROOT,
  requireAdmin,
  requireAuth,
  requireCsrf,
} from '../../context.ts';
import { resolveSafeMediaPath } from '../../security.ts';
import {
  appendAuditLog,
  appendMediaActivity,
  loadStore,
  saveStore,
  type CustomMediaRecord,
  type MediaActivityFieldDiff,
} from '../../store.ts';
import {
  hasValidImageMagicBytes,
  hasValidVideoMagicBytes,
  normalizeAdminMediaInput,
} from './adminHelpers.ts';

export function registerAdminMediaRoutes(app: Express): void {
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
}
