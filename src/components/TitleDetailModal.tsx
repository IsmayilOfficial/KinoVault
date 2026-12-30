import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  CalendarClock,
  Check,
  FolderHeart,
  Link2,
  MessageSquareWarning,
  Play,
  Plus,
  Star,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api';
import type {
  CollectionItem,
  EpisodeItem,
  MediaCommentItem,
  MediaCommentsResponse,
  MediaEpisodesResponse,
  MediaItem,
  MediaRatingSummary,
  StreamTicketResponse,
} from '../types';
import { ConfirmDialog } from './admin/adminUtils';
import { TitleCommentsSection } from './title-detail/TitleCommentsSection';
import { TitleEpisodesSection } from './title-detail/TitleEpisodesSection';

interface TitleDetailModalProps {
  item: MediaItem;
  catalogItems?: MediaItem[];
  collections?: CollectionItem[];
  autoPlayTrailers?: boolean;
  onClose: () => void;
  onPlay: (item: MediaItem, episode?: EpisodeItem | null, allEpisodes?: EpisodeItem[]) => void;
  onStartWatchParty?: (item: MediaItem, episode?: EpisodeItem | null) => void;
  onToggleWatchlist: (item: MediaItem) => void;
  onToggleReminder?: (item: MediaItem) => void;
  onToggleCollectionItem?: (collectionId: string, mediaId: string) => Promise<void>;
  onOpenCollections?: () => void;
  onReportIssue?: (item: MediaItem) => void;
  onSelectRelated?: (item: MediaItem) => void;
  onRatingUpdated?: (mediaId: string, averageRating: number | null, ratingCount: number) => void;
}

