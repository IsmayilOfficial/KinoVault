import {
  Activity,
  BarChart3,
  Eye,
  Film,
  Flag,
  Layers,
  LifeBuoy,
  MessageSquare,
  RefreshCw,
  Star,
  TrendingUp,
} from 'lucide-react';
import type { AdminAnalyticsResponse } from '../../types';

interface AdminAnalyticsTabProps {
  analytics: AdminAnalyticsResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onNavigateTab: (tab: 'library' | 'moderation' | 'issues' | 'activity') => void;
}

function formatCompactNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function AdminAnalyticsTab({
  analytics,
  loading,
  onRefresh,
  onNavigateTab,
}: AdminAnalyticsTabProps) {
  if (loading && !analytics) {
    return (
      <div className="bg-[#12141A] border border-white/10 rounded-2xl p-12 text-center text-sm text-[#9CA3AF]">
        Loading library analytics...
      </div>
    );
  }

  if (!analytics) {
    return (
      <div className="bg-[#12141A] border border-white/10 rounded-2xl p-12 text-center space-y-3">
        <BarChart3 className="w-8 h-8 text-[#6B7280] mx-auto" />
        <p className="text-sm text-white font-medium">Analytics unavailable</p>
        <button
          type="button"
          onClick={onRefresh}
          className="px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white"
        >
          Retry
        </button>
      </div>
    );
  }

  const { summary, topWatched, topRated, genreBreakdown } = analytics;
  const maxViews = Math.max(1, ...topWatched.map((t) => t.viewCount));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Library Performance &amp; Ratings</h2>
          <p className="text-xs text-[#9CA3AF]">
            Live snapshot across catalog views, watch completions, household ratings, and moderation health.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="px-3.5 py-2 rounded-lg bg-[#12141A] hover:bg-[#1D2029] border border-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#12141A] border border-white/10 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#9CA3AF]">
            <span>Catalog Views</span>
            <Eye className="w-4 h-4 text-[#E50914]" />
          </div>
          <div className="font-display text-3xl font-bold text-white font-mono-code tabular-nums">
            {formatCompactNumber(summary.totalViews)}
          </div>
          <div className="text-[11px] text-[#9CA3AF]">
            {summary.totalWatchSessions} household session{summary.totalWatchSessions === 1 ? '' : 's'}
          </div>
        </div>

        <div className="bg-[#12141A] border border-white/10 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#9CA3AF]">
            <span>Completion Rate</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="font-display text-3xl font-bold text-white font-mono-code tabular-nums">
            {summary.completionRate}%
          </div>
          <div className="text-[11px] text-[#9CA3AF]">
            {summary.completedSessions} of {summary.totalWatchSessions} sessions finished
          </div>
        </div>

        <div className="bg-[#12141A] border border-white/10 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#9CA3AF]">
            <span>Household Rating</span>
            <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
          </div>
          <div className="font-display text-3xl font-bold text-amber-300 font-mono-code tabular-nums">
            {summary.averageRating !== null ? summary.averageRating.toFixed(1) : '—'}
            {summary.averageRating !== null && <span className="text-base text-[#9CA3AF] font-normal"> / 5</span>}
          </div>
          <div className="text-[11px] text-[#9CA3AF]">
            Across {summary.totalRatings} rating{summary.totalRatings === 1 ? '' : 's'}
          </div>
        </div>

        <div className="bg-[#12141A] border border-white/10 rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#9CA3AF]">
            <span>Library Size</span>
            <Layers className="w-4 h-4 text-sky-400" />
          </div>
          <div className="font-display text-3xl font-bold text-white font-mono-code tabular-nums">
            {summary.totalTitles}
          </div>
          <div className="text-[11px] text-[#9CA3AF]">
            {summary.moviesCount} films · {summary.showsCount} series · {summary.totalEpisodes} episodes
          </div>
        </div>
      </div>

      {/* Main Analytics Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Top Watched Titles */}
        <section className="lg:col-span-7 bg-[#12141A] border border-white/10 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-white inline-flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#E50914]" />
              Most Watched Titles
            </h3>
            <span className="text-[11px] text-[#9CA3AF]">Catalog views &amp; household completion</span>
          </div>

          <div className="space-y-3.5">
            {topWatched.map((entry) => {
              const barWidth = Math.max(4, Math.round((entry.viewCount / maxViews) * 100));
              return (
                <div key={entry.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={entry.backdropUrl}
                        alt={entry.title}
                        referrerPolicy="no-referrer"
                        className="w-12 aspect-video rounded object-cover bg-[#08090B] shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{entry.title}</div>
                        <div className="text-[11px] text-[#9CA3AF]">
                          {entry.mediaType === 'show' ? 'Series' : 'Film'} · {entry.maturityRating}
                          {entry.watchSessions > 0 ? ` · ${entry.completionRate}% completed` : ''}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono-code tabular-nums text-xs font-semibold text-white shrink-0">
                      {entry.viewCount.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div className="h-full bg-[#E50914] rounded-full" style={{ width: `${barWidth}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Top Rated Titles */}
        <section className="lg:col-span-5 bg-[#12141A] border border-white/10 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-white inline-flex items-center gap-2">
              <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
              Highest Rated by Household
            </h3>
          </div>

          {topRated.length === 0 ? (
            <div className="py-10 text-center rounded-xl bg-[#0B0D12] border border-white/10 text-xs text-[#9CA3AF]">
              No household ratings recorded yet. Rate titles inside Title Details to populate this chart.
            </div>
          ) : (
            <div className="space-y-2.5">
              {topRated.map((entry, idx) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#0B0D12] border border-white/10 p-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono-code tabular-nums text-xs font-bold text-[#9CA3AF] w-5 text-center shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{entry.title}</div>
                      <div className="text-[11px] text-[#9CA3AF]">
                        {entry.mediaType === 'show' ? 'Series' : 'Film'} · {entry.ratingCount} vote{entry.ratingCount === 1 ? '' : 's'}
                      </div>
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-1 font-mono-code tabular-nums text-xs font-bold text-amber-300 shrink-0">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    {entry.averageRating.toFixed(1)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Bottom Row: Genre Breakdown + Operations Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-[#12141A] border border-white/10 rounded-2xl p-6 space-y-4">
          <h3 className="font-display text-base font-semibold text-white inline-flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#E50914]" />
            Genre View Share
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {genreBreakdown.map((g) => (
              <div key={g.genre} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-white">{g.genre}</span>
                  <span className="font-mono-code tabular-nums text-[#9CA3AF]">
                    {g.titleCount} title{g.titleCount === 1 ? '' : 's'} · {formatCompactNumber(g.viewCount)}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div className="h-full bg-white/80 rounded-full" style={{ width: `${Math.max(5, g.sharePercent)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 bg-[#12141A] border border-white/10 rounded-2xl p-6 space-y-4">
          <h3 className="font-display text-base font-semibold text-white inline-flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" />
            Operations Snapshot
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onNavigateTab('issues')}
              className="text-left rounded-xl bg-[#0B0D12] hover:bg-[#161922] border border-white/10 p-3.5 transition-colors"
            >
              <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                <span>Open Issues</span>
                <LifeBuoy className="w-3.5 h-3.5 text-[#E50914]" />
              </div>
              <div className="font-mono-code tabular-nums text-xl font-bold text-white">{summary.openIssues}</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('moderation')}
              className="text-left rounded-xl bg-[#0B0D12] hover:bg-[#161922] border border-white/10 p-3.5 transition-colors"
            >
              <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                <span>Flagged Posts</span>
                <Flag className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <div className="font-mono-code tabular-nums text-xl font-bold text-white">{summary.flaggedComments}</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('moderation')}
              className="text-left rounded-xl bg-[#0B0D12] hover:bg-[#161922] border border-white/10 p-3.5 transition-colors"
            >
              <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                <span>Total Comments</span>
                <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
              </div>
              <div className="font-mono-code tabular-nums text-xl font-bold text-white">{summary.totalComments}</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('activity')}
              className="text-left rounded-xl bg-[#0B0D12] hover:bg-[#161922] border border-white/10 p-3.5 transition-colors"
            >
              <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                <span>Changes (7d)</span>
                <Film className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div className="font-mono-code tabular-nums text-xl font-bold text-white">{summary.recentActivity7d}</div>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
