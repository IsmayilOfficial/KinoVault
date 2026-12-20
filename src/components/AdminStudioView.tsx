import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  Eye,
  Film,
  History,
  ImageOff,
  ImagePlus,
  LifeBuoy,
  Loader2,
  MessageSquareReply,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ApiError, apiRequest, apiUploadBinary } from '../lib/api';
import type {
  AdminMediaItemSummary,
  AdminMediaOverviewResponse,
  AudioTrackOption,
  IssueCategory,
  IssueStatus,
  MaturityRating,
  MediaActivityAction,
  MediaActivityCounts,
  MediaActivityItem,
  MediaActivityResponse,
  MediaItem,
  MediaType,
  ReleaseStatus,
  SubtitleTrackOption,
  UserIssueItem,
  UserIssuesResponse,
} from '../types';

interface IssueCountsSummary {
  open: number;
  inProgress: number;
  resolved: number;
  total: number;
}

interface AdminStudioViewProps {
  onCatalogChanged: () => Promise<void>;
  onPlayMedia: (item: MediaItem) => void;
  openIssuesNonce?: number;
  externalIssueCounts?: IssueCountsSummary;
  onIssueCountsChanged?: (counts: IssueCountsSummary) => void;
}

type AdminTab = 'library' | 'issues' | 'activity';
type IssueFilterStatus = 'all' | IssueStatus;
type ActivityFilterAction = 'all' | MediaActivityAction;

const ACTIVITY_FILTER_OPTIONS: { id: ActivityFilterAction; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'added', label: 'Added' },
  { id: 'updated', label: 'Updated' },
  { id: 'image_changed', label: 'Image Changed' },
  { id: 'video_uploaded', label: 'Video Uploaded' },
  { id: 'deleted', label: 'Deleted' },
];

const EMPTY_ACTIVITY_COUNTS: MediaActivityCounts = {
  all: 0,
  added: 0,
  updated: 0,
  deleted: 0,
  image_changed: 0,
  video_uploaded: 0,
};

function formatActivityAction(action: MediaActivityAction): string {
  switch (action) {
    case 'added':
      return 'Added';
    case 'updated':
      return 'Updated';
    case 'image_changed':
      return 'Image Changed';
    case 'video_uploaded':
      return 'Video Uploaded';
    case 'deleted':
      return 'Deleted';
  }
}

function activityActionClasses(action: MediaActivityAction): string {
  switch (action) {
    case 'added':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';
    case 'updated':
      return 'bg-sky-500/15 text-sky-200 border-sky-400/35';
    case 'image_changed':
    case 'video_uploaded':
      return 'bg-amber-500/15 text-amber-200 border-amber-400/35';
    case 'deleted':
      return 'bg-[#E50914]/15 text-[#FCA5A5] border-[#E50914]/40';
  }
}

