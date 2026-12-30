import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { BarChart3, Bookmark, CheckCircle2, Clock, Film, Play, Search, Shield, Trash2, X } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api';
import type {
  AccountInfo,
  AvatarKey,
  BookmarksResponse,
  EpisodeItem,
  MediaBookmarkItem,
  MediaItem,
  ProfileStatsResponse,
  UserProfile,
  WatchHistoryEntry,
} from '../types';
import { ConfirmDialog } from './admin/adminUtils';
import { formatTime } from './player/playerTypes';
import { AVATAR_KEYS, ProfileAvatar } from './ProfileAvatar';
import { useToast } from './ToastContainer';

type HistoryFilter = 'all' | 'in_progress' | 'completed' | 'movie' | 'show';

const SUBTITLE_DEFAULT_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Remember last used' },
  { value: 'off', label: 'Off by default' },
  { value: 'en-cc', label: 'English [CC]' },
  { value: 'es', label: 'Español' },
  { value: 'fr', label: 'Français' },
];

interface ProfileHistoryViewProps {
  account: AccountInfo;
  activeProfile: UserProfile;
  catalog: MediaItem[];
  onProfileUpdated: (profile: UserProfile, account: AccountInfo) => void;
  onPlayMedia: (
    item: MediaItem,
    episode?: EpisodeItem | null,
    allEpisodes?: EpisodeItem[],
    initialPositionSeconds?: number | null
  ) => void;
  onHistoryCleared?: () => void;
  onBrowse: () => void;
}

