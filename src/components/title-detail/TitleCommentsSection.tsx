import type { FormEvent } from 'react';
import { Flag, Loader2, MessageSquare, Send, Trash2 } from 'lucide-react';
import type { MediaCommentItem } from '../../types';
import { formatDateTime } from '../admin/adminUtils';
import { ProfileAvatar } from '../ProfileAvatar';

interface TitleCommentsSectionProps {
  comments: MediaCommentItem[];
  loading: boolean;
  actionError: string;
  commentText: string;
  submitting: boolean;
  onChangeText: (text: string) => void;
  onSubmit: (e: FormEvent) => void;
  onToggleFlag: (comment: MediaCommentItem) => void;
  onRequestDelete: (comment: MediaCommentItem) => void;
}

export function TitleCommentsSection({
  comments,
  loading,
  actionError,
  commentText,
  submitting,
  onChangeText,
  onSubmit,
  onToggleFlag,
  onRequestDelete,
}: TitleCommentsSectionProps) {
  return (
    <div className="border-t border-white/10 pt-6 space-y-4" id="title-comments">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-base font-semibold text-white inline-flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[#E50914]" />
          Household Notes &amp; Comments
          <span className="font-mono-code tabular-nums text-xs text-[#9CA3AF] font-normal">
            ({comments.length})
          </span>
        </h3>
        <span className="text-[11px] text-[#9CA3AF]">Shared within your household</span>
      </div>

      {actionError && (
        <div
          role="alert"
          className="bg-[#E50914]/15 border border-[#E50914]/40 rounded-lg px-3.5 py-2 text-xs text-[#FCA5A5]"
        >
          {actionError}
        </div>
      )}

      <form onSubmit={onSubmit} className="space-y-2.5">
        <textarea
          rows={2}
          maxLength={600}
          value={commentText}
          onChange={(e) => onChangeText(e.target.value)}
          placeholder="Share a spoiler-free review or viewing note with your household..."
          aria-label="Write a comment"
          className="w-full bg-[#08090B] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono-code tabular-nums text-[11px] text-[#6B7280]">
            {commentText.length} / 600
          </span>
          <button
            type="submit"
            disabled={submitting || commentText.trim().length < 2}
            className="px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
          >
            {submitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            Post Comment
          </button>
        </div>
      </form>

      {loading ? (
        <div className="py-6 text-center text-xs text-[#9CA3AF]">Loading comments...</div>
      ) : comments.length === 0 ? (
        <div className="py-6 text-center rounded-xl bg-[#0B0D12] border border-white/10 text-xs text-[#9CA3AF]">
          No comments yet. Be the first in your household to share a thought.
        </div>
      ) : (
        <div className="space-y-2.5">
          {comments.map((comment) => (
            <article
              key={comment.id}
              className="rounded-xl bg-[#0B0D12] border border-white/10 p-3.5 flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <ProfileAvatar avatarKey={comment.avatarKey} name={comment.profileName} size="sm" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-white">{comment.profileName}</span>
                    <span aria-hidden="true" className="text-[#6B7280]">·</span>
                    <span className="font-mono-code tabular-nums text-[11px] text-[#9CA3AF]">
                      {formatDateTime(comment.createdAt)}
                    </span>
                    {comment.flaggedCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#E50914]/15 border border-[#E50914]/35 text-[10px] font-medium text-[#FCA5A5]">
                        <Flag className="w-2.5 h-2.5" />
                        Flagged
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-[#E5E7EB] leading-relaxed break-words">
                    {comment.body}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleFlag(comment)}
                  title={comment.hasFlagged ? 'Remove flag' : 'Flag for admin review'}
                  aria-label={comment.hasFlagged ? 'Remove flag from comment' : 'Flag comment for review'}
                  className={`p-1.5 rounded-lg transition-colors ${
                    comment.hasFlagged
                      ? 'text-[#FCA5A5] bg-[#E50914]/20 hover:bg-[#E50914]/30'
                      : 'text-[#6B7280] hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                </button>
                {comment.canDelete && (
                  <button
                    type="button"
                    onClick={() => onRequestDelete(comment)}
                    title="Delete comment"
                    aria-label="Delete comment"
                    className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#FCA5A5] hover:bg-[#E50914]/15 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
