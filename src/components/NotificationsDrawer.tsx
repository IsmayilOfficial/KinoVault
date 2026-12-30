import { useEffect } from 'react';
import {
  Bell,
  CalendarClock,
  CheckCheck,
  ChevronRight,
  LifeBuoy,
  MessageSquareText,
  X,
} from 'lucide-react';
import type { NotificationItem } from '../types';
import { formatDateTime } from './admin/adminUtils';

interface NotificationsDrawerProps {
  open: boolean;
  onClose: () => void;
  notifications: NotificationItem[];
  unreadCount: number;
  remindersCount: number;
  isPrimaryAdmin: boolean;
  adminOpenIssuesCount: number;
  onMarkAllRead: () => void;
  onSelectMediaId: (mediaId: string) => void;
  onOpenReminders: () => void;
  onOpenSupport: () => void;
  onOpenAdminIssues: () => void;
}

export function NotificationsDrawer({
  open,
  onClose,
  notifications,
  unreadCount,
  remindersCount,
  isPrimaryAdmin,
  adminOpenIssuesCount,
  onMarkAllRead,
  onSelectMediaId,
  onOpenReminders,
  onOpenSupport,
  onOpenAdminIssues,
}: NotificationsDrawerProps) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Notifications"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-md h-full bg-[#12141A] border-l border-white/15 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Bell className="w-4 h-4 text-[#E50914]" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-white">Notifications</h2>
            {unreadCount > 0 && (
              <span className="font-mono-code tabular-nums text-[11px] font-bold px-1.5 py-0.5 rounded bg-[#E50914] text-white">
                {unreadCount}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] font-medium text-[#D1D5DB] hover:text-white transition-colors"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark all read
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 border-b border-white/10 space-y-2.5 bg-[#0B0D12]/60">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenReminders();
            }}
            className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#12141A] hover:bg-[#191C24] border border-white/10 transition-colors text-left"
          >
            <span className="inline-flex items-center gap-2.5 text-xs font-medium text-white">
              <CalendarClock className="w-4 h-4 text-[#E50914]" />
              <span>
                Manage Coming Soon Reminders
                <span className="ml-2 font-mono-code tabular-nums text-[#9CA3AF]">
                  ({remindersCount})
                </span>
              </span>
            </span>
            <ChevronRight className="w-4 h-4 text-[#9CA3AF]" />
          </button>

          {isPrimaryAdmin && adminOpenIssuesCount > 0 && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAdminIssues();
              }}
              className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#E50914]/15 hover:bg-[#E50914]/25 border border-[#E50914]/40 transition-colors text-left"
            >
              <span className="inline-flex items-center gap-2.5 text-xs font-semibold text-white">
                <LifeBuoy className="w-4 h-4 text-[#FCA5A5]" />
                <span>
                  {adminOpenIssuesCount} open household issue{adminOpenIssuesCount === 1 ? '' : 's'}
                </span>
              </span>
              <span className="text-[11px] font-medium text-[#FCA5A5] inline-flex items-center gap-0.5">
                Review
                <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {notifications.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <Bell className="w-7 h-7 text-[#6B7280] mx-auto" />
              <p className="text-sm font-medium text-white">All caught up</p>
              <p className="text-xs text-[#9CA3AF] max-w-[260px] mx-auto leading-relaxed">
                Admin replies to your reported issues and your Coming Soon release reminders will appear here.
              </p>
            </div>
          ) : (
            notifications.map((note) => {
              const isReply = note.type === 'issue_reply';
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => {
                    onClose();
                    if (isReply) {
                      onOpenSupport();
                    } else if (note.mediaId) {
                      onSelectMediaId(note.mediaId);
                    }
                  }}
                  className={`w-full text-left rounded-xl p-3.5 border transition-colors flex items-start gap-3 ${
                    note.unread
                      ? 'bg-[#191C24] border-[#E50914]/45 hover:border-[#E50914]/70'
                      : 'bg-[#0B0D12] border-white/10 hover:border-white/25'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      isReply
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-[#E50914]/15 text-[#FCA5A5] border border-[#E50914]/30'
                    }`}
                  >
                    {isReply ? (
                      <MessageSquareText className="w-4 h-4" />
                    ) : (
                      <CalendarClock className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-white leading-snug">
                        {note.title}
                      </span>
                      {note.unread && (
                        <span
                          aria-label="Unread"
                          className="w-2 h-2 rounded-full bg-[#E50914] shrink-0 mt-1"
                        />
                      )}
                    </div>
                    <p className="text-xs text-[#D1D5DB] leading-relaxed line-clamp-2">
                      {note.message}
                    </p>
                    <div className="font-mono-code tabular-nums text-[10px] text-[#9CA3AF]">
                      {formatDateTime(note.createdAt)} · {isReply ? 'Admin Reply' : 'Release Reminder'}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
