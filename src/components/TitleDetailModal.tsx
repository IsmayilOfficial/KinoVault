import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  Flag,
  FolderHeart,
  Layers,
  Link2,
  Loader2,
  MessageSquare,
  MessageSquareWarning,
  Play,
  Plus,
  Send,
  Star,
  Trash2,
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
} from '../types';
import { ConfirmDialog, formatDateTime } from './admin/adminUtils';
import { ProfileAvatar } from './ProfileAvatar';

interface TitleDetailModalProps {
  item: MediaItem;
  catalogItems?: MediaItem[];
  collections?: CollectionItem[];
  onClose: () => void;
  onPlay: (item: MediaItem, episode?: EpisodeItem | null, allEpisodes?: EpisodeItem[]) => void;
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
  onClose,
  onPlay,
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
  }, [loadCommentsAndRating, loadEpisodes]);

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
          <img
            src={item.backdropUrl}
            alt={item.title}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#12141A] via-[#12141A]/35 to-black/30" />

          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="absolute top-4 right-4 p-2 rounded-full bg-black/70 hover:bg-black text-white border border-white/20 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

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
            <div className="border-t border-white/10 pt-6 space-y-4" id="episodes">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-display text-base font-semibold text-white inline-flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#E50914]" />
                  Episodes
                  {episodes.length > 0 && (
                    <span className="font-mono-code tabular-nums text-xs text-[#9CA3AF] font-normal">
                      ({episodes.length} total)
                    </span>
                  )}
                </h3>

                {seasons.length > 1 && (
                  <div className="inline-flex items-center gap-1 p-1 bg-[#08090B] border border-white/10 rounded-xl">
                    {seasons.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSelectedSeason(s)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                          selectedSeason === s
                            ? 'bg-white text-[#08090B]'
                            : 'text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        Season {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {loadingEpisodes ? (
                <div className="py-6 text-center text-xs text-[#9CA3AF]">Loading episodes...</div>
              ) : episodes.length === 0 ? (
                <div className="py-6 text-center rounded-xl bg-[#0B0D12] border border-white/10 text-xs text-[#9CA3AF]">
                  No individual episodes listed yet. Click Play above to stream this series.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {episodes
                    .filter((ep) => ep.seasonNumber === selectedSeason)
                    .map((ep) => {
                      const pct =
                        ep.durationSeconds > 0
                          ? Math.min(100, Math.round(((ep.progressSeconds ?? 0) / ep.durationSeconds) * 100))
                          : 0;
                      return (
                        <button
                          key={ep.id}
                          type="button"
                          onClick={() => {
                            onClose();
                            onPlay(item, ep, episodes);
                          }}
                          className="w-full text-left rounded-xl bg-[#0B0D12] hover:bg-[#161922] border border-white/10 hover:border-white/25 p-3 flex flex-col sm:flex-row sm:items-center gap-4 transition-colors group"
                        >
                          <div className="relative w-full sm:w-36 aspect-video rounded-lg overflow-hidden bg-[#161820] shrink-0">
                            <img
                              src={ep.thumbnailUrl}
                              alt={`S${ep.seasonNumber} E${ep.episodeNumber} ${ep.title}`}
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                            />
                            <div className="absolute inset-0 bg-black/35 group-hover:bg-black/20 flex items-center justify-center transition-colors">
                              <span className="w-8 h-8 rounded-full bg-black/75 border border-white/25 flex items-center justify-center text-white">
                                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                              </span>
                            </div>
                            {(pct > 0 || ep.completed) && (
                              <div className="absolute bottom-0 inset-x-0 h-1 bg-white/20">
                                <div
                                  className="h-full bg-[#E50914]"
                                  style={{ width: `${ep.completed ? 100 : pct}%` }}
                                />
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="font-mono-code tabular-nums text-[11px] font-semibold text-[#E50914] shrink-0">
                                  S{ep.seasonNumber} E{ep.episodeNumber}
                                </span>
                                <span className="text-sm font-semibold text-white truncate">
                                  {ep.title}
                                </span>
                                {ep.completed && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-medium text-emerald-300 shrink-0">
                                    <CheckCircle2 className="w-2.5 h-2.5" />
                                    Watched
                                  </span>
                                )}
                              </div>
                              <span className="font-mono-code tabular-nums text-[11px] text-[#9CA3AF] shrink-0">
                                {ep.durationLabel}
                              </span>
                            </div>
                            <p className="text-xs text-[#9CA3AF] line-clamp-2 leading-relaxed">
                              {ep.synopsis}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                </div>
              )}
            </div>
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
          <div className="border-t border-white/10 pt-6 space-y-4" id="title-comments">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-base font-semibold text-white inline-flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#E50914]" />
                Household Notes &amp; Comments
                <span className="font-mono-code tabular-nums text-xs text-[#9CA3AF] font-normal">
                  ({comments.length})
                </span>
              </h3>
              <span className="text-[11px] text-[#9CA3AF]">Shared within your household</span>
            </div>

            {actionError && (
              <div
                role="alert"
                className="bg-[#E50914]/15 border border-[#E50914]/40 rounded-lg px-3.5 py-2 text-xs text-[#FCA5A5]"
              >
                {actionError}
              </div>
            )}

            <form onSubmit={handlePostComment} className="space-y-2.5">
              <textarea
                rows={2}
                maxLength={600}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Share a spoiler-free review or viewing note with your household..."
                aria-label="Write a comment"
                className="w-full bg-[#08090B] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
              />
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono-code tabular-nums text-[11px] text-[#6B7280]">
                  {commentText.length} / 600
                </span>
                <button
                  type="submit"
                  disabled={submittingComment || commentText.trim().length < 2}
                  className="px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
                >
                  {submittingComment ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  Post Comment
                </button>
              </div>
            </form>

            {loadingComments ? (
              <div className="py-6 text-center text-xs text-[#9CA3AF]">Loading comments...</div>
            ) : comments.length === 0 ? (
              <div className="py-6 text-center rounded-xl bg-[#0B0D12] border border-white/10 text-xs text-[#9CA3AF]">
                No comments yet. Be the first in your household to share a thought.
              </div>
            ) : (
              <div className="space-y-2.5">
                {comments.map((comment) => (
                  <article
                    key={comment.id}
                    className="rounded-xl bg-[#0B0D12] border border-white/10 p-3.5 flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <ProfileAvatar avatarKey={comment.avatarKey} name={comment.profileName} size="sm" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-white">{comment.profileName}</span>
                          <span aria-hidden="true" className="text-[#6B7280]">·</span>
                          <span className="font-mono-code tabular-nums text-[11px] text-[#9CA3AF]">
                            {formatDateTime(comment.createdAt)}
                          </span>
                          {comment.flaggedCount > 0 && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#E50914]/15 border border-[#E50914]/35 text-[10px] font-medium text-[#FCA5A5]">
                              <Flag className="w-2.5 h-2.5" />
                              Flagged
                            </span>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm text-[#E5E7EB] leading-relaxed break-words">
                          {comment.body}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleFlag(comment)}
                        title={comment.hasFlagged ? 'Remove flag' : 'Flag for admin review'}
                        aria-label={comment.hasFlagged ? 'Remove flag from comment' : 'Flag comment for review'}
                        className={`p-1.5 rounded-lg transition-colors ${
                          comment.hasFlagged
                            ? 'text-[#FCA5A5] bg-[#E50914]/20 hover:bg-[#E50914]/30'
                            : 'text-[#6B7280] hover:text-white hover:bg-white/10'
                        }`}
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                      {comment.canDelete && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteComment(comment)}
                          title="Delete comment"
                          aria-label="Delete comment"
                          className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#FCA5A5] hover:bg-[#E50914]/15 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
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