function ActivityCoverThumb({ url, label }: { url: string; label: string }) {
  const [failed, setFailed] = useState(false);
  const parsed = parseCoverPreviewUrl(url);
  if (parsed.status !== 'valid' || !parsed.src || failed) {
    return (
      <div className="w-28 aspect-video rounded-md bg-[#0B0D12] border border-white/10 flex flex-col items-center justify-center gap-0.5 text-[10px] text-[#9CA3AF] shrink-0">
        <ImageOff className="w-3.5 h-3.5 text-[#6B7280]" aria-hidden="true" />
        <span>{label}</span>
      </div>
    );
  }
  return (
    <div className="relative w-28 aspect-video rounded-md overflow-hidden bg-[#0B0D12] border border-white/10 shrink-0">
      <img
        src={parsed.src}
        alt={`${label} cover artwork`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-medium text-[#E5E7EB]">
        {label}
      </span>
    </div>
  );
}

const ISSUE_CATEGORY_LABELS: Record<IssueCategory, string> = {
  playback: 'Playback & Video',
  subtitles_audio: 'Subtitles & Audio',
  catalog: 'Catalog & Artwork',
  account: 'Profile & Account',
  feedback: 'General Feedback',
};

function formatIssueStatus(status: IssueStatus): string {
  if (status === 'resolved') return 'Resolved';
  if (status === 'in_progress') return 'In Progress';
  return 'Open';
}

function issueStatusClasses(status: IssueStatus): string {
  if (status === 'resolved') {
    return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';
  }
  if (status === 'in_progress') {
    return 'bg-amber-500/15 text-amber-200 border-amber-400/35';
  }
  return 'bg-[#E50914]/15 text-[#FCA5A5] border-[#E50914]/40';
}

function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const AUDIO_LANGUAGE_PRESETS: AudioTrackOption[] = [
  { code: 'en', label: 'English [Original]', channelFormat: 'Dolby Atmos' },
  { code: 'es', label: 'Español', channelFormat: '5.1 Surround' },
  { code: 'fr', label: 'Français', channelFormat: '5.1 Surround' },
  { code: 'de', label: 'Deutsch', channelFormat: '5.1 Surround' },
  { code: 'ja', label: '日本語', channelFormat: '5.1 Surround' },
];

const SUBTITLE_PRESETS: SubtitleTrackOption[] = [
  { code: 'en-cc', label: 'English [CC]' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'ja', label: '日本語' },
];

function formatDurationHuman(seconds: number): string {
  const s = Math.max(1, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const trimmed = query.trim();
  if (!trimmed || !text) {
    return <>{text}</>;
  }

  const terms = Array.from(
    new Set(
      trimmed
        .split(/\s+/)
        .map((t) => t.trim())
        .filter(Boolean)
    )
  ).sort((a, b) => b.length - a.length);

  if (terms.length === 0) {
    return <>{text}</>;
  }

  const pattern = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
  const parts = text.split(pattern);
  const lowerTerms = new Set(terms.map((t) => t.toLowerCase()));

  return (
    <>
      {parts.map((part, idx) => {
        if (!part) return null;
        if (lowerTerms.has(part.toLowerCase())) {
          return (
            <mark
              key={idx}
              className="bg-[#E50914]/35 text-white border-b-2 border-[#E50914] rounded-[2px] px-0.5 font-semibold"
            >
              {part}
            </mark>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </>
  );
}

function parseCoverPreviewUrl(raw: string): {
  status: 'empty' | 'invalid' | 'valid';
  src: string | null;
  reason?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { status: 'empty', src: null };
  }
  if (trimmed.length > 512 || /[\u0000-\u001F\u007F\s<>"']/.test(trimmed)) {
    return { status: 'invalid', src: null, reason: 'URL contains whitespace or unsupported characters.' };
  }
  if (
    (trimmed.startsWith('/src/assets/images/') || trimmed.startsWith('/api/covers/')) &&
    !trimmed.includes('..') &&
    !trimmed.startsWith('//')
  ) {
    return { status: 'valid', src: trimmed };
  }
  if (!trimmed.startsWith('https://')) {
    return {
      status: 'invalid',
      src: null,
      reason: 'Use a secure https:// image URL or a local studio cover path.',
    };
  }
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return { status: 'invalid', src: null, reason: 'Invalid https:// URL format.' };
    }
    if (
      !host ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      !host.includes('.')
    ) {
      return { status: 'invalid', src: null, reason: 'Public https:// hostname required.' };
    }
    return { status: 'valid', src: parsed.toString() };
  } catch {
    return { status: 'invalid', src: null, reason: 'Enter a complete, valid https:// image URL.' };
  }
}

export function AdminStudioView({
  onCatalogChanged,
  onPlayMedia,
  openIssuesNonce = 0,
  externalIssueCounts,
  onIssueCountsChanged,
}: AdminStudioViewProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>(openIssuesNonce > 0 ? 'issues' : 'library');
  const [librarySearch, setLibrarySearch] = useState('');
  const [libraryScope, setLibraryScope] = useState<'all' | 'custom'>('all');
  const [overview, setOverview] = useState<AdminMediaOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [coverPreviewStatus, setCoverPreviewStatus] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  const [coverDimensions, setCoverDimensions] = useState<{ width: number; height: number } | null>(null);
  const coverImgRef = useRef<HTMLImageElement | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Issues & Feedback Resolution State
  const [issues, setIssues] = useState<UserIssueItem[]>([]);
  const [issueCounts, setIssueCounts] = useState<IssueCountsSummary>(
    externalIssueCounts ?? { open: 0, inProgress: 0, resolved: 0, total: 0 }
  );
  const [issuesLoading, setIssuesLoading] = useState(false);
  const [issueFilter, setIssueFilter] = useState<IssueFilterStatus>('all');
  const [issueSearch, setIssueSearch] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busyIssueId, setBusyIssueId] = useState<string | null>(null);

  // Activity Log State
  const [activityEntries, setActivityEntries] = useState<MediaActivityItem[]>([]);
  const [activityCounts, setActivityCounts] = useState<MediaActivityCounts>(EMPTY_ACTIVITY_COUNTS);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState('');
  const [activityFilter, setActivityFilter] = useState<ActivityFilterAction>('all');
  const [activitySearch, setActivitySearch] = useState('');
  const [copiedAccountKey, setCopiedAccountKey] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [mediaType, setMediaType] = useState<MediaType>('movie');
  const [seasonsLabel, setSeasonsLabel] = useState('1 Season · 6 Episodes');
  const [tagline, setTagline] = useState('');
  const [synopsis, setSynopsis] = useState('');
  const [explanation, setExplanation] = useState('');
  const [director, setDirector] = useState('');
  const [castInput, setCastInput] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [country, setCountry] = useState('United States');
  const [durationLabel, setDurationLabel] = useState('24s');
  const [durationSeconds, setDurationSeconds] = useState('24');
  const [maturityRating, setMaturityRating] = useState<MaturityRating>('PG-13');
  const [selectedGenres, setSelectedGenres] = useState<string[]>(['Drama']);
  const [quality, setQuality] = useState<'4K HDR' | '1080p HD'>('4K HDR');
  const [audio, setAudio] = useState<'Dolby Atmos' | '5.1 Surround'>('Dolby Atmos');
  const [selectedAudioCodes, setSelectedAudioCodes] = useState<string[]>(['en', 'es']);
  const [selectedSubCodes, setSelectedSubCodes] = useState<string[]>(['en-cc', 'es']);
  const [backdropUrl, setBackdropUrl] = useState('');
  const [mediaFilename, setMediaFilename] = useState('');
  const [isUpcoming, setIsUpcoming] = useState(false);
  const [releaseDateLabel, setReleaseDateLabel] = useState('Dec 20');
  const [releaseStatus, setReleaseStatus] = useState<ReleaseStatus | ''>('');
  const [featured, setFeatured] = useState(false);
  const [highPopularity, setHighPopularity] = useState(true);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<AdminMediaOverviewResponse>('/api/admin/media');
      setOverview(res);
      setBackdropUrl((prev) => prev || res.curatedBackdrops[0]?.url || '');
      setMediaFilename((prev) => prev || res.studioVideos[0] || '');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load Admin Studio catalog.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadIssues = useCallback(
    async (status: IssueFilterStatus = issueFilter, q: string = issueSearch) => {
      setIssuesLoading(true);
      try {
        const params = new URLSearchParams();
        if (status !== 'all') params.set('status', status);
        if (q.trim()) params.set('q', q.trim());
        const query = params.toString();
        const res = await apiRequest<UserIssuesResponse>(`/api/admin/issues${query ? `?${query}` : ''}`);
        setIssues(res.issues);
        setIssueCounts(res.counts);
        onIssueCountsChanged?.(res.counts);
        setReplyDrafts((prev) => {
          const next = { ...prev };
          for (const item of res.issues) {
            if (next[item.id] === undefined) {
              next[item.id] = item.adminReply || '';
            }
          }
          return next;
        });
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Unable to load user issue reports.');
      } finally {
        setIssuesLoading(false);
      }
    },
    [issueFilter, issueSearch, onIssueCountsChanged]
  );

  const loadActivity = useCallback(
    async (action: ActivityFilterAction = activityFilter, q: string = activitySearch) => {
      setActivityLoading(true);
      setActivityError('');
      try {
        const params = new URLSearchParams();
        if (action !== 'all') params.set('action', action);
        if (q.trim()) params.set('q', q.trim());
        const query = params.toString();
        const res = await apiRequest<MediaActivityResponse>(`/api/admin/activity${query ? `?${query}` : ''}`);
        setActivityEntries(res.entries);
        setActivityCounts(res.counts);
      } catch (err) {
        setActivityError(err instanceof ApiError ? err.message : 'Unable to load library activity log.');
      } finally {
        setActivityLoading(false);
      }
    },
    [activityFilter, activitySearch]
  );

  useEffect(() => {
    void loadOverview();
    void loadIssues('all', '');
    void loadActivity('all', '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadOverview]);

  useEffect(() => {
    if (activeTab !== 'activity') return;
    const timer = window.setTimeout(() => {
      void loadActivity(activityFilter, activitySearch);
    }, 180);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activityFilter, activitySearch, activeTab]);

  useEffect(() => {
    if (openIssuesNonce > 0) {
      setActiveTab('issues');
      void loadIssues(issueFilter, issueSearch);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openIssuesNonce]);

  useEffect(() => {
    if (!externalIssueCounts) return;
    const changed =
      externalIssueCounts.open !== issueCounts.open ||
      externalIssueCounts.inProgress !== issueCounts.inProgress ||
      externalIssueCounts.resolved !== issueCounts.resolved ||
      externalIssueCounts.total !== issueCounts.total;
    if (!changed) return;
    setIssueCounts(externalIssueCounts);
    if (activeTab === 'issues') {
      void loadIssues(issueFilter, issueSearch);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalIssueCounts]);

  const parsedCoverPreview = parseCoverPreviewUrl(backdropUrl);
  const validCoverSrc = parsedCoverPreview.status === 'valid' ? parsedCoverPreview.src : null;

  useEffect(() => {
    setCoverDimensions(null);
    if (!validCoverSrc) {
      setCoverPreviewStatus('idle');
      return;
    }
    const imgEl = coverImgRef.current;
    if (imgEl && imgEl.complete) {
      if (imgEl.naturalWidth > 0) {
        setCoverPreviewStatus('loaded');
        setCoverDimensions({ width: imgEl.naturalWidth, height: imgEl.naturalHeight });
      } else {
        setCoverPreviewStatus('error');
      }
      return;
    }
    setCoverPreviewStatus('loading');
  }, [validCoverSrc]);

  function resetForm(data: AdminMediaOverviewResponse | null = overview) {
    setEditingId(null);
    setTitle('');
    setMediaType('movie');
    setSeasonsLabel('1 Season · 6 Episodes');
    setTagline('');
    setSynopsis('');
    setExplanation('');
    setDirector('');
    setCastInput('');
    setYear(String(new Date().getFullYear()));
    setCountry('United States');
    setDurationLabel('24s');
    setDurationSeconds('24');
    setMaturityRating('PG-13');
    setSelectedGenres(['Drama']);
    setQuality('4K HDR');
    setAudio('Dolby Atmos');
    setSelectedAudioCodes(['en', 'es']);
    setSelectedSubCodes(['en-cc', 'es']);
    setBackdropUrl(data?.curatedBackdrops[0]?.url || '');
    setMediaFilename(data?.studioVideos[0] || '');
    setIsUpcoming(false);
    setReleaseDateLabel('Dec 20');
    setReleaseStatus('');
    setFeatured(false);
    setHighPopularity(true);
  }

  function startEditing(item: AdminMediaItemSummary) {
    setEditingId(item.id);
    setTitle(item.title);
    setMediaType(item.mediaType);
    setSeasonsLabel(item.seasonsLabel || '1 Season');
    setTagline(item.tagline);
    setSynopsis(item.synopsis);
    setExplanation(item.explanation || '');
    setDirector(item.director);
    setCastInput(item.cast.join(', '));
    setYear(String(item.year));
    setCountry(item.country || 'United States');
    setDurationLabel(item.durationLabel);
    setDurationSeconds(String(item.durationSeconds || 24));
    setMaturityRating(item.maturityRating);
    setSelectedGenres(item.genres.length > 0 ? item.genres : ['Drama']);
    setQuality(item.quality);
    setAudio(item.audio);
    setSelectedAudioCodes(item.audioTracks.map((t) => t.code));
    setSelectedSubCodes(item.subtitleTracks.map((t) => t.code));
    setBackdropUrl(item.backdropUrl);
    setMediaFilename(item.mediaFilename || overview?.studioVideos[0] || '');
    setIsUpcoming(item.isUpcoming);
    setReleaseDateLabel(item.releaseDateLabel || 'Coming Soon');
    setReleaseStatus(item.releaseStatus ?? '');
    setFeatured(item.featured);
    setHighPopularity(item.popularityScore >= 85);
    setError('');
    setSuccess('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleVideoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setSuccess('');

    if (!['video/mp4', 'video/webm'].includes(file.type)) {
      setError('Please select an MP4 or WebM video file.');
      return;
    }

    // Read natural video duration locally before uploading
    const probeUrl = URL.createObjectURL(file);
    const probeVideo = document.createElement('video');
    probeVideo.preload = 'metadata';
    probeVideo.src = probeUrl;
    probeVideo.onloadedmetadata = () => {
      if (Number.isFinite(probeVideo.duration) && probeVideo.duration >= 5) {
        const secs = Math.round(probeVideo.duration);
        setDurationSeconds(String(secs));
        setDurationLabel(formatDurationHuman(secs));
      }
      URL.revokeObjectURL(probeUrl);
    };
    probeVideo.onerror = () => URL.revokeObjectURL(probeUrl);

    setUploadingVideo(true);
    try {
      const res = await apiUploadBinary<{ mediaFilename: string; sizeBytes: number }>(
        '/api/admin/media/upload',
        file
      );
      setMediaFilename(res.mediaFilename);
      setIsUpcoming(false);
      setSuccess(`Uploaded "${file.name}" (${Math.round(res.sizeBytes / 1024)} KB) cleanly.`);
      void loadActivity(activityFilter, activitySearch);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Video upload failed.');
    } finally {
      setUploadingVideo(false);
    }
  }

  async function handleCoverUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setSuccess('');

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please select a JPEG, PNG, or WebP cover artwork image.');
      return;
    }

    setUploadingCover(true);
    try {
      const res = await apiUploadBinary<{ backdropUrl: string }>('/api/admin/media/upload-cover', file);
      setBackdropUrl(res.backdropUrl);
      setSuccess(`Cover artwork "${file.name}" uploaded.`);
      void loadActivity(activityFilter, activitySearch);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Cover artwork upload failed.');
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);

    const audioTracks = AUDIO_LANGUAGE_PRESETS.filter((t) => selectedAudioCodes.includes(t.code)).map((t, idx) =>
      idx === 0 ? { ...t, channelFormat: audio } : t
    );
    const subtitleTracks = SUBTITLE_PRESETS.filter((t) => selectedSubCodes.includes(t.code));

    const payload = {
      title,
      mediaType,
      seasonsLabel: mediaType === 'show' ? seasonsLabel : undefined,
      tagline,
      synopsis,
      explanation,
      director,
      cast: castInput,
      year: Number(year) || new Date().getFullYear(),
      country: country.trim() || 'United States',
      durationLabel,
      durationSeconds: Number(durationSeconds) || 24,
      maturityRating,
      genres: selectedGenres.length > 0 ? selectedGenres : ['Drama'],
      quality,
      audio,
      audioTracks: audioTracks.length > 0 ? audioTracks : [AUDIO_LANGUAGE_PRESETS[0]],
      subtitleTracks: subtitleTracks.length > 0 ? subtitleTracks : [SUBTITLE_PRESETS[0]],
      backdropUrl: backdropUrl.trim(),
      mediaFilename: isUpcoming ? undefined : mediaFilename,
      isUpcoming,
      releaseDateLabel: isUpcoming ? releaseDateLabel : undefined,
      releaseStatus: isUpcoming ? 'announcement' : releaseStatus || null,
      featured: isUpcoming ? false : featured,
      popularityScore: highPopularity ? 93 : 76,
    };

    try {
      if (editingId) {
        await apiRequest(`/api/admin/media/${encodeURIComponent(editingId)}`, {
          method: 'PATCH',
          body: payload,
        });
        setSuccess(`Updated "${title}" in KinoVault.`);
      } else {
        await apiRequest('/api/admin/media', {
          method: 'POST',
          body: payload,
        });
        setSuccess(`Published "${title}" to KinoVault.`);
      }
      resetForm();
      await Promise.all([loadOverview(), onCatalogChanged(), loadActivity(activityFilter, activitySearch)]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save video.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item: AdminMediaItemSummary) {
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/api/admin/media/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
      if (editingId === item.id) {
        resetForm();
      }
      setSuccess(`Removed "${item.title}" from the catalog.`);
      await Promise.all([loadOverview(), onCatalogChanged(), loadActivity(activityFilter, activitySearch)]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete title.');
    }
  }

  async function handleCopyAccountId(entryId: string, accountId: string) {
    try {
      await navigator.clipboard.writeText(accountId);
      setCopiedAccountKey(entryId);
      window.setTimeout(() => {
        setCopiedAccountKey((prev) => (prev === entryId ? null : prev));
      }, 1800);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
  }

  async function handleUpdateIssue(issue: UserIssueItem, nextStatus: IssueStatus) {
    setError('');
    setSuccess('');
    setBusyIssueId(issue.id);
    try {
      const replyText = replyDrafts[issue.id] ?? issue.adminReply ?? '';
      await apiRequest<{ issue: UserIssueItem }>(`/api/admin/issues/${encodeURIComponent(issue.id)}`, {
        method: 'PATCH',
        body: {
          status: nextStatus,
          adminReply: replyText,
        },
      });
      setSuccess(`Updated "${issue.subject}" (${formatIssueStatus(nextStatus)}).`);
      await loadIssues(issueFilter, issueSearch);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update issue ticket.');
    } finally {
      setBusyIssueId(null);
    }
  }

  async function handleDeleteIssue(issue: UserIssueItem) {
    setError('');
    setSuccess('');
    setBusyIssueId(issue.id);
    try {
      await apiRequest(`/api/admin/issues/${encodeURIComponent(issue.id)}`, { method: 'DELETE' });
      setSuccess(`Deleted ticket "${issue.subject}".`);
      await loadIssues(issueFilter, issueSearch);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete issue ticket.');
    } finally {
      setBusyIssueId(null);
    }
  }

  function toggleGenre(genre: string) {
    setSelectedGenres((prev) =>
      prev.includes(genre) ? (prev.length > 1 ? prev.filter((g) => g !== genre) : prev) : [...prev, genre]
    );
  }

  function toggleAudioCode(code: string) {
    setSelectedAudioCodes((prev) =>
      prev.includes(code) ? (prev.length > 1 ? prev.filter((c) => c !== code) : prev) : [...prev, code]
    );
  }

  function toggleSubCode(code: string) {
    setSelectedSubCodes((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  }

  if (loading && !overview) {
    return (
      <div className="max-w-[1440px] mx-auto px-6 sm:px-10 pt-28 pb-20 text-sm text-[#9CA3AF]">
        Loading Admin Studio...
      </div>
    );
  }

  const customItems = (overview?.items ?? []).filter((item) => item.isCustom);
  const builtInCount = (overview?.items ?? []).filter((item) => !item.isCustom).length;
  const isCuratedBackdrop = (overview?.curatedBackdrops ?? []).some((b) => b.url === backdropUrl);

  const searchTokens = librarySearch
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const baseLibraryItems =
    libraryScope === 'custom'
      ? customItems
      : [...customItems, ...(overview?.items ?? []).filter((item) => !item.isCustom)];
  const filteredLibraryItems =
    searchTokens.length === 0
      ? baseLibraryItems
      : baseLibraryItems.filter((item) => {
          const searchable = `${item.title} ${item.director} ${item.genres.join(' ')}`.toLowerCase();
          return searchTokens.every((token) => searchable.includes(token));
        });

  return (
    <section className="max-w-[1440px] mx-auto px-6 sm:px-10 pt-28 pb-20 space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-[#E50914] mb-2">
            <Film className="w-4 h-4" />
            Admin Studio CMS
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-white mb-1.5 [text-wrap:balance]">
            {activeTab === 'library'
              ? 'Upload Videos, Cover Artwork & Metadata'
              : activeTab === 'issues'
                ? 'Resolve Viewer Issues & Feedback'
                : 'Library Activity Log'}
          </h1>
          <p className="text-sm text-[#9CA3AF]">
            {activeTab === 'library'
              ? 'Publish films or series with video explanations, https:// cover URLs or uploads, audio languages, subtitles, and maturity classifications.'
              : activeTab === 'issues'
                ? 'Review playback reports, subtitle requests, and viewer questions from household profiles and post official replies.'
                : 'Audit every metadata update, cover image swap, video upload, publication, and deletion with timestamps and administrator account IDs.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="tablist"
            aria-label="Admin Studio workspace"
            className="inline-flex items-center gap-1 p-1 bg-[#12141A] border border-white/10 rounded-xl overflow-x-auto max-w-full"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'library'}
              onClick={() => setActiveTab('library')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'library'
                  ? 'bg-white text-[#08090B]'
                  : 'text-[#D1D5DB] hover:text-white hover:bg-white/5'
              }`}
            >
              <Film className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Media Library</span>
              <span className="font-mono-code tabular-nums text-[11px] opacity-80">
                ({customItems.length}/{builtInCount + customItems.length})
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'issues'}
              onClick={() => {
                setActiveTab('issues');
                void loadIssues(issueFilter, issueSearch);
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'issues'
                  ? 'bg-white text-[#08090B]'
                  : 'text-[#D1D5DB] hover:text-white hover:bg-white/5'
              }`}
            >
              <LifeBuoy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>User Issues &amp; Feedback</span>
              {issueCounts.open > 0 ? (
                <span
                  aria-label={`${issueCounts.open} new open issue${issueCounts.open === 1 ? '' : 's'}`}
                  className={`font-mono-code tabular-nums text-[11px] px-1.5 py-0.5 rounded ${
                    activeTab === 'issues'
                      ? 'bg-[#E50914] text-white'
                      : 'bg-[#E50914]/25 text-[#FCA5A5]'
                  }`}
                >
                  {issueCounts.open} new
                </span>
              ) : issueCounts.inProgress > 0 ? (
                <span
                  aria-label={`${issueCounts.inProgress} in progress`}
                  className={`font-mono-code tabular-nums text-[11px] px-1.5 py-0.5 rounded ${
                    activeTab === 'issues'
                      ? 'bg-amber-500 text-[#08090B]'
                      : 'bg-amber-500/20 text-amber-200'
                  }`}
                >
                  {issueCounts.inProgress} active
                </span>
              ) : (
                <span className="font-mono-code tabular-nums text-[11px] opacity-70">
                  ({issueCounts.total})
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'activity'}
              onClick={() => {
                setActiveTab('activity');
                void loadActivity(activityFilter, activitySearch);
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'activity'
                  ? 'bg-white text-[#08090B]'
                  : 'text-[#D1D5DB] hover:text-white hover:bg-white/5'
              }`}
            >
              <History className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Activity Log</span>
              <span className="font-mono-code tabular-nums text-[11px] opacity-80">
                ({activityCounts.all})
              </span>
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="bg-[#E50914]/15 border border-[#E50914]/45 rounded-xl px-4 py-3 text-sm text-[#FCA5A5]">
          {error}
        </div>
      )}
      {success && (
        <div role="status" className="bg-emerald-500/15 border border-emerald-500/40 rounded-xl px-4 py-3 text-sm text-emerald-300">
          {success}
        </div>
      )}

      {activeTab === 'library' ? (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Publish / Edit Video Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-[#12141A] border border-white/10 rounded-2xl p-6 sm:p-7 space-y-6"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white">
              {editingId ? 'Edit Published Video' : 'Add New Video Title'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={() => resetForm()}
                className="text-xs text-[#9CA3AF] hover:text-white underline"
              >
                Cancel Edit
              </button>
            )}
          </div>

          {/* Video Upload / Stream Source */}
          <div className="bg-[#0B0D12] border border-white/10 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-white">Video Stream File</div>
                <div className="text-[11px] text-[#9CA3AF]">
                  Upload an MP4/WebM (max 50MB) or select an existing encrypted studio stream.
                </div>
              </div>
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-white text-xs font-semibold cursor-pointer transition-colors">
                {uploadingVideo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                <span>{uploadingVideo ? 'Uploading...' : 'Upload MP4 / WebM'}</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm"
                  onChange={handleVideoUpload}
                  disabled={uploadingVideo}
                  className="hidden"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">Active Stream File</label>
                <select
                  value={mediaFilename}
                  onChange={(e) => setMediaFilename(e.target.value)}
                  disabled={isUpcoming}
                  className="w-full bg-[#12141A] border border-white/15 rounded-lg px-3 py-2 text-xs text-white disabled:opacity-50"
                >
                  {mediaFilename && mediaFilename.startsWith('custom-') && (
                    <option value={mediaFilename}>Uploaded: {mediaFilename}</option>
                  )}
                  {(overview?.studioVideos ?? []).map((f) => (
                    <option key={f} value={f}>
                      Studio Stream: {f}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end gap-3">
                <label className="flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer py-2">
                  <input
                    type="checkbox"
                    checked={isUpcoming}
                    onChange={(e) => setIsUpcoming(e.target.checked)}
                    className="accent-[#E50914]"
                  />
                  Coming Soon (Pre-Release)
                </label>
                {isUpcoming && (
                  <input
                    type="text"
                    value={releaseDateLabel}
                    onChange={(e) => setReleaseDateLabel(e.target.value)}
                    placeholder="Release date (e.g. Jan 18)"
                    className="flex-1 bg-[#12141A] border border-white/15 rounded-lg px-3 py-2 text-xs text-white"
                  />
                )}
              </div>
            </div>
          </div>

          {/* Artwork Cover Picker / Upload / Direct URL + Real-Time Cover Image Preview */}
          <div className="bg-[#0B0D12] border border-white/10 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-[#E50914]" aria-hidden="true" />
                  <span>16:9 Cinema Cover &amp; Backdrop Artwork</span>
                </div>
                <div className="text-[11px] text-[#9CA3AF]">
                  Paste an <code className="text-[#D1D5DB]">https://</code> image URL, upload artwork, or choose a studio still for real-time verification.
                </div>
              </div>
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#1D2029] hover:bg-[#262A36] border border-white/15 text-white text-xs font-medium cursor-pointer transition-colors">
                {uploadingCover ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                <span>{uploadingCover ? 'Uploading...' : 'Upload Image'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleCoverUpload}
                  disabled={uploadingCover}
                  className="hidden"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-4 items-start">
              {/* Live 16:9 Cover Image Preview Card */}
              <div className="md:col-span-2 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[#D1D5DB]">Cover Image Preview</span>
                  {parsedCoverPreview.status === 'valid' && coverPreviewStatus === 'loaded' && coverDimensions ? (
                    <span className="font-mono-code tabular-nums text-[10px] text-emerald-300 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      {coverDimensions.width}&times;{coverDimensions.height}
                    </span>
                  ) : parsedCoverPreview.status === 'valid' && coverPreviewStatus === 'loading' ? (
                    <span className="text-[10px] text-[#9CA3AF] inline-flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                      Checking...
                    </span>
                  ) : parsedCoverPreview.status === 'invalid' || coverPreviewStatus === 'error' ? (
                    <span className="text-[10px] text-[#FCA5A5] inline-flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                      Unverified
                    </span>
                  ) : null}
                </div>

                <div className="relative aspect-video rounded-lg overflow-hidden bg-[#161820] border border-white/15 flex items-center justify-center">
                  {validCoverSrc && coverPreviewStatus !== 'error' ? (
                    <>
                      <img
                        ref={coverImgRef}
                        key={validCoverSrc}
                        src={validCoverSrc}
                        alt={title.trim() ? `${title.trim()} cover preview` : 'Cover image preview'}
                        referrerPolicy="no-referrer"
                        onLoad={(e) => {
                          setCoverPreviewStatus('loaded');
                          setCoverDimensions({
                            width: e.currentTarget.naturalWidth,
                            height: e.currentTarget.naturalHeight,
                          });
                        }}
                        onError={() => {
                          setCoverPreviewStatus('error');
                          setCoverDimensions(null);
                        }}
                        className={`w-full h-full object-cover transition-opacity duration-200 ${
                          coverPreviewStatus === 'loaded' ? 'opacity-100' : 'opacity-30'
                        }`}
                      />
                      {coverPreviewStatus === 'loading' && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#08090B]/60 text-[11px] text-[#D1D5DB]">
                          <Loader2 className="w-4 h-4 animate-spin text-[#E50914]" aria-hidden="true" />
                          <span>Loading preview...</span>
                        </div>
                      )}
                      {coverPreviewStatus === 'loaded' && (
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-2.5 flex items-end justify-between gap-2">
                          <span className="text-[11px] font-semibold text-white truncate">
                            {title.trim() || 'Untitled Feature'}
                          </span>
                          <span className="font-mono-code text-[10px] px-1.5 py-0.5 rounded bg-black/70 border border-white/15 text-[#D1D5DB] shrink-0">
                            {maturityRating}
                          </span>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="flex flex-col items-center justify-center text-center p-3 text-[11px] text-[#9CA3AF] gap-1.5">
                      <ImageOff className="w-5 h-5 text-[#6B7280]" aria-hidden="true" />
                      <span>
                        {parsedCoverPreview.status === 'invalid'
                          ? parsedCoverPreview.reason
                          : coverPreviewStatus === 'error'
                            ? 'Image failed to load — verify URL permissions or format'
                            : 'Paste a valid cover URL to preview artwork'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Live Asset Quality Verification Footer */}
                {coverPreviewStatus === 'loaded' && coverDimensions && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded-lg bg-[#12141A] border border-white/10">
                    {coverDimensions.width >= 640 ? (
                      <span className="text-emerald-300 font-medium inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                        HD asset ready
                      </span>
                    ) : (
                      <span className="text-amber-300 font-medium inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                        Low resolution (&lt;640px)
                      </span>
                    )}
                    <span className="font-mono-code tabular-nums text-[#9CA3AF]">
                      {Math.abs(coverDimensions.width / Math.max(1, coverDimensions.height) - 16 / 9) <= 0.25
                        ? '16:9 widescreen'
                        : `${(coverDimensions.width / Math.max(1, coverDimensions.height)).toFixed(2)}:1 (cropped to 16:9)`}
                    </span>
                  </div>
                )}
              </div>

              <div className="md:col-span-3 space-y-3">
                <div>
                  <label htmlFor="admin-cover-url-input" className="block text-[11px] text-[#9CA3AF] mb-1">
                    Cover Image URL (<code className="text-[#D1D5DB]">https://</code> or studio path)
                  </label>
                  <div className="relative">
                    <input
                      id="admin-cover-url-input"
                      type="text"
                      inputMode="url"
                      maxLength={512}
                      value={backdropUrl}
                      onChange={(e) => setBackdropUrl(e.target.value)}
                      onPaste={(e) => {
                        const pasted = e.clipboardData.getData('text');
                        if (pasted) {
                          e.preventDefault();
                          setBackdropUrl(pasted.trim());
                        }
                      }}
                      placeholder="https://images.example.com/poster.jpg or /src/assets/images/..."
                      className={`w-full bg-[#12141A] border rounded-lg pl-3 pr-8 py-2 text-xs text-white placeholder-[#6B7280] focus:outline-none transition-colors ${
                        parsedCoverPreview.status === 'invalid' || coverPreviewStatus === 'error'
                          ? 'border-[#E50914] focus:border-[#E50914]'
                          : coverPreviewStatus === 'loaded'
                            ? 'border-emerald-500/50 focus:border-emerald-400'
                            : 'border-white/15 focus:border-[#E50914]'
                      }`}
                    />
                    {backdropUrl && (
                      <button
                        type="button"
                        onClick={() => setBackdropUrl('')}
                        aria-label="Clear cover image URL"
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-[#9CA3AF] hover:text-white hover:bg-white/10"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {parsedCoverPreview.status === 'invalid' && (
                    <p className="mt-1 text-[11px] text-[#FCA5A5]">{parsedCoverPreview.reason}</p>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Curated Backdrop Selection</label>
                  <select
                    value={isCuratedBackdrop ? backdropUrl.trim() : ''}
                    onChange={(e) => {
                      if (e.target.value) setBackdropUrl(e.target.value);
                    }}
                    className="w-full bg-[#12141A] border border-white/15 rounded-lg px-3 py-2 text-xs text-white"
                  >
                    {!isCuratedBackdrop && (
                      <option value="">
                        {backdropUrl.trim().startsWith('/api/covers/')
                          ? 'Using uploaded cover image'
                          : 'Using custom cover URL'}
                      </option>
                    )}
                    {(overview?.curatedBackdrops ?? []).map((b) => (
                      <option key={b.url} value={b.url}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Title, Type, Tagline */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Title *</label>
              <input
                type="text"
                required
                minLength={2}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Northern Telemetry"
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-white/40"
              />
            </div>

            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Format</label>
              <select
                value={mediaType}
                onChange={(e) => setMediaType(e.target.value as MediaType)}
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none"
              >
                <option value="movie">Feature Film</option>
                <option value="show">Series / Show</option>
              </select>
            </div>
          </div>

          {mediaType === 'show' && (
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Seasons &amp; Episodes Label</label>
              <input
                type="text"
                value={seasonsLabel}
                onChange={(e) => setSeasonsLabel(e.target.value)}
                placeholder="e.g. Limited Series · 6 Episodes"
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="block text-xs text-[#9CA3AF] mb-1.5">Tagline</label>
            <input
              type="text"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="Short one-line hook displayed in cards and hero showcase"
              className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none"
            />
          </div>

          {/* Synopsis + Detailed Video Explanation */}
          <div className="space-y-4">
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Synopsis *</label>
              <textarea
                required
                minLength={10}
                rows={2}
                value={synopsis}
                onChange={(e) => setSynopsis(e.target.value)}
                placeholder="Concise story overview shown in search and title details..."
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-white/40"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-white mb-1.5">
                Video Explanation &amp; Important Production Notes *
              </label>
              <textarea
                required
                minLength={10}
                rows={4}
                value={explanation}
                onChange={(e) => setExplanation(e.target.value)}
                placeholder="Explain the video context, director intent, key chapters/topics, mastering details, and important viewer advisories..."
                className="w-full bg-[#08090B] border border-white/20 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E50914]"
              />
            </div>
          </div>

          {/* Credits, Year, Duration, Maturity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Director / Creator</label>
              <input
                type="text"
                value={director}
                onChange={(e) => setDirector(e.target.value)}
                placeholder="e.g. Henrik Lindqvist"
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3.5 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Cast (comma-separated)</label>
              <input
                type="text"
                value={castInput}
                onChange={(e) => setCastInput(e.target.value)}
                placeholder="Clara Johansson, Dev Patel"
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3.5 py-2 text-sm text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Year</label>
              <input
                type="number"
                min={1920}
                max={2035}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Runtime Label</label>
              <input
                type="text"
                value={durationLabel}
                onChange={(e) => setDurationLabel(e.target.value)}
                placeholder="1h 52m"
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Seconds</label>
              <input
                type="number"
                min={5}
                max={36000}
                disabled={isUpcoming}
                value={durationSeconds}
                onChange={(e) => setDurationSeconds(e.target.value)}
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3 py-2 text-sm text-white disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Maturity Rating</label>
              <select
                value={maturityRating}
                onChange={(e) => setMaturityRating(e.target.value as MaturityRating)}
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
              >
                <option value="G">G / TV-G</option>
                <option value="PG">PG / TV-PG</option>
                <option value="PG-13">PG-13 / TV-14</option>
                <option value="R">R / TV-MA</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Country of Origin</label>
              <input
                type="text"
                maxLength={64}
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="e.g. United States, Japan, Norway"
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3.5 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Card Release Status Badge</label>
              <select
                value={isUpcoming ? 'announcement' : releaseStatus}
                disabled={isUpcoming}
                onChange={(e) => setReleaseStatus(e.target.value as ReleaseStatus | '')}
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3 py-2 text-sm text-white disabled:opacity-60"
              >
                <option value="">None (Standard Card)</option>
                <option value="new_season">New Season</option>
                <option value="new_episode">New Episode</option>
                <option value="announcement">Announcement</option>
                <option value="live">Live Premiere</option>
              </select>
            </div>
          </div>

          {/* Genres & Mastering Quality */}
          <div className="space-y-3">
            <label className="block text-xs text-[#9CA3AF]">Genres</label>
            <div className="flex flex-wrap gap-2">
              {(overview?.genres ?? ['Sci-Fi', 'Thriller & Noir', 'Drama', 'Documentary', 'Family']).map((g) => {
                const active = selectedGenres.includes(g);
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => toggleGenre(g)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-[#E50914] border-[#E50914] text-white'
                        : 'bg-[#08090B] border-white/15 text-[#D1D5DB] hover:border-white/35'
                    }`}
                  >
                    {g}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Video Quality</label>
              <select
                value={quality}
                onChange={(e) => setQuality(e.target.value as '4K HDR' | '1080p HD')}
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
              >
                <option value="4K HDR">4K HDR</option>
                <option value="1080p HD">1080p HD</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Primary Audio Mix</label>
              <select
                value={audio}
                onChange={(e) => setAudio(e.target.value as 'Dolby Atmos' | '5.1 Surround')}
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
              >
                <option value="Dolby Atmos">Dolby Atmos</option>
                <option value="5.1 Surround">5.1 Surround</option>
              </select>
            </div>
          </div>

          {/* Audio Languages & Subtitle Tracks */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/10">
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-2">Available Audio Languages</label>
              <div className="flex flex-wrap gap-1.5">
                {AUDIO_LANGUAGE_PRESETS.map((track) => {
                  const active = selectedAudioCodes.includes(track.code);
                  return (
                    <button
                      key={track.code}
                      type="button"
                      onClick={() => toggleAudioCode(track.code)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                        active
                          ? 'bg-white/15 border-white/40 text-white'
                          : 'bg-[#08090B] border-white/10 text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {active && <Check className="w-3 h-3 text-emerald-400" />}
                      {track.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#9CA3AF] mb-2">Available Subtitles</label>
              <div className="flex flex-wrap gap-1.5">
                {SUBTITLE_PRESETS.map((track) => {
                  const active = selectedSubCodes.includes(track.code);
                  return (
                    <button
                      key={track.code}
                      type="button"
                      onClick={() => toggleSubCode(track.code)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                        active
                          ? 'bg-white/15 border-white/40 text-white'
                          : 'bg-[#08090B] border-white/10 text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {active && <Check className="w-3 h-3 text-emerald-400" />}
                      {track.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Showcase Flags */}
          <div className="flex flex-wrap gap-5 pt-2">
            {!isUpcoming && (
              <label className="flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={featured}
                  onChange={(e) => setFeatured(e.target.checked)}
                  className="accent-[#E50914]"
                />
                Feature on Home Hero Banner
              </label>
            )}
            <label className="flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
              <input
                type="checkbox"
                checked={highPopularity}
                onChange={(e) => setHighPopularity(e.target.checked)}
                className="accent-[#E50914]"
              />
              Highlight in Popular Row
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 rounded-xl bg-[#E50914] hover:bg-[#C80812] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            {editingId ? 'Save Video Changes' : 'Publish Video to KinoVault'}
          </button>
        </form>

        {/* Right Column: Library Management Search & Highlighted Catalog List */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-[#12141A] border border-white/10 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-white">Library Management</h2>
              <div className="inline-flex items-center gap-1 p-0.5 bg-[#08090B] border border-white/10 rounded-lg">
                <button
                  type="button"
                  onClick={() => setLibraryScope('all')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    libraryScope === 'all'
                      ? 'bg-white text-[#08090B]'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  All ({builtInCount + customItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLibraryScope('custom')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    libraryScope === 'custom'
                      ? 'bg-white text-[#08090B]'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  Admin Custom ({customItems.length})
                </button>
              </div>
            </div>

            {/* Real-Time Management Search Bar */}
            <div className="space-y-1.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={librarySearch}
                  onChange={(e) => setLibrarySearch(e.target.value)}
                  placeholder="Filter by title, director, or genre..."
                  aria-label="Search library titles, directors, and genres"
                  className="w-full pl-9 pr-8 py-2 bg-[#08090B] border border-white/15 rounded-xl text-xs text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
                />
                {librarySearch && (
                  <button
                    type="button"
                    onClick={() => setLibrarySearch('')}
                    aria-label="Clear library search"
                    className="p-1 text-[#9CA3AF] hover:text-white absolute right-2 top-1/2 -translate-y-1/2"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
                <span>
                  {searchTokens.length > 0
                    ? 'Highlighting matches in title, director & genre'
                    : 'Type to highlight matches across title, director & genre'}
                </span>
                <span className="font-mono-code tabular-nums text-white/80">
                  {filteredLibraryItems.length} of {baseLibraryItems.length}
                </span>
              </div>
            </div>

            {filteredLibraryItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 p-6 text-center text-xs text-[#9CA3AF] space-y-2.5">
                <Sparkles className="w-5 h-5 text-[#E50914] mx-auto" />
                {searchTokens.length > 0 ? (
                  <>
                    <p className="text-white font-medium">No titles match &ldquo;{librarySearch.trim()}&rdquo;</p>
                    <p>Try searching a different title keyword, director name, or genre.</p>
                    <button
                      type="button"
                      onClick={() => setLibrarySearch('')}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors"
                    >
                      Clear Search
                    </button>
                  </>
                ) : (
                  <>
                    <p>No custom admin videos published yet.</p>
                    <p>Use the form on the left to upload a video, write its explanation, and publish it to your household library.</p>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-3 max-h-[820px] overflow-y-auto pr-1">
                {filteredLibraryItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl bg-[#0B0D12] border border-white/10 p-3.5 space-y-2.5"
                  >
                    <div className="flex gap-3">
                      <img
                        src={item.backdropUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-24 aspect-video rounded-lg object-cover shrink-0 bg-[#161820]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-semibold text-white truncate" title={item.title}>
                            <HighlightMatch text={item.title} query={librarySearch} />
                          </h3>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/10 text-[#E5E7EB]">
                            {item.maturityRating}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                              item.isCustom
                                ? 'bg-[#E50914]/15 text-[#FCA5A5] border-[#E50914]/35'
                                : 'bg-white/5 text-[#9CA3AF] border-white/10'
                            }`}
                          >
                            {item.isCustom ? 'Custom' : 'Studio'}
                          </span>
                          {item.isUpcoming && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200 border border-purple-400/30">
                              {item.releaseDateLabel || 'Coming Soon'}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#9CA3AF] mt-0.5">
                          Dir. <span className="text-[#E5E7EB]"><HighlightMatch text={item.director} query={librarySearch} /></span> ·{' '}
                          <span className="font-mono-code tabular-nums">{item.year}</span> · {item.durationLabel}
                        </p>
                        <div className="flex flex-wrap items-center gap-1 mt-1.5">
                          {item.genres.map((genre) => (
                            <span
                              key={genre}
                              className="text-[11px] px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[#D1D5DB]"
                            >
                              <HighlightMatch text={genre} query={librarySearch} />
                            </span>
                          ))}
                        </div>
                        <p className="text-xs text-[#D1D5DB] line-clamp-2 mt-1.5">
                          {item.explanation}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-white/5">
                      {!item.isUpcoming && (
                        <button
                          type="button"
                          onClick={() =>
                            onPlayMedia({
                              ...item,
                              inWatchlist: false,
                              progressSeconds: 0,
                              lastWatchedAt: 0,
                              trendingRank: null,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-xs text-white"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          Play
                        </button>
                      )}
                      {item.isCustom && (
                        <>
                          <button
                            type="button"
                            onClick={() => startEditing(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-xs text-white"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#E50914]/15 hover:bg-[#E50914]/30 text-xs text-[#FCA5A5]"
                          >
                            <Trash2 className="w-3 h-3" />
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      ) : activeTab === 'issues' ? (
        <div className="space-y-6">
          {/* Issue Status Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-[#12141A] border border-white/10 rounded-xl px-4 py-3.5">
              <div className="text-xs text-[#9CA3AF]">Open Issues</div>
              <div className="font-mono-code tabular-nums text-2xl font-bold text-[#FCA5A5] mt-1">
                {issueCounts.open}
              </div>
            </div>
            <div className="bg-[#12141A] border border-white/10 rounded-xl px-4 py-3.5">
              <div className="text-xs text-[#9CA3AF]">In Progress</div>
              <div className="font-mono-code tabular-nums text-2xl font-bold text-amber-200 mt-1">
                {issueCounts.inProgress}
              </div>
            </div>
            <div className="bg-[#12141A] border border-white/10 rounded-xl px-4 py-3.5">
              <div className="text-xs text-[#9CA3AF]">Resolved</div>
              <div className="font-mono-code tabular-nums text-2xl font-bold text-emerald-300 mt-1">
                {issueCounts.resolved}
              </div>
            </div>
            <div className="bg-[#12141A] border border-white/10 rounded-xl px-4 py-3.5">
              <div className="text-xs text-[#9CA3AF]">Total Tickets</div>
              <div className="font-mono-code tabular-nums text-2xl font-bold text-white mt-1">
                {issueCounts.total}
              </div>
            </div>
          </div>

          {/* Filter & Search Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#12141A] border border-white/10 rounded-xl p-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#08090B] border border-white/10 rounded-lg">
              {(
                [
                  { id: 'all', label: 'All Tickets' },
                  { id: 'open', label: 'Open' },
                  { id: 'in_progress', label: 'In Progress' },
                  { id: 'resolved', label: 'Resolved' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setIssueFilter(tab.id);
                    void loadIssues(tab.id, issueSearch);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    issueFilter === tab.id
                      ? 'bg-white text-[#08090B]'
                      : 'text-[#D1D5DB] hover:text-white hover:bg-white/5'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 flex-1 sm:flex-initial">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={issueSearch}
                  onChange={(e) => {
                    const nextQ = e.target.value;
                    setIssueSearch(nextQ);
                    void loadIssues(issueFilter, nextQ);
                  }}
                  placeholder="Search subject, profile, title..."
                  aria-label="Search user issues"
                  className="w-full pl-9 pr-3 py-2 bg-[#08090B] border border-white/15 rounded-lg text-xs text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadIssues(issueFilter, issueSearch)}
                className="p-2 rounded-lg bg-[#08090B] border border-white/15 hover:border-white/30 text-[#D1D5DB] hover:text-white transition-colors"
                aria-label="Refresh issues"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${issuesLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Ticket List */}
          {issuesLoading && issues.length === 0 ? (
            <div className="py-16 text-center text-sm text-[#9CA3AF]">Loading user issues...</div>
          ) : issues.length === 0 ? (
            <div className="py-16 text-center bg-[#12141A] border border-white/10 rounded-2xl space-y-2">
              <LifeBuoy className="w-8 h-8 text-[#6B7280] mx-auto" />
              <p className="text-sm font-medium text-white">No matching user reports</p>
              <p className="text-xs text-[#9CA3AF]">
                Viewer-submitted playback issues, subtitle requests, and feedback will appear here for resolution.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {issues.map((issue) => {
                const isBusy = busyIssueId === issue.id;
                const draft = replyDrafts[issue.id] ?? issue.adminReply ?? '';
                return (
                  <article
                    key={issue.id}
                    className="bg-[#12141A] border border-white/10 rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded border ${issueStatusClasses(
                              issue.status
                            )}`}
                          >
                            {issue.status === 'resolved' ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <Clock className="w-3 h-3" />
                            )}
                            {formatIssueStatus(issue.status)}
                          </span>
                          <span className="text-xs text-[#9CA3AF]">
                            {ISSUE_CATEGORY_LABELS[issue.category]}
                          </span>
                          {issue.mediaTitle && (
                            <span className="text-xs text-white/90 bg-[#08090B] border border-white/10 px-2 py-0.5 rounded">
                              {issue.mediaTitle}
                            </span>
                          )}
                        </div>
                        <h3 className="text-base font-semibold text-white">{issue.subject}</h3>
                      </div>

                      <div className="text-right font-mono-code tabular-nums text-[11px] text-[#9CA3AF]">
                        <div>Submitted by {issue.profileName}</div>
                        <div>{formatDateTime(issue.createdAt)}</div>
                      </div>
                    </div>

                    <p className="text-sm text-[#D1D5DB] leading-relaxed whitespace-pre-line bg-[#0B0D12] border border-white/10 rounded-xl p-3.5">
                      {issue.message}
                    </p>

                    <div className="space-y-2">
                      <label
                        htmlFor={`reply-${issue.id}`}
                        className="flex items-center justify-between text-xs font-medium text-[#D1D5DB]"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <MessageSquareReply className="w-3.5 h-3.5 text-[#E50914]" />
                          Official Admin Reply
                        </span>
                        {issue.resolvedByProfileName && issue.resolvedAt && (
                          <span className="font-mono-code tabular-nums text-[11px] text-emerald-300">
                            Resolved by {issue.resolvedByProfileName} · {formatDateTime(issue.resolvedAt)}
                          </span>
                        )}
                      </label>
                      <textarea
                        id={`reply-${issue.id}`}
                        rows={2}
                        maxLength={1500}
                        value={draft}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({
                            ...prev,
                            [issue.id]: e.target.value,
                          }))
                        }
                        placeholder="Write your explanation or resolution note visible to the viewer..."
                        className="w-full bg-[#08090B] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-white/10">
                      {issue.status === 'resolved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleUpdateIssue(issue, 'open')}
                          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-50 text-xs font-medium text-white transition-colors"
                        >
                          Reopen
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleUpdateIssue(issue, 'in_progress')}
                        className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 disabled:opacity-50 text-xs font-semibold text-amber-200 transition-colors"
                      >
                        Save &amp; In Progress
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleUpdateIssue(issue, 'resolved')}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
                      >
                        {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        Reply &amp; Resolve
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteIssue(issue)}
                        className="px-3 py-1.5 rounded-lg bg-[#E50914]/15 hover:bg-[#E50914]/30 disabled:opacity-50 text-xs font-medium text-[#FCA5A5] inline-flex items-center gap-1 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {activeTab === 'activity' && (
        <div className="space-y-6">
          {/* Action Filter Chips & Real-Time Search Toolbar */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 bg-[#12141A] border border-white/10 rounded-xl p-4">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter activity by action">
              {ACTIVITY_FILTER_OPTIONS.map((opt) => {
                const isActive = activityFilter === opt.id;
                const count = activityCounts[opt.id];
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setActivityFilter(opt.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-white text-[#08090B]'
                        : 'bg-[#08090B] text-[#D1D5DB] border border-white/10 hover:text-white hover:border-white/25'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className="font-mono-code tabular-nums text-[11px] opacity-75">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 sm:flex-none sm:w-72">
                <Search
                  className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={activitySearch}
                  onChange={(e) => setActivitySearch(e.target.value)}
                  placeholder="Search title, field, profile, account ID..."
                  aria-label="Search activity log"
                  className="w-full bg-[#08090B] border border-white/15 rounded-lg pl-8 pr-8 py-2 text-xs text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
                />
                {activitySearch && (
                  <button
                    type="button"
                    onClick={() => setActivitySearch('')}
                    aria-label="Clear activity search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-[#9CA3AF] hover:text-white"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              {(activityFilter !== 'all' || activitySearch.trim() !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setActivityFilter('all');
                    setActivitySearch('');
                  }}
                  className="px-3 py-2 rounded-lg bg-[#08090B] hover:bg-white/10 border border-white/15 text-xs font-medium text-[#D1D5DB] hover:text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reset Filters</span>
                </button>
              )}

              <button
                type="button"
                disabled={activityLoading}
                onClick={() => void loadActivity(activityFilter, activitySearch)}
                className="px-3 py-2 rounded-lg bg-[#08090B] hover:bg-white/10 border border-white/15 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${activityLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {activityError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 bg-[#E50914]/15 border border-[#E50914]/45 rounded-xl px-4 py-3 text-sm text-[#FCA5A5]"
            >
              <span>{activityError}</span>
              <button
                type="button"
                onClick={() => void loadActivity(activityFilter, activitySearch)}
                className="px-3 py-1.5 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white whitespace-nowrap"
              >
                Retry
              </button>
            </div>
          )}

          {/* Match Summary */}
          {!activityLoading && !activityError && activityCounts.all > 0 && (
            <div className="flex items-center justify-between text-xs text-[#9CA3AF] px-1">
              <span className="font-mono-code tabular-nums">
                Showing {activityEntries.length} of {activityCounts.all} recorded{' '}
                {activityCounts.all === 1 ? 'change' : 'changes'}
              </span>
              <span>Retention: latest 200 entries per account</span>
            </div>
          )}

          {/* Timeline Container */}
          {activityLoading && activityEntries.length === 0 ? (
            <div
              aria-label="Loading activity log"
              className="bg-[#12141A] border border-white/10 rounded-xl divide-y divide-white/10"
            >
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="p-5 space-y-3 animate-pulse">
                  <div className="flex items-center justify-between gap-4">
                    <div className="h-4 w-56 rounded bg-white/10" />
                    <div className="h-3.5 w-36 rounded bg-white/5" />
                  </div>
                  <div className="h-3.5 w-3/4 rounded bg-white/5" />
                  <div className="h-12 w-full rounded bg-white/5" />
                </div>
              ))}
            </div>
          ) : activityEntries.length === 0 ? (
            <div className="bg-[#12141A] border border-white/10 rounded-xl px-6 py-16 text-center space-y-3">
              <History className="w-7 h-7 text-[#6B7280] mx-auto" aria-hidden="true" />
              <div className="text-sm font-semibold text-white">
                {activityCounts.all === 0
                  ? 'No library modifications recorded yet'
                  : 'No activity entries match your filters'}
              </div>
              <p className="text-xs text-[#9CA3AF] max-w-md mx-auto">
                {activityCounts.all === 0
                  ? 'Publish a new title, update metadata, upload a video or cover image, or remove a title in Media Library to see changes tracked here.'
                  : 'Try clearing the search query or switching back to the All action filter.'}
              </p>
              <div className="pt-2">
                {activityCounts.all === 0 ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab('library')}
                    className="px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white transition-colors"
                  >
                    Go to Media Library
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setActivityFilter('all');
                      setActivitySearch('');
                    }}
                    className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-[#12141A] border border-white/10 rounded-xl divide-y divide-white/10 overflow-hidden">
              {activityEntries.map((entry) => {
                const isCopied = copiedAccountKey === entry.id;
                const hasImageComparison =
                  entry.imageChanged && (Boolean(entry.previousImageUrl) || Boolean(entry.nextImageUrl));
                return (
                  <article key={entry.id} className="p-5 sm:p-6 space-y-4 hover:bg-white/[0.02] transition-colors">
                    {/* Top Row: Action Label + Title + Timestamp & Admin Metadata */}
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-2.5">
                      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap shrink-0 ${activityActionClasses(
                            entry.action
                          )}`}
                        >
                          {formatActivityAction(entry.action)}
                        </span>
                        <h3 className="text-sm font-semibold text-white truncate max-w-md">
                          {entry.mediaTitle}
                        </h3>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#9CA3AF]">
                        <span className="font-mono-code tabular-nums text-[#D1D5DB]">
                          {formatDateTime(entry.timestamp)}
                        </span>
                        <span aria-hidden="true">&middot;</span>
                        <span className="text-[#E5E7EB]">{entry.adminProfileName}</span>
                        <span aria-hidden="true">&middot;</span>
                        <span className="inline-flex items-center gap-1.5">
                          <span>Account ID:</span>
                          <code className="font-mono-code tabular-nums text-[#F5F5F7]">
                            {entry.adminAccountId}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyAccountId(entry.id, entry.adminAccountId)}
                            aria-label={`Copy administrator account ID ${entry.adminAccountId}`}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium text-[#9CA3AF] hover:text-white hover:bg-white/10 transition-colors"
                          >
                            {isCopied ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                                <span className="text-emerald-300">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" aria-hidden="true" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </span>
                      </div>
                    </div>

                    <p className="text-xs sm:text-sm text-[#D1D5DB] leading-relaxed">{entry.summary}</p>

                    {/* Side-by-Side Cover Image Diff Preview */}
                    {hasImageComparison && (
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        {entry.previousImageUrl && (
                          <ActivityCoverThumb url={entry.previousImageUrl} label="Before" />
                        )}
                        {entry.previousImageUrl && entry.nextImageUrl && (
                          <ArrowRight className="w-4 h-4 text-[#6B7280] shrink-0" aria-hidden="true" />
                        )}
                        {entry.nextImageUrl && (
                          <ActivityCoverThumb url={entry.nextImageUrl} label="After" />
                        )}
                      </div>
                    )}

                    {/* Structured Changed-Fields Diff Table */}
                    {entry.changedFields.length > 0 && (
                      <div className="overflow-x-auto border-t border-white/10 pt-3">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="text-[11px] font-medium text-[#9CA3AF] border-b border-white/10">
                              <th className="py-1.5 pr-4 w-36 whitespace-nowrap">Field</th>
                              <th className="py-1.5 pr-4">Previous</th>
                              <th className="py-1.5">New</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/5">
                            {entry.changedFields.map((diff) => (
                              <tr key={`${entry.id}-${diff.field}`} className="align-top">
                                <td className="py-2 pr-4 font-medium text-[#E5E7EB] whitespace-nowrap">
                                  {diff.label}
                                </td>
                                <td className="py-2 pr-4 font-mono-code text-[#9CA3AF] break-all max-w-[360px]">
                                  {diff.previousValue}
                                </td>
                                <td className="py-2 font-mono-code text-white break-all max-w-[360px]">
                                  {diff.nextValue}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
