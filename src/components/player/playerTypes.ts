import type { ChapterMarker } from '../../types';

export type CaptionSize = 'sm' | 'md' | 'lg' | 'xl';
export type CaptionBgOpacity = 0 | 50 | 80 | 100;

export type AudioBoostLevel = 1 | 1.5 | 2;
export type CinemaPreset = 'standard' | 'cinema' | 'vivid' | 'warm' | 'contrast';

export interface CaptionStylePrefs {
  size: CaptionSize;
  bgOpacity: CaptionBgOpacity;
}

export interface StoredPlayerPrefs {
  playbackRate: number;
  subtitleCode: string;
  subtitleOffsetSec: number;
  volume: number;
  muted: boolean;
  captionStyle: CaptionStylePrefs;
  audioBoost: AudioBoostLevel;
  cinemaPreset: CinemaPreset;
}

export const WATCH_PARTY_EMOJIS = ['🍿', '🔥', '❤️', '😂', '😮', '👏', '🎬', '⚡'] as const;

export const AUDIO_BOOST_OPTIONS: { value: AudioBoostLevel; label: string }[] = [
  { value: 1, label: '100%' },
  { value: 1.5, label: '150%' },
  { value: 2, label: '200%' },
];

export const CINEMA_PRESET_OPTIONS: { id: CinemaPreset; label: string; filter: string }[] = [
  { id: 'standard', label: 'Standard', filter: 'none' },
  { id: 'cinema', label: 'Cinema', filter: 'contrast(1.08) saturate(0.95) brightness(0.97)' },
  { id: 'vivid', label: 'Vivid', filter: 'contrast(1.12) saturate(1.25) brightness(1.04)' },
  { id: 'warm', label: 'Warm Film', filter: 'sepia(0.14) saturate(1.08) contrast(1.05)' },
  { id: 'contrast', label: 'Noir High', filter: 'contrast(1.22) brightness(0.96) saturate(0.88)' },
];

export function getCinemaPresetFilter(preset: CinemaPreset): string {
  return CINEMA_PRESET_OPTIONS.find((p) => p.id === preset)?.filter ?? 'none';
}

export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

export const CAPTION_SIZE_OPTIONS: { id: CaptionSize; label: string; className: string }[] = [
  { id: 'sm', label: 'Small', className: 'text-xs sm:text-sm' },
  { id: 'md', label: 'Medium', className: 'text-sm sm:text-base' },
  { id: 'lg', label: 'Large', className: 'text-base sm:text-xl' },
  { id: 'xl', label: 'XL', className: 'text-lg sm:text-2xl' },
];

export const CAPTION_OPACITY_OPTIONS: { value: CaptionBgOpacity; label: string }[] = [
  { value: 0, label: '0%' },
  { value: 50, label: '50%' },
  { value: 80, label: '80%' },
  { value: 100, label: '100%' },
];

export type SleepTimerMode = 'off' | '15' | '30' | '45' | '60' | 'end';

export const SLEEP_TIMER_OPTIONS: { id: SleepTimerMode; label: string; minutes?: number }[] = [
  { id: 'off', label: 'Off' },
  { id: '15', label: '15 min', minutes: 15 },
  { id: '30', label: '30 min', minutes: 30 },
  { id: '45', label: '45 min', minutes: 45 },
  { id: '60', label: '60 min', minutes: 60 },
  { id: 'end', label: 'End of Title' },
];

export const SHORTCUT_ITEMS: { keys: string[]; label: string }[] = [
  { keys: ['Space', 'K'], label: 'Play or pause playback' },
  { keys: ['Hold'], label: 'Hold video for 2x playback speed' },
  { keys: ['2x Tap L/R'], label: 'Double-tap left or right to seek ±10s' },
  { keys: ['←', '→'], label: 'Seek backward / forward 5s' },
  { keys: ['↑', '↓'], label: 'Adjust volume by 10%' },
  { keys: ['[', ']'], label: 'Decrease / increase speed' },
  { keys: ['S'], label: 'Skip Recap or Intro (when shown)' },
  { keys: ['B'], label: 'Open / close bookmarks & notes' },
  { keys: ['L'], label: 'Open / close chapters list' },
  { keys: ['W'], label: 'Open / close Watch Party panel' },
  { keys: ['P'], label: 'Toggle Picture-in-Picture' },
  { keys: ['C'], label: 'Toggle audio & subtitles menu' },
  { keys: ['M'], label: 'Mute or unmute audio' },
  { keys: ['F'], label: 'Toggle fullscreen mode' },
  { keys: ['?'], label: 'Show / hide this shortcut guide' },
  { keys: ['Esc'], label: 'Close menus or exit player' },
];

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function getCaptionSizeClass(size: CaptionSize): string {
  return CAPTION_SIZE_OPTIONS.find((opt) => opt.id === size)?.className ?? 'text-sm sm:text-base';
}

