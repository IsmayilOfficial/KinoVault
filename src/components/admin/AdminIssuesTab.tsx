import { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  LifeBuoy,
  Loader2,
  MessageSquareReply,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { IssueStatus, UserIssueItem } from '../../types';
import {
  ConfirmDialog,
  formatDateTime,
  formatIssueStatus,
  ISSUE_CATEGORY_LABELS,
  issueStatusClasses,
} from './adminUtils';

export type IssueFilterStatus = 'all' | IssueStatus;

export interface IssueCountsSummary {
  open: number;
  inProgress: number;
  resolved: number;
  total: number;
}

interface AdminIssuesTabProps {
  issues: UserIssueItem[];
  issueCounts: IssueCountsSummary;
  issuesLoading: boolean;
  issueFilter: IssueFilterStatus;
  issueSearch: string;
  replyDrafts: Record<string, string>;
  busyIssueId: string | null;
  onFilterChange: (next: IssueFilterStatus) => void;
  onSearchChange: (next: string) => void;
  onRefresh: () => void;
  onReplyDraftChange: (issueId: string, value: string) => void;
  onUpdateIssue: (issue: UserIssueItem, nextStatus: IssueStatus) => Promise<void>;
  onDeleteIssue: (issue: UserIssueItem) => Promise<void>;
}

export function AdminIssuesTab({
  issues,
  issueCounts,
  issuesLoading,
  issueFilter,
  issueSearch,
  replyDrafts,
  busyIssueId,
  onFilterChange,
  onSearchChange,
  onRefresh,
  onReplyDraftChange,
  onUpdateIssue,
  onDeleteIssue,
}: AdminIssuesTabProps) {
  const [confirmTarget, setConfirmTarget] = useState<UserIssueItem | null>(null);

  return (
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
              onClick={() => onFilterChange(tab.id)}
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
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search subject, profile, title..."
              aria-label="Search user issues"
              className="w-full pl-9 pr-3 py-2 bg-[#08090B] border border-white/15 rounded-lg text-xs text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
            />
          </div>
          <button
            type="button"
            onClick={onRefresh}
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
                    onChange={(e) => onReplyDraftChange(issue.id, e.target.value)}
                    placeholder="Write your explanation or resolution note visible to the viewer..."
                    className="w-full bg-[#08090B] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-white/10">
                  {issue.status === 'resolved' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void onUpdateIssue(issue, 'open')}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-50 text-xs font-medium text-white transition-colors"
                    >
                      Reopen
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void onUpdateIssue(issue, 'in_progress')}
                    className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 disabled:opacity-50 text-xs font-semibold text-amber-200 transition-colors"
                  >
                    Save &amp; In Progress
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void onUpdateIssue(issue, 'resolved')}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
                  >
                    {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    Reply &amp; Resolve
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setConfirmTarget(issue)}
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

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title="Delete Support Ticket"
        description={`Permanently delete "${confirmTarget?.subject ?? ''}" submitted by ${confirmTarget?.profileName ?? 'viewer'}? This removal will be recorded in the household audit log.`}
        confirmLabel="Delete Ticket"
        busy={Boolean(confirmTarget && busyIssueId === confirmTarget.id)}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => {
          if (!confirmTarget) return;
          const target = confirmTarget;
          void onDeleteIssue(target).finally(() => setConfirmTarget(null));
        }}
      />
    </div>
  );
}
