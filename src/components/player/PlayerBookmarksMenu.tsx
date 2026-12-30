import { useState, type FormEvent } from 'react';
import { BookmarkPlus, Loader2, Play, Trash2, X } from 'lucide-react';
import type { MediaBookmarkItem } from '../../types';
import { formatTime } from './playerTypes';

interface PlayerBookmarksMenuProps {
  open: boolean;
  currentTime: number;
  bookmarks: MediaBookmarkItem[];
  loading: boolean;
  saving: boolean;
  error: string;
  onAddBookmark: (note: string) => Promise<boolean>;
  onJumpTo: (positionSec: number) => void;
  onDeleteBookmark: (bookmarkId: string) => void;
  onClose: () => void;
}

export function PlayerBookmarksMenu({
  open,
  currentTime,
  bookmarks,
  loading,
  saving,
  error,
  onAddBookmark,
  onJumpTo,
  onDeleteBookmark,
  onClose,
}: PlayerBookmarksMenuProps) {
  const [note, setNote] = useState('');

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const ok = await onAddBookmark(note.trim());
    if (ok) setNote('');
  }

  return (
    <div
      role="dialog"
      aria-label="Bookmarks and scene notes"
      className="absolute right-0 bottom-14 z-30 w-[min(94vw,380px)] rounded-xl bg-[#12141A]/95 backdrop-blur-md border border-white/15 shadow-2xl p-4 space-y-3"
    >
      <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
        <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white">
          <BookmarkPlus className="w-4 h-4 text-[#E50914]" />
          Bookmarks &amp; Notes ({bookmarks.length})
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close bookmarks menu"
          className="p-1 text-[#9CA3AF] hover:text-white rounded transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-2">
        <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
          <span>Capture current moment</span>
          <span className="font-mono-code tabular-nums text-white bg-[#08090B] border border-white/15 px-2 py-0.5 rounded">
            {formatTime(currentTime)}
          </span>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            maxLength={180}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional scene note..."
            aria-label="Scene note"
            className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#08090B] border border-white/15 text-xs text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
          />
          <button
            type="submit"
            disabled={saving}
            className="px-3 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
            Save
          </button>
        </div>
        {error && (
          <p role="alert" className="text-[11px] text-[#FCA5A5]">
            {error}
          </p>
        )}
      </form>

      <div className="border-t border-white/10 pt-2.5">
        {loading ? (
          <p className="py-4 text-center text-xs text-[#9CA3AF]">Loading bookmarks...</p>
        ) : bookmarks.length === 0 ? (
          <p className="py-4 text-center text-xs text-[#9CA3AF]">
            No bookmarks saved for this title yet.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {bookmarks.map((bm) => (
              <div
                key={bm.id}
                className="flex items-start gap-2 rounded-lg bg-[#08090B]/75 border border-white/10 hover:border-white/25 px-2.5 py-2 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => {
                    onJumpTo(bm.positionSec);
                    onClose();
                  }}
                  className="flex-1 min-w-0 text-left flex items-start gap-2.5"
                >
                  <span className="mt-0.5 font-mono-code tabular-nums text-[11px] font-semibold px-1.5 py-0.5 rounded bg-[#E50914]/20 border border-[#E50914]/40 text-[#FCA5A5] inline-flex items-center gap-1 shrink-0">
                    <Play className="w-2.5 h-2.5 fill-current" />
                    {formatTime(bm.positionSec)}
                  </span>
                  <span className="text-xs text-[#E5E7EB] leading-snug break-words">
                    {bm.note || 'Saved scene marker'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteBookmark(bm.id)}
                  aria-label={`Delete bookmark at ${formatTime(bm.positionSec)}`}
                  className="p-1 text-[#6B7280] hover:text-[#FCA5A5] rounded transition-colors shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
