import { useState } from 'react';
import { Bell, CalendarClock, Check, Eye, Film, Heart, Info, Loader2, Play, Plus, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  getAgeRatingBadgeClasses,
  getDisplayAgeRating,
  isRatingAllowed,
} from '../lib/maturity';
import type { MaturityRating, MediaItem, ReleaseStatus, StreamTicketResponse } from '../types';

interface CinemaCardProps {
  item: MediaItem;
  onPlay: (item: MediaItem) => void;
  onMoreInfo: (item: MediaItem) => void;
  onToggleWatchlist: (item: MediaItem) => void;
  onToggleFavorite?: (item: MediaItem) => void;
  rankNumber?: number | null;
  maxRating?: MaturityRating;
  variant?: 'row' | 'browse';
  isKeyboardSelected?: boolean;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (item: MediaItem) => void;
}

const STATUS_BADGE_MAP: Record<ReleaseStatus, { label: string; dotClass: string }> = {
  new_season: { label: 'New Season', dotClass: 'bg-[#E50914]' },
  new_episode: { label: 'New Episode', dotClass: 'bg-emerald-400' },
  announcement: { label: 'Announcement', dotClass: 'bg-amber-400' },
  live: { label: 'Live', dotClass: 'bg-[#E50914]' },
};

export function CinemaCard({
  item,
  onPlay,
  onMoreInfo,
  onToggleWatchlist,
  onToggleFavorite,
  rankNumber,
  maxRating,
  variant = 'row',
  isKeyboardSelected = false,
  selectable = false,
  selected = false,
  onToggleSelect,
}: CinemaCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [localFavorite, setLocalFavorite] = useState(Boolean(item.isFavorite));
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');

  if (!isRatingAllowed(item.maturityRating, maxRating)) {
    return null;
  }

  async function handleStartPreview() {
    setPreviewOpen(true);
    setPreviewError('');
    if (previewUrl) return;
    setPreviewLoading(true);
    try {
      const res = await apiRequest<StreamTicketResponse>(
        `/api/stream/${encodeURIComponent(item.id)}/ticket`,
        { method: 'POST', body: {} }
      );
      setPreviewUrl(res.streamUrl);
    } catch {
      setPreviewError('Preview unavailable.');
    } finally {
      setPreviewLoading(false);
    }
  }

  function handleClosePreview() {
    setPreviewOpen(false);
    setPreviewError('');
  }

  const isFavorited = onToggleFavorite ? Boolean(item.isFavorite) : localFavorite;
  const progressPct =
    item.progressSeconds > 0 && item.durationSeconds > 0
      ? Math.min(100, Math.round((item.progressSeconds / item.durationSeconds) * 100))
      : 0;
  const isUpcoming = Boolean(item.isUpcoming);
  const ageRatingLabel = getDisplayAgeRating(item.maturityRating, item.mediaType);
  const statusMeta = item.releaseStatus ? STATUS_BADGE_MAP[item.releaseStatus] : null;
  const isBrowse = variant === 'browse';

  return (
    <article
      data-media-id={item.id}
      data-keyboard-selected={isKeyboardSelected ? 'true' : undefined}
      aria-selected={isBrowse ? isKeyboardSelected : undefined}
      className="group relative flex flex-col shrink-0 w-full"
    >
      {/* 16:9 Thumbnail Frame */}
      <div
        className={`kv-card-frame relative aspect-video w-full rounded-xl overflow-hidden bg-[#12141A] transition-transform duration-150 ${
          selected
            ? 'border-2 border-[#E50914] ring-2 ring-[#E50914]/60 scale-[1.01] shadow-2xl shadow-black/75'
            : isKeyboardSelected
              ? 'border-2 border-[#E50914] ring-2 ring-white ring-offset-2 ring-offset-[#08090B] scale-[1.02] shadow-2xl shadow-black/75'
              : 'border border-white/10 group-hover:scale-[1.02]'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            if (selectable && onToggleSelect) {
              onToggleSelect(item);
              return;
            }
            if (isUpcoming) onMoreInfo(item);
            else onPlay(item);
          }}
          className="block w-full h-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          aria-label={
            selectable
              ? `${selected ? 'Deselect' : 'Select'} ${item.title}`
              : isUpcoming
                ? `View upcoming details for ${item.title}`
                : `Play ${item.title}`
          }
        >
          {!imgFailed ? (
            <img
              src={item.backdropUrl}
              alt={item.title}
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setImgFailed(true)}
              className={`w-full h-full object-cover transition-opacity duration-200 ${
                isKeyboardSelected ? 'opacity-80' : 'group-hover:opacity-75'
              }`}
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#1D2029] to-[#0B0C10] flex flex-col items-center justify-center p-4 text-center">
              <Film className="w-7 h-7 text-white/30 mb-2" />
              <span className="text-xs font-medium text-[#D1D5DB]">{item.title}</span>
            </div>
          )}

          {/* Subtle bottom gradient for hover actions, status badge & progress bar */}
          <div
            className={`absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent transition-opacity ${
              isKeyboardSelected ? 'opacity-95' : 'opacity-65 group-hover:opacity-95'
            }`}
          />

          {selectable ? (
            <span
              aria-hidden="true"
              className={`absolute top-2.5 left-3 z-20 w-6 h-6 rounded-md border flex items-center justify-center transition-colors shadow ${
                selected
                  ? 'bg-[#E50914] border-[#E50914] text-white'
                  : 'bg-black/70 border-white/40 text-transparent'
              }`}
            >
              <Check className="w-4 h-4 stroke-[2.75]" />
            </span>
          ) : isUpcoming ? (
            <span className="absolute top-2.5 left-3 font-mono-code text-[11px] font-medium text-white bg-black/75 border border-white/15 px-2 py-0.5 rounded inline-flex items-center gap-1.5">
              <CalendarClock className="w-3 h-3 text-[#E50914]" />
              {item.releaseDateLabel ? `Coming ${item.releaseDateLabel}` : 'Coming Soon'}
            </span>
          ) : rankNumber ? (
            <span className="absolute top-2.5 left-3 font-mono-code text-xs font-medium text-white/90 bg-black/65 px-2 py-0.5 rounded">
              #{rankNumber}
            </span>
          ) : null}

          {/* Centered Play Affordance on Browse Cards (hidden when selecting batch items) */}
          {isBrowse && !selectable && (
            <span
              aria-hidden="true"
              className={`absolute inset-0 flex items-center justify-center pointer-events-none transition-opacity duration-150 ${
                isKeyboardSelected
                  ? 'opacity-100'
                  : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
              }`}
            >
              <span className="w-12 h-12 rounded-full bg-[#E50914] text-white shadow-xl flex items-center justify-center ring-4 ring-black/40">
                {isUpcoming ? (
                  <Info className="w-5 h-5" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </span>
            </span>
          )}
        </button>

        {/* Top-Right Overlays: Info (i) + Heart Favorite Toggle + Age Rating Badge */}
        <div className="absolute top-2.5 right-3 z-10 flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onMoreInfo(item);
            }}
            aria-label={`Details and video explanation for ${item.title}`}
            title="Title details & explanation"
            data-testid={`info-toggle-${item.id}`}
            className={`p-1.5 rounded-full border backdrop-blur-sm transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E50914] ${
              isBrowse
                ? 'bg-black/70 border-white/20 text-white/90 hover:text-white hover:border-white/45'
                : 'bg-black/65 border-white/15 text-white/85 hover:text-white hover:border-white/35 opacity-85 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100'
            }`}
          >
            <Info className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (onToggleFavorite) {
                onToggleFavorite(item);
              } else {
                setLocalFavorite((prev) => !prev);
              }
            }}
            aria-label={
              isFavorited
                ? `Remove ${item.title} from favorites`
                : `Mark ${item.title} as favorite`
            }
            aria-pressed={isFavorited}
            title={isFavorited ? 'Favorited' : 'Favorite'}
            data-testid={`favorite-toggle-${item.id}`}
            className={`p-1.5 rounded-full border backdrop-blur-sm transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E50914] ${
              isFavorited
                ? 'bg-black/80 border-[#E50914]/60 text-[#E50914] opacity-100'
                : 'bg-black/65 border-white/15 text-white/85 hover:text-white hover:border-white/35 opacity-85 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${isFavorited ? 'fill-current' : ''}`} />
          </button>

          <span
            data-testid={`age-rating-${item.id}`}
            title={`Rated ${ageRatingLabel}`}
            className={`pointer-events-none font-mono-code text-[10px] font-semibold tracking-wider px-1.5 py-0.5 rounded border backdrop-blur-sm ${getAgeRatingBadgeClasses(
              item.maturityRating
            )}`}
          >
            {ageRatingLabel}
          </span>
        </div>

        {/* Bottom-Right Release Status Badge */}
        {statusMeta && (
          <span
            data-testid={`status-badge-${item.id}`}
            className={`pointer-events-none absolute bottom-2.5 right-3 z-10 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#08090B]/90 border border-white/20 text-[10px] font-mono-code font-semibold uppercase tracking-wider text-white transition-opacity ${
              isBrowse ? 'opacity-100' : 'opacity-100 group-hover:opacity-0'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} aria-hidden="true" />
            {statusMeta.label}
          </span>
        )}

        {/* Quick Action Overlay on Hover / Keyboard Selection */}
        <div
          className={`absolute bottom-2.5 left-3 ${
            isBrowse ? 'right-auto' : 'right-3'
          } flex items-center justify-between gap-2 transition-opacity duration-150 ${
            isKeyboardSelected
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-events-none group-hover:pointer-events-auto'
          }`}
        >
          {!isBrowse && (
            isUpcoming ? (
              <button
                type="button"
                onClick={() => onMoreInfo(item)}
                className="px-3 py-1.5 bg-white text-[#08090B] hover:bg-[#E5E7EB] text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Info className="w-3.5 h-3.5" />
                Preview Details
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onPlay(item)}
                className="px-3 py-1.5 bg-white text-[#08090B] hover:bg-[#E5E7EB] text-xs font-semibold rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {progressPct > 0 ? 'Resume' : 'Play'}
              </button>
            )
          )}

          <div className="flex items-center gap-1.5">
            {!isUpcoming && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleStartPreview();
                }}
                aria-label={`Quick preview for ${item.title}`}
                title="Quick muted preview"
                className="px-2 py-1.5 rounded-md bg-black/80 hover:bg-black text-white text-[11px] font-medium border border-white/20 inline-flex items-center gap-1 transition-colors"
              >
                <Eye className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Preview</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleWatchlist(item)}
              aria-label={
                isUpcoming
                  ? item.inWatchlist
                    ? `Remove reminder for ${item.title}`
                    : `Remind me when ${item.title} premieres`
                  : item.inWatchlist
                    ? `Remove ${item.title} from My List`
                    : `Add ${item.title} to My List`
              }
              title={
                isUpcoming
                  ? item.inWatchlist
                    ? 'Reminder Set'
                    : 'Remind Me'
                  : item.inWatchlist
                    ? 'Remove from My List'
                    : 'Add to My List'
              }
              className="px-2.5 py-1.5 rounded-md bg-black/80 hover:bg-black text-white text-[11px] font-medium border border-white/20 inline-flex items-center gap-1 transition-colors"
            >
              {item.inWatchlist ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#E50914]" />
                  {isBrowse && <span>{isUpcoming ? 'Reminder Set' : 'In List'}</span>}
                </>
              ) : isUpcoming ? (
                <>
                  <Bell className="w-3.5 h-3.5" />
                  {isBrowse && <span>Remind Me</span>}
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  {isBrowse && <span>My List</span>}
                </>
              )}
            </button>
          </div>
        </div>

        {/* Inline Quick-Preview Muted Player Overlay */}
        {previewOpen && (
          <div
            className="absolute inset-0 z-30 bg-black flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            {previewLoading ? (
              <div className="inline-flex items-center gap-2 text-xs text-[#D1D5DB]">
                <Loader2 className="w-4 h-4 animate-spin text-[#E50914]" />
                Loading preview...
              </div>
            ) : previewError ? (
              <div className="text-xs text-[#FCA5A5] px-4 text-center">{previewError}</div>
            ) : previewUrl ? (
              <video
                src={previewUrl}
                poster={item.backdropUrl}
                autoPlay
                muted
                loop
                playsInline
                controlsList="nodownload"
                onContextMenu={(e) => e.preventDefault()}
                className="w-full h-full object-cover"
              />
            ) : null}

            <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/90 via-black/45 to-transparent flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    handleClosePreview();
                    onPlay(item);
                  }}
                  className="px-2.5 py-1 rounded-md bg-[#E50914] hover:bg-[#C80812] text-white text-[11px] font-semibold inline-flex items-center gap-1"
                >
                  <Play className="w-3 h-3 fill-current" />
                  Play Full
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleClosePreview();
                    onMoreInfo(item);
                  }}
                  className="px-2 py-1 rounded-md bg-white/15 hover:bg-white/25 text-white text-[11px] font-medium"
                >
                  Details
                </button>
              </div>
              <span className="font-mono-code text-[10px] text-white/75 uppercase tracking-wider">
                Muted Preview
              </span>
            </div>

            <button
              type="button"
              onClick={handleClosePreview}
              aria-label="Close preview"
              className="absolute top-2 right-2 p-1.5 rounded-full bg-black/75 hover:bg-black text-white border border-white/20"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Continue Watching Progress Track */}
        {progressPct > 0 && (
          <div className="absolute bottom-0 inset-x-0 h-1 bg-white/20 z-20">
            <div className="h-full bg-[#E50914]" style={{ width: `${progressPct}%` }} />
          </div>
        )}
      </div>

      {/* Clean Unboxed Card Caption */}
      <div className="mt-2.5 flex items-baseline justify-between gap-3">
        <button
          type="button"
          onClick={() => onMoreInfo(item)}
          className={`text-left text-sm truncate focus:outline-none transition-colors ${
            isKeyboardSelected
              ? 'font-semibold text-white underline decoration-[#E50914] decoration-2 underline-offset-4'
              : 'font-medium text-[#F5F5F7] hover:text-white'
          }`}
        >
          {item.title}
        </button>
        <span
          className={`font-mono-code text-[11px] shrink-0 uppercase tracking-wider transition-colors ${
            isKeyboardSelected ? 'text-[#D1D5DB]' : 'text-[#9CA3AF]'
          }`}
        >
          {item.mediaType === 'show' ? 'Series' : 'Film'}
        </span>
      </div>
      <div
        className={`mt-0.5 flex items-center gap-1.5 text-xs truncate transition-colors ${
          isKeyboardSelected ? 'text-[#D1D5DB]' : 'text-[#9CA3AF]'
        }`}
      >
        <span className="font-mono-code tabular-nums">{item.year}</span>
        {isBrowse && item.country && (
          <>
            <span aria-hidden="true">·</span>
            <span className="truncate">{item.country}</span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <span className="truncate">{item.genres[0]}</span>
        <span aria-hidden="true">·</span>
        <span className="shrink-0 font-mono-code tabular-nums">{item.durationLabel}</span>
      </div>
    </article>
  );
}
