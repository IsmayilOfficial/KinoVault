import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Bookmark,
  BookmarkPlus,
  Maximize,
  Minimize,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Subtitles,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { ChapterMarker, MediaBookmarkItem } from '../../types';
import { findActiveChapter, formatTime, type AudioBoostLevel, type SleepTimerMode } from './playerTypes';

interface PlayerControlsBarProps {
  visible: boolean;
  streamUrl?: string;
  playing: boolean;
  muted: boolean;
  volume: number;
  audioBoost?: AudioBoostLevel;
  currentTime: number;
  duration: number;
  playbackRate: number;
  isFullscreen: boolean;
  isPip: boolean;
  pipSupported: boolean;
  chapters: ChapterMarker[];
  bookmarks: MediaBookmarkItem[];
  activeChapter: ChapterMarker | null;
  chaptersMenuOpen: boolean;
  bookmarksMenuOpen: boolean;
  sleepMenuOpen: boolean;
  sleepTimerMode: SleepTimerMode;
  sleepRemainingSec: number | null;
  trackMenuOpen: boolean;
  selectedSubtitleCode: string;
  subtitleSummaryLabel: string;
  loopA: number | null;
  loopB: number | null;
  watchPartyOpen: boolean;
  watchPartyActive: boolean;
  watchPartyParticipantCount: number;
  menus: ReactNode;
  onTogglePlay: () => void;
  onSeekTo: (time: number) => void;
  onSeekBy: (delta: number) => void;
  onToggleMute: () => void;
  onVolumeChange: (val: number) => void;
  onToggleChaptersMenu: () => void;
  onToggleBookmarksMenu: () => void;
  onToggleSleepMenu: () => void;
  onToggleTrackMenu: () => void;
  onToggleWatchParty: () => void;
  onSetLoopA: () => void;
  onSetLoopB: () => void;
  onClearLoop: () => void;
  onCyclePlaybackRate: () => void;
  onTogglePip: () => void;
  onToggleFullscreen: () => void;
}

