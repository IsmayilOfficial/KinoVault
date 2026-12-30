import { useState, type ReactNode } from 'react';
import {
  Bookmark,
  BookmarkPlus,
  Maximize,
  Minimize,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Subtitles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ChapterMarker, MediaBookmarkItem } from '../../types';
import { findActiveChapter, formatTime, type SleepTimerMode } from './playerTypes';

interface PlayerControlsBarProps {
  visible: boolean;
  playing: boolean;
  muted: boolean;
  volume: number;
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
  onCyclePlaybackRate: () => void;
  onTogglePip: () => void;
  onToggleFullscreen: () => void;
}

export function PlayerControlsBar({
  visible,
  playing,
  muted,
  volume,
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
  onCyclePlaybackRate,
  onTogglePip,
  onToggleFullscreen,
}: PlayerControlsBarProps) {
  const [hoverSec, setHoverSec] = useState<number | null>(null);
  const safeDuration = Math.max(duration || 24, 1);
  const progressPct = Math.min(100, (currentTime / safeDuration) * 100);
  const hoverPct = hoverSec !== null ? Math.min(100, Math.max(0, (hoverSec / safeDuration) * 100)) : 0;
  const hoverChapter = hoverSec !== null ? findActiveChapter(chapters, hoverSec) : null;

  return (
    <div
      className={`absolute bottom-0 inset-x-0 z-20 px-4 sm:px-6 pb-5 sm:pb-6 pt-12 bg-gradient-to-t from-black/95 via-black/65 to-transparent transition-opacity duration-200 ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Timeline Scrubber with Chapter Tick Marks & Hover Chapter Preview */}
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
            className="pointer-events-none absolute -top-7 -translate-x-1/2 px-2.5 py-1 rounded-md bg-[#12141A]/95 border border-white/15 shadow-lg whitespace-nowrap text-[11px] flex items-center gap-1.5"
          >
            <span className="font-mono-code tabular-nums text-white">{formatTime(hoverSec)}</span>
            {hoverChapter && (
              <>
                <span className="text-white/30">·</span>
                <span className="text-[#D1D5DB]">{hoverChapter.title}</span>
              </>
            )}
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
