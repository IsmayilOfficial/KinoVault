import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Clock, LifeBuoy, Loader2, MessageSquareReply, Send, X } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api';
import type {
  IssueCategory,
  IssueStatus,
  MediaItem,
  UserIssueItem,
  UserIssuesResponse,
  UserProfile,
} from '../types';

interface SupportIssuesModalProps {
  open: boolean;
  onClose: () => void;
  activeProfile: UserProfile;
  catalogItems: MediaItem[];
  preselectedMedia: MediaItem | null;
  onIssueSubmitted?: () => void;
}

const CATEGORY_LABELS: Record<IssueCategory, string> = {
  playback: 'Playback & Video',
  subtitles_audio: 'Subtitles & Audio',
  catalog: 'Catalog & Artwork',
  account: 'Profile & Account',
  feedback: 'General Feedback',
};

function statusLabel(status: IssueStatus): string {
  if (status === 'resolved') return 'Resolved';
  if (status === 'in_progress') return 'In Progress';
  return 'Open';
}

function statusClasses(status: IssueStatus): string {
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

export function SupportIssuesModal({
  open,
  onClose,
  activeProfile,
  catalogItems,
  preselectedMedia,
  onIssueSubmitted,
}: SupportIssuesModalProps) {
  const [issues, setIssues] = useState<UserIssueItem[]>([]);
  const [counts, setCounts] = useState({ open: 0, inProgress: 0, resolved: 0, total: 0 });
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [category, setCategory] = useState<IssueCategory>('feedback');
  const [mediaId, setMediaId] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');

  const loadIssues = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<UserIssuesResponse>('/api/issues');
      setIssues(res.issues);
      setCounts(res.counts);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load support tickets.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setError('');
    setSuccess('');
    if (preselectedMedia) {
      setMediaId(preselectedMedia.id);
      setCategory('playback');
      setSubject(`Issue with "${preselectedMedia.title}"`);
    } else {
      setMediaId('');
      setCategory('feedback');
      setSubject('');
    }
    setMessage('');
    void loadIssues();
  }, [open, preselectedMedia, loadIssues]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      await apiRequest<{ issue: UserIssueItem }>('/api/issues', {
        method: 'POST',
        body: {
          category,
          mediaId: mediaId || undefined,
          subject,
          message,
        },
      });
      setSubject('');
      setMessage('');
      setMediaId('');
      setSuccess('Your report was sent to the household admin. Check below for replies and status updates.');
      onIssueSubmitted?.();
      await loadIssues();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to submit issue report.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 py-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="support-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-[#12141A] border border-white/15 rounded-2xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-white/10 bg-[#0B0D12]">
          <div>
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-widest text-[#E50914] mb-1">
              <LifeBuoy className="w-3.5 h-3.5" />
              Viewer Support &amp; Feedback
            </div>
            <h2 id="support-modal-title" className="font-display text-xl sm:text-2xl font-bold text-white">
              Report an Issue or Track Replies
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-1">
              Signed in as <span className="text-white font-medium">{activeProfile.name}</span>. Submit playback problems, subtitle mismatches, or requests directly to your household admin.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close support dialog"
            className="p-2 rounded-full bg-white/5 hover:bg-white/15 text-[#D1D5DB] hover:text-white border border-white/10 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Status Summary */}
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-[#0B0D12] border border-white/10 rounded-xl px-4 py-3">
              <div className="text-[11px] text-[#9CA3AF]">Open Reports</div>
              <div className="font-mono-code tabular-nums text-lg font-bold text-white mt-0.5">{counts.open}</div>
            </div>
            <div className="bg-[#0B0D12] border border-white/10 rounded-xl px-4 py-3">
              <div className="text-[11px] text-[#9CA3AF]">In Progress</div>
              <div className="font-mono-code tabular-nums text-lg font-bold text-amber-200 mt-0.5">{counts.inProgress}</div>
            </div>
            <div className="bg-[#0B0D12] border border-white/10 rounded-xl px-4 py-3">
              <div className="text-[11px] text-[#9CA3AF]">Resolved</div>
              <div className="font-mono-code tabular-nums text-lg font-bold text-emerald-300 mt-0.5">{counts.resolved}</div>
            </div>
          </div>

          {error && (
            <div role="alert" className="bg-[#E50914]/15 border border-[#E50914]/45 rounded-xl px-4 py-3 text-xs sm:text-sm text-[#FCA5A5]">
              {error}
            </div>
          )}
          {success && (
            <div role="status" className="bg-emerald-500/15 border border-emerald-500/40 rounded-xl px-4 py-3 text-xs sm:text-sm text-emerald-300">
              {success}
            </div>
          )}

          {/* New Issue Form */}
          <form onSubmit={handleSubmit} className="bg-[#0B0D12] border border-white/10 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white">Submit a New Issue or Suggestion</h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs text-[#9CA3AF] mb-1.5">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as IssueCategory)}
                  className="w-full bg-[#12141A] border border-white/15 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E50914]"
                >
                  {(Object.keys(CATEGORY_LABELS) as IssueCategory[]).map((key) => (
                    <option key={key} value={key}>
                      {CATEGORY_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-[#9CA3AF] mb-1.5">Related Title (Optional)</label>
                <select
                  value={mediaId}
                  onChange={(e) => setMediaId(e.target.value)}
                  className="w-full bg-[#12141A] border border-white/15 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E50914]"
                >
                  <option value="">General / No specific title</option>
                  {catalogItems.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title} ({item.year})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Subject *</label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={120}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Subtitle timing drift or buffering at 0:15"
                className="w-full bg-[#12141A] border border-white/15 rounded-lg px-3.5 py-2 text-sm text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
              />
            </div>

            <div>
              <label className="block text-xs text-[#9CA3AF] mb-1.5">Details *</label>
              <textarea
                required
                minLength={8}
                maxLength={1500}
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe what happened, what browser/device you were using, or what title/track needs updating..."
                className="w-full bg-[#12141A] border border-white/15 rounded-lg px-3.5 py-2 text-sm text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                {submitting ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </form>

          {/* Existing Reports + Admin Replies */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                {activeProfile.isPrimary ? 'All Household Tickets' : 'Your Submitted Reports'}
              </h3>
              <span className="font-mono-code tabular-nums text-xs text-[#9CA3AF]">
                {issues.length} {issues.length === 1 ? 'ticket' : 'tickets'}
              </span>
            </div>

            {loading ? (
              <div className="py-8 text-center text-xs text-[#9CA3AF]">Loading reports...</div>
            ) : issues.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 p-6 text-center text-xs text-[#9CA3AF]">
                No reports submitted yet. Use the form above if you encounter a playback, subtitle, or catalog issue.
              </div>
            ) : (
              <div className="space-y-3">
                {issues.map((issue) => (
                  <article
                    key={issue.id}
                    className="rounded-xl bg-[#0B0D12] border border-white/10 p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded border ${statusClasses(
                            issue.status
                          )}`}
                        >
                          {issue.status === 'resolved' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          {statusLabel(issue.status)}
                        </span>
                        <span className="text-[11px] text-[#9CA3AF] font-medium">
                          {CATEGORY_LABELS[issue.category]}
                        </span>
                        {issue.mediaTitle && (
                          <span className="text-[11px] text-white/85 bg-white/5 border border-white/10 px-2 py-0.5 rounded">
                            {issue.mediaTitle}
                          </span>
                        )}
                      </div>
                      <span className="font-mono-code tabular-nums text-[11px] text-[#9CA3AF]">
                        {issue.profileName} · {formatDateTime(issue.createdAt)}
                      </span>
                    </div>

                    <h4 className="text-sm font-semibold text-white">{issue.subject}</h4>
                    <p className="text-xs text-[#D1D5DB] leading-relaxed whitespace-pre-line">{issue.message}</p>

                    {issue.adminReply && (
                      <div className="mt-2 rounded-lg bg-[#161820] border border-emerald-500/25 p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-emerald-300">
                          <span className="inline-flex items-center gap-1.5">
                            <MessageSquareReply className="w-3.5 h-3.5" />
                            {issue.resolvedByProfileName
                              ? `Official Reply from ${issue.resolvedByProfileName}`
                              : 'Official Admin Reply'}
                          </span>
                          <span className="font-mono-code tabular-nums text-[10px] text-[#9CA3AF] font-normal">
                            {formatDateTime(issue.resolvedAt ?? issue.updatedAt)}
                          </span>
                        </div>
                        <p className="text-xs text-[#E5E7EB] leading-relaxed whitespace-pre-line">
                          {issue.adminReply}
                        </p>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
