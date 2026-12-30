import { Bookmark, Check, Languages, Moon, Sliders, Volume2, X } from 'lucide-react';
import type { AudioTrackOption, ChapterMarker, SubtitleTrackOption } from '../../types';
import {
  AUDIO_BOOST_OPTIONS,
  CAPTION_OPACITY_OPTIONS,
  CAPTION_SIZE_OPTIONS,
  CINEMA_PRESET_OPTIONS,
  formatTime,
  getCaptionBgClass,
  getCaptionSizeClass,
  SLEEP_TIMER_OPTIONS,
  type AudioBoostLevel,
  type CaptionBgOpacity,
  type CaptionSize,
  type CaptionStylePrefs,
  type CinemaPreset,
  type SleepTimerMode,
} from './playerTypes';

interface AudioSubtitlesMenuProps {
  open: boolean;
  audioTracks: AudioTrackOption[];
  subtitleTracks: SubtitleTrackOption[];
  activeAudioCode: string;
  selectedSubtitleCode: string;
  subtitleOffsetSec: number;
  captionStyle: CaptionStylePrefs;
  audioBoost: AudioBoostLevel;
  cinemaPreset: CinemaPreset;
  autoPlayNext: boolean;
  ambientGlow: boolean;
  onToggleAutoPlayNext: () => void;
  onToggleAmbientGlow: () => void;
  onSelectAudio: (code: string) => void;
  onSelectSubtitle: (code: string) => void;
  onChangeSubtitleOffset: (next: number) => void;
  onChangeCaptionStyle: (next: CaptionStylePrefs) => void;
  onChangeAudioBoost: (next: AudioBoostLevel) => void;
  onChangeCinemaPreset: (next: CinemaPreset) => void;
  onClose: () => void;
}

