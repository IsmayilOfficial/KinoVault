import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import {
  ALL_GENRES,
  getBuiltInEpisodesForMedia,
  getChaptersForMedia,
  resolveAudioTracks,
  resolveSubtitleTracks,
  scoreAndFilterCatalog,
  type CatalogSort,
  type MediaItem,
} from '../catalog.ts';
import {
  commentRateLimiter,
  findAnyAccountMediaById,
  getAccountCatalog,
  getAccountEpisodes,
  getAccountUpcoming,
  isMediaAllowedForProfile,
  requireActiveProfile,
  requireCsrf,
  summarizeRatingsForMedia,
} from '../context.ts';
import { sanitizeDisplayText } from '../security.ts';
import {
  buildDefaultTimedVtt,
  parseWebVttCues,
} from '../subtitles.ts';
import {
  appendAuditLog,
  appendMediaActivity,
  loadStore,
  saveStore,
  type MediaCommentRecord,
  type ProfileRecord,
} from '../store.ts';

function serializeComment(c: MediaCommentRecord, activeProfile: ProfileRecord) {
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

export function registerCatalogRoutes(app: Express): void {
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

    const allowedReleased = combinedReleased.filter((item) => isMediaAllowedForProfile(item, profile));
    const allowedUpcoming = combinedUpcoming.filter((item) => isMediaAllowedForProfile(item, profile));
    const allowedCatalog = includeUpcoming ? [...allowedReleased, ...allowedUpcoming] : allowedReleased;

    const blockedSet = new Set(Array.isArray(profile.blockedGenres) ? profile.blockedGenres : []);
    const availableGenres = ALL_GENRES.filter((g) => g === 'All Titles' || !blockedSet.has(g));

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
      genres: availableGenres,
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
    const allowedUpcoming = combinedUpcoming.filter((item) => isMediaAllowedForProfile(item, profile));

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

  app.get('/api/catalog/recommendations', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const allowed = getAccountCatalog(account.id, store).filter((item) =>
      isMediaAllowedForProfile(item, profile!)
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

  app.get('/api/media/:mediaId/chapters', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isMediaAllowedForProfile(media, profile!)) {
      res.status(403).json({ error: 'Title restricted by parental controls for this profile.' });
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

  // Real WebVTT subtitle track endpoint (serves uploaded .vtt/.srt converted to WebVTT or timed default WebVTT)
  app.get('/api/media/:mediaId/subtitles/:code', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isMediaAllowedForProfile(media, profile!)) {
      res.status(403).json({ error: 'Title restricted by parental controls for this profile.' });
      return;
    }

    const code = sanitizeDisplayText(req.params.code, 24).toLowerCase();
    if (!/^[a-z]{2,3}(-[a-z]{2,4})?$/.test(code)) {
      res.status(400).json({ error: 'Invalid subtitle track code.' });
      return;
    }

    const episodeId = typeof req.query.episodeId === 'string' && req.query.episodeId.trim()
      ? req.query.episodeId.trim()
      : null;

    let epMatch: ReturnType<typeof getAccountEpisodes>[number] | null = null;
    if (episodeId) {
      epMatch = getAccountEpisodes(account.id, media.id, store).find((ep) => ep.id === episodeId) ?? null;
    }

    const customEpTrack = episodeId
      ? store.subtitles.find(
          (s) => s.accountId === account.id && s.mediaId === media.id && s.episodeId === episodeId && s.code === code
        )
      : undefined;
    const customTitleTrack = store.subtitles.find(
      (s) => s.accountId === account.id && s.mediaId === media.id && s.episodeId === null && s.code === code
    );
    const customTrack = customEpTrack ?? customTitleTrack;

    const availableTracks = resolveSubtitleTracks(media);
    const matchedOption = availableTracks.find((t) => t.code === code);
    const label = customTrack?.label || matchedOption?.label || code.toUpperCase();

    let vtt = '';
    let cues: { startSec: number; endSec: number; text: string }[] = [];
    let isCustom = false;

    if (customTrack && customTrack.vttContent.trim() !== '') {
      vtt = customTrack.vttContent;
      cues = parseWebVttCues(vtt);
      isCustom = true;
    } else {
      const generated = buildDefaultTimedVtt({
        media,
        episodeTitle: epMatch?.title ?? null,
        episodeSynopsis: epMatch?.synopsis ?? null,
        seasonNumber: epMatch?.seasonNumber ?? null,
        episodeNumber: epMatch?.episodeNumber ?? null,
        durationSeconds: epMatch?.durationSeconds || media.durationSeconds || 24,
        code,
      });
      vtt = generated.vtt;
      cues = generated.cues;
    }

    const format = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'vtt';
    if (format === 'json') {
      res.json({
        mediaId: media.id,
        episodeId,
        code,
        label,
        isCustom,
        vtt,
        cues,
      });
      return;
    }

    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=30');
    res.send(vtt);
  });

  // Household Movie Night Overlap Finder across selected profiles
  app.get('/api/household/movie-night', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile: profile } = req.auth!;
    const store = loadStore();
    const householdProfiles = store.profiles
      .filter((p) => p.accountId === account.id)
      .sort((a, b) => a.createdAt - b.createdAt);

    const rawProfileIds = typeof req.query.profileIds === 'string' ? req.query.profileIds : '';
    const requestedIds = Array.from(
      new Set(
        rawProfileIds
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );

    let selectedProfiles = householdProfiles.filter((p) => requestedIds.includes(p.id));
    if (selectedProfiles.length < 2) {
      const nonKids = householdProfiles.filter((p) => !p.isKids);
      selectedProfiles = (nonKids.length >= 2 ? nonKids : householdProfiles).slice(0, 2);
      if (!selectedProfiles.some((p) => p.id === profile!.id) && householdProfiles.length >= 2) {
        selectedProfiles = [profile!, ...householdProfiles.filter((p) => p.id !== profile!.id)].slice(0, 2);
      }
    }

    const catalog = getAccountCatalog(account.id, store).filter((item) => !item.isUpcoming);
    const eligible = catalog.filter(
      (item) =>
        isMediaAllowedForProfile(item, profile!) &&
        selectedProfiles.every((p) => isMediaAllowedForProfile(item, p))
    );

    const activeWatchlistIds = new Set(
      store.watchlist.filter((w) => w.profileId === profile!.id).map((w) => w.mediaId)
    );
    const activeFavoriteIds = new Set(
      store.favorites.filter((f) => f.profileId === profile!.id).map((f) => f.mediaId)
    );
    const activeProgressByMedia = new Map(
      store.progress
        .filter((p) => p.profileId === profile!.id && !p.episodeId)
        .map((p) => [p.mediaId, p])
    );

    // Precompute profile genre affinities & explicit saved/liked sets
    const profileSets = selectedProfiles.map((p) => {
      const favs = new Set(store.favorites.filter((f) => f.profileId === p.id).map((f) => f.mediaId));
      const wl = new Set(store.watchlist.filter((w) => w.profileId === p.id).map((w) => w.mediaId));
      const highRated = new Set(
        store.ratings.filter((r) => r.profileId === p.id && r.rating >= 4).map((r) => r.mediaId)
      );
      const genreCounts = new Map<string, number>();
      for (const h of store.watchHistory.filter((entry) => entry.profileId === p.id)) {
        const m = findAnyAccountMediaById(account.id, h.mediaId, store);
        if (!m) continue;
        for (const g of m.genres) {
          genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
        }
      }
      for (const mid of [...favs, ...wl, ...highRated]) {
        const m = findAnyAccountMediaById(account.id, mid, store);
        if (!m) continue;
        for (const g of m.genres) {
          genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
        }
      }
      return { profile: p, favs, wl, highRated, genreCounts };
    });

    const matches = eligible
      .map((item) => {
        const matchedProfileIds: string[] = [];
        const reasons: {
          profileId: string;
          profileName: string;
          signal: 'favorite' | 'watchlist' | 'rated' | 'genre_affinity';
        }[] = [];
        let exactOverlapCount = 0;
        let matchScore = 0;

        for (const ps of profileSets) {
          if (ps.favs.has(item.id)) {
            exactOverlapCount += 1;
            matchScore += 6;
            matchedProfileIds.push(ps.profile.id);
            reasons.push({ profileId: ps.profile.id, profileName: ps.profile.name, signal: 'favorite' });
          } else if (ps.wl.has(item.id)) {
            exactOverlapCount += 1;
            matchScore += 5;
            matchedProfileIds.push(ps.profile.id);
            reasons.push({ profileId: ps.profile.id, profileName: ps.profile.name, signal: 'watchlist' });
          } else if (ps.highRated.has(item.id)) {
            exactOverlapCount += 1;
            matchScore += 4;
            matchedProfileIds.push(ps.profile.id);
            reasons.push({ profileId: ps.profile.id, profileName: ps.profile.name, signal: 'rated' });
          } else if (item.genres.some((g) => (ps.genreCounts.get(g) ?? 0) > 0)) {
            matchScore += 2;
            matchedProfileIds.push(ps.profile.id);
            reasons.push({ profileId: ps.profile.id, profileName: ps.profile.name, signal: 'genre_affinity' });
          }
        }

        const prog = activeProgressByMedia.get(item.id);
        const ratingStats = summarizeRatingsForMedia(store, account.id, item.id, profile!.id);
        const serializedItem = {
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
          inWatchlist: activeWatchlistIds.has(item.id),
          isFavorite: activeFavoriteIds.has(item.id),
          progressSeconds: prog?.positionSeconds ?? 0,
          lastWatchedAt: prog?.updatedAt ?? 0,
          isUpcoming: false,
          releaseStatus: item.releaseStatus ?? null,
          isCustom: Boolean(item.isCustom),
          averageRating: ratingStats.averageRating,
          ratingCount: ratingStats.ratingCount,
        };

        return {
          item: serializedItem,
          matchedProfileIds,
          matchScore: matchScore + (item.popularityScore ?? 0) / 100,
          reasons,
          exactOverlapCount,
        };
      })
      .sort(
        (a, b) =>
          b.exactOverlapCount - a.exactOverlapCount ||
          b.matchScore - a.matchScore ||
          (b.item.popularityScore ?? 0) - (a.item.popularityScore ?? 0)
      )
      .slice(0, 12);

    res.json({
      selectedProfileIds: selectedProfiles.map((p) => p.id),
      profiles: householdProfiles.map((p) => ({
        id: p.id,
        name: p.name,
        avatarKey: p.avatarKey,
        isKids: p.isKids,
        maxRating: p.maxRating,
      })),
      matches,
    });
  });

  app.get('/api/media/:mediaId/episodes', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isMediaAllowedForProfile(media, activeProfile!)) {
      res.status(403).json({ error: 'Title restricted by parental controls for this profile.' });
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

  app.get('/api/media/:mediaId/comments', requireActiveProfile, (req: Request, res: Response) => {
    const { account, activeProfile } = req.auth!;
    const store = loadStore();
    const media = findAnyAccountMediaById(account.id, req.params.mediaId, store);
    if (!media) {
      res.status(404).json({ error: 'Title not found.' });
      return;
    }
    if (!isMediaAllowedForProfile(media, activeProfile!)) {
      res.status(403).json({ error: 'Title restricted by parental controls for this profile.' });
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
    if (!isMediaAllowedForProfile(media, activeProfile!)) {
      res.status(403).json({ error: 'Title restricted by parental controls for this profile.' });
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
    if (!isMediaAllowedForProfile(media, activeProfile!)) {
      res.status(403).json({ error: 'Title restricted by parental controls for this profile.' });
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
    if (!media || !isMediaAllowedForProfile(media, activeProfile!)) {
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
}
