import { FastForward, Keyboard, Moon, Play, X } from 'lucide-react';
import { SHORTCUT_ITEMS } from './playerTypes';

export interface UpNextTarget {
  kind: 'episode' | 'title';
  title: string;
  meta: string;
  imageUrl: string;
  play: () => void;
}

interface SkipMarkerButtonProps {
  showSkipRecap: boolean;
  showSkipIntro: boolean;
  controlsVisible: boolean;
  onSkip: () => void;
}

export function SkipMarkerButton({
  showSkipRecap,
  showSkipIntro,
  controlsVisible,
  onSkip,
}: SkipMarkerButtonProps) {
  if (!showSkipRecap && !showSkipIntro) return null;
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`absolute right-6 z-20 transition-all duration-200 ${
        controlsVisible ? 'bottom-32' : 'bottom-12'
      }`}
    >
      <button
        type="button"
        onClick={onSkip}
        className="px-4 py-2 rounded-lg bg-[#12141A]/90 hover:bg-white text-white hover:text-[#08090B] border border-white/30 backdrop-blur-md text-xs sm:text-sm font-semibold inline-flex items-center gap-2 shadow-xl transition-colors"
      >
        <FastForward className="w-4 h-4" />
        <span>{showSkipRecap ? 'Skip Recap' : 'Skip Intro'}</span>
        <kbd className="hidden sm:inline font-mono-code text-[10px] px-1.5 py-0.5 rounded bg-white/15 border border-white/20">
          S
        </kbd>
      </button>
    </div>
  );
}

interface ShortcutsOverlayProps {
  open: boolean;
  playbackRate: number;
  onClose: () => void;
}

export function ShortcutsOverlay({ open, playbackRate, onClose }: ShortcutsOverlayProps) {
  if (!open) return null;
  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 px-4"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Keyboard shortcuts guide"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#12141A]/95 backdrop-blur-md border border-white/15 rounded-2xl p-6 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="inline-flex items-center gap-2 font-display text-base font-bold text-white">
            <Keyboard className="w-4 h-4 text-[#E50914]" />
            Player Keyboard Shortcuts
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts guide"
            className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="space-y-2">
          {SHORTCUT_ITEMS.map((entry) => (
            <div
              key={entry.label}
              className="flex items-center justify-between gap-4 py-1.5 border-b border-white/5 last:border-b-0 text-xs"
            >
              <span className="text-[#D1D5DB]">{entry.label}</span>
              <div className="inline-flex items-center gap-1 shrink-0">
                {entry.keys.map((k) => (
                  <kbd
                    key={k}
                    className="font-mono-code text-[11px] px-2 py-0.5 rounded bg-[#08090B] border border-white/20 text-white"
                  >
                    {k}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-[#9CA3AF] pt-1">
          Playback speed ({playbackRate}x), caption track, caption styling, and volume are remembered automatically for this profile.
        </p>
      </div>
    </div>
  );
}

interface UpNextOverlayProps {
  countdown: number | null;
  target: UpNextTarget | null;
  onPlayNow: () => void;
  onCancel: () => void;
}

export function UpNextOverlay({ countdown, target, onPlayNow, onCancel }: UpNextOverlayProps) {
  if (countdown === null || !target) return null;
  return (
    <div
      className="absolute inset-0 z-30 flex items-end sm:items-center justify-center sm:justify-end bg-black/65 p-6 sm:p-10"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="w-full max-w-sm bg-[#12141A]/95 backdrop-blur-md border border-white/15 rounded-2xl overflow-hidden shadow-2xl">
        <div className="relative aspect-video w-full bg-[#08090B]">
          <img
            src={target.imageUrl}
            alt={target.title}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#12141A] via-[#12141A]/35 to-transparent" />
          <span className="absolute top-3 left-3 px-2 py-0.5 rounded bg-black/80 border border-white/15 font-mono-code tabular-nums text-[11px] text-white">
            {target.kind === 'episode' ? 'Next Episode' : 'Up Next'} in {countdown}s
          </span>
        </div>
        <div className="p-5 space-y-3">
          <div>
            <h3 className="font-display text-lg font-bold text-white">{target.title}</h3>
            <p className="text-xs text-[#9CA3AF] mt-0.5">{target.meta}</p>
          </div>
          <div className="h-1 w-full rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full bg-[#E50914] transition-all duration-1000 ease-linear"
              style={{ width: `${Math.max(0, Math.min(100, ((10 - countdown) / 10) * 100))}%` }}
            />
          </div>
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onPlayNow}
              className="flex-1 px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Play Now
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface SleepTimerPausedOverlayProps {
  visible: boolean;
  onResume: () => void;
  onClose: () => void;
}

export function SleepTimerPausedOverlay({ visible, onResume, onClose }: SleepTimerPausedOverlayProps) {
  if (!visible) return null;
  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 px-4"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-label="Sleep timer paused playback"
        className="w-full max-w-sm bg-[#12141A] border border-white/15 rounded-2xl p-6 text-center shadow-2xl space-y-4"
      >
        <div className="w-11 h-11 rounded-full bg-[#E50914]/15 border border-[#E50914]/40 flex items-center justify-center mx-auto">
          <Moon className="w-5 h-5 text-[#E50914]" />
        </div>
        <div className="space-y-1">
          <h3 className="font-display text-lg font-bold text-white">Sleep Timer Complete</h3>
          <p className="text-xs text-[#9CA3AF]">
            Playback has been paused so you can rest easy. Your progress was saved.
          </p>
        </div>
        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={onResume}
            className="flex-1 px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Keep Watching
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition-colors"
          >
            Exit
          </button>
        </div>
      </div>
    </div>
  );
}