export function TitleDetailModal({
  item,
  catalogItems = [],
  collections = [],
  autoPlayTrailers = false,
  onClose,
  onPlay,
  onStartWatchParty,
  onToggleWatchlist,
  onToggleReminder,
  onToggleCollectionItem,
  onOpenCollections,
  onReportIssue,
  onSelectRelated,
  onRatingUpdated,
}: TitleDetailModalProps) {
  const [collectionMenuOpen, setCollectionMenuOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [trailerUrl, setTrailerUrl] = useState('');
  const [trailerMutedPreview, setTrailerMutedPreview] = useState(true);
  const [comments, setComments] = useState<MediaCommentItem[]>([]);
  const [rating, setRating] = useState<MediaRatingSummary>({
    averageRating: item.averageRating ?? null,
    ratingCount: item.ratingCount ?? 0,
    userRating: null,
  });
  const [hoverStar, setHoverStar] = useState<number | null>(null);
  const [loadingComments, setLoadingComments] = useState(true);
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [confirmDeleteComment, setConfirmDeleteComment] = useState<MediaCommentItem | null>(null);
  const [deletingComment, setDeletingComment] = useState(false);

  // Series Seasons & Episodes state
  const [episodes, setEpisodes] = useState<EpisodeItem[]>([]);
  const [seasons, setSeasons] = useState<number[]>([]);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [nextEpisode, setNextEpisode] = useState<EpisodeItem | null>(null);
  const [loadingEpisodes, setLoadingEpisodes] = useState(false);

  const loadCommentsAndRating = useCallback(async () => {
    setLoadingComments(true);
    setActionError('');
    try {
      const res = await apiRequest<MediaCommentsResponse>(
        `/api/media/${encodeURIComponent(item.id)}/comments`
      );
      setComments(res.comments);
      setRating(res.rating);
    } catch {
      setComments([]);
    } finally {
      setLoadingComments(false);
    }
  }, [item.id]);

  const loadEpisodes = useCallback(async () => {
    if (item.mediaType !== 'show') {
      setEpisodes([]);
      setSeasons([]);
      setNextEpisode(null);
      return;
    }
    setLoadingEpisodes(true);
    try {
      const res = await apiRequest<MediaEpisodesResponse>(
        `/api/media/${encodeURIComponent(item.id)}/episodes`
      );
      setEpisodes(res.episodes);
      setSeasons(res.seasons);
      setNextEpisode(res.nextEpisode);
      setSelectedSeason(res.nextEpisode?.seasonNumber ?? res.seasons[0] ?? 1);
    } catch {
      setEpisodes([]);
      setSeasons([]);
      setNextEpisode(null);
    } finally {
      setLoadingEpisodes(false);
    }
  }, [item.id, item.mediaType]);

  useEffect(() => {
    void loadCommentsAndRating();
    void loadEpisodes();
    setCommentText('');
    setHoverStar(null);
    setConfirmDeleteComment(null);
    setCollectionMenuOpen(false);
    setTrailerUrl('');
    setTrailerMutedPreview(true);
    if (!autoPlayTrailers || item.isUpcoming) return;
    let active = true;
    void apiRequest<StreamTicketResponse>(`/api/stream/${encodeURIComponent(item.id)}/ticket`, {
      method: 'POST',
      body: {},
    })
      .then((res) => {
        if (active) setTrailerUrl(res.streamUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [autoPlayTrailers, item.id, item.isUpcoming, loadCommentsAndRating, loadEpisodes]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !confirmDeleteComment) onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDeleteComment, onClose]);

  const relatedTitles = useMemo(() => {
    if (!catalogItems.length) return [];
    const genreSet = new Set(item.genres);
    return catalogItems
      .filter((candidate) => candidate.id !== item.id)
      .map((candidate) => {
        const sharedGenres = candidate.genres.filter((g) => genreSet.has(g)).length;
        const sameDirector = candidate.director === item.director ? 2 : 0;
        const sameType = candidate.mediaType === item.mediaType ? 0.5 : 0;
        return { candidate, score: sharedGenres * 2 + sameDirector + sameType };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || (b.candidate.popularityScore ?? 0) - (a.candidate.popularityScore ?? 0))
      .slice(0, 4)
      .map((x) => x.candidate);
  }, [catalogItems, item.director, item.genres, item.id, item.mediaType]);

  async function handleRate(stars: number) {
    setActionError('');
    setRatingBusy(true);
    const nextValue = rating.userRating === stars ? null : stars;
    try {
      const res = await apiRequest<{ rating: MediaRatingSummary }>(
        `/api/media/${encodeURIComponent(item.id)}/rating`,
        {
          method: 'PUT',
          body: { rating: nextValue },
        }
      );
      setRating(res.rating);
      onRatingUpdated?.(item.id, res.rating.averageRating, res.rating.ratingCount);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Unable to save rating.');
    } finally {
      setRatingBusy(false);
    }
  }

  async function handlePostComment(e: FormEvent) {
    e.preventDefault();
    const trimmed = commentText.trim();
    if (trimmed.length < 2) {
      setActionError('Please write at least 2 characters for your comment.');
      return;
    }
    setActionError('');
    setSubmittingComment(true);
    try {
      const res = await apiRequest<{ comment: MediaCommentItem }>(
        `/api/media/${encodeURIComponent(item.id)}/comments`,
        {
          method: 'POST',
          body: { body: trimmed },
        }
      );
      setComments((prev) => [res.comment, ...prev]);
      setCommentText('');
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Unable to post comment.');
    } finally {
      setSubmittingComment(false);
    }
  }

  async function handleToggleFlag(comment: MediaCommentItem) {
    setActionError('');
    try {
      const res = await apiRequest<{ comment: MediaCommentItem }>(
        `/api/media/${encodeURIComponent(item.id)}/comments/${encodeURIComponent(comment.id)}/flag`,
        { method: 'POST' }
      );
      setComments((prev) => prev.map((c) => (c.id === comment.id ? res.comment : c)));
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Unable to flag comment.');
    }
  }

  async function handleDeleteComment(comment: MediaCommentItem) {
    setActionError('');
    setDeletingComment(true);
    try {
      await apiRequest(
        `/api/media/${encodeURIComponent(item.id)}/comments/${encodeURIComponent(comment.id)}`,
        { method: 'DELETE' }
      );
      setComments((prev) => prev.filter((c) => c.id !== comment.id));
      setConfirmDeleteComment(null);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Unable to delete comment.');
    } finally {
      setDeletingComment(false);
    }
  }

  const activeStarDisplay = hoverStar ?? rating.userRating ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/80 px-4 py-8 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-[#12141A] border border-white/15 rounded-2xl overflow-hidden shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 16:9 Preview Header */}
        <div className="relative aspect-video w-full bg-[#08090B]">
          {trailerUrl && trailerMutedPreview && !item.isUpcoming ? (
            <video
              src={trailerUrl}
              poster={item.backdropUrl}
              autoPlay
              muted
              loop
              playsInline
              controlsList="nodownload"
              onContextMenu={(e) => e.preventDefault()}
              className="w-full h-full object-cover"
            />
          ) : (
            <img
              src={item.backdropUrl}
              alt={item.title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#12141A] via-[#12141A]/35 to-black/30" />

          <div className="absolute top-4 right-4 flex items-center gap-2">
            {trailerUrl && !item.isUpcoming && (
              <button
                type="button"
                onClick={() => setTrailerMutedPreview((p) => !p)}
                aria-label={trailerMutedPreview ? 'Stop muted trailer preview' : 'Play muted trailer preview'}
                className="px-2.5 py-1.5 rounded-full bg-black/70 hover:bg-black text-white border border-white/20 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
              >
                {trailerMutedPreview ? <Volume2 className="w-3.5 h-3.5 text-[#E50914]" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span>{trailerMutedPreview ? 'Preview On' : 'Preview Off'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close details"
              className="p-2 rounded-full bg-black/70 hover:bg-black text-white border border-white/20 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="absolute bottom-6 left-6 right-6">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#D1D5DB] mb-2">
              <span>{item.year}</span>
              <span aria-hidden="true">·</span>
              <span>{item.durationLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{item.maturityRating}</span>
              <span aria-hidden="true">·</span>
              <span>{item.quality}</span>
              <span aria-hidden="true">·</span>
              <span>{item.audio}</span>
              {rating.averageRating !== null && rating.ratingCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-mono-code tabular-nums text-amber-300 font-semibold">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    {rating.averageRating.toFixed(1)}
                    <span className="text-[#9CA3AF] font-normal">({rating.ratingCount})</span>
                  </span>
                </>
              )}
            </div>
            <h2 id="detail-modal-title" className="font-display text-2xl sm:text-4xl font-bold text-white mb-4">
              {item.title}
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              {item.isUpcoming ? (
                <div className="px-5 py-2.5 bg-black/75 border border-white/20 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 whitespace-nowrap">
                  <CalendarClock className="w-4 h-4 text-[#E50914]" />
                  {item.releaseDateLabel ? `Premieres ${item.releaseDateLabel}` : 'Coming Soon'}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (item.mediaType === 'show' && nextEpisode) {
                      onPlay(item, nextEpisode, episodes);
                    } else {
                      onPlay(item, null, episodes);
                    }
                  }}
                  className="px-6 py-2.5 bg-[#E50914] hover:bg-[#C80812] text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {item.mediaType === 'show' && nextEpisode
                    ? (nextEpisode.progressSeconds ?? 0) > 0
                      ? `Resume S${nextEpisode.seasonNumber} E${nextEpisode.episodeNumber}`
                      : `Play S${nextEpisode.seasonNumber} E${nextEpisode.episodeNumber}`
                    : item.progressSeconds > 0
                      ? 'Resume Film'
                      : 'Play'}
                </button>
              )}

              {item.isUpcoming && onToggleReminder && (
                <button
                  type="button"
                  onClick={() => onToggleReminder(item)}
                  aria-pressed={Boolean(item.reminderSet)}
                  className={`px-4 py-2.5 border text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
                    item.reminderSet
                      ? 'bg-[#E50914] hover:bg-[#C80812] border-[#E50914] text-white'
                      : 'bg-[#1D2029] hover:bg-[#262A36] border-white/15 text-white'
                  }`}
                >
                  {item.reminderSet ? (
                    <>
                      <Check className="w-4 h-4" />
                      Reminder Set
                    </>
                  ) : (
                    <>
                      <Bell className="w-4 h-4" />
                      Remind Me
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => onToggleWatchlist(item)}
                className="px-4 py-2.5 bg-[#1D2029] hover:bg-[#262A36] border border-white/15 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                {item.inWatchlist ? (
                  <>
                    <Check className="w-4 h-4 text-[#E50914]" />
                    In My List
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    Add to My List
                  </>
                )}
              </button>

              {onToggleCollectionItem && (
                <div className="relative">
                  <button
                    type="button"
                    aria-expanded={collectionMenuOpen}
                    onClick={() => setCollectionMenuOpen((o) => !o)}
                    className="px-4 py-2.5 bg-[#1D2029] hover:bg-[#262A36] border border-white/15 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <FolderHeart className="w-4 h-4 text-[#E50914]" />
                    Collection
                  </button>
                  {collectionMenuOpen && (
                    <div
                      role="menu"
                      aria-label="Add to collection"
                      className="absolute left-0 mt-2 w-60 bg-[#12141A] border border-white/15 rounded-xl shadow-2xl p-2 z-30 space-y-1"
                    >
                      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                        Add to Collection
                      </div>
                      {collections.filter((c) => c.canEdit).length === 0 ? (
                        <div className="px-2 py-2 text-xs text-[#9CA3AF]">
                          No editable collections yet.
                        </div>
                      ) : (
                        collections
                          .filter((c) => c.canEdit)
                          .map((col) => {
                            const included = col.mediaIds.includes(item.id);
                            return (
                              <button
                                key={col.id}
                                type="button"
                                role="menuitemcheckbox"
                                aria-checked={included}
                                onClick={() => void onToggleCollectionItem(col.id, item.id)}
                                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-white hover:bg-white/10 text-left transition-colors"
                              >
                                <span className="truncate">{col.title}</span>
                                {included ? (
                                  <Check className="w-3.5 h-3.5 text-[#E50914] shrink-0" />
                                ) : (
                                  <Plus className="w-3.5 h-3.5 text-[#9CA3AF] shrink-0" />
                                )}
                              </button>
                            );
                          })
                      )}
                      {onOpenCollections && (
                        <button
                          type="button"
                          onClick={() => {
                            setCollectionMenuOpen(false);
                            onClose();
                            onOpenCollections();
                          }}
                          className="w-full mt-1 pt-2 border-t border-white/10 px-2.5 py-1.5 text-[11px] font-medium text-[#FCA5A5] hover:text-white text-left"
                        >
                          Manage Collections →
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  const url = `${window.location.origin}/?title=${encodeURIComponent(item.id)}`;
                  navigator.clipboard?.writeText(url).then(() => {
                    setCopiedLink(true);
                    window.setTimeout(() => setCopiedLink(false), 2200);
                  }).catch(() => undefined);
                }}
                aria-label={`Copy shareable link for ${item.title}`}
                className="px-4 py-2.5 bg-[#1D2029] hover:bg-[#262A36] border border-white/15 text-[#D1D5DB] hover:text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Link2 className="w-4 h-4" />
                    Copy Link
                  </>
                )}
              </button>

              {!item.isUpcoming && onStartWatchParty && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartWatchParty(item, item.mediaType === 'show' ? nextEpisode : null);
                  }}
                  className="px-4 py-2.5 bg-[#1D2029] hover:bg-[#262A36] border border-white/15 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Users className="w-4 h-4 text-[#E50914]" />
                  Watch Party
                </button>
              )}

              {onReportIssue && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onReportIssue(item);
                  }}
                  className="px-4 py-2.5 bg-[#1D2029] hover:bg-[#262A36] border border-white/15 text-[#D1D5DB] hover:text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <MessageSquareWarning className="w-4 h-4" />
                  Report Issue
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Credits, Synopsis & Video Explanation */}
        <div className="p-6 sm:p-8 space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-2 space-y-4">
              <p className="text-sm font-medium text-white">{item.tagline}</p>
              <p className="text-sm text-[#D1D5DB] leading-relaxed">{item.synopsis}</p>
              {item.explanation && (
                <div className="rounded-xl bg-[#0B0D12] border border-white/10 p-4 space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#E50914]">
                    Video Explanation &amp; Production Notes
                  </div>
                  <p className="text-xs sm:text-sm text-[#E5E7EB] leading-relaxed">{item.explanation}</p>
                </div>
              )}

              {/* Interactive Household Star Rating Bar */}
              <div className="rounded-xl bg-[#0B0D12] border border-white/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-white">Rate this title</div>
                  <div className="text-[11px] text-[#9CA3AF]">
                    {rating.userRating
                      ? `Your rating: ${rating.userRating} / 5 (click again to clear)`
                      : 'Shared with your household rating average'}
                  </div>
                </div>
                <div
                  className="inline-flex items-center gap-1"
                  onMouseLeave={() => setHoverStar(null)}
                  role="group"
                  aria-label="Rate this title from 1 to 5 stars"
                >
                  {[1, 2, 3, 4, 5].map((star) => {
                    const filled = star <= activeStarDisplay;
                    return (
                      <button
                        key={star}
                        type="button"
                        disabled={ratingBusy}
                        onMouseEnter={() => setHoverStar(star)}
                        onClick={() => void handleRate(star)}
                        aria-label={`Rate ${star} star${star === 1 ? '' : 's'}`}
                        aria-pressed={rating.userRating === star}
                        className="p-1 rounded hover:bg-white/10 disabled:opacity-50 transition-colors"
                      >
                        <Star
                          className={`w-5 h-5 transition-colors ${
                            filled ? 'fill-amber-400 text-amber-400' : 'text-[#6B7280]'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-3 text-xs border-t md:border-t-0 md:border-l border-white/10 pt-4 md:pt-0 md:pl-6">
              <div>
                <span className="text-[#9CA3AF] block mb-0.5">Director</span>
                <span className="text-white font-medium">{item.director}</span>
              </div>
              <div>
                <span className="text-[#9CA3AF] block mb-0.5">Country of Origin</span>
                <span className="text-[#E5E7EB]">{item.country || 'United States'}</span>
              </div>
              <div>
                <span className="text-[#9CA3AF] block mb-0.5">Cast</span>
                <span className="text-[#E5E7EB] leading-relaxed block">{item.cast.join(', ')}</span>
              </div>
              <div>
                <span className="text-[#9CA3AF] block mb-0.5">Genres</span>
                <span className="text-[#E5E7EB]">{item.genres.join(' · ')}</span>
              </div>
              {item.audioTracks && item.audioTracks.length > 0 && (
                <div>
                  <span className="text-[#9CA3AF] block mb-0.5">Audio Languages</span>
                  <span className="text-[#E5E7EB]">{item.audioTracks.map((t) => t.label).join(', ')}</span>
                </div>
              )}
              {item.subtitleTracks && item.subtitleTracks.length > 0 && (
                <div>
                  <span className="text-[#9CA3AF] block mb-0.5">Subtitles</span>
                  <span className="text-[#E5E7EB]">{item.subtitleTracks.map((t) => t.label).join(', ')}</span>
                </div>
              )}
            </div>
          </div>

          {/* Series Seasons & Episodes Picker */}
          {item.mediaType === 'show' && !item.isUpcoming && (
            <TitleEpisodesSection
              episodes={episodes}
              seasons={seasons}
              selectedSeason={selectedSeason}
              loading={loadingEpisodes}
              onSelectSeason={setSelectedSeason}
              onPlayEpisode={(ep) => {
                onClose();
                onPlay(item, ep, episodes);
              }}
            />
          )}

          {/* Related Titles Section */}
          {relatedTitles.length > 0 && onSelectRelated && (
            <div className="border-t border-white/10 pt-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-white">More Like This</h3>
                <span className="text-[11px] text-[#9CA3AF]">Matched by genre &amp; director</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {relatedTitles.map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => onSelectRelated(rel)}
                    className="group text-left rounded-xl overflow-hidden bg-[#0B0D12] border border-white/10 hover:border-white/30 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <div className="aspect-video w-full overflow-hidden bg-[#161820] relative">
                      <img
                        src={rel.backdropUrl}
                        alt={rel.title}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    </div>
                    <div className="p-2.5 space-y-0.5">
                      <div className="text-xs font-semibold text-white truncate">{rel.title}</div>
                      <div className="font-mono-code tabular-nums text-[10px] text-[#9CA3AF]">
                        {rel.year} · {rel.maturityRating}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Household Comments & Reviews Section */}
          <TitleCommentsSection
            comments={comments}
            loading={loadingComments}
            actionError={actionError}
            commentText={commentText}
            submitting={submittingComment}
            onChangeText={setCommentText}
            onSubmit={handlePostComment}
            onToggleFlag={(comment) => void handleToggleFlag(comment)}
            onRequestDelete={setConfirmDeleteComment}
          />
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirmDeleteComment)}
        title="Delete Comment"
        description={`Remove this comment by ${confirmDeleteComment?.profileName ?? 'viewer'} on "${item.title}"? Admin deletions are recorded in the Activity Log.`}
        confirmLabel="Delete Comment"
        busy={deletingComment}
        onCancel={() => {
          if (!deletingComment) setConfirmDeleteComment(null);
        }}
        onConfirm={() => {
          if (confirmDeleteComment) {
            void handleDeleteComment(confirmDeleteComment);
          }
        }}
      />
    </div>
  );
}
