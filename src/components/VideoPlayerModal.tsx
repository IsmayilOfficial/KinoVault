import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowLeft, Clock, FastForward, Keyboard, ListVideo, MessageSquareWarning, Rewind, Shield, Zap } from 'lucide-react';
import { useWatchPartySocket, type RemoteSyncPayload } from '../hooks/useWatchPartySocket';
import { ApiError, apiRequest } from '../lib/api';
import type {
  AudioTrackOption,
  BookmarksResponse,
  ChapterMarker,
  EpisodeItem,
  MediaBookmarkItem,
  MediaChaptersResponse,
  MediaItem,
  MediaSubtitlesResponse,
  StreamTicketResponse,
  SubtitleCueItem,
  SubtitleTrackOption,
  WatchPartyRoom,
} from '../types';
import { useToast } from './ToastContainer';
import { PlayerBookmarksMenu } from './player/PlayerBookmarksMenu';
import { PlayerControlsBar } from './player/PlayerControlsBar';
import { AudioSubtitlesMenu, ChaptersMenu, SleepTimerMenu } from './player/PlayerMenus';
import { WatchPartyDrawer } from './player/WatchPartyDrawer';
import {
  ShortcutsOverlay,
  SkipMarkerButton,
  SleepTimerPausedOverlay,
  UpNextOverlay,
  type UpNextTarget,
} from './player/PlayerOverlays';
import {
  findActiveChapter,
  getCaptionBgClass,
  getCaptionSizeClass,
  getCinemaPresetFilter,
  loadAmbientGlow,
  loadAutoPlayNext,
  loadPlayerPrefs,
  PLAYBACK_RATES,
  sampleVideoAverageColor,
  saveAmbientGlow,
  saveAutoPlayNext,
  savePlayerPrefs,
  SLEEP_TIMER_OPTIONS,
  type AmbientRgb,
  type AudioBoostLevel,
  type CaptionStylePrefs,
  type CinemaPreset,
  type SleepTimerMode,
} from './player/playerTypes';

const videoGainMap = new WeakMap<HTMLVideoElement, { ctx: AudioContext; gain: GainNode }>();

interface VideoPlayerModalProps {
  item: MediaItem;
  episode?: EpisodeItem | null;
  nextEpisode?: EpisodeItem | null;
  nextItem?: MediaItem | null;
  queueItems?: MediaItem[];
  queueIndex?: number;
  queueLabel?: string | null;
  onPlayQueueItem?: (index: number) => void;
  profileId?: string;
  defaultSubtitleCode?: string | null;
  autoSkipIntro?: boolean;
  dailyLimitMinutes?: number | null;
  dailyWatchSeconds?: number;
  initialPositionSeconds?: number | null;
  watchPartyCode?: string | null;
  onWatchPartyCodeChange?: (code: string | null) => void;
  onSwitchWatchPartyMedia?: (mediaId: string, episodeId?: string | null) => void;
  onClose: () => void;
  onProgressUpdated: (mediaId: string, positionSeconds: number, episodeId?: string | null) => void;
  onDailyUsageUpdated?: (usage: {
    dailyWatchSeconds: number;
    dailyLimitMinutes: number | null;
    dailyLimitReached: boolean;
  }) => void;
  onPlayNext?: (item: MediaItem) => void;
  onPlayEpisode?: (item: MediaItem, episode: EpisodeItem) => void;
  onReportIssue?: (item: MediaItem) => void;
}

