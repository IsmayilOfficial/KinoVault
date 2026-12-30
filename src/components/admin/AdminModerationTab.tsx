import { useState } from 'react';
import { Flag, MessageSquare, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { ProfileAvatar } from '../ProfileAvatar';
import type { MediaCommentItem } from '../../types';
import { ConfirmDialog, formatDateTime, HighlightMatch } from './adminUtils';

export type ModerationFilter = 'all' | 'flagged';

interface AdminModerationTabProps {
  comments: MediaCommentItem[];
  counts: { all: number; flagged: number };
  filter: ModerationFilter;
  search: string;
  loading: boolean;
  busyCommentId: string | null;
  onFilterChange: (next: ModerationFilter) => void;
  onSearchChange: (next: string) => void;
  onRefresh: () => void;
  onDeleteComment: (comment: MediaCommentItem) => Promise<void>;
}

export function AdminModerationTab({
  comments,
  counts,
  filter,
  search,
  loading,
  busyCommentId,
  onFilterChange,
  onSearchChange,
  onRefresh,
  onDeleteComment,
}: AdminModerationTabProps) {
  const [confirmTarget, setConfirmTarget] = useState<MediaCommentItem | null>(null);

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-4 max-w-md">
        <div className="bg-[#12141A] border border-white/10 rounded-xl px-4 py-3.5">
          <div className="text-xs text-[#9CA3AF]">All Comments</div>
          <div className="font-mono-code tabular-nums text-2xl font-bold text-white mt-1">
            {counts.all}
          </div>
        </div>
        <div className="bg-[#12141A] border border-white/10 rounded-xl px-4 py-3.5">
          <div className="text-xs text-[#9CA3AF]">Flagged for Review</div>
          <div className="font-mono-code tabular-nums text-2xl font-bold text-[#FCA5A5] mt-1">
            {counts.flagged}
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#12141A] border border-white/10 rounded-xl p-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#08090B] border border-white/10 rounded-lg">
          <button
            type="button"
            onClick={() => onFilterChange('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
              filter === 'all' ? 'bg-white text-[#08090B]' : 'text-[#D1D5DB] hover:text-white hover:bg-white/5'
            }`}
          >
            <span>All Comments</span>
            <span className="font-mono-code tabular-nums text-[11px] opacity-75">{counts.all}</span>
          </button>
          <button
            type="button"
            onClick={() => onFilterChange('flagged')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
              filter === 'flagged'
                ? 'bg-white text-[#08090B]'
                : 'text-[#D1D5DB] hover:text-white hover:bg-white/5'
            }`}
          >
            <Flag className="w-3 h-3" />
            <span>Flagged</span>
            <span className="font-mono-code tabular-nums text-[11px] opacity-75">{counts.flagged}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 flex-1 sm:flex-initial">
          <div className="relative flex-1 sm:w-72">
            <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search comment text, title, author..."
              aria-label="Search household comments"
              className="w-full pl-9 pr-8 py-2 bg-[#08090B] border border-white/15 rounded-lg text-xs text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
            />
            {search && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear comment search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-[#9CA3AF] hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            aria-label="Refresh comments"
            className="p-2 rounded-lg bg-[#08090B] border border-white/15 hover:border-white/30 text-[#D1D5DB] hover:text-white transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Comments List */}
      {loading && comments.length === 0 ? (
        <div className="py-16 text-center text-sm text-[#9CA3AF]">Loading household comments...</div>
      ) : comments.length === 0 ? (
        <div className="py-16 text-center bg-[#12141A] border border-white/10 rounded-2xl space-y-2">
          <MessageSquare className="w-8 h-8 text-[#6B7280] mx-auto" />
          <p className="text-sm font-medium text-white">
            {filter === 'flagged' ? 'No flagged comments' : 'No matching comments'}
          </p>
          <p className="text-xs text-[#9CA3AF]">
            Household comments posted inside title details will appear here for review and moderation.
          </p>
        </div>
      ) : (
        <div className="bg-[#12141A] border border-white/10 rounded-2xl divide-y divide-white/10 overflow-hidden">
          {comments.map((comment) => {
            const isBusy = busyCommentId === comment.id;
            return (
              <article
                key={comment.id}
                className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4 hover:bg-white/[0.02] transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <ProfileAvatar avatarKey={comment.avatarKey} name={comment.profileName} size="sm" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-white">
                        <HighlightMatch text={comment.profileName} query={search} />
                      </span>
                      <span aria-hidden="true" className="text-[#6B7280]">·</span>
                      <span className="text-[#D1D5DB]">
                        on <HighlightMatch text={comment.mediaTitle} query={search} />
                      </span>
                      <span aria-hidden="true" className="text-[#6B7280]">·</span>
                      <span className="font-mono-code tabular-nums text-[#9CA3AF]">
                        {formatDateTime(comment.createdAt)}
                      </span>
                      {comment.flaggedCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E50914]/15 border border-[#E50914]/40 text-[11px] font-semibold text-[#FCA5A5]">
                          <Flag className="w-3 h-3" />
                          {comment.flaggedCount} flagged
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-[#E5E7EB] leading-relaxed break-words">
                      <HighlightMatch text={comment.body} query={search} />
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setConfirmTarget(comment)}
                  className="px-3 py-1.5 rounded-lg bg-[#E50914]/15 hover:bg-[#E50914]/30 border border-[#E50914]/35 disabled:opacity-50 text-xs font-medium text-[#FCA5A5] inline-flex items-center gap-1.5 transition-colors shrink-0 self-start"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title="Delete Comment"
        description={`Permanently delete the comment by ${confirmTarget?.profileName ?? 'viewer'} on "${confirmTarget?.mediaTitle ?? ''}"? This moderation action will be logged in the Activity Log and household audit log.`}
        confirmLabel="Delete & Log Action"
        busy={Boolean(confirmTarget && busyCommentId === confirmTarget.id)}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => {
          if (!confirmTarget) return;
          const target = confirmTarget;
          void onDeleteComment(target).finally(() => setConfirmTarget(null));
        }}
      />
    </div>
  );
}
