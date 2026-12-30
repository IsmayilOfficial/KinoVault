import type {
  MediaActivityAction,
  MediaCommentRecord,
  ProfileRecord,
  CustomMediaRecord,
  MediaActivityRecord,
  UserIssueRecord,
  IssueStatus,
} from '../../store.ts';
import {
  ALL_GENRES,
  ALLOWED_RELEASE_STATUSES,
  CURATED_BACKDROPS,
  MATURITY_LEVELS,
  STUDIO_MEDIA_FILES,
  type AudioTrackOption,
  type MaturityRating,
  type ReleaseStatus,
  type SubtitleTrackOption,
} from '../../catalog.ts';
import { MEDIA_ROOT } from '../../context.ts';
import {
  resolveSafeMediaPath,
  sanitizeDisplayText,
  validateCoverBackdropUrl,
} from '../../security.ts';
import fs from 'fs';
import path from 'path';

export const ALLOWED_ACTIVITY_ACTIONS: MediaActivityAction[] = [
  'added',
  'updated',
  'deleted',
  'image_changed',
  'video_uploaded',
  'comment_deleted',
];

export const ALLOWED_ISSUE_STATUSES: IssueStatus[] = ['open', 'in_progress', 'resolved'];

export function hasValidVideoMagicBytes(buf: Buffer, isWebm: boolean): boolean {
  if (isWebm) {
    return buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  return buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
}

export function hasValidImageMagicBytes(buf: Buffer, ext: '.jpg' | '.png' | '.webp'): boolean {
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

export function normalizeAdminMediaInput(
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

export function summarizeActivityCounts(entries: MediaActivityRecord[]) {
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

export function summarizeIssueCounts(issues: UserIssueRecord[]) {
  return {
    open: issues.filter((i) => i.status === 'open').length,
    inProgress: issues.filter((i) => i.status === 'in_progress').length,
    resolved: issues.filter((i) => i.status === 'resolved').length,
    total: issues.length,
  };
}

export function serializeAdminComment(c: MediaCommentRecord, activeProfile: ProfileRecord) {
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