function formatWatchedAt(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTotalWatchTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0m';
  const totalMin = Math.floor(seconds / 60);
  const remSec = Math.floor(seconds % 60);
  if (totalMin === 0) return `${remSec}s`;
  if (totalMin >= 60) {
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${totalMin}m`;
}

function entryKey(entry: WatchHistoryEntry): string {
  return `${entry.mediaId}::${entry.episodeId ?? ''}`;
}

export function ProfileHistoryView({
  account,
  activeProfile,
  catalog,
  onProfileUpdated,
  onPlayMedia,
  onHistoryCleared,
  onBrowse,
}: ProfileHistoryViewProps) {
  const [name, setName] = useState(activeProfile.name);
  const [avatarKey, setAvatarKey] = useState<AvatarKey>(activeProfile.avatarKey);
  const [defaultSubtitleCode, setDefaultSubtitleCode] = useState<string>(
    activeProfile.defaultSubtitleCode ?? ''
  );
  const [autoSkipIntro, setAutoSkipIntro] = useState<boolean>(Boolean(activeProfile.autoSkipIntro));
  const [autoPlayTrailers, setAutoPlayTrailers] = useState<boolean>(
    Boolean(activeProfile.autoPlayTrailers)
  );
  const [displayName, setDisplayName] = useState(account.displayName);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [saveError, setSaveError] = useState('');

  const [history, setHistory] = useState<WatchHistoryEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const { showToast } = useToast();
  const [bookmarks, setBookmarks] = useState<MediaBookmarkItem[]>([]);
  const [loadingBookmarks, setLoadingBookmarks] = useState(true);
  const [stats, setStats] = useState<ProfileStatsResponse | null>(null);
  const [loadingStats, setLoadingStats] = useState(true);

  useEffect(() => {
    setName(activeProfile.name);
    setAvatarKey(activeProfile.avatarKey);
    setDefaultSubtitleCode(activeProfile.defaultSubtitleCode ?? '');
    setAutoSkipIntro(Boolean(activeProfile.autoSkipIntro));
    setAutoPlayTrailers(Boolean(activeProfile.autoPlayTrailers));
    setDisplayName(account.displayName);
  }, [account.displayName, activeProfile]);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const data = await apiRequest<{ history: WatchHistoryEntry[] }>('/api/history');
      setHistory(data.history);
    } catch {
      setHistory([]);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  const loadBookmarks = useCallback(async () => {
    setLoadingBookmarks(true);
    try {
      const data = await apiRequest<BookmarksResponse>('/api/bookmarks');
      setBookmarks(data.bookmarks);
    } catch {
      setBookmarks([]);
    } finally {
      setLoadingBookmarks(false);
    }
  }, []);

  const loadStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const data = await apiRequest<ProfileStatsResponse>('/api/account/profile/stats');
      setStats(data);
    } catch {
      setStats(null);
    } finally {
      setLoadingStats(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
    void loadBookmarks();
    void loadStats();
  }, [activeProfile.id, loadBookmarks, loadHistory, loadStats]);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveMessage('');
    setSaveError('');
    try {
      const res = await apiRequest<{ activeProfile: UserProfile; account: AccountInfo }>(
        '/api/account/profile',
        {
          method: 'PATCH',
          body: {
            name,
            avatarKey,
            defaultSubtitleCode: defaultSubtitleCode === '' ? null : defaultSubtitleCode,
            autoSkipIntro,
            autoPlayTrailers,
            ...(activeProfile.isPrimary ? { displayName } : {}),
          },
        }
      );
      onProfileUpdated(res.activeProfile, res.account);
      setSaveMessage('Profile details updated.');
      showToast('Profile settings saved.', 'success');
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to update profile.';
      setSaveError(msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveEntry(entry: WatchHistoryEntry) {
    const query = entry.episodeId ? `?episodeId=${encodeURIComponent(entry.episodeId)}` : '';
    try {
      await apiRequest(`/api/history/${encodeURIComponent(entry.mediaId)}${query}`, { method: 'DELETE' });
      const target = entryKey(entry);
      setHistory((prev) => prev.filter((h) => entryKey(h) !== target));
      void loadStats();
      showToast(`Removed "${entry.title}" from watch history.`, 'info');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Unable to remove history entry.', 'error');
    }
  }

  async function handleClearAll() {
    setClearingAll(true);
    try {
      await apiRequest('/api/history', { method: 'DELETE' });
      setHistory([]);
      setConfirmClearAll(false);
      onHistoryCleared?.();
      void loadStats();
      showToast('Watch history cleared.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Unable to clear watch history.', 'error');
    } finally {
      setClearingAll(false);
    }
  }

  async function handleDeleteBookmark(id: string) {
    try {
      await apiRequest(`/api/bookmarks/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setBookmarks((prev) => prev.filter((b) => b.id !== id));
      void loadStats();
      showToast('Bookmark deleted.', 'info');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Unable to delete bookmark.', 'error');
    }
  }

  function handleJumpToBookmark(bm: MediaBookmarkItem) {
    const mediaItem = catalog.find((m) => m.id === bm.mediaId);
    if (!mediaItem) return;
    if (bm.episodeId) {
      const ep: EpisodeItem = {
        id: bm.episodeId,
        mediaId: bm.mediaId,
        seasonNumber: bm.seasonNumber ?? 1,
        episodeNumber: bm.episodeNumber ?? 1,
        title: bm.episodeTitle ?? 'Episode',
        synopsis: mediaItem.synopsis,
        durationLabel: mediaItem.durationLabel,
        durationSeconds: mediaItem.durationSeconds || 24,
        thumbnailUrl: bm.backdropUrl,
        progressSeconds: bm.positionSec,
      };
      onPlayMedia(mediaItem, ep, undefined, bm.positionSec);
    } else {
      onPlayMedia(mediaItem, null, undefined, bm.positionSec);
    }
  }

  function handleResume(entry: WatchHistoryEntry, mediaItem: MediaItem) {
    if (entry.episodeId) {
      const ep: EpisodeItem = {
        id: entry.episodeId,
        mediaId: entry.mediaId,
        seasonNumber: entry.seasonNumber ?? 1,
        episodeNumber: entry.episodeNumber ?? 1,
        title: entry.episodeTitle ?? 'Episode',
        synopsis: mediaItem.synopsis,
        durationLabel: entry.durationLabel,
        durationSeconds: entry.durationSeconds || 24,
        thumbnailUrl: entry.backdropUrl,
        progressSeconds: entry.completed ? 0 : entry.lastPositionSeconds,
        completed: entry.completed,
      };
      onPlayMedia(mediaItem, ep);
    } else {
      onPlayMedia(mediaItem, null);
    }
  }

  const filterCounts = useMemo(
    () => ({
      all: history.length,
      in_progress: history.filter((h) => !h.completed && h.lastPositionSeconds > 0).length,
      completed: history.filter((h) => h.completed).length,
      movie: history.filter((h) => h.mediaType === 'movie').length,
      show: history.filter((h) => h.mediaType === 'show').length,
    }),
    [history]
  );

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return history.filter((entry) => {
      if (historyFilter === 'in_progress' && (entry.completed || entry.lastPositionSeconds <= 0)) return false;
      if (historyFilter === 'completed' && !entry.completed) return false;
      if (historyFilter === 'movie' && entry.mediaType !== 'movie') return false;
      if (historyFilter === 'show' && entry.mediaType !== 'show') return false;
      if (q) {
        const hay = `${entry.title} ${entry.episodeTitle ?? ''}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [history, historyFilter, historySearch]);

  return (
    <div className="max-w-[1440px] mx-auto px-6 sm:px-10 pt-28 pb-20 space-y-10">
      <div className="border-b border-white/10 pb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-white mb-1.5">
            Profile &amp; Watch History
          </h1>
          <p className="text-sm text-[#9CA3AF]">
            Update your viewer identity, filter playback history, resume episodes, or remove entries for {activeProfile.name}.
          </p>
        </div>
        <div className="text-xs text-[#9CA3AF]">
          Rating Cap: <span className="text-white font-medium">{activeProfile.maxRating}</span>
        </div>
      </div>

      {/* Viewing Stats & Top Genres */}
      <section className="bg-[#12141A] border border-white/10 rounded-2xl p-6 space-y-5" aria-label="Viewing stats and top genres">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BarChart3 className="w-4 h-4 text-[#E50914]" />
            <h2 className="font-display text-lg font-semibold text-white">
              Viewing Stats &amp; Top Genres
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3AF]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#08090B] border border-white/10">
              <Shield className="w-3.5 h-3.5 text-[#E50914]" />
              <span>Cap {activeProfile.maxRating}</span>
              {(activeProfile.blockedGenres?.length ?? 0) > 0 && (
                <span>· {activeProfile.blockedGenres!.length} genre(s) hidden</span>
              )}
              {(activeProfile.blockedMediaIds?.length ?? 0) > 0 && (
                <span>· {activeProfile.blockedMediaIds!.length} title(s) blocked</span>
              )}
              {activeProfile.isKids && activeProfile.kidsExitPinRequired && (
                <span>· Kids Lock PIN ON</span>
              )}
            </span>
          </div>
        </div>

        {loadingStats ? (
          <div className="py-4 text-xs text-[#9CA3AF]">Calculating profile viewing stats...</div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-[#08090B] border border-white/10">
                <div className="text-[11px] text-[#9CA3AF]">Total Watch Time</div>
                <div className="font-display text-xl font-bold text-white mt-1 tabular-nums">
                  {formatTotalWatchTime(stats?.totalWatchSeconds ?? 0)}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#08090B] border border-white/10">
                <div className="text-[11px] text-[#9CA3AF]">Titles Watched</div>
                <div className="font-display text-xl font-bold text-white mt-1 tabular-nums">
                  {stats?.totalWatched ?? 0}
                  <span className="text-xs font-normal text-[#9CA3AF] ml-1.5">
                    ({stats?.completedCount ?? 0} done)
                  </span>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#08090B] border border-white/10">
                <div className="text-[11px] text-[#9CA3AF]">Bookmarks &amp; Ratings</div>
                <div className="font-display text-xl font-bold text-white mt-1 tabular-nums">
                  {stats?.bookmarksCount ?? bookmarks.length}
                  <span className="text-xs font-normal text-[#9CA3AF] ml-1.5">
                    / {stats?.ratingsCount ?? 0}★
                  </span>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#08090B] border border-white/10">
                <div className="text-[11px] text-[#9CA3AF]">Daily Screen Time</div>
                {stats?.dailyLimitMinutes ? (
                  <>
                    <div className="font-display text-xl font-bold text-white mt-1 tabular-nums">
                      {formatTotalWatchTime(stats.dailyWatchSeconds)}
                      <span className="text-xs font-normal text-[#9CA3AF]">
                        /{stats.dailyLimitMinutes}m
                      </span>
                    </div>
                    <div className="mt-1.5 h-1 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-[#E50914]"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round((stats.dailyWatchSeconds / (stats.dailyLimitMinutes * 60)) * 100)
                          )}%`,
                        }}
                      />
                    </div>
                  </>
                ) : (
                  <div className="font-display text-xl font-bold text-white mt-1">Unlimited</div>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 p-4 rounded-xl bg-[#08090B] border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">Top Genres</span>
                <span className="text-[#9CA3AF]">
                  {stats?.topGenres?.length ? 'By watch activity' : 'No genre history yet'}
                </span>
              </div>
              {stats?.topGenres && stats.topGenres.length > 0 ? (
                <div className="space-y-2">
                  {stats.topGenres.map((g) => (
                    <div key={g.genre} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#E5E7EB] font-medium">{g.genre}</span>
                        <span className="font-mono-code tabular-nums text-[11px] text-[#9CA3AF]">
                          {g.titlesCount} {g.titlesCount === 1 ? 'title' : 'titles'} ·{' '}
                          {formatTotalWatchTime(g.watchSeconds)} ({g.sharePercent}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-[#E50914] rounded-full"
                          style={{ width: `${Math.min(100, g.sharePercent)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#9CA3AF]">
                  Watch a film or episode to unlock your top genre breakdown.
                </p>
              )}
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Basic Profile Info Form */}
        <section className="lg:col-span-4 bg-[#12141A] border border-white/10 rounded-2xl p-6">
          <div className="flex items-center gap-4 mb-6">
            <ProfileAvatar name={name || activeProfile.name} avatarKey={avatarKey} size="lg" />
            <div className="min-w-0">
              <div className="font-display text-lg font-semibold text-white truncate">
                {name || activeProfile.name}
              </div>
              <div className="text-xs text-[#9CA3AF] truncate">{account.email}</div>
            </div>
          </div>

          {saveError && (
            <div role="alert" className="mb-4 px-3 py-2 rounded-lg bg-[#E50914]/15 border border-[#E50914]/40 text-xs text-[#FCA5A5]">
              {saveError}
            </div>
          )}
          {saveMessage && (
            <div className="mb-4 px-3 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300">
              {saveMessage}
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div>
              <label htmlFor="prof-name" className="block text-xs font-medium text-[#D1D5DB] mb-1.5">
                Profile Name
              </label>
              <input
                id="prof-name"
                type="text"
                required
                maxLength={24}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#08090B] border border-white/15 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
              />
            </div>

            {activeProfile.isPrimary && (
              <div>
                <label htmlFor="prof-household" className="block text-xs font-medium text-[#D1D5DB] mb-1.5">
                  Household Display Name
                </label>
                <input
                  id="prof-household"
                  type="text"
                  required
                  minLength={2}
                  maxLength={40}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#08090B] border border-white/15 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
                />
              </div>
            )}

            <div>
              <span className="block text-xs font-medium text-[#D1D5DB] mb-2">Avatar Tone</span>
              <div className="flex flex-wrap items-center gap-2">
                {AVATAR_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setAvatarKey(key)}
                    aria-label={`Select ${key} avatar`}
                    className={`rounded-xl p-0.5 transition-transform ${
                      avatarKey === key ? 'ring-2 ring-[#E50914] scale-105' : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    <ProfileAvatar name={name || 'K'} avatarKey={key} size="md" />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="prof-sub-default" className="block text-xs font-medium text-[#D1D5DB] mb-1.5">
                Default Subtitle Language
              </label>
              <select
                id="prof-sub-default"
                value={defaultSubtitleCode}
                onChange={(e) => setDefaultSubtitleCode(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-[#08090B] border border-white/15 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
              >
                {SUBTITLE_DEFAULT_OPTIONS.map((opt) => (
                  <option key={opt.value || 'auto'} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-xl bg-[#08090B] border border-white/10 p-3.5 space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Playback Automation
              </div>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSkipIntro}
                  onChange={(e) => setAutoSkipIntro(e.target.checked)}
                  className="mt-0.5 accent-[#E50914] rounded"
                />
                <span>
                  <span className="block text-xs font-medium text-white">Auto-skip intros</span>
                  <span className="block text-[11px] text-[#9CA3AF]">
                    Jump automatically past opening credits during solo playback
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPlayTrailers}
                  onChange={(e) => setAutoPlayTrailers(e.target.checked)}
                  className="mt-0.5 accent-[#E50914] rounded"
                />
                <span>
                  <span className="block text-xs font-medium text-white">Auto-play muted trailers</span>
                  <span className="block text-[11px] text-[#9CA3AF]">
                    Play silent preview clips on featured Hero banners and Detail views
                  </span>
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 px-4 bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors"
            >
              {saving ? 'Saving...' : 'Save Profile Changes'}
            </button>
          </form>
        </section>

        {/* Watch History Timeline */}
        <section className="lg:col-span-8 bg-[#12141A] border border-white/10 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-[#E50914]" />
              <h2 className="font-display text-lg font-semibold text-white">Watch History</h2>
              <span className="font-mono-code tabular-nums text-xs text-[#9CA3AF]">
                ({history.length})
              </span>
            </div>

            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="text-xs font-medium text-[#9CA3AF] hover:text-[#FCA5A5] transition-colors"
              >
                Clear All History
              </button>
            )}
          </div>

          {history.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/10">
              <div className="flex flex-wrap items-center gap-1.5">
                {([
                  ['all', `All (${filterCounts.all})`],
                  ['in_progress', `In Progress (${filterCounts.in_progress})`],
                  ['completed', `Completed (${filterCounts.completed})`],
                  ['movie', `Movies (${filterCounts.movie})`],
                  ['show', `Series (${filterCounts.show})`],
                ] as [HistoryFilter, string][]).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setHistoryFilter(key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                      historyFilter === key
                        ? 'bg-white text-[#08090B] border-white'
                        : 'bg-[#08090B] text-[#D1D5DB] border-white/15 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-52">
                <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Filter history..."
                  aria-label="Filter watch history"
                  className="w-full pl-8 pr-7 py-1.5 bg-[#08090B] border border-white/15 rounded-lg text-xs text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
                />
                {historySearch && (
                  <button
                    type="button"
                    onClick={() => setHistorySearch('')}
                    aria-label="Clear history search"
                    className="p-1 text-[#9CA3AF] hover:text-white absolute right-1.5 top-1/2 -translate-y-1/2"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          {loadingHistory ? (
            <div className="py-12 text-center text-sm text-[#9CA3AF]">Loading watch history...</div>
          ) : history.length === 0 ? (
            <div className="py-14 text-center bg-[#08090B] border border-white/10 rounded-xl">
              <Film className="w-8 h-8 text-[#6B7280] mx-auto mb-3" />
              <p className="text-sm font-medium text-white mb-1">No watch history yet</p>
              <p className="text-xs text-[#9CA3AF] mb-4">
                Films and episodes you watch will appear here for quick resuming.
              </p>
              <button
                type="button"
                onClick={onBrowse}
                className="px-4 py-2 bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white rounded-lg"
              >
                Browse Titles
              </button>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="py-10 text-center bg-[#08090B] border border-white/10 rounded-xl text-xs text-[#9CA3AF]">
              No history entries match your current filter.
            </div>
          ) : (
            <div className="divide-y divide-white/10">
              {filteredHistory.map((entry) => {
                const pct =
                  entry.durationSeconds > 0
                    ? Math.min(100, Math.round((entry.lastPositionSeconds / entry.durationSeconds) * 100))
                    : 0;
                const mediaItem = catalog.find((m) => m.id === entry.mediaId);

                return (
                  <div
                    key={entryKey(entry)}
                    className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="w-32 aspect-video rounded-lg overflow-hidden bg-[#08090B] border border-white/10 shrink-0 relative">
                        <img
                          src={entry.backdropUrl}
                          alt={entry.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        {(pct > 0 || entry.completed) && (
                          <div className="absolute bottom-0 inset-x-0 h-1 bg-white/20">
                            <div
                              className="h-full bg-[#E50914]"
                              style={{ width: `${entry.completed ? 100 : pct}%` }}
                            />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-sm text-white truncate">{entry.title}</span>
                          {entry.episodeId && entry.seasonNumber && entry.episodeNumber && (
                            <span className="font-mono-code tabular-nums text-[11px] px-1.5 py-0.5 rounded bg-white/10 text-[#E5E7EB]">
                              S{entry.seasonNumber} E{entry.episodeNumber}
                            </span>
                          )}
                          {entry.completed && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                              <CheckCircle2 className="w-2.5 h-2.5" />
                              Completed
                            </span>
                          )}
                        </div>
                        {entry.episodeTitle && (
                          <div className="text-xs text-[#D1D5DB] truncate mt-0.5">
                            {entry.episodeTitle}
                          </div>
                        )}
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#9CA3AF]">
                          <span>{entry.mediaType === 'show' ? 'Series' : 'Movie'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{entry.year}</span>
                          <span aria-hidden="true">·</span>
                          <span>{entry.maturityRating}</span>
                          <span aria-hidden="true">·</span>
                          <span>{entry.completed ? 'Finished' : `${pct}% watched`}</span>
                        </div>
                        <div className="mt-1 text-xs text-[#6B7280] font-mono-code">
                          Last watched {formatWatchedAt(entry.watchedAt)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {mediaItem && (
                        <button
                          type="button"
                          onClick={() => handleResume(entry, mediaItem)}
                          className="px-3.5 py-2 bg-[#1D2029] hover:bg-[#262A36] border border-white/10 text-xs font-medium text-white rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          {entry.completed || entry.lastPositionSeconds === 0 ? 'Watch Again' : 'Resume'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleRemoveEntry(entry)}
                        aria-label={`Remove ${entry.title}${entry.episodeTitle ? ` ${entry.episodeTitle}` : ''} from watch history`}
                        className="p-2 text-[#9CA3AF] hover:text-[#FCA5A5] hover:bg-[#E50914]/15 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Saved Bookmarks & Scene Notes */}
      <section className="bg-[#12141A] border border-white/10 rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Bookmark className="w-4 h-4 text-[#E50914]" />
            <h2 className="font-display text-lg font-semibold text-white">
              Saved Bookmarks &amp; Scene Notes
            </h2>
            <span className="font-mono-code tabular-nums text-xs text-[#9CA3AF]">
              ({bookmarks.length})
            </span>
          </div>
          <span className="text-xs text-[#9CA3AF] hidden sm:inline">
            Capture moments right inside the video player (B)
          </span>
        </div>

        {loadingBookmarks ? (
          <div className="py-8 text-center text-xs text-[#9CA3AF]">Loading saved bookmarks...</div>
        ) : bookmarks.length === 0 ? (
          <div className="py-10 text-center bg-[#08090B] border border-white/10 rounded-xl text-xs text-[#9CA3AF]">
            No scene bookmarks yet. While watching any title, press <kbd className="font-mono-code px-1.5 py-0.5 rounded bg-white/10 text-white">B</kbd> or click the Bookmark button in the player bar to save a moment.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {bookmarks.map((bm) => {
              const hasMedia = catalog.some((m) => m.id === bm.mediaId);
              return (
                <article
                  key={bm.id}
                  className="rounded-xl bg-[#08090B] border border-white/10 p-3.5 flex items-start gap-3.5"
                >
                  <div className="w-24 aspect-video rounded-lg overflow-hidden bg-[#12141A] border border-white/10 shrink-0">
                    <img
                      src={bm.backdropUrl}
                      alt={bm.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-white truncate">{bm.title}</span>
                      {bm.episodeId && bm.seasonNumber && bm.episodeNumber && (
                        <span className="font-mono-code tabular-nums text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-[#E5E7EB]">
                          S{bm.seasonNumber} E{bm.episodeNumber}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#D1D5DB] leading-snug line-clamp-2">
                      {bm.note || 'Saved scene marker'}
                    </p>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      {hasMedia ? (
                        <button
                          type="button"
                          onClick={() => handleJumpToBookmark(bm)}
                          className="px-2.5 py-1 rounded-md bg-[#E50914]/15 hover:bg-[#E50914]/30 border border-[#E50914]/40 text-[11px] font-mono-code tabular-nums font-semibold text-[#FCA5A5] inline-flex items-center gap-1 transition-colors"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          Jump to {formatTime(bm.positionSec)}
                        </button>
                      ) : (
                        <span className="text-[11px] font-mono-code text-[#9CA3AF]">
                          {formatTime(bm.positionSec)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteBookmark(bm.id)}
                        aria-label={`Delete bookmark on ${bm.title}`}
                        className="p-1.5 text-[#9CA3AF] hover:text-[#FCA5A5] hover:bg-[#E50914]/15 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmClearAll}
        title="Clear All Watch History"
        description={`Remove all ${history.length} watch history entries and resume progress for ${activeProfile.name}?`}
        confirmLabel="Clear History"
        busy={clearingAll}
        onCancel={() => {
          if (!clearingAll) setConfirmClearAll(false);
        }}
        onConfirm={() => void handleClearAll()}
      />
    </div>
  );
}