export function VideoPlayerModal({
  item,
  episode = null,
  nextEpisode = null,
  nextItem = null,
  queueItems,
  queueIndex,
  queueLabel = null,
  onPlayQueueItem,
  profileId,
  defaultSubtitleCode = null,
  autoSkipIntro = false,
  dailyLimitMinutes = null,
  dailyWatchSeconds = 0,
  initialPositionSeconds = null,
  watchPartyCode = null,
  onWatchPartyCodeChange,
  onSwitchWatchPartyMedia,
  onClose,
  onProgressUpdated,
  onDailyUsageUpdated,
  onPlayNext,
  onPlayEpisode,
  onReportIssue,
}: VideoPlayerModalProps) {
  const { showToast } = useToast();
  const containerRef = useRef<HTMLDivElement>(null);
  const videoStageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastProgressTickRef = useRef<number>(Date.now());
  const holdTimerRef = useRef<number | null>(null);
  const holdPreviousRateRef = useRef<number>(1);
  const suppressNextClickRef = useRef<boolean>(false);
  const pendingTapRef = useRef<{ time: number; zone: 'left' | 'right' | 'center'; timer: number | null } | null>(null);
  const seekHudTimerRef = useRef<number | null>(null);
  const autoSkippedIntroKeyRef = useRef<string | null>(null);
  const isRemoteSyncRef = useRef<boolean>(false);
  const remoteSyncTimerRef = useRef<number | null>(null);
  const pendingRemoteSyncRef = useRef<RemoteSyncPayload | null>(null);

  const initialPrefs = useMemo(() => loadPlayerPrefs(profileId), [profileId]);

  const audioTracks = useMemo<AudioTrackOption[]>(() => {
    if (item.audioTracks && item.audioTracks.length > 0) return item.audioTracks;
    return [
      { code: 'en', label: 'English [Original]', channelFormat: item.audio },
      { code: 'es', label: 'Español', channelFormat: '5.1 Surround' },
      { code: 'fr', label: 'Français', channelFormat: '5.1 Surround' },
    ];
  }, [item.audio, item.audioTracks]);

  const subtitleTracks = useMemo<SubtitleTrackOption[]>(() => {
    if (item.subtitleTracks && item.subtitleTracks.length > 0) return item.subtitleTracks;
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

  const effectiveDefaultSub = defaultSubtitleCode ?? initialPrefs.subtitleCode;
  const startPosition =
    typeof initialPositionSeconds === 'number' && Number.isFinite(initialPositionSeconds) && initialPositionSeconds >= 0
      ? initialPositionSeconds
      : episode
        ? (episode.progressSeconds ?? 0)
        : (item.progressSeconds || 0);
  const targetDuration = episode ? (episode.durationSeconds || 24) : (item.durationSeconds || 24);
  const posterUrl = episode?.thumbnailUrl || item.backdropUrl;

  const [streamUrl, setStreamUrl] = useState('');
  const [watermark, setWatermark] = useState('');
  const [chapters, setChapters] = useState<ChapterMarker[]>([]);
  const [bookmarks, setBookmarks] = useState<MediaBookmarkItem[]>([]);
  const [loadingBookmarks, setLoadingBookmarks] = useState(false);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [bookmarkError, setBookmarkError] = useState('');
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(initialPrefs.muted);
  const [volume, setVolume] = useState(initialPrefs.volume);
  const [currentTime, setCurrentTime] = useState(startPosition);
  const [duration, setDuration] = useState(targetDuration);
  const [playbackRate, setPlaybackRate] = useState(initialPrefs.playbackRate);
  const [captionStyle, setCaptionStyle] = useState<CaptionStylePrefs>(initialPrefs.captionStyle);
  const [audioBoost, setAudioBoost] = useState<AudioBoostLevel>(initialPrefs.audioBoost);
  const [cinemaPreset, setCinemaPreset] = useState<CinemaPreset>(initialPrefs.cinemaPreset);
  const [subtitleCues, setSubtitleCues] = useState<SubtitleCueItem[]>([]);
  const [autoPlayNext, setAutoPlayNext] = useState<boolean>(() => loadAutoPlayNext());
  const [ambientGlow, setAmbientGlow] = useState<boolean>(() => loadAmbientGlow());
  const [ambientRgb, setAmbientRgb] = useState<AmbientRgb>({ r: 120, g: 24, b: 32 });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPip, setIsPip] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [streamError, setStreamError] = useState('');
  const [selectedAudioCode, setSelectedAudioCode] = useState<string>(audioTracks[0]?.code ?? 'en');
  const [selectedSubtitleCode, setSelectedSubtitleCode] = useState<string>(() =>
    resolvePreferredSubtitle(effectiveDefaultSub)
  );
  const [subtitleOffsetSec, setSubtitleOffsetSec] = useState<number>(initialPrefs.subtitleOffsetSec);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [trackMenuOpen, setTrackMenuOpen] = useState(false);
  const [chaptersMenuOpen, setChaptersMenuOpen] = useState(false);
  const [bookmarksMenuOpen, setBookmarksMenuOpen] = useState(false);
  const [sleepMenuOpen, setSleepMenuOpen] = useState(false);
  const [watchPartyOpen, setWatchPartyOpen] = useState<boolean>(Boolean(watchPartyCode));
  const [creatingWatchParty, setCreatingWatchParty] = useState(false);
  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>('off');
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [sleepPausedVisible, setSleepPausedVisible] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [upNextCountdown, setUpNextCountdown] = useState<number | null>(null);
  const [holdSpeedActive, setHoldSpeedActive] = useState(false);
  const [seekHud, setSeekHud] = useState<{ side: 'left' | 'right'; label: string } | null>(null);
  const [dailyLimitReached, setDailyLimitReached] = useState(() =>
    Boolean(dailyLimitMinutes && dailyLimitMinutes > 0 && dailyWatchSeconds >= dailyLimitMinutes * 60)
  );

  const pipSupported = typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled);

  const applyRemotePlayback = useCallback(
    (payload: RemoteSyncPayload) => {
      if (payload.mediaId !== item.id || (payload.episodeId ?? null) !== (episode?.id ?? null)) {
        pendingRemoteSyncRef.current = payload;
        onSwitchWatchPartyMedia?.(payload.mediaId, payload.episodeId ?? null);
        return;
      }
      const vid = videoRef.current;
      if (!vid) {
        pendingRemoteSyncRef.current = payload;
        return;
      }
      pendingRemoteSyncRef.current = null;
      isRemoteSyncRef.current = true;
      if (remoteSyncTimerRef.current !== null) window.clearTimeout(remoteSyncTimerRef.current);
      remoteSyncTimerRef.current = window.setTimeout(() => {
        isRemoteSyncRef.current = false;
      }, 380);

      setPlaybackRate(payload.playbackRate);
      vid.playbackRate = payload.playbackRate;
      if (
        payload.type === 'init' ||
        payload.reason === 'seek' ||
        payload.reason === 'media' ||
        Math.abs(vid.currentTime - payload.positionSec) > 1.25
      ) {
        const clamped = Math.max(0, Math.min(vid.duration || duration || 36000, payload.positionSec));
        vid.currentTime = clamped;
        setCurrentTime(clamped);
      }
      if (payload.playing) {
        if (vid.paused) void vid.play().catch(() => {});
      } else if (!vid.paused) {
        vid.pause();
      }
    },
    [duration, episode?.id, item.id, onSwitchWatchPartyMedia]
  );

  const {
    room: watchPartyRoom,
    connected: watchPartyConnected,
    reconnecting: watchPartyReconnecting,
    floatingReactions,
    sendPlayback: sendWatchPartyPlayback,
    sendReaction: sendWatchPartyReaction,
    sendHeartbeat: sendWatchPartyHeartbeat,
    requestSync: requestWatchPartySync,
    endParty: endWatchPartyRoom,
  } = useWatchPartySocket({
    code: watchPartyCode,
    onRemoteSync: applyRemotePlayback,
    onPartyEnded: (reason) => {
      onWatchPartyCodeChange?.(null);
      setWatchPartyOpen(false);
      showToast(reason, 'info');
    },
    onError: (message) => showToast(message, 'error'),
  });

  const isWatchPartyLocked = Boolean(
    watchPartyCode && watchPartyRoom?.hostOnlyControl && watchPartyRoom.hostProfileId !== profileId
  );

  useEffect(() => {
    if (watchPartyCode) {
      setWatchPartyOpen(true);
    }
  }, [watchPartyCode]);

  useEffect(() => {
    if (!watchPartyCode || !watchPartyConnected) return;
    const timer = window.setInterval(() => {
      if (videoRef.current) sendWatchPartyHeartbeat(videoRef.current.currentTime);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [sendWatchPartyHeartbeat, watchPartyCode, watchPartyConnected]);

  useEffect(() => {
    savePlayerPrefs(profileId, {
      playbackRate,
      subtitleCode: selectedSubtitleCode,
      subtitleOffsetSec,
      volume,
      muted,
      captionStyle,
      audioBoost,
      cinemaPreset,
    });
  }, [
    audioBoost,
    captionStyle,
    cinemaPreset,
    muted,
    playbackRate,
    profileId,
    selectedSubtitleCode,
    subtitleOffsetSec,
    volume,
  ]);

  useEffect(() => {
    const prefs = loadPlayerPrefs(profileId);
    const subChoice = defaultSubtitleCode ?? prefs.subtitleCode;
    setSelectedAudioCode(audioTracks[0]?.code ?? 'en');
    setSelectedSubtitleCode(resolvePreferredSubtitle(subChoice));
    setSubtitleOffsetSec(prefs.subtitleOffsetSec);
    setLoopA(null);
    setLoopB(null);
    setPlaybackRate(prefs.playbackRate);
    setVolume(prefs.volume);
    setMuted(prefs.muted);
    setCaptionStyle(prefs.captionStyle);
    setAudioBoost(prefs.audioBoost);
    setCinemaPreset(prefs.cinemaPreset);
    setTrackMenuOpen(false);
    setChaptersMenuOpen(false);
    setBookmarksMenuOpen(false);
    setSleepMenuOpen(false);
    setSleepPausedVisible(false);
    setUpNextCountdown(null);
    setBookmarkError('');
    setCurrentTime(
      typeof initialPositionSeconds === 'number' && Number.isFinite(initialPositionSeconds) && initialPositionSeconds >= 0
        ? initialPositionSeconds
        : episode
          ? (episode.progressSeconds ?? 0)
          : (item.progressSeconds || 0)
    );
    setDuration(episode ? (episode.durationSeconds || 24) : (item.durationSeconds || 24));
  }, [
    audioTracks,
    defaultSubtitleCode,
    episode,
    initialPositionSeconds,
    item.durationSeconds,
    item.id,
    item.progressSeconds,
    profileId,
    resolvePreferredSubtitle,
  ]);

  const syncAudioBoost = useCallback((boost: AudioBoostLevel) => {
    const vid = videoRef.current;
    if (!vid) return;
    let entry = videoGainMap.get(vid);
    if (!entry && boost <= 1) return;
    if (!entry && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        const ctx = new AudioCtx();
        const source = ctx.createMediaElementSource(vid);
        const gain = ctx.createGain();
        source.connect(gain);
        gain.connect(ctx.destination);
        entry = { ctx, gain };
        videoGainMap.set(vid, entry);
      } catch {
        return;
      }
    }
    if (entry) {
      entry.gain.gain.value = boost;
      if (entry.ctx.state === 'suspended') {
        void entry.ctx.resume().catch(() => {});
      }
    }
  }, []);

  useEffect(() => {
    syncAudioBoost(audioBoost);
  }, [audioBoost, streamUrl, syncAudioBoost]);

  // Fetch timed WebVTT cues when a subtitle track is active
  useEffect(() => {
    if (selectedSubtitleCode === 'off') {
      setSubtitleCues([]);
      return;
    }
    let active = true;
    const qs = episode ? `?format=json&episodeId=${encodeURIComponent(episode.id)}` : '?format=json';
    apiRequest<MediaSubtitlesResponse>(
      `/api/media/${encodeURIComponent(item.id)}/subtitles/${encodeURIComponent(selectedSubtitleCode)}${qs}`
    )
      .then((res) => {
        if (active) setSubtitleCues(Array.isArray(res.cues) ? res.cues : []);
      })
      .catch(() => {
        if (active) setSubtitleCues([]);
      });
    return () => {
      active = false;
    };
  }, [episode, item.id, selectedSubtitleCode]);

  // Fetch chapters for current film/episode
  useEffect(() => {
    let active = true;
    const qs = episode ? `?episodeId=${encodeURIComponent(episode.id)}` : '';
    apiRequest<MediaChaptersResponse>(`/api/media/${encodeURIComponent(item.id)}/chapters${qs}`)
      .then((res) => {
        if (active) setChapters(res.chapters);
      })
      .catch(() => {
        if (active) setChapters([]);
      });
    return () => {
      active = false;
    };
  }, [episode, item.id]);

  // Fetch saved bookmarks for current film/episode
  useEffect(() => {
    let active = true;
    setLoadingBookmarks(true);
    const params = new URLSearchParams({ mediaId: item.id, episodeId: episode?.id ?? '' });
    apiRequest<BookmarksResponse>(`/api/bookmarks?${params.toString()}`)
      .then((res) => {
        if (active) setBookmarks(res.bookmarks);
      })
      .catch(() => {
        if (active) setBookmarks([]);
      })
      .finally(() => {
        if (active) setLoadingBookmarks(false);
      });
    return () => {
      active = false;
    };
  }, [episode?.id, item.id]);

  // Obtain short-lived HMAC-signed stream ticket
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
        const message = err instanceof ApiError ? err.message : 'Unable to authorize stream license.';
        if (err instanceof ApiError && err.status === 403 && /daily screen-time/i.test(err.message)) {
          setDailyLimitReached(true);
          showToast(message, 'error');
          return;
        }
        setStreamError(message);
        showToast(message, 'error');
      });
    return () => {
      active = false;
    };
  }, [episode, item.id, showToast]);

  const upNextTarget = useMemo<UpNextTarget | null>(() => {
    if (episode && nextEpisode && onPlayEpisode) {
      return {
        kind: 'episode',
        title: `S${nextEpisode.seasonNumber} E${nextEpisode.episodeNumber}: ${nextEpisode.title}`,
        meta: `${item.title} · ${nextEpisode.durationLabel}`,
        imageUrl: nextEpisode.thumbnailUrl,
        play: () => onPlayEpisode(item, nextEpisode),
      };
    }
    if (queueItems && typeof queueIndex === 'number' && queueIndex + 1 < queueItems.length && onPlayQueueItem) {
      const queuedNext = queueItems[queueIndex + 1];
      return {
        kind: 'title',
        title: queuedNext.title,
        meta: `Queue ${queueIndex + 2}/${queueItems.length}${queueLabel ? ` · ${queueLabel}` : ''} · ${queuedNext.durationLabel}`,
        imageUrl: queuedNext.backdropUrl,
        play: () => onPlayQueueItem(queueIndex + 1),
      };
    }
    if (nextItem && onPlayNext) {
      return {
        kind: 'title',
        title: nextItem.title,
        meta: `${nextItem.year} · ${nextItem.maturityRating} · ${nextItem.durationLabel}`,
        imageUrl: nextItem.backdropUrl,
        play: () => onPlayNext(nextItem),
      };
    }
    return null;
  }, [episode, item, nextEpisode, nextItem, onPlayEpisode, onPlayNext, onPlayQueueItem, queueIndex, queueItems, queueLabel]);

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
    () =>
      selectedSubtitleCode === 'off'
        ? null
        : subtitleTracks.find((t) => t.code === selectedSubtitleCode) ?? null,
    [selectedSubtitleCode, subtitleTracks]
  );

  const activeChapter = useMemo(() => findActiveChapter(chapters, currentTime), [chapters, currentTime]);

  const activeSubtitleCue = useMemo(() => {
    if (!activeSubtitleTrack || subtitleCues.length === 0) return '';
    const adjustedTime = Math.max(0, currentTime - subtitleOffsetSec);
    const matching = subtitleCues.filter(
      (cue) => adjustedTime >= cue.startSec && adjustedTime <= cue.endSec
    );
    if (matching.length === 0) return '';
    return matching.map((c) => c.text).join('\n');
  }, [activeSubtitleTrack, currentTime, subtitleCues, subtitleOffsetSec]);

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

  const persistProgress = useCallback(
    async (pos: number, countElapsed = false) => {
      try {
        const now = Date.now();
        const elapsed = countElapsed
          ? Math.max(0, Math.min(15, Math.round((now - lastProgressTickRef.current) / 1000)))
          : 0;
        lastProgressTickRef.current = now;
        const rounded = Math.max(0, Math.round(pos));
        const res = await apiRequest<{
          dailyWatchSeconds?: number;
          dailyLimitMinutes?: number | null;
          dailyLimitReached?: boolean;
        }>(`/api/progress/${item.id}`, {
          method: 'PUT',
          body: {
            positionSeconds: rounded,
            ...(elapsed > 0 ? { watchedDeltaSec: elapsed } : {}),
            ...(episode ? { episodeId: episode.id } : {}),
          },
        });
        onProgressUpdated(item.id, rounded >= duration - 1 ? 0 : rounded, episode?.id ?? null);
        if (typeof res.dailyWatchSeconds === 'number') {
          onDailyUsageUpdated?.({
            dailyWatchSeconds: res.dailyWatchSeconds,
            dailyLimitMinutes: res.dailyLimitMinutes ?? null,
            dailyLimitReached: Boolean(res.dailyLimitReached),
          });
        }
        if (res.dailyLimitReached) {
          const vid = videoRef.current;
          if (vid && !vid.paused) vid.pause();
          setDailyLimitReached(true);
          setControlsVisible(true);
          showToast('Daily screen-time limit reached for this profile.', 'error');
        }
      } catch {
        // Ignore transient network errors
      }
    },
    [duration, episode, item.id, onDailyUsageUpdated, onProgressUpdated, showToast]
  );

  const handleClose = useCallback(() => {
    const vid = videoRef.current;
    if (vid && streamUrl) void persistProgress(vid.currentTime, !vid.paused);
    if (document.pictureInPictureElement) {
      void document.exitPictureInPicture().catch(() => {});
    }
    onClose();
  }, [onClose, persistProgress, streamUrl]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
      if (seekHudTimerRef.current !== null) window.clearTimeout(seekHudTimerRef.current);
      if (pendingTapRef.current?.timer) window.clearTimeout(pendingTapRef.current.timer);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      if (remoteSyncTimerRef.current !== null) window.clearTimeout(remoteSyncTimerRef.current);
    };
  }, []);

  // Sleep timer countdown
  useEffect(() => {
    if (sleepTimerMode === 'off' || sleepTimerMode === 'end' || sleepRemainingSec === null) return;
    if (sleepRemainingSec <= 0) {
      const vid = videoRef.current;
      if (vid && !vid.paused) vid.pause();
      if (vid && streamUrl) void persistProgress(vid.currentTime, false);
      setSleepTimerMode('off');
      setSleepRemainingSec(null);
      setSleepPausedVisible(true);
      setControlsVisible(true);
      showToast('Sleep timer complete. Playback paused.', 'info');
      return;
    }
    const id = window.setTimeout(() => {
      setSleepRemainingSec((prev) => (prev === null ? null : prev - 1));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [persistProgress, showToast, sleepRemainingSec, sleepTimerMode, streamUrl]);

  const handleSelectSleepMode = useCallback(
    (mode: SleepTimerMode) => {
      setSleepTimerMode(mode);
      setSleepPausedVisible(false);
      if (mode === 'off') {
        setSleepRemainingSec(null);
        showToast('Sleep timer turned off.', 'info');
        return;
      }
      if (mode === 'end') {
        setSleepRemainingSec(null);
        showToast('Sleep timer set for end of title.', 'info');
        return;
      }
      const opt = SLEEP_TIMER_OPTIONS.find((o) => o.id === mode);
      setSleepRemainingSec(opt?.minutes ? opt.minutes * 60 : null);
      if (opt) showToast(`Sleep timer set for ${opt.label}.`, 'info');
    },
    [showToast]
  );

  const handleAddBookmark = useCallback(
    async (note: string): Promise<boolean> => {
      setBookmarkError('');
      setSavingBookmark(true);
      const pos = Math.floor(videoRef.current?.currentTime ?? currentTime);
      try {
        const res = await apiRequest<{ bookmark: MediaBookmarkItem }>('/api/bookmarks', {
          method: 'POST',
          body: {
            mediaId: item.id,
            episodeId: episode?.id ?? null,
            positionSec: pos,
            note,
          },
        });
        setBookmarks((prev) =>
          [...prev, res.bookmark].sort((a, b) => a.positionSec - b.positionSec)
        );
        showToast('Scene bookmark saved.', 'success');
        return true;
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'Unable to save bookmark.';
        setBookmarkError(msg);
        showToast(msg, 'error');
        return false;
      } finally {
        setSavingBookmark(false);
      }
    },
    [currentTime, episode?.id, item.id, showToast]
  );

  const handleDeleteBookmark = useCallback(
    async (bookmarkId: string) => {
      setBookmarkError('');
      try {
        await apiRequest(`/api/bookmarks/${encodeURIComponent(bookmarkId)}`, { method: 'DELETE' });
        setBookmarks((prev) => prev.filter((b) => b.id !== bookmarkId));
        showToast('Bookmark deleted.', 'info');
      } catch {
        setBookmarkError('Unable to delete bookmark.');
        showToast('Unable to delete bookmark.', 'error');
      }
    },
    [showToast]
  );

  const anyMenuOpen = trackMenuOpen || chaptersMenuOpen || bookmarksMenuOpen || sleepMenuOpen || shortcutsOpen;

  const scheduleHideControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused && !anyMenuOpen && !watchPartyOpen && !sleepPausedVisible) {
        setControlsVisible(false);
      }
    }, 2600);
  }, [anyMenuOpen, sleepPausedVisible, watchPartyOpen]);

  useEffect(() => {
    if (anyMenuOpen || watchPartyOpen || sleepPausedVisible) {
      setControlsVisible(true);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    }
  }, [anyMenuOpen, sleepPausedVisible, watchPartyOpen]);

  const togglePlay = useCallback(() => {
    if (anyMenuOpen) {
      setTrackMenuOpen(false);
      setChaptersMenuOpen(false);
      setBookmarksMenuOpen(false);
      setSleepMenuOpen(false);
      setShortcutsOpen(false);
      return;
    }
    if (dailyLimitReached) return;
    if (isWatchPartyLocked) {
      showToast('Host-only playback control is enabled for this Watch Party.', 'info');
      return;
    }
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      setSleepPausedVisible(false);
      lastProgressTickRef.current = Date.now();
      void vid.play();
      if (watchPartyCode && !isRemoteSyncRef.current) {
        sendWatchPartyPlayback({ action: 'play', playing: true, positionSec: vid.currentTime });
      }
    } else {
      vid.pause();
      void persistProgress(vid.currentTime, true);
      if (watchPartyCode && !isRemoteSyncRef.current) {
        sendWatchPartyPlayback({ action: 'pause', playing: false, positionSec: vid.currentTime });
      }
    }
    scheduleHideControls();
  }, [
    anyMenuOpen,
    dailyLimitReached,
    isWatchPartyLocked,
    persistProgress,
    scheduleHideControls,
    sendWatchPartyPlayback,
    showToast,
    watchPartyCode,
  ]);

  const seekTo = useCallback(
    (target: number) => {
      if (isWatchPartyLocked) {
        showToast('Host-only playback control is enabled for this Watch Party.', 'info');
        return;
      }
      const vid = videoRef.current;
      const clamped = Math.max(0, Math.min(vid?.duration || duration, target));
      if (vid) vid.currentTime = clamped;
      setCurrentTime(clamped);
      if (watchPartyCode && !isRemoteSyncRef.current) {
        sendWatchPartyPlayback({ action: 'seek', positionSec: clamped });
      }
      scheduleHideControls();
    },
    [duration, isWatchPartyLocked, scheduleHideControls, sendWatchPartyPlayback, showToast, watchPartyCode]
  );

  const seekBy = useCallback(
    (delta: number) => {
      const vid = videoRef.current;
      if (!vid) return;
      seekTo(vid.currentTime + delta);
    },
    [seekTo]
  );

  const currentMediaKey = `${item.id}:${episode?.id ?? 'main'}`;
  useEffect(() => {
    if (!autoSkipIntro || watchPartyCode || !showSkipIntro) return;
    if (introEndSec <= introStartSec) return;
    if (autoSkippedIntroKeyRef.current === currentMediaKey) return;
    autoSkippedIntroKeyRef.current = currentMediaKey;
    seekTo(introEndSec);
    showToast('Auto-skipped intro.', 'info');
  }, [autoSkipIntro, currentMediaKey, introEndSec, introStartSec, seekTo, showSkipIntro, showToast, watchPartyCode]);

  const handleSetLoopA = useCallback(() => {
    const pos = Number((videoRef.current?.currentTime ?? currentTime).toFixed(2));
    setLoopA(pos);
    if (loopB !== null && pos >= loopB - 0.5) {
      setLoopB(null);
    }
    showToast(`Loop point A set at ${Math.floor(pos)}s.`, 'info');
  }, [currentTime, loopB, showToast]);

  const handleSetLoopB = useCallback(() => {
    const pos = Number((videoRef.current?.currentTime ?? currentTime).toFixed(2));
    if (loopA === null) {
      const a = Math.max(0, Number((pos - 5).toFixed(2)));
      setLoopA(a);
      setLoopB(pos);
      showToast('A-B scene loop active.', 'info');
      return;
    }
    if (pos <= loopA + 0.5) {
      showToast('Point B must be after Point A.', 'error');
      return;
    }
    setLoopB(pos);
    showToast('A-B scene loop active.', 'info');
  }, [currentTime, loopA, showToast]);

  const handleClearLoop = useCallback(() => {
    setLoopA(null);
    setLoopB(null);
    showToast('Scene loop cleared.', 'info');
  }, [showToast]);

  const handleStartWatchParty = useCallback(async () => {
    setCreatingWatchParty(true);
    try {
      const res = await apiRequest<{ room: WatchPartyRoom }>('/api/watch-party', {
        method: 'POST',
        body: {
          mediaId: item.id,
          episodeId: episode?.id ?? null,
          positionSec: videoRef.current?.currentTime ?? currentTime,
          playing,
          hostOnlyControl: false,
        },
      });
      onWatchPartyCodeChange?.(res.room.code);
      setWatchPartyOpen(true);
      showToast(`Watch Party ${res.room.code} created!`, 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Unable to start Watch Party.', 'error');
    } finally {
      setCreatingWatchParty(false);
    }
  }, [currentTime, episode?.id, item.id, onWatchPartyCodeChange, playing, showToast]);

  const flashSeekHud = useCallback((side: 'left' | 'right', label: string) => {
    setSeekHud({ side, label });
    if (seekHudTimerRef.current !== null) window.clearTimeout(seekHudTimerRef.current);
    seekHudTimerRef.current = window.setTimeout(() => {
      setSeekHud(null);
    }, 850);
  }, []);

  const handleStagePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || anyMenuOpen || sleepPausedVisible || dailyLimitReached || streamError || !streamUrl) {
        return;
      }
      if ((e.target as HTMLElement)?.closest('button')) return;
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = window.setTimeout(() => {
        const vid = videoRef.current;
        if (!vid) return;
        holdPreviousRateRef.current = vid.playbackRate;
        vid.playbackRate = 2;
        if (vid.paused) void vid.play();
        setHoldSpeedActive(true);
        suppressNextClickRef.current = true;
        if (pendingTapRef.current?.timer) {
          window.clearTimeout(pendingTapRef.current.timer);
          pendingTapRef.current = null;
        }
      }, 320);
    },
    [anyMenuOpen, dailyLimitReached, sleepPausedVisible, streamError, streamUrl]
  );

  const endHoldSpeed = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdSpeedActive) {
      if (videoRef.current) {
        videoRef.current.playbackRate = holdPreviousRateRef.current || playbackRate;
      }
      setHoldSpeedActive(false);
    }
  }, [holdSpeedActive, playbackRate]);

  const handleStageClick = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        return;
      }
      if (anyMenuOpen) {
        togglePlay();
        return;
      }
      if (dailyLimitReached || sleepPausedVisible || streamError) return;
      const stage = videoStageRef.current;
      if (!stage) {
        togglePlay();
        return;
      }
      const rect = stage.getBoundingClientRect();
      const ratio = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
      const zone: 'left' | 'right' | 'center' =
        ratio < 0.35 ? 'left' : ratio > 0.65 ? 'right' : 'center';

      const now = Date.now();
      const prev = pendingTapRef.current;
      if (prev && now - prev.time < 280 && prev.zone === zone && (zone === 'left' || zone === 'right')) {
        if (prev.timer !== null) window.clearTimeout(prev.timer);
        pendingTapRef.current = null;
        const delta = zone === 'left' ? -10 : 10;
        seekBy(delta);
        flashSeekHud(zone, zone === 'left' ? '-10s' : '+10s');
        return;
      }

      if (prev?.timer) {
        window.clearTimeout(prev.timer);
      }
      if (zone === 'center') {
        pendingTapRef.current = null;
        togglePlay();
        return;
      }
      const timer = window.setTimeout(() => {
        pendingTapRef.current = null;
        togglePlay();
      }, 210);
      pendingTapRef.current = { time: now, zone, timer };
    },
    [anyMenuOpen, dailyLimitReached, flashSeekHud, seekBy, sleepPausedVisible, streamError, togglePlay]
  );

  const handleSkipMarker = useCallback(() => {
    if (showSkipRecap && recapEndSec) seekTo(recapEndSec);
    else if (showSkipIntro && introEndSec) seekTo(introEndSec);
  }, [introEndSec, recapEndSec, seekTo, showSkipIntro, showSkipRecap]);

  const adjustVolume = useCallback(
    (delta: number) => {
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
    },
    [scheduleHideControls]
  );

  const stepPlaybackRate = useCallback(
    (direction: -1 | 1) => {
      if (isWatchPartyLocked) {
        showToast('Host-only playback control is enabled for this Watch Party.', 'info');
        return;
      }
      setPlaybackRate((prev) => {
        const idx = PLAYBACK_RATES.indexOf(prev);
        const nextIdx = Math.max(0, Math.min(PLAYBACK_RATES.length - 1, (idx === -1 ? 1 : idx) + direction));
        const next = PLAYBACK_RATES[nextIdx];
        if (videoRef.current) videoRef.current.playbackRate = next;
        if (watchPartyCode && !isRemoteSyncRef.current) {
          sendWatchPartyPlayback({ action: 'rate', playbackRate: next });
        }
        return next;
      });
      scheduleHideControls();
    },
    [isWatchPartyLocked, scheduleHideControls, sendWatchPartyPlayback, showToast, watchPartyCode]
  );

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) await el.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      // Blocked by sandbox policy
    }
  }, []);

  const togglePip = useCallback(async () => {
    const vid = videoRef.current;
    if (!vid || !pipSupported) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await vid.requestPictureInPicture();
      }
    } catch {
      // PiP may be blocked until user interaction
    }
  }, [pipSupported]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    const onEnterPip = () => setIsPip(true);
    const onLeavePip = () => setIsPip(false);
    vid.addEventListener('enterpictureinpicture', onEnterPip);
    vid.addEventListener('leavepictureinpicture', onLeavePip);
    return () => {
      vid.removeEventListener('enterpictureinpicture', onEnterPip);
      vid.removeEventListener('leavepictureinpicture', onLeavePip);
    };
  }, [streamUrl]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (isTyping) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setBookmarksMenuOpen(false);
          setTrackMenuOpen(false);
          setChaptersMenuOpen(false);
          setSleepMenuOpen(false);
          setShortcutsOpen(false);
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        if (shortcutsOpen) setShortcutsOpen(false);
        else if (sleepMenuOpen) setSleepMenuOpen(false);
        else if (bookmarksMenuOpen) setBookmarksMenuOpen(false);
        else if (chaptersMenuOpen) setChaptersMenuOpen(false);
        else if (trackMenuOpen) setTrackMenuOpen(false);
        else if (watchPartyOpen) setWatchPartyOpen(false);
        else handleClose();
      } else if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setTrackMenuOpen(false);
        setChaptersMenuOpen(false);
        setBookmarksMenuOpen(false);
        setSleepMenuOpen(false);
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
      } else if (e.key.toLowerCase() === 'w') {
        e.preventDefault();
        setTrackMenuOpen(false);
        setChaptersMenuOpen(false);
        setBookmarksMenuOpen(false);
        setSleepMenuOpen(false);
        setShortcutsOpen(false);
        setWatchPartyOpen((prev) => !prev);
      } else if (e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setTrackMenuOpen(false);
        setChaptersMenuOpen(false);
        setSleepMenuOpen(false);
        setShortcutsOpen(false);
        setBookmarksMenuOpen((prev) => !prev);
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setTrackMenuOpen(false);
        setBookmarksMenuOpen(false);
        setSleepMenuOpen(false);
        setShortcutsOpen(false);
        setChaptersMenuOpen((prev) => !prev);
      } else if (e.key.toLowerCase() === 'p') {
        e.preventDefault();
        void togglePip();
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
        setChaptersMenuOpen(false);
        setBookmarksMenuOpen(false);
        setSleepMenuOpen(false);
        setTrackMenuOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    adjustVolume,
    bookmarksMenuOpen,
    chaptersMenuOpen,
    handleClose,
    handleSkipMarker,
    seekBy,
    shortcutsOpen,
    showSkipIntro,
    showSkipRecap,
    sleepMenuOpen,
    stepPlaybackRate,
    toggleFullscreen,
    togglePip,
    togglePlay,
    trackMenuOpen,
    watchPartyOpen,
  ]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const vid = videoRef.current;
      if (vid && !vid.paused) void persistProgress(vid.currentTime, true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [persistProgress]);

  const updateAmbientSample = useCallback(() => {
    if (!ambientGlow) return;
    const vid = videoRef.current;
    if (!vid) return;
    if (!sampleCanvasRef.current && typeof document !== 'undefined') {
      sampleCanvasRef.current = document.createElement('canvas');
    }
    const canvas = sampleCanvasRef.current;
    if (!canvas) return;
    const next = sampleVideoAverageColor(vid, canvas);
    if (!next) return;
    setAmbientRgb((prev) => {
      if (
        Math.abs(prev.r - next.r) < 3 &&
        Math.abs(prev.g - next.g) < 3 &&
        Math.abs(prev.b - next.b) < 3
      ) {
        return prev;
      }
      return next;
    });
  }, [ambientGlow]);

  useEffect(() => {
    if (!ambientGlow || !playing) return;
    let rafId = 0;
    let lastSampleAt = 0;
    const tick = (now: number) => {
      if (now - lastSampleAt >= 120) {
        lastSampleAt = now;
        updateAmbientSample();
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [ambientGlow, playing, updateAmbientSample]);

  const subtitleSummaryLabel = activeSubtitleTrack
    ? `${(activeAudioTrack?.code ?? 'en').toUpperCase()} · ${activeSubtitleTrack.code.toUpperCase()}`
    : 'Audio & Subtitles';

  const ambientCssRgb = `${ambientRgb.r}, ${ambientRgb.g}, ${ambientRgb.b}`;

  return (
    <div
      ref={containerRef}
      onMouseMove={scheduleHideControls}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed inset-0 z-50 bg-[#040507] flex flex-col justify-center select-none overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={`Playing ${item.title}${episode ? ` S${episode.seasonNumber} E${episode.episodeNumber}` : ''}`}
    >
      {/* Glowing Ambient Cinema Backdrop matching average color of current frame */}
      {ambientGlow && !streamError && (
        <div
          aria-hidden="true"
          data-testid="player-ambient-backdrop"
          className="pointer-events-none absolute inset-0 z-0 transition-all duration-500 ease-out"
          style={{
            background: `radial-gradient(ellipse 80% 72% at 50% 50%, rgba(${ambientCssRgb}, 0.42) 0%, rgba(${ambientCssRgb}, 0.16) 52%, rgba(4, 5, 7, 0.96) 100%)`,
          }}
        >
          <div
            className="absolute inset-8 sm:inset-16 rounded-full blur-3xl opacity-55 transition-colors duration-500 ease-out"
            style={{
              backgroundColor: `rgba(${ambientCssRgb}, 0.35)`,
            }}
          />
        </div>
      )}
      {/* Top Overlay Header */}
      <div
        className={`absolute top-0 inset-x-0 z-20 px-4 sm:px-6 py-4 sm:py-5 bg-gradient-to-b from-black/85 to-transparent flex items-center justify-between gap-3 transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          onClick={handleClose}
          className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-white hover:text-[#E5E7EB] transition-colors shrink-0"
        >
          <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="hidden sm:inline">Back to KinoVault</span>
          <span className="sm:hidden">Back</span>
        </button>

        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          {queueItems && typeof queueIndex === 'number' && queueItems.length > 1 && (
            <div className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#E50914]/20 border border-[#E50914]/45 text-xs font-medium text-white whitespace-nowrap">
              <ListVideo className="w-3.5 h-3.5 text-[#E50914]" />
              <span className="font-mono-code tabular-nums">
                Queue {queueIndex + 1}/{queueItems.length}
              </span>
              {queueLabel && (
                <span className="text-[#D1D5DB] truncate max-w-[140px]">· {queueLabel}</span>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setTrackMenuOpen(false);
              setChaptersMenuOpen(false);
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
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-black/55 hover:bg-black/80 border border-white/15 text-xs font-medium text-[#E5E7EB] hover:text-white transition-colors whitespace-nowrap"
            >
              <MessageSquareWarning className="w-3.5 h-3.5 text-[#E50914]" />
              <span className="hidden sm:inline">Report Issue</span>
            </button>
          )}

          <div className="text-right min-w-0 hidden sm:block">
            <div className="font-display text-sm sm:text-base font-semibold text-white truncate">
              {item.title}
              {episode ? (
                <span className="text-[#D1D5DB] font-normal text-xs sm:text-sm ml-2">
                  S{episode.seasonNumber} E{episode.episodeNumber} · {episode.title}
                </span>
              ) : null}
            </div>
            <div className="text-xs text-[#9CA3AF] inline-flex items-center gap-1.5 justify-end">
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
      <div
        ref={videoStageRef}
        className={`relative z-10 w-full h-full flex items-center justify-center ${
          ambientGlow && !isFullscreen ? 'p-4 sm:p-10 md:p-14' : ''
        }`}
        onPointerDown={handleStagePointerDown}
        onPointerUp={endHoldSpeed}
        onPointerCancel={endHoldSpeed}
        onPointerLeave={endHoldSpeed}
        onClick={handleStageClick}
      >
        {streamUrl ? (
          <div
            className={`relative flex items-center justify-center transition-all duration-500 ease-out ${
              ambientGlow && !isFullscreen
                ? 'w-full max-w-6xl max-h-[82vh] aspect-video rounded-xl overflow-hidden bg-black'
                : 'w-full h-full max-h-screen'
            }`}
            style={
              ambientGlow && !streamError
                ? {
                    boxShadow: `0 0 110px 26px rgba(${ambientCssRgb}, 0.48), 0 0 36px 4px rgba(${ambientCssRgb}, 0.3)`,
                  }
                : undefined
            }
          >
            <video
              ref={videoRef}
              src={streamUrl}
              poster={posterUrl}
              playsInline
              autoPlay={!dailyLimitReached}
              controlsList="nodownload"
              onContextMenu={(e) => e.preventDefault()}
              className="w-full h-full object-contain transition-[filter] duration-300"
              style={{ filter: getCinemaPresetFilter(cinemaPreset) }}
              onLoadedMetadata={(e) => {
                const vid = e.currentTarget;
                if (vid.duration && Number.isFinite(vid.duration)) setDuration(vid.duration);
                if (startPosition > 0 && startPosition < (vid.duration || duration) - 1) {
                  vid.currentTime = startPosition;
                }
                vid.volume = volume;
                vid.muted = muted;
                vid.playbackRate = playbackRate;
                syncAudioBoost(audioBoost);
                if (pendingRemoteSyncRef.current) {
                  applyRemotePlayback(pendingRemoteSyncRef.current);
                }
              }}
              onLoadedData={() => updateAmbientSample()}
              onSeeked={() => updateAmbientSample()}
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                if (loopA !== null && loopB !== null && t >= loopB) {
                  e.currentTarget.currentTime = loopA;
                  setCurrentTime(loopA);
                  updateAmbientSample();
                  return;
                }
                setCurrentTime(t);
                updateAmbientSample();
              }}
              onPlay={() => {
                lastProgressTickRef.current = Date.now();
                setPlaying(true);
                setUpNextCountdown(null);
                scheduleHideControls();
                updateAmbientSample();
                syncAudioBoost(audioBoost);
              }}
              onPause={() => {
                setPlaying(false);
                setControlsVisible(true);
                updateAmbientSample();
              }}
              onEnded={() => {
                setPlaying(false);
                setControlsVisible(true);
                void persistProgress(duration, true);
                if (sleepTimerMode === 'end') {
                  setSleepTimerMode('off');
                  setSleepRemainingSec(null);
                  setSleepPausedVisible(true);
                  return;
                }
                if (!watchPartyCode && autoPlayNext && upNextTarget) setUpNextCountdown(10);
              }}
              onError={() => setStreamError('Stream license expired or unauthorized for this profile.')}
            >
              {activeSubtitleTrack && (
                <track
                  key={`${item.id}-${episode?.id ?? 'main'}-${activeSubtitleTrack.code}`}
                  kind="subtitles"
                  src={`/api/media/${encodeURIComponent(item.id)}/subtitles/${encodeURIComponent(activeSubtitleTrack.code)}${
                    episode ? `?episodeId=${encodeURIComponent(episode.id)}` : ''
                  }`}
                  srcLang={activeSubtitleTrack.code.split('-')[0] || 'en'}
                  label={activeSubtitleTrack.label}
                />
              )}
            </video>
          </div>
        ) : !streamError && !dailyLimitReached ? (
          <div className="text-xs text-[#9CA3AF]">Verifying stream license...</div>
        ) : null}

        {/* Hold-to-2x Speed HUD */}
        {holdSpeedActive && (
          <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-full bg-black/80 border border-white/25 backdrop-blur-md text-xs font-semibold text-white inline-flex items-center gap-1.5 shadow-xl">
            <Zap className="w-3.5 h-3.5 text-[#E50914] fill-current" />
            <span className="font-mono-code tabular-nums">2x Speed</span>
          </div>
        )}

        {/* Double-Tap ±10s Seek HUD */}
        {seekHud && (
          <div
            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-30 px-4 py-2.5 rounded-2xl bg-black/75 border border-white/20 backdrop-blur-md text-sm font-bold text-white inline-flex items-center gap-2 shadow-2xl ${
              seekHud.side === 'left' ? 'left-10 sm:left-20' : 'right-10 sm:right-20'
            }`}
          >
            {seekHud.side === 'left' ? (
              <Rewind className="w-4 h-4 text-[#E50914]" />
            ) : (
              <FastForward className="w-4 h-4 text-[#E50914]" />
            )}
            <span className="font-mono-code tabular-nums">{seekHud.label}</span>
          </div>
        )}

        {/* Active Subtitle Caption Display (real timed WebVTT cues + user-customized size & opacity) */}
        {activeSubtitleTrack && activeSubtitleCue && !streamError && (
          <div
            aria-live="polite"
            className={`pointer-events-none absolute inset-x-0 z-10 flex justify-center px-4 sm:px-6 transition-all duration-200 ${
              controlsVisible ? 'bottom-32' : 'bottom-10'
            }`}
          >
            <div
              className={`max-w-3xl whitespace-pre-line rounded-md px-4 py-1.5 text-center font-medium text-white shadow-lg border ${getCaptionSizeClass(
                captionStyle.size
              )} ${getCaptionBgClass(captionStyle.bgOpacity)}`}
            >
              {activeSubtitleCue}
            </div>
          </div>
        )}

        <SkipMarkerButton
          showSkipRecap={showSkipRecap}
          showSkipIntro={showSkipIntro}
          controlsVisible={controlsVisible}
          onSkip={handleSkipMarker}
        />

        {watermark && !streamError && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-20 right-6 z-10 font-mono-code text-[11px] text-white/20 tracking-wider"
          >
            {watermark}
          </div>
        )}

        {dailyLimitReached && (
          <div
            className="absolute inset-0 z-30 flex items-center justify-center bg-black/85 px-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="max-w-md bg-[#12141A] border border-[#E50914]/50 rounded-2xl p-6 text-center space-y-4 shadow-2xl">
              <div className="w-11 h-11 rounded-full bg-[#E50914]/15 border border-[#E50914]/40 flex items-center justify-center mx-auto">
                <Clock className="w-5 h-5 text-[#E50914]" />
              </div>
              <h3 className="font-display text-lg font-bold text-white">Daily Screen-Time Limit Reached</h3>
              <p className="text-xs text-[#D1D5DB] leading-relaxed">
                This profile has reached its daily screen-time limit{dailyLimitMinutes ? ` (${dailyLimitMinutes} minutes)` : ''}. Ask the primary household admin to extend or reset today&apos;s limit.
              </p>
              <button
                type="button"
                onClick={handleClose}
                className="px-5 py-2.5 bg-[#E50914] hover:bg-[#C80812] text-white text-xs font-semibold rounded-lg transition-colors"
              >
                Return to Library
              </button>
            </div>
          </div>
        )}

        {streamError && !dailyLimitReached && (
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

        <ShortcutsOverlay
          open={shortcutsOpen}
          playbackRate={playbackRate}
          onClose={() => setShortcutsOpen(false)}
        />

        <UpNextOverlay
          countdown={upNextCountdown}
          target={upNextTarget}
          onPlayNow={() => {
            if (!upNextTarget) return;
            setUpNextCountdown(null);
            upNextTarget.play();
          }}
          onCancel={() => setUpNextCountdown(null)}
        />

        <SleepTimerPausedOverlay
          visible={sleepPausedVisible}
          onResume={() => {
            setSleepPausedVisible(false);
            const vid = videoRef.current;
            if (vid) void vid.play();
          }}
          onClose={handleClose}
        />

        {/* Floating Live Watch Party Reactions */}
        {floatingReactions.length > 0 && !streamError && (
          <div className="pointer-events-none absolute left-5 bottom-28 z-25 flex flex-col gap-1.5 items-start">
            {floatingReactions.map((r) => (
              <div
                key={r.id}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/75 border border-white/15 backdrop-blur-md text-xs text-white shadow-xl animate-pulse"
              >
                <span className="text-base leading-none">{r.emoji}</span>
                <span className="font-semibold text-[#E5E7EB]">{r.profileName}</span>
                {r.message && <span className="text-[#9CA3AF] truncate max-w-[180px]">{r.message}</span>}
              </div>
            ))}
          </div>
        )}

        <WatchPartyDrawer
          open={watchPartyOpen}
          roomCode={watchPartyCode}
          room={watchPartyRoom}
          connected={watchPartyConnected}
          reconnecting={watchPartyReconnecting}
          creating={creatingWatchParty}
          profileId={profileId}
          onStartWatchParty={() => void handleStartWatchParty()}
          onLeaveWatchParty={() => {
            onWatchPartyCodeChange?.(null);
            setWatchPartyOpen(false);
            showToast('Left Watch Party room.', 'info');
          }}
          onEndWatchParty={() => {
            endWatchPartyRoom();
          }}
          onRequestSync={() => {
            requestWatchPartySync();
            showToast('Resynced to Watch Party room.', 'info');
          }}
          onToggleHostLock={(locked) => {
            sendWatchPartyPlayback({ action: 'lock', hostOnlyControl: locked });
          }}
          onSendReaction={(emoji, msg) => {
            sendWatchPartyReaction(emoji, msg);
          }}
          onClose={() => setWatchPartyOpen(false)}
        />
      </div>

      <PlayerControlsBar
        visible={controlsVisible}
        streamUrl={streamUrl}
        playing={playing}
        muted={muted}
        volume={volume}
        audioBoost={audioBoost}
        currentTime={currentTime}
        duration={duration}
        playbackRate={playbackRate}
        isFullscreen={isFullscreen}
        isPip={isPip}
        pipSupported={pipSupported}
        chapters={chapters}
        bookmarks={bookmarks}
        activeChapter={activeChapter}
        chaptersMenuOpen={chaptersMenuOpen}
        bookmarksMenuOpen={bookmarksMenuOpen}
        sleepMenuOpen={sleepMenuOpen}
        sleepTimerMode={sleepTimerMode}
        sleepRemainingSec={sleepRemainingSec}
        trackMenuOpen={trackMenuOpen}
        selectedSubtitleCode={selectedSubtitleCode}
        subtitleSummaryLabel={subtitleSummaryLabel}
        loopA={loopA}
        loopB={loopB}
        watchPartyOpen={watchPartyOpen}
        watchPartyActive={Boolean(watchPartyCode)}
        watchPartyParticipantCount={watchPartyRoom?.participants.length ?? 0}
        menus={
          <>
            <ChaptersMenu
              open={chaptersMenuOpen}
              chapters={chapters}
              activeChapterId={activeChapter?.id ?? null}
              onSelectChapter={(ch) => {
                seekTo(ch.startSec);
                setChaptersMenuOpen(false);
              }}
              onClose={() => setChaptersMenuOpen(false)}
            />
            <PlayerBookmarksMenu
              open={bookmarksMenuOpen}
              currentTime={currentTime}
              bookmarks={bookmarks}
              loading={loadingBookmarks}
              saving={savingBookmark}
              error={bookmarkError}
              onAddBookmark={handleAddBookmark}
              onJumpTo={seekTo}
              onDeleteBookmark={(id) => void handleDeleteBookmark(id)}
              onClose={() => setBookmarksMenuOpen(false)}
            />
            <SleepTimerMenu
              open={sleepMenuOpen}
              mode={sleepTimerMode}
              remainingSeconds={sleepRemainingSec}
              onSelectMode={handleSelectSleepMode}
              onClose={() => setSleepMenuOpen(false)}
            />
            <AudioSubtitlesMenu
              open={trackMenuOpen}
              audioTracks={audioTracks}
              subtitleTracks={subtitleTracks}
              activeAudioCode={activeAudioTrack?.code ?? 'en'}
              selectedSubtitleCode={selectedSubtitleCode}
              subtitleOffsetSec={subtitleOffsetSec}
              captionStyle={captionStyle}
              audioBoost={audioBoost}
              cinemaPreset={cinemaPreset}
              autoPlayNext={autoPlayNext}
              ambientGlow={ambientGlow}
              onToggleAutoPlayNext={() => {
                setAutoPlayNext((prev) => {
                  const next = !prev;
                  saveAutoPlayNext(next);
                  return next;
                });
                scheduleHideControls();
              }}
              onToggleAmbientGlow={() => {
                setAmbientGlow((prev) => {
                  const next = !prev;
                  saveAmbientGlow(next);
                  return next;
                });
                scheduleHideControls();
              }}
              onSelectAudio={(code) => {
                setSelectedAudioCode(code);
                scheduleHideControls();
              }}
              onSelectSubtitle={(code) => {
                setSelectedSubtitleCode(code);
                scheduleHideControls();
              }}
              onChangeSubtitleOffset={(next) => {
                setSubtitleOffsetSec(next);
                scheduleHideControls();
              }}
              onChangeCaptionStyle={(next) => {
                setCaptionStyle(next);
                scheduleHideControls();
              }}
              onChangeAudioBoost={(next) => {
                setAudioBoost(next);
                syncAudioBoost(next);
                scheduleHideControls();
              }}
              onChangeCinemaPreset={(next) => {
                setCinemaPreset(next);
                scheduleHideControls();
              }}
              onClose={() => setTrackMenuOpen(false)}
            />
          </>
        }
        onTogglePlay={togglePlay}
        onSeekTo={seekTo}
        onSeekBy={seekBy}
        onToggleMute={() => {
          const next = !muted;
          setMuted(next);
          if (videoRef.current) videoRef.current.muted = next;
        }}
        onVolumeChange={(v) => {
          setVolume(v);
          setMuted(v === 0);
          if (videoRef.current) {
            videoRef.current.volume = v;
            videoRef.current.muted = v === 0;
          }
        }}
        onToggleChaptersMenu={() => {
          setShortcutsOpen(false);
          setTrackMenuOpen(false);
          setBookmarksMenuOpen(false);
          setSleepMenuOpen(false);
          setChaptersMenuOpen((prev) => !prev);
          scheduleHideControls();
        }}
        onToggleBookmarksMenu={() => {
          setShortcutsOpen(false);
          setTrackMenuOpen(false);
          setChaptersMenuOpen(false);
          setSleepMenuOpen(false);
          setBookmarksMenuOpen((prev) => !prev);
          scheduleHideControls();
        }}
        onToggleSleepMenu={() => {
          setShortcutsOpen(false);
          setTrackMenuOpen(false);
          setChaptersMenuOpen(false);
          setBookmarksMenuOpen(false);
          setSleepMenuOpen((prev) => !prev);
          scheduleHideControls();
        }}
        onToggleTrackMenu={() => {
          setShortcutsOpen(false);
          setChaptersMenuOpen(false);
          setBookmarksMenuOpen(false);
          setSleepMenuOpen(false);
          setTrackMenuOpen((prev) => !prev);
          scheduleHideControls();
        }}
        onToggleWatchParty={() => {
          setShortcutsOpen(false);
          setTrackMenuOpen(false);
          setChaptersMenuOpen(false);
          setBookmarksMenuOpen(false);
          setSleepMenuOpen(false);
          setWatchPartyOpen((prev) => !prev);
          scheduleHideControls();
        }}
        onSetLoopA={handleSetLoopA}
        onSetLoopB={handleSetLoopB}
        onClearLoop={handleClearLoop}
        onCyclePlaybackRate={() => {
          if (isWatchPartyLocked) {
            showToast('Host-only playback control is enabled for this Watch Party.', 'info');
            return;
          }
          const idx = PLAYBACK_RATES.indexOf(playbackRate);
          const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
          setPlaybackRate(next);
          if (videoRef.current) videoRef.current.playbackRate = next;
          if (watchPartyCode && !isRemoteSyncRef.current) {
            sendWatchPartyPlayback({ action: 'rate', playbackRate: next });
          }
        }}
        onTogglePip={() => void togglePip()}
        onToggleFullscreen={() => void toggleFullscreen()}
      />
    </div>
  );
}
