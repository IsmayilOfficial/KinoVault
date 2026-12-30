import { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Film, Info, Play, Plus, Shuffle, Volume2, VolumeX } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { MediaItem, StreamTicketResponse } from '../types';

interface HeroBannerProps {
  items: MediaItem[];
  autoPlayTrailers?: boolean;
  onPlay: (item: MediaItem) => void;
  onMoreInfo: (item: MediaItem) => void;
  onToggleWatchlist: (item: MediaItem) => void;
  onSurpriseMe?: () => void;
}

const ROTATE_INTERVAL_MS = 7000;

export function HeroBanner({
  items,
  autoPlayTrailers = false,
  onPlay,
  onMoreInfo,
  onToggleWatchlist,
  onSurpriseMe,
}: HeroBannerProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [trailerUrls, setTrailerUrls] = useState<Record<string, string>>({});
  const [trailerStopped, setTrailerStopped] = useState(false);

  const count = items.length;
  const safeIndex = count > 0 ? activeIndex % count : 0;
  const item = items[safeIndex];

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (count <= 1 || paused || prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % count);
    }, ROTATE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [count, paused, prefersReducedMotion]);

  useEffect(() => {
    if (!autoPlayTrailers || prefersReducedMotion || trailerStopped || !item || item.isUpcoming) return;
    if (trailerUrls[item.id]) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void apiRequest<StreamTicketResponse>(`/api/stream/${encodeURIComponent(item.id)}/ticket`, {
        method: 'POST',
        body: {},
      })
        .then((res) => {
          if (active) {
            setTrailerUrls((prev) => ({ ...prev, [item.id]: res.streamUrl }));
          }
        })
        .catch(() => {});
    }, 650);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [autoPlayTrailers, item, prefersReducedMotion, trailerStopped, trailerUrls]);

  if (!item) return null;

  const imgFailed = Boolean(failedIds[item.id]);

  function goPrev() {
    setActiveIndex((prev) => (prev - 1 + count) % count);
  }

  function goNext() {
    setActiveIndex((prev) => (prev + 1) % count);
  }

  return (
    <section
      className="relative w-full min-h-[72vh] lg:min-h-[82vh] flex items-end pb-14 sm:pb-20 pt-24 overflow-hidden group"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      aria-roledescription="carousel"
      aria-label="Featured titles"
    >
      {/* Full-bleed Cinema Backdrop (+ Muted Auto-Play Trailer when enabled) */}
      <div className="absolute inset-0 z-0">
        {autoPlayTrailers && !prefersReducedMotion && !trailerStopped && trailerUrls[item.id] ? (
          <video
            key={`trailer-${item.id}`}
            src={trailerUrls[item.id]}
            poster={item.backdropUrl}
            autoPlay
            muted
            loop
            playsInline
            controlsList="nodownload"
            onContextMenu={(e) => e.preventDefault()}
            className="w-full h-full object-cover object-center transition-opacity duration-500"
          />
        ) : !imgFailed ? (
          <img
            key={item.id}
            src={item.backdropUrl}
            alt={item.title}
            referrerPolicy="no-referrer"
            onError={() => setFailedIds((prev) => ({ ...prev, [item.id]: true }))}
            className="w-full h-full object-cover object-center transition-opacity duration-500"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#1C1F2A] via-[#101218] to-[#08090B] flex items-center justify-center">
            <Film className="w-16 h-16 text-white/15" />
          </div>
        )}
        {/* Multi-stop Scrims for >= 4.5:1 Contrast */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#08090B] via-[#08090B]/45 to-black/30" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#08090B]/95 via-[#08090B]/55 to-transparent" />
      </div>

      {/* Prev / Next Carousel Controls */}
      {count > 1 && (
        <>
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous featured title"
            className="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-black/45 hover:bg-black/75 border border-white/15 text-white/80 hover:text-white absolute left-5 top-1/2 -translate-y-1/2 z-20 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Next featured title"
            className="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-black/45 hover:bg-black/75 border border-white/15 text-white/80 hover:text-white absolute right-5 top-1/2 -translate-y-1/2 z-20 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </>
      )}

      {/* Hero Foreground Content */}
      <div className="relative z-10 max-w-[1440px] w-full mx-auto px-6 sm:px-10 flex flex-col lg:flex-row lg:items-end justify-between gap-8">
        <div className="max-w-2xl">
          {/* Unboxed Kicker Metadata */}
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#D1D5DB] mb-3">
            <span className="text-[#E50914] font-semibold">
              {item.featured ? 'Featured Premiere' : 'Top Pick'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{item.year}</span>
            <span aria-hidden="true">·</span>
            <span>{item.genres.join(' / ')}</span>
            <span aria-hidden="true">·</span>
            <span>{item.durationLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{item.maturityRating}</span>
            <span aria-hidden="true">·</span>
            <span>{item.quality}</span>
          </div>

          <h1
            className="font-display font-bold tracking-tight text-white mb-4 leading-[1.06]"
            style={{ fontSize: 'clamp(2.25rem, 4.5vw, 4.1rem)', textWrap: 'balance' }}
          >
            {item.title}
          </h1>

          <p className="text-sm sm:text-base text-[#E5E7EB] leading-relaxed mb-7 max-w-xl">
            {item.synopsis}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onPlay(item)}
              className="px-6 py-3 bg-[#E50914] hover:bg-[#C80812] text-white text-sm font-semibold rounded-lg transition-colors inline-flex items-center gap-2.5 whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4 fill-current" />
              {item.progressSeconds > 0
                ? item.mediaType === 'show' ? 'Resume Series' : 'Resume Film'
                : 'Watch Now'}
            </button>

            <button
              type="button"
              onClick={() => onMoreInfo(item)}
              className="px-5 py-3 bg-[#1D2029]/90 hover:bg-[#2A2E3B] border border-white/15 text-white text-sm font-medium rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Info className="w-4 h-4" />
              Details
            </button>

            <button
              type="button"
              onClick={() => onToggleWatchlist(item)}
              aria-pressed={item.inWatchlist}
              className="px-4 py-3 bg-black/40 hover:bg-white/10 border border-white/15 text-[#F5F5F7] text-sm font-medium rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              {item.inWatchlist ? (
                <>
                  <Check className="w-4 h-4 text-[#E50914]" />
                  In My List
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  My List
                </>
              )}
            </button>

            {onSurpriseMe && (
              <button
                type="button"
                onClick={onSurpriseMe}
                className="px-4 py-3 bg-black/40 hover:bg-white/10 border border-white/15 text-[#F5F5F7] text-sm font-medium rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Shuffle className="w-4 h-4 text-[#E50914]" />
                Surprise Me
              </button>
            )}
          </div>
        </div>

        {/* Slide Indicator Bars */}
        {count > 1 && (
          <div
            className="flex items-center gap-2 shrink-0 pb-1"
            role="tablist"
            aria-label="Choose featured title"
          >
            {items.map((slide, idx) => {
              const active = idx === safeIndex;
              return (
                <button
                  key={slide.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={`Show ${slide.title} (${idx + 1} of ${count})`}
                  onClick={() => setActiveIndex(idx)}
                  className={`h-1.5 rounded-full transition-all ${
                    active
                      ? 'w-8 bg-[#E50914]'
                      : 'w-3 bg-white/35 hover:bg-white/60'
                  }`}
                />
              );
            })}
            <span className="ml-2 font-mono-code tabular-nums text-[11px] text-[#D1D5DB]">
              {safeIndex + 1}/{count}
            </span>
            {autoPlayTrailers && !item.isUpcoming && (
              <button
                type="button"
                onClick={() => setTrailerStopped((prev) => !prev)}
                aria-label={trailerStopped ? 'Play muted trailer preview' : 'Stop trailer preview'}
                title={trailerStopped ? 'Play muted preview' : 'Stop muted preview'}
                className="ml-2 px-2 py-1 rounded-md bg-black/55 hover:bg-black/80 border border-white/15 text-[11px] text-[#E5E7EB] inline-flex items-center gap-1 transition-colors"
              >
                {trailerStopped ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5 text-[#E50914]" />}
                <span>{trailerStopped ? 'Preview Off' : 'Trailer'}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