export function PlayerControlsBar({
  visible,
  streamUrl = '',
  playing,
  muted,
  volume,
  audioBoost = 1,
  currentTime,
  duration,
  playbackRate,
  isFullscreen,
  isPip,
  pipSupported,
  chapters,
  bookmarks,
  activeChapter,
  chaptersMenuOpen,
  bookmarksMenuOpen,
  sleepMenuOpen,
  sleepTimerMode,
  sleepRemainingSec,
  trackMenuOpen,
  selectedSubtitleCode,
  subtitleSummaryLabel,
  loopA,
  loopB,
  watchPartyOpen,
  watchPartyActive,
  watchPartyParticipantCount,
  menus,
  onTogglePlay,
  onSeekTo,
  onSeekBy,
  onToggleMute,
  onVolumeChange,
  onToggleChaptersMenu,
  onToggleBookmarksMenu,
  onToggleSleepMenu,
  onToggleTrackMenu,
  onToggleWatchParty,
  onSetLoopA,
  onSetLoopB,
  onClearLoop,
  onCyclePlaybackRate,
  onTogglePip,
  onToggleFullscreen,
}: PlayerControlsBarProps) {
  const [hoverSec, setHoverSec] = useState<number | null>(null);
  const [hoverFrameReady, setHoverFrameReady] = useState(false);
  const scrubVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastSeekIssueAtRef = useRef(0);

  const safeDuration = Math.max(duration || 24, 1);
  const progressPct = Math.min(100, (currentTime / safeDuration) * 100);
  const loopAPct = loopA !== null ? Math.min(100, Math.max(0, (loopA / safeDuration) * 100)) : null;
  const loopBPct = loopB !== null ? Math.min(100, Math.max(0, (loopB / safeDuration) * 100)) : null;
  const hoverPct = hoverSec !== null ? Math.min(92, Math.max(8, (hoverSec / safeDuration) * 100)) : 0;
  const hoverChapter = hoverSec !== null ? findActiveChapter(chapters, hoverSec) : null;

  useEffect(() => {
    setHoverFrameReady(false);
  }, [streamUrl]);

  useEffect(() => {
    if (hoverSec === null || !streamUrl) return;
    const scrubVid = scrubVideoRef.current;
    if (!scrubVid || scrubVid.readyState < 1) return;
    const now = performance.now();
    if (now - lastSeekIssueAtRef.current < 85 && scrubVid.seeking) return;
    lastSeekIssueAtRef.current = now;
    try {
      const clamped = Math.max(0, Math.min(scrubVid.duration || safeDuration, hoverSec));
      if (Math.abs(scrubVid.currentTime - clamped) > 0.15) {
        scrubVid.currentTime = clamped;
      }
    } catch {
      // Ignore unseekable transient stream states
    }
  }, [hoverSec, safeDuration, streamUrl]);

  const paintPreviewFrame = () => {
    const scrubVid = scrubVideoRef.current;
    const canvas = previewCanvasRef.current;
    if (!scrubVid || !canvas || scrubVid.readyState < 2 || scrubVid.videoWidth === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    try {
      ctx.drawImage(scrubVid, 0, 0, canvas.width, canvas.height);
      setHoverFrameReady(true);
    } catch {
      // Cross-origin frame protection fallback
    }
  };

  return (
    <div
      className={`absolute bottom-0 inset-x-0 z-20 px-4 sm:px-6 pb-5 sm:pb-6 pt-12 bg-gradient-to-t from-black/95 via-black/65 to-transparent transition-opacity duration-200 ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      {streamUrl && (
        <video
          ref={scrubVideoRef}
          src={streamUrl}
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          onSeeked={paintPreviewFrame}
          className="hidden"
        />
      )}

      {/* Timeline Scrubber with Live Frame Thumbnail & Chapter Tooltip */}
      <div
        className="relative mb-4 pt-3"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
          setHoverSec(ratio * safeDuration);
        }}
        onMouseLeave={() => setHoverSec(null)}
      >
        {hoverSec !== null && (
          <div
            style={{ left: `${hoverPct}%` }}
            className="pointer-events-none absolute bottom-7 -translate-x-1/2 rounded-xl bg-[#12141A]/95 border border-white/20 shadow-2xl overflow-hidden w-40 z-30"
          >
            <div className="relative w-40 h-[90px] bg-[#08090B]">
              <canvas
                ref={previewCanvasRef}
                width={160}
                height={90}
                className={`w-full h-full object-cover transition-opacity duration-150 ${
                  hoverFrameReady ? 'opacity-100' : 'opacity-0'
                }`}
              />
              {!hoverFrameReady && (
                <div className="absolute inset-0 flex items-center justify-center text-[10px] font-mono-code text-[#9CA3AF]">
                  {formatTime(hoverSec)}
                </div>
              )}
            </div>
            <div className="px-2.5 py-1.5 flex items-center justify-between gap-1.5 text-[11px] border-t border-white/10">
              <span className="font-mono-code tabular-nums text-white font-semibold shrink-0">
                {formatTime(hoverSec)}
              </span>
              {hoverChapter && (
                <span className="text-[#D1D5DB] truncate">{hoverChapter.title}</span>
              )}
            </div>
          </div>
        )}

        <div className="relative flex items-center">
          <input
            type="range"
            min={0}
            max={safeDuration}
            step={0.1}
            value={currentTime}
            aria-label="Seek timeline"
            onChange={(e) => onSeekTo(Number(e.target.value))}
            className="relative z-10 w-full h-1.5 accent-[#E50914] cursor-pointer bg-white/25 rounded-lg"
            style={{
              background: `linear-gradient(to right, #E50914 ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
            }}
          />
          {loopAPct !== null && loopBPct !== null && loopBPct > loopAPct && (
            <span
              aria-hidden="true"
              style={{ left: `${loopAPct}%`, width: `${loopBPct - loopAPct}%` }}
              className="pointer-events-none absolute z-15 h-2 bg-amber-400/45 border-x-2 border-amber-300 rounded-sm"
            />
          )}
          {loopAPct !== null && loopBPct === null && (
            <span
              aria-hidden="true"
              style={{ left: `${loopAPct}%` }}
              className="pointer-events-none absolute z-20 w-1 h-3.5 bg-amber-400 rounded-full -translate-x-1/2 shadow"
            />
          )}
          {chapters
            .filter((ch) => ch.startSec > 0 && ch.startSec < safeDuration)
            .map((ch) => {
              const leftPct = (ch.startSec / safeDuration) * 100;
              return (
                <span
                  key={ch.id}
                  aria-hidden="true"
                  title={`${ch.title} (${formatTime(ch.startSec)})`}
                  style={{ left: `${leftPct}%` }}
                  className="pointer-events-none absolute z-20 w-0.5 h-3 bg-white/90 rounded-full -translate-x-1/2 shadow"
                />
              );
            })}
          {bookmarks
            .filter((bm) => bm.positionSec >= 0 && bm.positionSec <= safeDuration)
            .map((bm) => {
              const leftPct = (bm.positionSec / safeDuration) * 100;
              return (
                <span
                  key={bm.id}
                  aria-hidden="true"
                  title={`Bookmark ${formatTime(bm.positionSec)}${bm.note ? `: ${bm.note}` : ''}`}
                  style={{ left: `${leftPct}%` }}
                  className="pointer-events-none absolute z-20 w-2 h-2 bg-amber-400 border border-black/70 rounded-full -translate-x-1/2 shadow"
                />
              );
            })}
        </div>
      </div>

      <div className="relative flex items-center justify-between gap-2 sm:gap-4">
        {menus}

        <div className="flex items-center gap-2 sm:gap-3.5 min-w-0">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={playing ? 'Pause' : 'Play'}
            className="p-2 rounded-lg bg-white text-[#08090B] hover:bg-[#E5E7EB] transition-colors shrink-0"
          >
            {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
          </button>

          <button
            type="button"
            onClick={() => onSeekBy(-5)}
            aria-label="Rewind 5 seconds"
            className="p-2 text-[#D1D5DB] hover:text-white transition-colors shrink-0"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onSeekBy(5)}
            aria-label="Forward 5 seconds"
            className="p-2 text-[#D1D5DB] hover:text-white transition-colors shrink-0"
          >
            <RotateCw className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="p-2 text-[#D1D5DB] hover:text-white transition-colors"
            >
              {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              aria-label="Volume"
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              className="hidden sm:block w-20 h-1 accent-white cursor-pointer"
            />
            {audioBoost > 1 && (
              <span className="hidden md:inline font-mono-code tabular-nums text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200">
                {Math.round(audioBoost * 100)}%
              </span>
            )}
          </div>

          <span className="font-mono-code tabular-nums text-xs text-[#D1D5DB] whitespace-nowrap shrink-0">
            {formatTime(currentTime)} / {formatTime(safeDuration)}
          </span>

          {activeChapter && (
            <button
              type="button"
              onClick={onToggleChaptersMenu}
              className="hidden lg:inline-flex items-center gap-1.5 text-xs text-[#9CA3AF] hover:text-white truncate max-w-[200px] transition-colors"
              title="View all chapters (L)"
            >
              <span className="text-white/30">·</span>
              <span className="truncate">{activeChapter.title}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {/* A-B Scene Loop Controls */}
          <div className="hidden md:inline-flex items-center rounded-lg overflow-hidden border border-white/10 bg-white/5">
            {loopA === null ? (
              <button
                type="button"
                onClick={onSetLoopA}
                title="Mark scene loop start (A)"
                className="px-2.5 py-1.5 text-xs font-medium text-[#D1D5DB] hover:text-white hover:bg-white/10 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Repeat className="w-3.5 h-3.5" />
                <span>Set A</span>
              </button>
            ) : loopB === null ? (
              <>
                <button
                  type="button"
                  onClick={onSetLoopB}
                  title="Mark scene loop end (B)"
                  className="px-2.5 py-1.5 text-xs font-medium bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Repeat className="w-3.5 h-3.5" />
                  <span className="font-mono-code tabular-nums">A {formatTime(loopA)} · Set B</span>
                </button>
                <button
                  type="button"
                  onClick={onClearLoop}
                  aria-label="Clear loop A point"
                  className="px-1.5 py-1.5 text-amber-200 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClearLoop}
                  title="Clear A-B scene loop"
                  className="px-2.5 py-1.5 text-xs font-medium bg-[#E50914] text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Repeat className="w-3.5 h-3.5" />
                  <span className="font-mono-code tabular-nums">
                    {formatTime(loopA)}–{formatTime(loopB)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onClearLoop}
                  aria-label="Clear A-B loop"
                  className="px-1.5 py-1.5 bg-[#E50914]/90 text-white hover:bg-[#C80812] transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleWatchParty}
            aria-label="Watch Party"
            aria-expanded={watchPartyOpen}
            title="Watch Party (W)"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              watchPartyOpen || watchPartyActive
                ? 'bg-[#E50914] text-white'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <Users className="w-4 h-4" />
            <span className="hidden lg:inline">Watch Party</span>
            {watchPartyActive && (
              <span className="font-mono-code tabular-nums text-[11px] bg-black/30 px-1.5 py-0.5 rounded">
                {watchPartyParticipantCount}
              </span>
            )}
          </button>

          {chapters.length > 0 && (
            <button
              type="button"
              onClick={onToggleChaptersMenu}
              aria-label="Chapters"
              aria-expanded={chaptersMenuOpen}
              title="Chapters (L)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                chaptersMenuOpen
                  ? 'bg-[#E50914] text-white'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <Bookmark className="w-4 h-4" />
              <span className="hidden xl:inline">Chapters</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleBookmarksMenu}
            aria-label="Bookmarks and scene notes"
            aria-expanded={bookmarksMenuOpen}
            title="Bookmarks & scene notes (B)"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              bookmarksMenuOpen || bookmarks.length > 0
                ? bookmarksMenuOpen
                  ? 'bg-[#E50914] text-white'
                  : 'bg-white/10 hover:bg-white/20 text-amber-300'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <BookmarkPlus className="w-4 h-4" />
            {bookmarks.length > 0 && (
              <span className="font-mono-code tabular-nums text-[11px]">{bookmarks.length}</span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleSleepMenu}
            aria-label="Sleep timer"
            aria-expanded={sleepMenuOpen}
            title="Sleep timer"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              sleepMenuOpen || sleepTimerMode !== 'off'
                ? 'bg-[#E50914] text-white'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <Moon className="w-4 h-4" />
            {sleepTimerMode !== 'off' && (
              <span className="hidden sm:inline font-mono-code tabular-nums text-[11px]">
                {sleepTimerMode === 'end' ? 'End' : formatTime(sleepRemainingSec ?? 0)}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTrackMenu}
            aria-label="Audio and subtitles"
            aria-expanded={trackMenuOpen}
            aria-haspopup="dialog"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              trackMenuOpen || selectedSubtitleCode !== 'off'
                ? 'bg-[#E50914] text-white'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            <Subtitles className="w-4 h-4" />
            <span className="hidden md:inline">{subtitleSummaryLabel}</span>
          </button>

          <button
            type="button"
            onClick={onCyclePlaybackRate}
            title="Playback speed (remembered for this profile)"
            className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-mono-code text-white whitespace-nowrap"
          >
            {playbackRate}x
          </button>

          {pipSupported && (
            <button
              type="button"
              onClick={onTogglePip}
              aria-label={isPip ? 'Exit Picture-in-Picture' : 'Picture-in-Picture'}
              title="Picture-in-Picture (P)"
              className={`p-2 rounded-lg transition-colors ${
                isPip ? 'bg-[#E50914] text-white' : 'text-[#D1D5DB] hover:text-white hover:bg-white/10'
              }`}
            >
              <PictureInPicture2 className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            className="p-2 text-[#D1D5DB] hover:text-white transition-colors"
          >
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
