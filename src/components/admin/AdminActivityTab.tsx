import {
  ArrowRight,
  Check,
  Copy,
  History,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type {
  MediaActivityAction,
  MediaActivityCounts,
  MediaActivityItem,
} from '../../types';
import {
  activityActionClasses,
  ActivityCoverThumb,
  formatActivityAction,
  formatDateTime,
} from './adminUtils';

export type ActivityFilterAction = 'all' | MediaActivityAction;

const ACTIVITY_FILTER_OPTIONS: { id: ActivityFilterAction; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'added', label: 'Added' },
  { id: 'updated', label: 'Updated' },
  { id: 'image_changed', label: 'Image Changed' },
  { id: 'video_uploaded', label: 'Video Uploaded' },
  { id: 'comment_deleted', label: 'Comment Moderated' },
  { id: 'deleted', label: 'Deleted' },
];

interface AdminActivityTabProps {
  activityEntries: MediaActivityItem[];
  activityCounts: MediaActivityCounts;
  activityFilter: ActivityFilterAction;
  activitySearch: string;
  activityLoading: boolean;
  activityError: string;
  copiedAccountKey: string | null;
  onFilterChange: (next: ActivityFilterAction) => void;
  onSearchChange: (next: string) => void;
  onRefresh: () => void;
  onCopyAccountId: (entryId: string, accountId: string) => void;
  onGoToLibrary: () => void;
}

export function AdminActivityTab({
  activityEntries,
  activityCounts,
  activityFilter,
  activitySearch,
  activityLoading,
  activityError,
  copiedAccountKey,
  onFilterChange,
  onSearchChange,
  onRefresh,
  onCopyAccountId,
  onGoToLibrary,
}: AdminActivityTabProps) {
  return (
    <div className="space-y-6">
      {/* Action Filter Chips & Real-Time Search Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 bg-[#12141A] border border-white/10 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter activity by action">
          {ACTIVITY_FILTER_OPTIONS.map((opt) => {
            const isActive = activityFilter === opt.id;
            const count = activityCounts[opt.id] ?? 0;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => onFilterChange(opt.id)}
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
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search title, field, profile, account ID..."
              aria-label="Search activity log"
              className="w-full bg-[#08090B] border border-white/15 rounded-lg pl-8 pr-8 py-2 text-xs text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
            />
            {activitySearch && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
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
                onFilterChange('all');
                onSearchChange('');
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
            onClick={onRefresh}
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
            onClick={onRefresh}
            className="px-3 py-1.5 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white whitespace-nowrap"
          >
            Retry
          </button>
        </div>
      )}

      {!activityLoading && !activityError && activityCounts.all > 0 && (
        <div className="flex items-center justify-between text-xs text-[#9CA3AF] px-1">
          <span className="font-mono-code tabular-nums">
            Showing {activityEntries.length} of {activityCounts.all} recorded{' '}
            {activityCounts.all === 1 ? 'change' : 'changes'}
          </span>
          <span>Retention: latest 200 entries per account</span>
        </div>
      )}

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
              ? 'Publish a new title, update metadata, upload a video or cover image, moderate comments, or remove a title to see changes tracked here.'
              : 'Try clearing the search query or switching back to the All action filter.'}
          </p>
          <div className="pt-2">
            {activityCounts.all === 0 ? (
              <button
                type="button"
                onClick={onGoToLibrary}
                className="px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white transition-colors"
              >
                Go to Media Library
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onFilterChange('all');
                  onSearchChange('');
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
                        onClick={() => onCopyAccountId(entry.id, entry.adminAccountId)}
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
  );
}
