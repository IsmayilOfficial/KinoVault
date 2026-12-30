import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  Eye,
  ImageOff,
  ImagePlus,
  Layers,
  Loader2,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import type {
  AdminMediaItemSummary,
  AdminMediaOverviewResponse,
  EpisodeItem,
  MaturityRating,
  MediaEpisodesResponse,
  MediaItem,
  MediaType,
  ReleaseStatus,
} from '../../types';
import {
  AUDIO_LANGUAGE_PRESETS,
  ConfirmDialog,
  HighlightMatch,
  parseCoverPreviewUrl,
  SUBTITLE_PRESETS,
} from './adminUtils';

export interface AdminLibraryTabProps {
  overview: AdminMediaOverviewResponse | null;
  editingId: string | null;
  saving: boolean;
  uploadingVideo: boolean;
  uploadingCover: boolean;
  title: string;
  mediaType: MediaType;
  seasonsLabel: string;
  tagline: string;
  synopsis: string;
  explanation: string;
  director: string;
  castInput: string;
  year: string;
  country: string;
  durationLabel: string;
  durationSeconds: string;
  maturityRating: MaturityRating;
  selectedGenres: string[];
  quality: '4K HDR' | '1080p HD';
  audio: 'Dolby Atmos' | '5.1 Surround';
  selectedAudioCodes: string[];
  selectedSubCodes: string[];
  backdropUrl: string;
  mediaFilename: string;
  isUpcoming: boolean;
  releaseDateLabel: string;
  releaseStatus: ReleaseStatus | '';
  featured: boolean;
  highPopularity: boolean;
  librarySearch: string;
  libraryScope: 'all' | 'custom';
  onTitleChange: (v: string) => void;
  onMediaTypeChange: (v: MediaType) => void;
  onSeasonsLabelChange: (v: string) => void;
  onTaglineChange: (v: string) => void;
  onSynopsisChange: (v: string) => void;
  onExplanationChange: (v: string) => void;
  onDirectorChange: (v: string) => void;
  onCastInputChange: (v: string) => void;
  onYearChange: (v: string) => void;
  onCountryChange: (v: string) => void;
  onDurationLabelChange: (v: string) => void;
  onDurationSecondsChange: (v: string) => void;
  onMaturityRatingChange: (v: MaturityRating) => void;
  onToggleGenre: (genre: string) => void;
  onQualityChange: (v: '4K HDR' | '1080p HD') => void;
  onAudioChange: (v: 'Dolby Atmos' | '5.1 Surround') => void;
  onToggleAudioCode: (code: string) => void;
  onToggleSubCode: (code: string) => void;
  onBackdropUrlChange: (v: string) => void;
  onMediaFilenameChange: (v: string) => void;
  onIsUpcomingChange: (v: boolean) => void;
  onReleaseDateLabelChange: (v: string) => void;
  onReleaseStatusChange: (v: ReleaseStatus | '') => void;
  onFeaturedChange: (v: boolean) => void;
  onHighPopularityChange: (v: boolean) => void;
  onLibrarySearchChange: (v: string) => void;
  onLibraryScopeChange: (v: 'all' | 'custom') => void;
  onVideoUpload: (e: ChangeEvent<HTMLInputElement>) => void;
  onCoverUpload: (e: ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (e: FormEvent) => void;
  onResetForm: () => void;
  onStartEditing: (item: AdminMediaItemSummary) => void;
  onRequestDelete: (item: AdminMediaItemSummary) => void;
  onPlayMedia: (item: MediaItem) => void;
  onEpisodeChanged: (message: string) => void;
  onEpisodeError: (message: string) => void;
}

export function AdminLibraryTab(props: AdminLibraryTabProps) {
  const { overview, editingId, backdropUrl, title, maturityRating, librarySearch, libraryScope } = props;
  const coverImgRef = useRef<HTMLImageElement | null>(null);
  const [coverPreviewStatus, setCoverPreviewStatus] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  const [coverDimensions, setCoverDimensions] = useState<{ width: number; height: number } | null>(null);

  // Series Episode Manager Drawer State
  const [managingSeries, setManagingSeries] = useState<AdminMediaItemSummary | null>(null);
  const [seriesEpisodes, setSeriesEpisodes] = useState<EpisodeItem[]>([]);
  const [loadingEpisodes, setLoadingEpisodes] = useState(false);
  const [epSeason, setEpSeason] = useState('1');
  const [epNumber, setEpNumber] = useState('1');
  const [epTitle, setEpTitle] = useState('');
  const [epSynopsis, setEpSynopsis] = useState('');
  const [epDurationLabel, setEpDurationLabel] = useState('48m');
  const [epDurationSeconds, setEpDurationSeconds] = useState('24');
  const [epMediaFilename, setEpMediaFilename] = useState('');
  const [epSaving, setEpSaving] = useState(false);
  const [confirmDeleteEp, setConfirmDeleteEp] = useState<EpisodeItem | null>(null);
  const [deletingEp, setDeletingEp] = useState(false);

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

  const loadSeriesEpisodes = useCallback(async (series: AdminMediaItemSummary) => {
    setLoadingEpisodes(true);
    try {
      const res = await apiRequest<MediaEpisodesResponse>(
        `/api/media/${encodeURIComponent(series.id)}/episodes`
      );
      setSeriesEpisodes(res.episodes);
      const maxEp = res.episodes.reduce(
        (acc, e) => (e.seasonNumber === (res.seasons[res.seasons.length - 1] ?? 1) ? Math.max(acc, e.episodeNumber) : acc),
        0
      );
      setEpSeason(String(res.seasons[res.seasons.length - 1] ?? 1));
      setEpNumber(String(maxEp + 1));
      setEpMediaFilename(series.mediaFilename || overview?.studioVideos[0] || '');
    } catch {
      setSeriesEpisodes([]);
    } finally {
      setLoadingEpisodes(false);
    }
  }, [overview?.studioVideos]);

  async function handleAddEpisode(e: FormEvent) {
    e.preventDefault();
    if (!managingSeries) return;
    setEpSaving(true);
    try {
      await apiRequest(`/api/admin/media/${encodeURIComponent(managingSeries.id)}/episodes`, {
        method: 'POST',
        body: {
          seasonNumber: Number(epSeason) || 1,
          episodeNumber: Number(epNumber) || 1,
          title: epTitle,
          synopsis: epSynopsis,
          durationLabel: epDurationLabel,
          durationSeconds: Number(epDurationSeconds) || 24,
          mediaFilename: epMediaFilename || managingSeries.mediaFilename || undefined,
        },
      });
      setEpTitle('');
      setEpSynopsis('');
      await loadSeriesEpisodes(managingSeries);
      props.onEpisodeChanged(`Added episode to "${managingSeries.title}".`);
    } catch (err) {
      props.onEpisodeError(err instanceof ApiError ? err.message : 'Unable to add episode.');
    } finally {
      setEpSaving(false);
    }
  }

  async function handleDeleteEpisode(ep: EpisodeItem) {
    if (!managingSeries) return;
    setDeletingEp(true);
    try {
      await apiRequest(
        `/api/admin/media/${encodeURIComponent(managingSeries.id)}/episodes/${encodeURIComponent(ep.id)}`,
        { method: 'DELETE' }
      );
      setConfirmDeleteEp(null);
      await loadSeriesEpisodes(managingSeries);
      props.onEpisodeChanged(`Removed S${ep.seasonNumber} E${ep.episodeNumber} "${ep.title}".`);
    } catch (err) {
      props.onEpisodeError(err instanceof ApiError ? err.message : 'Unable to delete episode.');
    } finally {
      setDeletingEp(false);
    }
  }

  const customItems = (overview?.items ?? []).filter((item) => item.isCustom);
  const builtInCount = (overview?.items ?? []).filter((item) => !item.isCustom).length;
  const isCuratedBackdrop = (overview?.curatedBackdrops ?? []).some((b) => b.url === backdropUrl);

  const searchTokens = librarySearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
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
    <>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Publish / Edit Video Form */}
        <form
          onSubmit={props.onSubmit}
          className="lg:col-span-7 bg-[#12141A] border border-white/10 rounded-2xl p-6 sm:p-7 space-y-6"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white">
              {editingId ? 'Edit Published Video' : 'Add New Video Title'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={props.onResetForm}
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
                {props.uploadingVideo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                <span>{props.uploadingVideo ? 'Uploading...' : 'Upload MP4 / WebM'}</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm"
                  onChange={props.onVideoUpload}
                  disabled={props.uploadingVideo}
                  className="hidden"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">Active Stream File</label>
                <select
                  value={props.mediaFilename}
                  onChange={(e) => props.onMediaFilenameChange(e.target.value)}
                  disabled={props.isUpcoming}
                  className="w-full bg-[#12141A] border border-white/15 rounded-lg px-3 py-2 text-xs text-white disabled:opacity-50"
                >
                  {props.mediaFilename && props.mediaFilename.startsWith('custom-') && (
                    <option value={props.mediaFilename}>Uploaded: {props.mediaFilename}</option>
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
                    checked={props.isUpcoming}
                    onChange={(e) => props.onIsUpcomingChange(e.target.checked)}
                    className="accent-[#E50914]"
                  />
                  Coming Soon (Pre-Release)
                </label>
                {props.isUpcoming && (
                  <input
                    type="text"
                    value={props.releaseDateLabel}
                    onChange={(e) => props.onReleaseDateLabelChange(e.target.value)}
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
                {props.uploadingCover ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                <span>{props.uploadingCover ? 'Uploading...' : 'Upload Image'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={props.onCoverUpload}
                  disabled={props.uploadingCover}
                  className="hidden"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-4 items-start">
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
                      onChange={(e) => props.onBackdropUrlChange(e.target.value)}
                      onPaste={(e) => {
                        const pasted = e.clipboardData.getData('text');
                        if (pasted) {
                          e.preventDefault();
                          props.onBackdropUrlChange(pasted.trim());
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
                        onClick={() => props.onBackdropUrlChange('')}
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
                      if (e.target.value) props.onBackdropUrlChange(e.target.value);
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
                onChange={(e) => props.onTitleChange(e.target.value)}
                placeholder="e.g. Northern Telemetry"
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-white/40"
              />
            </div>

            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Format</label>
              <select
                value={props.mediaType}
                onChange={(e) => props.onMediaTypeChange(e.target.value as MediaType)}
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none"
              >
                <option value="movie">Feature Film</option>
                <option value="show">Series / Show</option>
              </select>
            </div>
          </div>

          {props.mediaType === 'show' && (
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Seasons &amp; Episodes Label</label>
              <input
                type="text"
                value={props.seasonsLabel}
                onChange={(e) => props.onSeasonsLabelChange(e.target.value)}
                placeholder="e.g. Limited Series · 6 Episodes"
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="block text-xs text-[#9CA3AF] mb-1.5">Tagline</label>
            <input
              type="text"
              value={props.tagline}
              onChange={(e) => props.onTaglineChange(e.target.value)}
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
                value={props.synopsis}
                onChange={(e) => props.onSynopsisChange(e.target.value)}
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
                value={props.explanation}
                onChange={(e) => props.onExplanationChange(e.target.value)}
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
                value={props.director}
                onChange={(e) => props.onDirectorChange(e.target.value)}
                placeholder="e.g. Henrik Lindqvist"
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3.5 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Cast (comma-separated)</label>
              <input
                type="text"
                value={props.castInput}
                onChange={(e) => props.onCastInputChange(e.target.value)}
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
                value={props.year}
                onChange={(e) => props.onYearChange(e.target.value)}
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Runtime Label</label>
              <input
                type="text"
                value={props.durationLabel}
                onChange={(e) => props.onDurationLabelChange(e.target.value)}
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
                disabled={props.isUpcoming}
                value={props.durationSeconds}
                onChange={(e) => props.onDurationSecondsChange(e.target.value)}
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3 py-2 text-sm text-white disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Maturity Rating</label>
              <select
                value={maturityRating}
                onChange={(e) => props.onMaturityRatingChange(e.target.value as MaturityRating)}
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
                value={props.country}
                onChange={(e) => props.onCountryChange(e.target.value)}
                placeholder="e.g. United States, Japan, Norway"
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3.5 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Card Release Status Badge</label>
              <select
                value={props.isUpcoming ? 'announcement' : props.releaseStatus}
                disabled={props.isUpcoming}
                onChange={(e) => props.onReleaseStatusChange(e.target.value as ReleaseStatus | '')}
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
                const active = props.selectedGenres.includes(g);
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => props.onToggleGenre(g)}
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
                value={props.quality}
                onChange={(e) => props.onQualityChange(e.target.value as '4K HDR' | '1080p HD')}
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3 py-2 text-sm text-white"
              >
                <option value="4K HDR">4K HDR</option>
                <option value="1080p HD">1080p HD</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Primary Audio Mix</label>
              <select
                value={props.audio}
                onChange={(e) => props.onAudioChange(e.target.value as 'Dolby Atmos' | '5.1 Surround')}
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
                  const active = props.selectedAudioCodes.includes(track.code);
                  return (
                    <button
                      key={track.code}
                      type="button"
                      onClick={() => props.onToggleAudioCode(track.code)}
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
                  const active = props.selectedSubCodes.includes(track.code);
                  return (
                    <button
                      key={track.code}
                      type="button"
                      onClick={() => props.onToggleSubCode(track.code)}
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
            {!props.isUpcoming && (
              <label className="flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={props.featured}
                  onChange={(e) => props.onFeaturedChange(e.target.checked)}
                  className="accent-[#E50914]"
                />
                Feature on Home Hero Banner
              </label>
            )}
            <label className="flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
              <input
                type="checkbox"
                checked={props.highPopularity}
                onChange={(e) => props.onHighPopularityChange(e.target.checked)}
                className="accent-[#E50914]"
              />
              Highlight in Popular Row
            </label>
          </div>

          <button
            type="submit"
            disabled={props.saving}
            className="w-full py-3 rounded-xl bg-[#E50914] hover:bg-[#C80812] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            {props.saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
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
                  onClick={() => props.onLibraryScopeChange('all')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    libraryScope === 'all' ? 'bg-white text-[#08090B]' : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  All ({builtInCount + customItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => props.onLibraryScopeChange('custom')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    libraryScope === 'custom' ? 'bg-white text-[#08090B]' : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  Admin Custom ({customItems.length})
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={librarySearch}
                  onChange={(e) => props.onLibrarySearchChange(e.target.value)}
                  placeholder="Filter by title, director, or genre..."
                  aria-label="Search library titles, directors, and genres"
                  className="w-full pl-9 pr-8 py-2 bg-[#08090B] border border-white/15 rounded-xl text-xs text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
                />
                {librarySearch && (
                  <button
                    type="button"
                    onClick={() => props.onLibrarySearchChange('')}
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
                      onClick={() => props.onLibrarySearchChange('')}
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
                  <div key={item.id} className="rounded-xl bg-[#0B0D12] border border-white/10 p-3.5 space-y-2.5">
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
                          {item.mediaType === 'show' && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-200 border border-sky-400/30">
                              Series
                            </span>
                          )}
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
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-white/5">
                      {item.mediaType === 'show' && !item.isUpcoming && (
                        <button
                          type="button"
                          onClick={() => {
                            setManagingSeries(item);
                            void loadSeriesEpisodes(item);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-xs text-sky-200"
                        >
                          <Layers className="w-3 h-3" />
                          Episodes
                        </button>
                      )}
                      {!item.isUpcoming && (
                        <button
                          type="button"
                          onClick={() =>
                            props.onPlayMedia({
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
                            onClick={() => props.onStartEditing(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-xs text-white"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => props.onRequestDelete(item)}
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

      {/* Manage Series Episodes Modal */}
      {managingSeries && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 px-4 py-8 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={`Manage episodes for ${managingSeries.title}`}
          onClick={() => setManagingSeries(null)}
        >
          <div
            className="w-full max-w-2xl bg-[#12141A] border border-white/15 rounded-2xl p-6 shadow-2xl space-y-5 my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-widest text-[#E50914]">
                  Episode Manager
                </div>
                <h3 className="font-display text-xl font-bold text-white mt-0.5">
                  {managingSeries.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setManagingSeries(null)}
                aria-label="Close episode manager"
                className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddEpisode} className="bg-[#0B0D12] border border-white/10 rounded-xl p-4 space-y-3">
              <div className="text-xs font-semibold text-white">Add Episode</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Season</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={epSeason}
                    onChange={(e) => setEpSeason(e.target.value)}
                    className="w-full bg-[#12141A] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Episode #</label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    required
                    value={epNumber}
                    onChange={(e) => setEpNumber(e.target.value)}
                    className="w-full bg-[#12141A] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Runtime Label</label>
                  <input
                    type="text"
                    value={epDurationLabel}
                    onChange={(e) => setEpDurationLabel(e.target.value)}
                    className="w-full bg-[#12141A] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Clip Seconds</label>
                  <input
                    type="number"
                    min={5}
                    max={36000}
                    value={epDurationSeconds}
                    onChange={(e) => setEpDurationSeconds(e.target.value)}
                    className="w-full bg-[#12141A] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  minLength={2}
                  value={epTitle}
                  onChange={(e) => setEpTitle(e.target.value)}
                  placeholder="Episode title *"
                  className="w-full bg-[#12141A] border border-white/15 rounded-lg px-3 py-2 text-xs text-white"
                />
                <select
                  value={epMediaFilename}
                  onChange={(e) => setEpMediaFilename(e.target.value)}
                  className="w-full bg-[#12141A] border border-white/15 rounded-lg px-3 py-2 text-xs text-white"
                >
                  {(overview?.studioVideos ?? []).map((f) => (
                    <option key={f} value={f}>
                      Stream: {f}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={2}
                value={epSynopsis}
                onChange={(e) => setEpSynopsis(e.target.value)}
                placeholder="Episode synopsis..."
                className="w-full bg-[#12141A] border border-white/15 rounded-lg px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                disabled={epSaving || epTitle.trim().length < 2}
                className="px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5"
              >
                {epSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Add Episode
              </button>
            </form>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {loadingEpisodes ? (
                <div className="py-6 text-center text-xs text-[#9CA3AF]">Loading episodes...</div>
              ) : seriesEpisodes.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#9CA3AF]">No episodes yet for this series.</div>
              ) : (
                seriesEpisodes.map((ep) => (
                  <div
                    key={ep.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[#0B0D12] border border-white/10 p-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono-code tabular-nums font-semibold text-[#E50914]">
                          S{ep.seasonNumber} E{ep.episodeNumber}
                        </span>
                        <span className="font-semibold text-white truncate">{ep.title}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-[#9CA3AF]">
                          {ep.isCustom ? 'Custom' : 'Studio'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#9CA3AF] truncate mt-0.5">{ep.durationLabel} · {ep.synopsis}</div>
                    </div>
                    {ep.isCustom && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteEp(ep)}
                        aria-label={`Delete S${ep.seasonNumber} E${ep.episodeNumber}`}
                        className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#FCA5A5] hover:bg-[#E50914]/15 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteEp)}
        title="Delete Episode"
        description={`Remove S${confirmDeleteEp?.seasonNumber ?? 1} E${confirmDeleteEp?.episodeNumber ?? 1} "${confirmDeleteEp?.title ?? ''}" from "${managingSeries?.title ?? ''}"? This will be logged in the Activity Log.`}
        confirmLabel="Delete Episode"
        busy={deletingEp}
        onCancel={() => {
          if (!deletingEp) setConfirmDeleteEp(null);
        }}
        onConfirm={() => {
          if (confirmDeleteEp) void handleDeleteEpisode(confirmDeleteEp);
        }}
      />
    </>
  );
}
