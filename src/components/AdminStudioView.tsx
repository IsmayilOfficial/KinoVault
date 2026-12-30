import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { BarChart3, Film, Flag, History, LifeBuoy, Shield } from 'lucide-react';
import { ApiError, apiRequest, apiUploadBinary } from '../lib/api';
import type {
  AdminAnalyticsResponse,
  AdminCommentsResponse,
  AdminMediaItemSummary,
  AdminMediaOverviewResponse,
  IssueStatus,
  MaturityRating,
  MediaActivityCounts,
  MediaActivityItem,
  MediaActivityResponse,
  MediaCommentItem,
  MediaItem,
  MediaType,
  ReleaseStatus,
  UserIssueItem,
  UserIssuesResponse,
  UserProfile,
} from '../types';
import { AdminActivityTab, type ActivityFilterAction } from './admin/AdminActivityTab';
import { AdminAnalyticsTab } from './admin/AdminAnalyticsTab';
import { AdminExportBar } from './admin/AdminExportBar';
import { AdminParentalTab } from './admin/AdminParentalTab';
import {
  AdminIssuesTab,
  type IssueCountsSummary,
  type IssueFilterStatus,
} from './admin/AdminIssuesTab';
import { AdminLibraryTab } from './admin/AdminLibraryTab';
import { AdminModerationTab, type ModerationFilter } from './admin/AdminModerationTab';
import {
  AUDIO_LANGUAGE_PRESETS,
  ConfirmDialog,
  formatDurationHuman,
  formatIssueStatus,
  SUBTITLE_PRESETS,
} from './admin/adminUtils';

interface AdminStudioViewProps {
  profiles?: UserProfile[];
  onProfilesUpdated?: (profiles: UserProfile[]) => void;
  onCatalogChanged: () => Promise<void>;
  onPlayMedia: (item: MediaItem) => void;
  openIssuesNonce?: number;
  externalIssueCounts?: IssueCountsSummary;
  onIssueCountsChanged?: (counts: IssueCountsSummary) => void;
}

type AdminTab = 'library' | 'analytics' | 'moderation' | 'issues' | 'parental' | 'activity';

const EMPTY_ACTIVITY_COUNTS: MediaActivityCounts = {
  all: 0,
  added: 0,
  updated: 0,
  deleted: 0,
  image_changed: 0,
  video_uploaded: 0,
  comment_deleted: 0,
};

