import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  FastForward,
  Keyboard,
  Languages,
  Maximize,
  MessageSquareWarning,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Shield,
  Subtitles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api';
import type {
  AudioTrackOption,
  EpisodeItem,
  MediaItem,
  StreamTicketResponse,
  SubtitleTrackOption,
} from '../types';

interface VideoPlayerModalProps {
  item: MediaItem;
  episode?: EpisodeItem | null;
  nextEpisode?: EpisodeItem | null;
  nextItem?: MediaItem | null;
  profileId?: string;
  onClose: () => void;
  onProgressUpdated: (mediaId: string, positionSeconds: number, episodeId?: string | null) => void;
  onPlayNext?: (item: MediaItem) => void;
  onPlayEpisode?: (item: MediaItem, episode: EpisodeItem) => void;
  onReportIssue?: (item: MediaItem) => void;
}

interface StoredPlayerPrefs {
  playbackRate: number;
  subtitleCode: string;
  volume: number;
  muted: boolean;
}

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

const SHORTCUT_ITEMS: { keys: string[]; label: string }[] = [
  { keys: ['Space', 'K'], label: 'Play or pause playback' },
  { keys: ['←', '→'], label: 'Seek backward / forward 5s' },
  { keys: ['↑', '↓'], label: 'Adjust volume by 10%' },
  { keys: ['[', ']'], label: 'Decrease / increase speed' },
  { keys: ['S'], label: 'Skip Recap or Intro (when shown)' },
  { keys: ['C'], label: 'Toggle audio & subtitles menu' },
  { keys: ['M'], label: 'Mute or unmute audio' },
  { keys: ['F'], label: 'Toggle fullscreen mode' },
  { keys: ['?'], label: 'Show / hide this shortcut guide' },
  { keys: ['Esc'], label: 'Close menus or exit player' },
];

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function loadPlayerPrefs(profileId?: string): StoredPlayerPrefs {
  const fallback: StoredPlayerPrefs = { playbackRate: 1, subtitleCode: 'off', volume: 0.8, muted: false };
  if (!profileId) return fallback;
  try {
    const raw = window.localStorage.getItem(`kv_player_prefs_${profileId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredPlayerPrefs>;
    const rate = typeof parsed.playbackRate === 'number' && PLAYBACK_RATES.includes(parsed.playbackRate)
      ? parsed.playbackRate
      : 1;
    const sub = typeof parsed.subtitleCode === 'string' && parsed.subtitleCode.length <= 24
      ? parsed.subtitleCode
      : 'off';
    const vol = typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
      ? Math.max(0, Math.min(1, parsed.volume))
      : 0.8;
    return {
      playbackRate: rate,
      subtitleCode: sub,
      volume: vol,
      muted: Boolean(parsed.muted),
    };
  } catch {
    return fallback;
  }
}

function savePlayerPrefs(profileId: string | undefined, prefs: StoredPlayerPrefs): void {
  if (!profileId) return;
  try {
    window.localStorage.setItem(`kv_player_prefs_${profileId}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota restrictions
  }
}

export function VideoPlayerModal({
  item,
  episode = null,
  nextEpisode = null,
  nextItem = null,
  profileId,
  onClose,
  onProgressUpdated,
  onPlayNext,
  onPlayEpisode,
  onReportIssue,
}: VideoPlayerModalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimerRef = useRef<number | null>(null);

  const initialPrefs = useMemo(() => loadPlayerPrefs(profileId), [profileId]);

  const audioTracks = useMemo<AudioTrackOption[]>(() => {
    if (item.audioTracks && item.audioTracks.length > 0) {
      return item.audioTracks;
    }
    return [
      { code: 'en', label: 'English [Original]', channelFormat: item.audio },
      { code: 'es', label: 'Español', channelFormat: '5.1 Surround' },
      { code: 'fr', label: 'Français', channelFormat: '5.1 Surround' },
    ];
  }, [item.audio, item.audioTracks]);

  const subtitleTracks = useMemo<SubtitleTrackOption[]>(() => {
    if (item.subtitleTracks && item.subtitleTracks.length > 0) {
      return item.subtitleTracks;
    }
    return [
      { code: 'en-cc', label: 'English [CC]' },
      { code: 'es', label: 'Español' },
      { code: 'fr', label: 'Français' },
    ];
  }, [item.subtitleTracks]);

  const resolvePreferredSubtitle = useCallback(
    (preferred: string) => {
      if (preferred === 'off') return 'off';
      return subtitleTracks.some((t) => t.code === preferred) ? preferred : 'off';
    },
    [subtitleTracks]
  );

  const startPosition = episode ? (episode.progressSeconds ?? 0) : (item.progressSeconds || 0);
  const targetDuration = episode ? (episode.durationSeconds || 24) : (item.durationSeconds || 24);
  const posterUrl = episode?.thumbnailUrl || item.backdropUrl;

  const [streamUrl, setStreamUrl] = useState('');
  const [watermark, setWatermark] = useState('');
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(initialPrefs.muted);
  const [volume, setVolume] = useState(initialPrefs.volume);
  const [currentTime, setCurrentTime] = useState(startPosition);
  const [duration, setDuration] = useState(targetDuration);
  const [playbackRate, setPlaybackRate] = useState(initialPrefs.playbackRate);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [streamError, setStreamError] = useState('');
  const [selectedAudioCode, setSelectedAudioCode] = useState<string>(audioTracks[0]?.code ?? 'en');
  const [selectedSubtitleCode, setSelectedSubtitleCode] = useState<string>(() =>
    resolvePreferredSubtitle(initialPrefs.subtitleCode)
  );
  const [trackMenuOpen, setTrackMenuOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [upNextCountdown, setUpNextCountdown] = useState<number | null>(null);

  // Persist player preferences per profile whenever speed, subtitle, volume, or mute changes
  useEffect(() => {
    savePlayerPrefs(profileId, {
      playbackRate,
      subtitleCode: selectedSubtitleCode,
      volume,
      muted,
    });
  }, [muted, playbackRate, profileId, selectedSubtitleCode, volume]);

  // Reset per-item/episode playback state while keeping remembered preferences
  useEffect(() => {
    const prefs = loadPlayerPrefs(profileId);
    setSelectedAudioCode(audioTracks[0]?.code ?? 'en');
    setSelectedSubtitleCode(resolvePreferredSubtitle(prefs.subtitleCode));
    setPlaybackRate(prefs.playbackRate);
    setVolume(prefs.volume);
    setMuted(prefs.muted);
    setTrackMenuOpen(false);
    setUpNextCountdown(null);
    setCurrentTime(episode ? (episode.progressSeconds ?? 0) : (item.progressSeconds || 0));
    setDuration(episode ? (episode.durationSeconds || 24) : (item.durationSeconds || 24));
  }, [audioTracks, episode, item.durationSeconds, item.id, item.progressSeconds, profileId, resolvePreferredSubtitle]);

  // Determine active Up Next target (next episode takes priority over next catalog title)
  const upNextTarget = useMemo(() => {
    if (episode && nextEpisode && onPlayEpisode) {
      return {
        kind: 'episode' as const,
        title: `S${nextEpisode.seasonNumber} E${nextEpisode.episodeNumber}: ${nextEpisode.title}`,
        meta: `${item.title} · ${nextEpisode.durationLabel}`,
        imageUrl: nextEpisode.thumbnailUrl,
        play: () => onPlayEpisode(item, nextEpisode),
      };
    }
    if (nextItem && onPlayNext) {
      return {
        kind: 'title' as const,
        title: nextItem.title,
        meta: `${nextItem.year} · ${nextItem.maturityRating} · ${nextItem.durationLabel}`,
        imageUrl: nextItem.backdropUrl,
        play: () => onPlayNext(nextItem),
      };
    }
    return null;
  }, [episode, item, nextEpisode, nextItem, onPlayEpisode, onPlayNext]);

  // Tick down Up Next countdown once playback finishes
  useEffect(() => {
    if (upNextCountdown === null || !upNextTarget) return;
    if (upNextCountdown <= 0) {
      setUpNextCountdown(null);
      upNextTarget.play();
      return;
    }
    const timer = window.setTimeout(() => {
      setUpNextCountdown((prev) => (prev === null ? null : prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [upNextCountdown, upNextTarget]);

  const activeAudioTrack = useMemo(
    () => audioTracks.find((t) => t.code === selectedAudioCode) ?? audioTracks[0],
    [audioTracks, selectedAudioCode]
  );

  const activeSubtitleTrack = useMemo(
    () => (selectedSubtitleCode === 'off' ? null : subtitleTracks.find((t) => t.code === selectedSubtitleCode) ?? null),
    [selectedSubtitleCode, subtitleTracks]
  );

  const activeSubtitleCue = useMemo(() => {
    if (!activeSubtitleTrack) return '';
    const langTag = activeSubtitleTrack.code.split('-')[0].toUpperCase();
    const isClosedCaptions = activeSubtitleTrack.code.endsWith('-cc');
    const sourceSynopsis = episode?.synopsis || item.synopsis;
    const segments = [
      isClosedCaptions ? `[Atmospheric cinema score swells]` : item.tagline,
      episode ? `${episode.title} — S${episode.seasonNumber} E${episode.episodeNumber}` : item.tagline,
      sourceSynopsis.split('. ')[0]?.trim() + '.',
      isClosedCaptions
        ? `[${item.director} — ${activeAudioTrack?.label ?? 'Original Audio'}]`
        : `${item.title} · ${item.year}`,
    ];
    const index = Math.min(segments.length - 1, Math.floor((currentTime / Math.max(duration, 1)) * segments.length));
    const text = segments[index] || item.tagline;
    return isClosedCaptions ? text : `[${langTag}] ${text}`;
  }, [activeAudioTrack?.label, activeSubtitleTrack, currentTime, duration, episode, item.director, item.synopsis, item.tagline, item.title, item.year]);

  // Skip Recap / Skip Intro marker windows
  const recapEndSec = episode ? (episode.recapEndSec ?? null) : (item.recapEndSec ?? null);
  const introStartSec = episode
    ? (episode.introStartSec ?? 2)
    : (item.introStartSec ?? (item.mediaType === 'movie' ? 1 : 2));
  const introEndSec = episode
    ? (episode.introEndSec ?? 7)
    : (item.introEndSec ?? (item.mediaType === 'movie' ? 5 : 7));

  const showSkipRecap = Boolean(
    recapEndSec && recapEndSec > 0 && currentTime >= 0 && currentTime < recapEndSec - 0.25 && !streamError && upNextCountdown === null
  );
  const showSkipIntro = Boolean(
    !showSkipRecap &&
    introEndSec > introStartSec &&
    currentTime >= introStartSec &&
    currentTime < introEndSec - 0.25 &&
    !streamError &&
    upNextCountdown === null
  );

  // Obtain short-lived HMAC-signed, session-bound stream ticket (cryptographically bound to episodeId when applicable)
  useEffect(() => {
    let active = true;
    setStreamError('');
    setStreamUrl('');
    apiRequest<StreamTicketResponse>(`/api/stream/${encodeURIComponent(item.id)}/ticket`, {
      method: 'POST',
      body: episode ? { episodeId: episode.id } : {},
    })
      .then((res) => {
        if (!active) return;
        setStreamUrl(res.streamUrl);
        setWatermark(res.watermark);
      })
      .catch((err) => {
        if (!active) return;
        setStreamError(err instanceof ApiError ? err.message : 'Unable to authorize stream license.');
      });
    return () => {
      active = false;
    };
  }, [episode, item.id]);

  const persistProgress = useCallback(
    async (pos: number) => {
      try {
        const rounded = Math.max(0, Math.round(pos));
        await apiRequest(`/api/progress/${item.id}`, {
          method: 'PUT',
          body: {
            positionSeconds: rounded,
            ...(episode ? { episodeId: episode.id } : {}),
          },
        });
        onProgressUpdated(item.id, rounded >= duration - 1 ? 0 : rounded, episode?.id ?? null);
      } catch {
        // Ignore transient network errors on background progress sync
      }
    },
    [duration, episode, item.id, onProgressUpdated]
  );

  const handleClose = useCallback(() => {
    const vid = videoRef.current;
    if (vid && streamUrl) {
      void persistProgress(vid.currentTime);
    }
    onClose();
  }, [onClose, persistProgress, streamUrl]);

  const scheduleHideControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused && !trackMenuOpen && !shortcutsOpen) {
        setControlsVisible(false);
      }
    }, 2600);
  }, [shortcutsOpen, trackMenuOpen]);

  useEffect(() => {
    if (trackMenuOpen || shortcutsOpen) {
      setControlsVisible(true);
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    }
  }, [shortcutsOpen, trackMenuOpen]);

  const togglePlay = useCallback(() => {
    if (trackMenuOpen) {
      setTrackMenuOpen(false);
      return;
    }
    if (shortcutsOpen) {
      setShortcutsOpen(false);
      return;
    }
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid.play();
    } else {
      vid.pause();
      void persistProgress(vid.currentTime);
    }
    scheduleHideControls();
  }, [persistProgress, scheduleHideControls, shortcutsOpen, trackMenuOpen]);

  const seekTo = useCallback(
    (target: number) => {
      const vid = videoRef.current;
      const clamped = Math.max(0, Math.min(vid?.duration || duration, target));
      if (vid) vid.currentTime = clamped;
      setCurrentTime(clamped);
      scheduleHideControls();
    },
    [duration, scheduleHideControls]
  );

  const seekBy = useCallback(
    (delta: number) => {
      const vid = videoRef.current;
      if (!vid) return;
      seekTo(vid.currentTime + delta);
    },
    [seekTo]
  );

  const handleSkipMarker = useCallback(() => {
    if (showSkipRecap && recapEndSec) {
      seekTo(recapEndSec);
    } else if (showSkipIntro && introEndSec) {
      seekTo(introEndSec);
    }
  }, [introEndSec, recapEndSec, seekTo, showSkipIntro, showSkipRecap]);

  const adjustVolume = useCallback((delta: number) => {
    setVolume((prev) => {
      const next = Math.max(0, Math.min(1, Math.round((prev + delta) * 20) / 20));
      setMuted(next === 0);
      if (videoRef.current) {
        videoRef.current.volume = next;
        videoRef.current.muted = next === 0;
      }
      return next;
    });
    scheduleHideControls();
  }, [scheduleHideControls]);

  const stepPlaybackRate = useCallback((direction: -1 | 1) => {
    setPlaybackRate((prev) => {
      const idx = PLAYBACK_RATES.indexOf(prev);
      const nextIdx = Math.max(0, Math.min(PLAYBACK_RATES.length - 1, (idx === -1 ? 1 : idx) + direction));
      const next = PLAYBACK_RATES[nextIdx];
      if (videoRef.current) videoRef.current.playbackRate = next;
      return next;
    });
    scheduleHideControls();
  }, [scheduleHideControls]);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be blocked by sandbox policy
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (shortcutsOpen) {
          setShortcutsOpen(false);
        } else if (trackMenuOpen) {
          setTrackMenuOpen(false);
        } else {
          handleClose();
        }
      } else if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setTrackMenuOpen(false);
        setShortcutsOpen((prev) => !prev);
      } else if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(5);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        adjustVolume(0.1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        adjustVolume(-0.1);
      } else if (e.key === '[') {
        e.preventDefault();
        stepPlaybackRate(-1);
      } else if (e.key === ']') {
        e.preventDefault();
        stepPlaybackRate(1);
      } else if (e.key.toLowerCase() === 's') {
        if (showSkipRecap || showSkipIntro) {
          e.preventDefault();
          handleSkipMarker();
        }
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setMuted((m) => {
          const next = !m;
          if (videoRef.current) videoRef.current.muted = next;
          return next;
        });
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        void toggleFullscreen();
      } else if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setShortcutsOpen(false);
        setTrackMenuOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    adjustVolume,
    handleClose,
    handleSkipMarker,
    seekBy,
    shortcutsOpen,
    showSkipIntro,
    showSkipRecap,
    stepPlaybackRate,
    toggleFullscreen,
    togglePlay,
    trackMenuOpen,
  ]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const vid = videoRef.current;
      if (vid && !vid.paused) {
        void persistProgress(vid.currentTime);
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [persistProgress]);

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      ref={containerRef}
      onMouseMove={scheduleHideControls}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed inset-0 z-50 bg-black flex flex-col justify-center select-none"
      role="dialog"
      aria-modal="true"
      aria-label={`Playing ${item.title}${episode ? ` S${episode.seasonNumber} E${episode.episodeNumber}` : ''}`}
    >
      {/* Top Overlay Header */}
      <div
        className={`absolute top-0 inset-x-0 z-20 px-6 py-5 bg-gradient-to-b from-black/85 to-transparent flex items-center justify-between gap-4 transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          onClick={handleClose}
          className="inline-flex items-center gap-2.5 text-sm font-medium text-white hover:text-[#E5E7EB] transition-colors shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
          Back to KinoVault
        </button>

        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setTrackMenuOpen(false);
              setShortcutsOpen((prev) => !prev);
            }}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
              shortcutsOpen
                ? 'bg-[#E50914] border-[#E50914] text-white'
                : 'bg-black/55 hover:bg-black/80 border-white/15 text-[#E5E7EB] hover:text-white'
            }`}
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Shortcuts</span>
          </button>

          {onReportIssue && (
            <button
              type="button"
              onClick={() => {
                const vid = videoRef.current;
                if (vid && !vid.paused) vid.pause();
                if (vid && streamUrl) void persistProgress(vid.currentTime);
                setUpNextCountdown(null);
                onReportIssue(item);
              }}
              aria-label={`Report an issue with ${item.title}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/55 hover:bg-black/80 border border-white/15 text-xs font-medium text-[#E5E7EB] hover:text-white transition-colors whitespace-nowrap"
            >
              <MessageSquareWarning className="w-3.5 h-3.5 text-[#E50914]" />
              <span className="hidden sm:inline">Report Issue</span>
            </button>
          )}

          <div className="text-right min-w-0">
            <div className="font-display text-sm sm:text-base font-semibold text-white truncate">
              {item.title}
              {episode ? (
                <span className="text-[#D1D5DB] font-normal text-xs sm:text-sm ml-2">
                  S{episode.seasonNumber} E{episode.episodeNumber} · {episode.title}
                </span>
              ) : null}
            </div>
            <div className="text-xs text-[#9CA3AF] inline-flex items-center gap-1.5 flex-wrap justify-end">
              <Shield className="w-3 h-3 text-emerald-400" />
              <span>
                Signed License · {item.quality} · {activeAudioTrack?.label ?? item.audio}
                {activeSubtitleTrack ? ` · Sub: ${activeSubtitleTrack.label}` : ''}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Video Surface */}
      <div className="relative w-full h-full flex items-center justify-center" onClick={togglePlay}>
        {streamUrl ? (
          <video
            ref={videoRef}
            src={streamUrl}
            poster={posterUrl}
            playsInline
            autoPlay
            disablePictureInPicture
            controlsList="nodownload"
            onContextMenu={(e) => e.preventDefault()}
            className="w-full h-full max-h-screen object-contain"
            onLoadedMetadata={(e) => {
              const vid = e.currentTarget;
              if (vid.duration && Number.isFinite(vid.duration)) {
                setDuration(vid.duration);
              }
              if (startPosition > 0 && startPosition < (vid.duration || duration) - 1) {
                vid.currentTime = startPosition;
              }
              vid.volume = volume;
              vid.muted = muted;
              vid.playbackRate = playbackRate;
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onPlay={() => {
              setPlaying(true);
              setUpNextCountdown(null);
              scheduleHideControls();
            }}
            onPause={() => {
              setPlaying(false);
              setControlsVisible(true);
            }}
            onEnded={() => {
              setPlaying(false);
              setControlsVisible(true);
              void persistProgress(duration);
              if (upNextTarget) {
                setUpNextCountdown(10);
              }
            }}
            onError={() => {
              setStreamError('Stream license expired or unauthorized for this profile.');
            }}
          />
        ) : !streamError ? (
          <div className="text-xs text-[#9CA3AF]">Verifying stream license...</div>
        ) : null}

        {/* Active Subtitle Caption Display */}
        {activeSubtitleTrack && activeSubtitleCue && !streamError && (
          <div
            aria-live="polite"
            className={`pointer-events-none absolute inset-x-0 z-10 flex justify-center px-6 transition-all duration-200 ${
              controlsVisible ? 'bottom-32' : 'bottom-10'
            }`}
          >
            <div className="max-w-2xl rounded-md bg-black/80 px-4 py-1.5 text-center text-sm sm:text-base font-medium text-white shadow-lg border border-white/10">
              {activeSubtitleCue}
            </div>
          </div>
        )}

        {/* Skip Recap / Skip Intro Floating Action Button */}
        {(showSkipRecap || showSkipIntro) && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`absolute right-6 z-20 transition-all duration-200 ${
              controlsVisible ? 'bottom-32' : 'bottom-12'
            }`}
          >
            <button
              type="button"
              onClick={handleSkipMarker}
              className="px-4 py-2 rounded-lg bg-[#12141A]/90 hover:bg-white text-white hover:text-[#08090B] border border-white/30 backdrop-blur-md text-xs sm:text-sm font-semibold inline-flex items-center gap-2 shadow-xl transition-colors"
            >
              <FastForward className="w-4 h-4" />
              <span>{showSkipRecap ? 'Skip Recap' : 'Skip Intro'}</span>
              <kbd className="hidden sm:inline font-mono-code text-[10px] px-1.5 py-0.5 rounded bg-white/15 border border-white/20">
                S
              </kbd>
            </button>
          </div>
        )}

        {/* Subtle Forensic Anti-Sharing Session Watermark */}
        {watermark && !streamError && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-20 right-6 z-10 font-mono-code text-[11px] text-white/20 tracking-wider"
          >
            {watermark}
          </div>
        )}

        {streamError && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/85 px-6">
            <div className="max-w-md bg-[#12141A] border border-[#E50914]/40 rounded-xl p-6 text-center">
              <p className="text-sm text-[#FCA5A5] mb-4">{streamError}</p>
              <button
                type="button"
                onClick={handleClose}
                className="px-5 py-2 bg-[#E50914] text-white text-xs font-semibold rounded-lg"
              >
                Return to Library
              </button>
            </div>
          </div>
        )}

        {/* Keyboard Shortcut Cheatsheet Overlay */}
        {shortcutsOpen && (
          <div
            className="absolute inset-0 z-30 flex items-center justify-center bg-black/75 px-4"
            onClick={(e) => {
              e.stopPropagation();
              setShortcutsOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-label="Keyboard shortcuts guide"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-[#12141A]/95 backdrop-blur-md border border-white/15 rounded-2xl p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="inline-flex items-center gap-2 font-display text-base font-bold text-white">
                  <Keyboard className="w-4 h-4 text-[#E50914]" />
                  Player Keyboard Shortcuts
                </div>
                <button
                  type="button"
                  onClick={() => setShortcutsOpen(false)}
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
                Playback speed ({playbackRate}x), caption selection, and volume are remembered automatically for this profile.
              </p>
            </div>
          </div>
        )}

        {/* Up Next 10-Second Auto-Play Countdown Overlay */}
        {upNextCountdown !== null && upNextTarget && !streamError && (
          <div
            className="absolute inset-0 z-30 flex items-end sm:items-center justify-center sm:justify-end bg-black/65 p-6 sm:p-10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full max-w-sm bg-[#12141A]/95 backdrop-blur-md border border-white/15 rounded-2xl overflow-hidden shadow-2xl">
              <div className="relative aspect-video w-full bg-[#08090B]">
                <img
                  src={upNextTarget.imageUrl}
                  alt={upNextTarget.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#12141A] via-[#12141A]/35 to-transparent" />
                <span className="absolute top-3 left-3 px-2 py-0.5 rounded bg-black/80 border border-white/15 font-mono-code tabular-nums text-[11px] text-white">
                  {upNextTarget.kind === 'episode' ? 'Next Episode' : 'Up Next'} in {upNextCountdown}s
                </span>
              </div>
              <div className="p-5 space-y-3">
                <div>
                  <h3 className="font-display text-lg font-bold text-white">{upNextTarget.title}</h3>
                  <p className="text-xs text-[#9CA3AF] mt-0.5">{upNextTarget.meta}</p>
                </div>
                <div className="h-1 w-full rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full bg-[#E50914] transition-all duration-1000 ease-linear"
                    style={{ width: `${Math.max(0, Math.min(100, ((10 - upNextCountdown) / 10) * 100))}%` }}
                  />
                </div>
                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setUpNextCountdown(null);
                      upNextTarget.play();
                    }}
                    className="flex-1 px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Play Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setUpNextCountdown(null)}
                    className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Transport Controls */}
      <div
        className={`absolute bottom-0 inset-x-0 z-20 px-6 pb-6 pt-12 bg-gradient-to-t from-black/90 via-black/60 to-transparent transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4">
          <input
            type="range"
            min={0}
            max={duration || 24}
            step={0.1}
            value={currentTime}
            aria-label="Seek timeline"
            onChange={(e) => seekTo(Number(e.target.value))}
            className="w-full h-1.5 accent-[#E50914] cursor-pointer bg-white/25 rounded-lg"
            style={{
              background: `linear-gradient(to right, #E50914 ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
            }}
          />
        </div>

        <div className="relative flex items-center justify-between gap-4">
          {/* Audio & Subtitles Popover */}
          {trackMenuOpen && (
            <div
              role="dialog"
              aria-label="Audio and subtitles selector"
              className="absolute right-0 bottom-14 z-30 w-[min(92vw,420px)] rounded-xl bg-[#12141A]/95 backdrop-blur-md border border-white/15 shadow-2xl p-4"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5 mb-3">
                <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white">
                  <Languages className="w-4 h-4 text-[#E50914]" />
                  Audio &amp; Subtitles
                </div>
                <button
                  type="button"
                  onClick={() => setTrackMenuOpen(false)}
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
                  <div className="space-y-1 max-h-48 overflow-y-auto pr-1" role="menu" aria-label="Audio language options">
                    {audioTracks.map((track) => {
                      const active = track.code === activeAudioTrack?.code;
                      return (
                        <button
                          key={track.code}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          onClick={() => {
                            setSelectedAudioCode(track.code);
                            scheduleHideControls();
                          }}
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
                    Subtitles (Saved)
                  </div>
                  <div className="space-y-1 max-h-48 overflow-y-auto pr-1" role="menu" aria-label="Subtitle track options">
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={selectedSubtitleCode === 'off'}
                      onClick={() => {
                        setSelectedSubtitleCode('off');
                        scheduleHideControls();
                      }}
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
                          onClick={() => {
                            setSelectedSubtitleCode(track.code);
                            scheduleHideControls();
                          }}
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
            </div>
          )}

          <div className="flex items-center gap-3 sm:gap-4">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? 'Pause' : 'Play'}
              className="p-2 rounded-lg bg-white text-[#08090B] hover:bg-[#E5E7EB] transition-colors"
            >
              {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
            </button>

            <button
              type="button"
              onClick={() => seekBy(-5)}
              aria-label="Rewind 5 seconds"
              className="p-2 text-[#D1D5DB] hover:text-white transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => seekBy(5)}
              aria-label="Forward 5 seconds"
              className="p-2 text-[#D1D5DB] hover:text-white transition-colors"
            >
              <RotateCw className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = !muted;
                  setMuted(next);
                  if (videoRef.current) videoRef.current.muted = next;
                }}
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
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setVolume(v);
                  setMuted(v === 0);
                  if (videoRef.current) {
                    videoRef.current.volume = v;
                    videoRef.current.muted = v === 0;
                  }
                }}
                className="hidden sm:block w-20 h-1 accent-white cursor-pointer"
              />
            </div>

            <span className="font-mono-code text-xs text-[#D1D5DB] whitespace-nowrap">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                setShortcutsOpen(false);
                setTrackMenuOpen((prev) => !prev);
                scheduleHideControls();
              }}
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
              <span className="hidden md:inline">
                {activeSubtitleTrack
                  ? `${(activeAudioTrack?.code ?? 'en').toUpperCase()} · ${activeSubtitleTrack.code.toUpperCase()}`
                  : `Audio & Subtitles`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                const idx = PLAYBACK_RATES.indexOf(playbackRate);
                const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
                setPlaybackRate(next);
                if (videoRef.current) videoRef.current.playbackRate = next;
              }}
              title="Playback speed (remembered for this profile)"
              className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-mono-code text-white whitespace-nowrap"
            >
              {playbackRate}x
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              className="p-2 text-[#D1D5DB] hover:text-white transition-colors"
            >
              {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