export function getCaptionBgClass(bgOpacity: CaptionBgOpacity): string {
  if (bgOpacity === 0) return 'bg-transparent [text-shadow:0_2px_6px_rgba(0,0,0,0.95)] border-transparent';
  if (bgOpacity === 50) return 'bg-black/50 border-white/10';
  if (bgOpacity === 100) return 'bg-black border-white/20';
  return 'bg-black/80 border-white/10';
}

export function findActiveChapter(chapters: ChapterMarker[], currentTime: number): ChapterMarker | null {
  if (chapters.length === 0) return null;
  let active = chapters[0];
  for (const ch of chapters) {
    if (ch.startSec <= currentTime + 0.25) {
      active = ch;
    } else {
      break;
    }
  }
  return active;
}

const VALID_CAPTION_SIZES: CaptionSize[] = ['sm', 'md', 'lg', 'xl'];
const VALID_OPACITIES: CaptionBgOpacity[] = [0, 50, 80, 100];
const VALID_AUDIO_BOOSTS: AudioBoostLevel[] = [1, 1.5, 2];
const VALID_CINEMA_PRESETS: CinemaPreset[] = ['standard', 'cinema', 'vivid', 'warm', 'contrast'];

export function loadPlayerPrefs(profileId?: string): StoredPlayerPrefs {
  const fallback: StoredPlayerPrefs = {
    playbackRate: 1,
    subtitleCode: 'off',
    subtitleOffsetSec: 0,
    volume: 0.8,
    muted: false,
    captionStyle: { size: 'md', bgOpacity: 80 },
    audioBoost: 1,
    cinemaPreset: 'standard',
  };
  if (!profileId) return fallback;
  try {
    const raw = window.localStorage.getItem(`kv_player_prefs_${profileId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredPlayerPrefs>;
    const rate =
      typeof parsed.playbackRate === 'number' && PLAYBACK_RATES.includes(parsed.playbackRate)
        ? parsed.playbackRate
        : 1;
    const sub =
      typeof parsed.subtitleCode === 'string' && parsed.subtitleCode.length <= 24
        ? parsed.subtitleCode
        : 'off';
    const rawOffset = typeof parsed.subtitleOffsetSec === 'number' && Number.isFinite(parsed.subtitleOffsetSec)
      ? Math.max(-5, Math.min(5, Math.round(parsed.subtitleOffsetSec * 2) / 2))
      : 0;
    const vol =
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.max(0, Math.min(1, parsed.volume))
        : 0.8;
    const rawSize = parsed.captionStyle?.size;
    const rawOpacity = parsed.captionStyle?.bgOpacity;
    const captionStyle: CaptionStylePrefs = {
      size: rawSize && VALID_CAPTION_SIZES.includes(rawSize) ? rawSize : 'md',
      bgOpacity:
        typeof rawOpacity === 'number' && VALID_OPACITIES.includes(rawOpacity as CaptionBgOpacity)
          ? (rawOpacity as CaptionBgOpacity)
          : 80,
    };
    const audioBoost =
      typeof parsed.audioBoost === 'number' && VALID_AUDIO_BOOSTS.includes(parsed.audioBoost as AudioBoostLevel)
        ? (parsed.audioBoost as AudioBoostLevel)
        : 1;
    const cinemaPreset =
      parsed.cinemaPreset && VALID_CINEMA_PRESETS.includes(parsed.cinemaPreset)
        ? parsed.cinemaPreset
        : 'standard';
    return {
      playbackRate: rate,
      subtitleCode: sub,
      subtitleOffsetSec: rawOffset,
      volume: vol,
      muted: Boolean(parsed.muted),
      captionStyle,
      audioBoost,
      cinemaPreset,
    };
  } catch {
    return fallback;
  }
}

export function savePlayerPrefs(profileId: string | undefined, prefs: StoredPlayerPrefs): void {
  if (!profileId) return;
  try {
    window.localStorage.setItem(`kv_player_prefs_${profileId}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota restrictions
  }
}

export function loadAutoPlayNext(): boolean {
  try {
    const raw = window.localStorage.getItem('kv_autoplay_next');
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function saveAutoPlayNext(enabled: boolean): void {
  try {
    window.localStorage.setItem('kv_autoplay_next', enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota restrictions
  }
}

export interface AmbientRgb {
  r: number;
  g: number;
  b: number;
}

export function loadAmbientGlow(): boolean {
  try {
    const raw = window.localStorage.getItem('kv_ambient_glow');
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function saveAmbientGlow(enabled: boolean): void {
  try {
    window.localStorage.setItem('kv_ambient_glow', enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota restrictions
  }
}

export function sampleVideoAverageColor(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement
): AmbientRgb | null {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }
  const width = 16;
  const height = 9;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  try {
    ctx.drawImage(video, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    const pixelCount = data.length / 4;
    if (pixelCount === 0) return null;

    for (let i = 0; i < data.length; i += 4) {
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];
    }

    return {
      r: Math.round(rSum / pixelCount),
      g: Math.round(gSum / pixelCount),
      b: Math.round(bSum / pixelCount),
    };
  } catch {
    return null;
  }
}