export function AudioSubtitlesMenu({
  open,
  audioTracks,
  subtitleTracks,
  activeAudioCode,
  selectedSubtitleCode,
  subtitleOffsetSec,
  captionStyle,
  audioBoost,
  cinemaPreset,
  autoPlayNext,
  ambientGlow,
  onToggleAutoPlayNext,
  onToggleAmbientGlow,
  onSelectAudio,
  onSelectSubtitle,
  onChangeSubtitleOffset,
  onChangeCaptionStyle,
  onChangeAudioBoost,
  onChangeCinemaPreset,
  onClose,
}: AudioSubtitlesMenuProps) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-label="Audio, subtitles, and cinema presets"
      className="absolute right-0 bottom-14 z-30 w-[min(94vw,480px)] rounded-xl bg-[#12141A]/95 backdrop-blur-md border border-white/15 shadow-2xl p-4 space-y-4 max-h-[75vh] overflow-y-auto"
    >
      <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
        <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white">
          <Languages className="w-4 h-4 text-[#E50914]" />
          Audio, Subtitles &amp; Picture
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close audio and subtitles menu"
          className="p-1 text-[#9CA3AF] hover:text-white rounded transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF] mb-2">
            Audio Language
          </div>
          <div className="space-y-1 max-h-40 overflow-y-auto pr-1" role="menu" aria-label="Audio language options">
            {audioTracks.map((track) => {
              const active = track.code === activeAudioCode;
              return (
                <button
                  key={track.code}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => onSelectAudio(track.code)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors ${
                    active
                      ? 'bg-[#E50914]/20 text-white border border-[#E50914]/50'
                      : 'text-[#D1D5DB] hover:bg-white/10 border border-transparent'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate">{track.label}</div>
                    {track.channelFormat && (
                      <div className="text-[10px] text-[#9CA3AF] truncate">{track.channelFormat}</div>
                    )}
                  </div>
                  {active && <Check className="w-3.5 h-3.5 shrink-0 text-[#E50914]" />}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF] mb-2">
            Subtitles (WebVTT · Saved)
          </div>
          <div className="space-y-1 max-h-40 overflow-y-auto pr-1" role="menu" aria-label="Subtitle track options">
            <button
              type="button"
              role="menuitemradio"
              aria-checked={selectedSubtitleCode === 'off'}
              onClick={() => onSelectSubtitle('off')}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors ${
                selectedSubtitleCode === 'off'
                  ? 'bg-[#E50914]/20 text-white border border-[#E50914]/50'
                  : 'text-[#D1D5DB] hover:bg-white/10 border border-transparent'
              }`}
            >
              <span className="font-medium">Off</span>
              {selectedSubtitleCode === 'off' && <Check className="w-3.5 h-3.5 shrink-0 text-[#E50914]" />}
            </button>

            {subtitleTracks.map((track) => {
              const active = track.code === selectedSubtitleCode;
              return (
                <button
                  key={track.code}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => onSelectSubtitle(track.code)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors ${
                    active
                      ? 'bg-[#E50914]/20 text-white border border-[#E50914]/50'
                      : 'text-[#D1D5DB] hover:bg-white/10 border border-transparent'
                  }`}
                >
                  <span className="font-medium truncate">{track.label}</span>
                  {active && <Check className="w-3.5 h-3.5 shrink-0 text-[#E50914]" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Audio Boost & Cinema Picture Presets */}
      <div className="border-t border-white/10 pt-3 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              <Volume2 className="w-3.5 h-3.5 text-[#E50914]" />
              Audio Boost
            </div>
            <div className="grid grid-cols-3 gap-1">
              {AUDIO_BOOST_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeAudioBoost(opt.value)}
                  className={`py-1.5 rounded-md text-[11px] font-mono-code tabular-nums font-medium border transition-colors ${
                    audioBoost === opt.value
                      ? 'bg-[#E50914] border-[#E50914] text-white'
                      : 'bg-[#08090B] border-white/10 text-[#D1D5DB] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              <Sliders className="w-3.5 h-3.5 text-[#E50914]" />
              Picture Preset
            </div>
            <div className="flex flex-wrap gap-1">
              {CINEMA_PRESET_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeCinemaPreset(opt.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                    cinemaPreset === opt.id
                      ? 'bg-[#E50914] border-[#E50914] text-white'
                      : 'bg-[#08090B] border-white/10 text-[#D1D5DB] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Subtitle Timing Delay (-5s to +5s) */}
      <div className="border-t border-white/10 pt-3 flex items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
            Subtitle Timing Delay
          </div>
          <div className="text-[10px] text-[#6B7280]">Shift captions -5.0s to +5.0s</div>
        </div>
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={subtitleOffsetSec <= -5}
            onClick={() => onChangeSubtitleOffset(Math.max(-5, Math.round((subtitleOffsetSec - 0.5) * 2) / 2))}
            aria-label="Advance subtitles by 0.5 seconds"
            className="px-2 py-1 rounded-md bg-[#08090B] border border-white/10 text-[11px] font-mono-code text-[#D1D5DB] hover:text-white disabled:opacity-40"
          >
            -0.5s
          </button>
          <button
            type="button"
            disabled={subtitleOffsetSec === 0}
            onClick={() => onChangeSubtitleOffset(0)}
            aria-label="Reset subtitle delay"
            className={`px-2 py-1 rounded-md border text-[11px] font-mono-code tabular-nums min-w-[54px] text-center transition-colors ${
              subtitleOffsetSec !== 0
                ? 'bg-[#E50914]/20 border-[#E50914]/50 text-white'
                : 'bg-[#08090B] border-white/10 text-[#9CA3AF]'
            }`}
          >
            {subtitleOffsetSec > 0 ? `+${subtitleOffsetSec.toFixed(1)}s` : `${subtitleOffsetSec.toFixed(1)}s`}
          </button>
          <button
            type="button"
            disabled={subtitleOffsetSec >= 5}
            onClick={() => onChangeSubtitleOffset(Math.min(5, Math.round((subtitleOffsetSec + 0.5) * 2) / 2))}
            aria-label="Delay subtitles by 0.5 seconds"
            className="px-2 py-1 rounded-md bg-[#08090B] border border-white/10 text-[11px] font-mono-code text-[#D1D5DB] hover:text-white disabled:opacity-40"
          >
            +0.5s
          </button>
        </div>
      </div>

      {/* Caption Styling Controls (Remembered per Profile) */}
      <div className="border-t border-white/10 pt-3 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
            Caption Style
          </span>
          <span className="text-[10px] text-[#6B7280]">Saved per profile</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <div className="text-[11px] text-[#D1D5DB]">Font Size</div>
            <div className="grid grid-cols-4 gap-1">
              {CAPTION_SIZE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeCaptionStyle({ ...captionStyle, size: opt.id as CaptionSize })}
                  className={`py-1.5 rounded-md text-[11px] font-medium border transition-colors ${
                    captionStyle.size === opt.id
                      ? 'bg-[#E50914] border-[#E50914] text-white'
                      : 'bg-[#08090B] border-white/10 text-[#D1D5DB] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] text-[#D1D5DB]">Background Opacity</div>
            <div className="grid grid-cols-4 gap-1">
              {CAPTION_OPACITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    onChangeCaptionStyle({ ...captionStyle, bgOpacity: opt.value as CaptionBgOpacity })
                  }
                  className={`py-1.5 rounded-md text-[11px] font-mono-code tabular-nums border transition-colors ${
                    captionStyle.bgOpacity === opt.value
                      ? 'bg-[#E50914] border-[#E50914] text-white'
                      : 'bg-[#08090B] border-white/10 text-[#D1D5DB] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-lg bg-gradient-to-r from-[#1A1D26] via-[#262B38] to-[#1A1D26] py-3 px-3 flex justify-center border border-white/10">
          <span
            className={`rounded px-3 py-1 font-medium text-white border transition-all ${getCaptionSizeClass(
              captionStyle.size
            )} ${getCaptionBgClass(captionStyle.bgOpacity)}`}
          >
            Sample caption preview
          </span>
        </div>
      </div>

      {/* Playback Behavior Toggles */}
      <div className="border-t border-white/10 pt-3 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-white">Auto-play next episode</div>
            <div className="text-[11px] text-[#9CA3AF]">Start countdown automatically when playback ends</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoPlayNext}
            onClick={onToggleAutoPlayNext}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border border-white/15 transition-colors ${
              autoPlayNext ? 'bg-[#E50914]' : 'bg-[#08090B]'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform mt-px ${
                autoPlayNext ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-white">Ambient frame glow</div>
            <div className="text-[11px] text-[#9CA3AF]">Soft cinema halo matching the current video frame</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={ambientGlow}
            onClick={onToggleAmbientGlow}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border border-white/15 transition-colors ${
              ambientGlow ? 'bg-[#E50914]' : 'bg-[#08090B]'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform mt-px ${
                ambientGlow ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
      </div>
    </div>
  );
}

interface ChaptersMenuProps {
  open: boolean;
  chapters: ChapterMarker[];
  activeChapterId: string | null;
  onSelectChapter: (chapter: ChapterMarker) => void;
  onClose: () => void;
}

export function ChaptersMenu({
  open,
  chapters,
  activeChapterId,
  onSelectChapter,
  onClose,
}: ChaptersMenuProps) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-label="Chapters list"
      className="absolute right-0 bottom-14 z-30 w-[min(92vw,340px)] rounded-xl bg-[#12141A]/95 backdrop-blur-md border border-white/15 shadow-2xl p-4 space-y-3"
    >
      <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
        <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white">
          <Bookmark className="w-4 h-4 text-[#E50914]" />
          Chapters ({chapters.length})
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chapters menu"
          className="p-1 text-[#9CA3AF] hover:text-white rounded transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {chapters.length === 0 ? (
        <p className="text-xs text-[#9CA3AF] py-4 text-center">No chapter markers available.</p>
      ) : (
        <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
          {chapters.map((chapter, idx) => {
            const active = chapter.id === activeChapterId;
            return (
              <button
                key={chapter.id}
                type="button"
                onClick={() => onSelectChapter(chapter)}
                className={`w-full text-left rounded-lg px-3 py-2.5 border transition-colors ${
                  active
                    ? 'bg-[#E50914]/20 border-[#E50914]/50 text-white'
                    : 'bg-[#08090B]/70 border-white/10 text-[#D1D5DB] hover:bg-white/10 hover:text-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate">
                    {idx + 1}. {chapter.title}
                  </span>
                  <span className="font-mono-code tabular-nums text-[11px] text-[#9CA3AF] shrink-0">
                    {formatTime(chapter.startSec)}
                  </span>
                </div>
                {chapter.description && (
                  <p className="text-[11px] text-[#9CA3AF] mt-0.5 line-clamp-1">{chapter.description}</p>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface SleepTimerMenuProps {
  open: boolean;
  mode: SleepTimerMode;
  remainingSeconds: number | null;
  onSelectMode: (mode: SleepTimerMode) => void;
  onClose: () => void;
}

export function SleepTimerMenu({
  open,
  mode,
  remainingSeconds,
  onSelectMode,
  onClose,
}: SleepTimerMenuProps) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-label="Sleep timer"
      className="absolute right-0 bottom-14 z-30 w-[min(90vw,280px)] rounded-xl bg-[#12141A]/95 backdrop-blur-md border border-white/15 shadow-2xl p-4 space-y-3"
    >
      <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
        <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white">
          <Moon className="w-4 h-4 text-[#E50914]" />
          Sleep Timer
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sleep timer menu"
          className="p-1 text-[#9CA3AF] hover:text-white rounded transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {mode !== 'off' && (
        <div className="rounded-lg bg-[#08090B] border border-white/10 px-3 py-2 flex items-center justify-between text-xs">
          <span className="text-[#9CA3AF]">Pausing in</span>
          <span className="font-mono-code tabular-nums text-white font-semibold">
            {mode === 'end' ? 'End of Title' : formatTime(remainingSeconds ?? 0)}
          </span>
        </div>
      )}

      <div className="space-y-1">
        {SLEEP_TIMER_OPTIONS.map((opt) => {
          const active = opt.id === mode;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                onSelectMode(opt.id);
                onClose();
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs transition-colors ${
                active
                  ? 'bg-[#E50914]/20 border border-[#E50914]/50 text-white'
                  : 'text-[#D1D5DB] hover:bg-white/10 border border-transparent'
              }`}
            >
              <span className="font-medium">{opt.label}</span>
              {active && <Check className="w-3.5 h-3.5 text-[#E50914]" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