export function AdminStudioView({
  profiles = [],
  onProfilesUpdated,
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
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Analytics State
  const [analytics, setAnalytics] = useState<AdminAnalyticsResponse | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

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

  // Comment Moderation State
  const [modComments, setModComments] = useState<MediaCommentItem[]>([]);
  const [modCounts, setModCounts] = useState({ all: 0, flagged: 0 });
  const [modFilter, setModFilter] = useState<ModerationFilter>('all');
  const [modSearch, setModSearch] = useState('');
  const [modLoading, setModLoading] = useState(false);
  const [busyCommentId, setBusyCommentId] = useState<string | null>(null);

  // Custom Media Delete Confirmation State
  const [confirmDeleteMedia, setConfirmDeleteMedia] = useState<AdminMediaItemSummary | null>(null);
  const [deletingMedia, setDeletingMedia] = useState(false);

  // Publish / Edit Form State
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

  const loadAnalytics = useCallback(async () => {
    setAnalyticsLoading(true);
    try {
      const res = await apiRequest<AdminAnalyticsResponse>('/api/admin/analytics');
      setAnalytics(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load library analytics.');
    } finally {
      setAnalyticsLoading(false);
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

  const loadModComments = useCallback(
    async (filter: ModerationFilter = modFilter, q: string = modSearch) => {
      setModLoading(true);
      try {
        const params = new URLSearchParams();
        if (filter !== 'all') params.set('filter', filter);
        if (q.trim()) params.set('q', q.trim());
        const query = params.toString();
        const res = await apiRequest<AdminCommentsResponse>(`/api/admin/comments${query ? `?${query}` : ''}`);
        setModComments(res.comments);
        setModCounts(res.counts);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Unable to load household comments.');
      } finally {
        setModLoading(false);
      }
    },
    [modFilter, modSearch]
  );

  useEffect(() => {
    void loadOverview();
    void loadAnalytics();
    void loadIssues('all', '');
    void loadActivity('all', '');
    void loadModComments('all', '');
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
    if (activeTab !== 'moderation') return;
    const timer = window.setTimeout(() => {
      void loadModComments(modFilter, modSearch);
    }, 180);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modFilter, modSearch, activeTab]);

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
      await Promise.all([
        loadOverview(),
        loadAnalytics(),
        onCatalogChanged(),
        loadActivity(activityFilter, activitySearch),
      ]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save video.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item: AdminMediaItemSummary) {
    setError('');
    setSuccess('');
    setDeletingMedia(true);
    try {
      await apiRequest(`/api/admin/media/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
      if (editingId === item.id) {
        resetForm();
      }
      setSuccess(`Removed "${item.title}" from the catalog.`);
      setConfirmDeleteMedia(null);
      await Promise.all([
        loadOverview(),
        loadAnalytics(),
        onCatalogChanged(),
        loadActivity(activityFilter, activitySearch),
      ]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete title.');
    } finally {
      setDeletingMedia(false);
    }
  }

  async function handleDeleteModComment(comment: MediaCommentItem) {
    setError('');
    setSuccess('');
    setBusyCommentId(comment.id);
    try {
      await apiRequest(`/api/admin/comments/${encodeURIComponent(comment.id)}`, { method: 'DELETE' });
      setSuccess(`Moderated and deleted comment by ${comment.profileName} on "${comment.mediaTitle}".`);
      await Promise.all([
        loadModComments(modFilter, modSearch),
        loadAnalytics(),
        loadActivity(activityFilter, activitySearch),
      ]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete comment.');
    } finally {
      setBusyCommentId(null);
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
      await Promise.all([loadIssues(issueFilter, issueSearch), loadAnalytics()]);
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
      await Promise.all([loadIssues(issueFilter, issueSearch), loadAnalytics()]);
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
              : activeTab === 'analytics'
                ? 'Library Views & Rating Analytics'
                : activeTab === 'moderation'
                  ? 'Comment Moderation & Safety'
                  : activeTab === 'issues'
                    ? 'Resolve Viewer Issues & Feedback'
                    : activeTab === 'parental'
                      ? 'Household Parental Controls & Limits'
                      : 'Library Activity Log'}
          </h1>
          <p className="text-sm text-[#9CA3AF]">
            {activeTab === 'library'
              ? 'Publish films or series with episodes, video explanations, https:// cover URLs or uploads, audio languages, subtitles, and maturity ratings.'
              : activeTab === 'analytics'
                ? 'Monitor most-watched films and series, completion rates, household ratings, genre distribution, and open moderation tasks.'
                : activeTab === 'moderation'
                  ? 'Review household comments and flagged posts across the catalog. Every deletion is confirmed and recorded in the Activity Log.'
                  : activeTab === 'issues'
                    ? 'Review playback reports, subtitle requests, and viewer questions from household profiles and post official replies.'
                    : activeTab === 'parental'
                      ? 'Configure per-profile rating limits, blocked genres or titles, daily screen-time quotas, and Kids Exit PIN locks.'
                      : 'Audit every metadata update, cover image swap, video upload, episode change, comment moderation, publication, and deletion.'}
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
              aria-selected={activeTab === 'analytics'}
              onClick={() => {
                setActiveTab('analytics');
                void loadAnalytics();
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'analytics'
                  ? 'bg-white text-[#08090B]'
                  : 'text-[#D1D5DB] hover:text-white hover:bg-white/5'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Analytics</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'moderation'}
              onClick={() => {
                setActiveTab('moderation');
                void loadModComments(modFilter, modSearch);
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'moderation'
                  ? 'bg-white text-[#08090B]'
                  : 'text-[#D1D5DB] hover:text-white hover:bg-white/5'
              }`}
            >
              <Flag className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Moderation</span>
              {modCounts.flagged > 0 ? (
                <span
                  aria-label={`${modCounts.flagged} flagged comment${modCounts.flagged === 1 ? '' : 's'}`}
                  className={`font-mono-code tabular-nums text-[11px] px-1.5 py-0.5 rounded ${
                    activeTab === 'moderation'
                      ? 'bg-[#E50914] text-white'
                      : 'bg-[#E50914]/25 text-[#FCA5A5]'
                  }`}
                >
                  {modCounts.flagged} flagged
                </span>
              ) : (
                <span className="font-mono-code tabular-nums text-[11px] opacity-70">
                  ({modCounts.all})
                </span>
              )}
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
              aria-selected={activeTab === 'parental'}
              onClick={() => setActiveTab('parental')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'parental'
                  ? 'bg-white text-[#08090B]'
                  : 'text-[#D1D5DB] hover:text-white hover:bg-white/5'
              }`}
            >
              <Shield className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Parental Controls</span>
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

      <AdminExportBar
        onSuccess={(msg) => {
          setError('');
          setSuccess(msg);
        }}
        onError={(msg) => {
          setSuccess('');
          setError(msg);
        }}
      />

      {activeTab === 'library' ? (
        <AdminLibraryTab
          overview={overview}
          editingId={editingId}
          saving={saving}
          uploadingVideo={uploadingVideo}
          uploadingCover={uploadingCover}
          title={title}
          mediaType={mediaType}
          seasonsLabel={seasonsLabel}
          tagline={tagline}
          synopsis={synopsis}
          explanation={explanation}
          director={director}
          castInput={castInput}
          year={year}
          country={country}
          durationLabel={durationLabel}
          durationSeconds={durationSeconds}
          maturityRating={maturityRating}
          selectedGenres={selectedGenres}
          quality={quality}
          audio={audio}
          selectedAudioCodes={selectedAudioCodes}
          selectedSubCodes={selectedSubCodes}
          backdropUrl={backdropUrl}
          mediaFilename={mediaFilename}
          isUpcoming={isUpcoming}
          releaseDateLabel={releaseDateLabel}
          releaseStatus={releaseStatus}
          featured={featured}
          highPopularity={highPopularity}
          librarySearch={librarySearch}
          libraryScope={libraryScope}
          onTitleChange={setTitle}
          onMediaTypeChange={setMediaType}
          onSeasonsLabelChange={setSeasonsLabel}
          onTaglineChange={setTagline}
          onSynopsisChange={setSynopsis}
          onExplanationChange={setExplanation}
          onDirectorChange={setDirector}
          onCastInputChange={setCastInput}
          onYearChange={setYear}
          onCountryChange={setCountry}
          onDurationLabelChange={setDurationLabel}
          onDurationSecondsChange={setDurationSeconds}
          onMaturityRatingChange={setMaturityRating}
          onToggleGenre={toggleGenre}
          onQualityChange={setQuality}
          onAudioChange={setAudio}
          onToggleAudioCode={toggleAudioCode}
          onToggleSubCode={toggleSubCode}
          onBackdropUrlChange={setBackdropUrl}
          onMediaFilenameChange={setMediaFilename}
          onIsUpcomingChange={setIsUpcoming}
          onReleaseDateLabelChange={setReleaseDateLabel}
          onReleaseStatusChange={setReleaseStatus}
          onFeaturedChange={setFeatured}
          onHighPopularityChange={setHighPopularity}
          onLibrarySearchChange={setLibrarySearch}
          onLibraryScopeChange={setLibraryScope}
          onVideoUpload={handleVideoUpload}
          onCoverUpload={handleCoverUpload}
          onSubmit={handleSubmit}
          onResetForm={() => resetForm()}
          onStartEditing={startEditing}
          onRequestDelete={setConfirmDeleteMedia}
          onPlayMedia={onPlayMedia}
          onEpisodeChanged={(message) => {
            setError('');
            setSuccess(message);
            void Promise.all([
              loadOverview(),
              loadAnalytics(),
              onCatalogChanged(),
              loadActivity(activityFilter, activitySearch),
            ]);
          }}
          onEpisodeError={(message) => {
            setSuccess('');
            setError(message);
          }}
        />
      ) : activeTab === 'analytics' ? (
        <AdminAnalyticsTab
          analytics={analytics}
          loading={analyticsLoading}
          onRefresh={() => void loadAnalytics()}
          onNavigateTab={(tab) => {
            setActiveTab(tab);
            if (tab === 'moderation') void loadModComments(modFilter, modSearch);
            if (tab === 'issues') void loadIssues(issueFilter, issueSearch);
            if (tab === 'activity') void loadActivity(activityFilter, activitySearch);
          }}
        />
      ) : activeTab === 'moderation' ? (
        <AdminModerationTab
          comments={modComments}
          counts={modCounts}
          filter={modFilter}
          search={modSearch}
          loading={modLoading}
          busyCommentId={busyCommentId}
          onFilterChange={(next) => {
            setModFilter(next);
            void loadModComments(next, modSearch);
          }}
          onSearchChange={setModSearch}
          onRefresh={() => void loadModComments(modFilter, modSearch)}
          onDeleteComment={handleDeleteModComment}
        />
      ) : activeTab === 'issues' ? (
        <AdminIssuesTab
          issues={issues}
          issueCounts={issueCounts}
          issuesLoading={issuesLoading}
          issueFilter={issueFilter}
          issueSearch={issueSearch}
          replyDrafts={replyDrafts}
          busyIssueId={busyIssueId}
          onFilterChange={(next) => {
            setIssueFilter(next);
            void loadIssues(next, issueSearch);
          }}
          onSearchChange={(nextQ) => {
            setIssueSearch(nextQ);
            void loadIssues(issueFilter, nextQ);
          }}
          onRefresh={() => void loadIssues(issueFilter, issueSearch)}
          onReplyDraftChange={(issueId, value) =>
            setReplyDrafts((prev) => ({ ...prev, [issueId]: value }))
          }
          onUpdateIssue={handleUpdateIssue}
          onDeleteIssue={handleDeleteIssue}
        />
      ) : activeTab === 'parental' ? (
        <AdminParentalTab
          profiles={profiles}
          allMedia={overview?.items ?? []}
          onProfilesUpdated={(updated) => onProfilesUpdated?.(updated)}
          onCatalogChanged={onCatalogChanged}
          onSuccess={(msg) => {
            setError('');
            setSuccess(msg);
          }}
          onError={(msg) => {
            setSuccess('');
            setError(msg);
          }}
        />
      ) : activeTab === 'activity' ? (
        <AdminActivityTab
          activityEntries={activityEntries}
          activityCounts={activityCounts}
          activityFilter={activityFilter}
          activitySearch={activitySearch}
          activityLoading={activityLoading}
          activityError={activityError}
          copiedAccountKey={copiedAccountKey}
          onFilterChange={setActivityFilter}
          onSearchChange={setActivitySearch}
          onRefresh={() => void loadActivity(activityFilter, activitySearch)}
          onCopyAccountId={(entryId, accountId) => void handleCopyAccountId(entryId, accountId)}
          onGoToLibrary={() => setActiveTab('library')}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(confirmDeleteMedia)}
        title="Delete Custom Title"
        description={`Permanently remove "${confirmDeleteMedia?.title ?? ''}" from the library and delete any custom uploaded files? This action will be recorded in the Activity Log.`}
        confirmLabel="Delete Title"
        busy={deletingMedia}
        onCancel={() => {
          if (!deletingMedia) setConfirmDeleteMedia(null);
        }}
        onConfirm={() => {
          if (confirmDeleteMedia) {
            void handleDelete(confirmDeleteMedia);
          }
        }}
      />
    </section>
  );
}
