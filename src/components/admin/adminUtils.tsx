import { useEffect, useState } from 'react';
import { AlertTriangle, ImageOff, Loader2, X } from 'lucide-react';
import type {
  AudioTrackOption,
  IssueCategory,
  IssueStatus,
  MediaActivityAction,
  SubtitleTrackOption,
} from '../../types';

export const ISSUE_CATEGORY_LABELS: Record<IssueCategory, string> = {
  playback: 'Playback & Video',
  subtitles_audio: 'Subtitles & Audio',
  catalog: 'Catalog & Artwork',
  account: 'Profile & Account',
  feedback: 'General Feedback',
};

export const AUDIO_LANGUAGE_PRESETS: AudioTrackOption[] = [
  { code: 'en', label: 'English [Original]', channelFormat: 'Dolby Atmos' },
  { code: 'es', label: 'Español', channelFormat: '5.1 Surround' },
  { code: 'fr', label: 'Français', channelFormat: '5.1 Surround' },
  { code: 'de', label: 'Deutsch', channelFormat: '5.1 Surround' },
  { code: 'ja', label: '日本語', channelFormat: '5.1 Surround' },
];

export const SUBTITLE_PRESETS: SubtitleTrackOption[] = [
  { code: 'en-cc', label: 'English [CC]' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'ja', label: '日本語' },
];

export function formatIssueStatus(status: IssueStatus): string {
  if (status === 'resolved') return 'Resolved';
  if (status === 'in_progress') return 'In Progress';
  return 'Open';
}

export function issueStatusClasses(status: IssueStatus): string {
  if (status === 'resolved') {
    return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';
  }
  if (status === 'in_progress') {
    return 'bg-amber-500/15 text-amber-200 border-amber-400/35';
  }
  return 'bg-[#E50914]/15 text-[#FCA5A5] border-[#E50914]/40';
}

export function formatActivityAction(action: MediaActivityAction): string {
  switch (action) {
    case 'added':
      return 'Added';
    case 'updated':
      return 'Updated';
    case 'image_changed':
      return 'Image Changed';
    case 'video_uploaded':
      return 'Video Uploaded';
    case 'comment_deleted':
      return 'Comment Moderated';
    case 'deleted':
      return 'Deleted';
  }
}

export function activityActionClasses(action: MediaActivityAction): string {
  switch (action) {
    case 'added':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';
    case 'updated':
      return 'bg-sky-500/15 text-sky-200 border-sky-400/35';
    case 'image_changed':
    case 'video_uploaded':
      return 'bg-amber-500/15 text-amber-200 border-amber-400/35';
    case 'comment_deleted':
    case 'deleted':
      return 'bg-[#E50914]/15 text-[#FCA5A5] border-[#E50914]/40';
  }
}

export function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDurationHuman(seconds: number): string {
  const s = Math.max(1, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function HighlightMatch({ text, query }: { text: string; query: string }) {
  const trimmed = query.trim();
  if (!trimmed || !text) {
    return <>{text}</>;
  }

  const terms = Array.from(
    new Set(
      trimmed
        .split(/\s+/)
        .map((t) => t.trim())
        .filter(Boolean)
    )
  ).sort((a, b) => b.length - a.length);

  if (terms.length === 0) {
    return <>{text}</>;
  }

  const pattern = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
  const parts = text.split(pattern);
  const lowerTerms = new Set(terms.map((t) => t.toLowerCase()));

  return (
    <>
      {parts.map((part, idx) => {
        if (!part) return null;
        if (lowerTerms.has(part.toLowerCase())) {
          return (
            <mark
              key={idx}
              className="bg-[#E50914]/35 text-white border-b-2 border-[#E50914] rounded-[2px] px-0.5 font-semibold"
            >
              {part}
            </mark>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </>
  );
}

export function parseCoverPreviewUrl(raw: string): {
  status: 'empty' | 'invalid' | 'valid';
  src: string | null;
  reason?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { status: 'empty', src: null };
  }
  if (trimmed.length > 512 || /[\u0000-\u001F\u007F\s<>"']/.test(trimmed)) {
    return { status: 'invalid', src: null, reason: 'URL contains whitespace or unsupported characters.' };
  }
  if (
    (trimmed.startsWith('/src/assets/images/') || trimmed.startsWith('/api/covers/')) &&
    !trimmed.includes('..') &&
    !trimmed.startsWith('//')
  ) {
    return { status: 'valid', src: trimmed };
  }
  if (!trimmed.startsWith('https://')) {
    return {
      status: 'invalid',
      src: null,
      reason: 'Use a secure https:// image URL or a local studio cover path.',
    };
  }
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return { status: 'invalid', src: null, reason: 'Invalid https:// URL format.' };
    }
    if (
      !host ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      !host.includes('.')
    ) {
      return { status: 'invalid', src: null, reason: 'Public https:// hostname required.' };
    }
    return { status: 'valid', src: parsed.toString() };
  } catch {
    return { status: 'invalid', src: null, reason: 'Enter a complete, valid https:// image URL.' };
  }
}

export function ActivityCoverThumb({ url, label }: { url: string; label: string }) {
  const [failed, setFailed] = useState(false);
  const parsed = parseCoverPreviewUrl(url);
  if (parsed.status !== 'valid' || !parsed.src || failed) {
    return (
      <div className="w-28 aspect-video rounded-md bg-[#0B0D12] border border-white/10 flex flex-col items-center justify-center gap-0.5 text-[10px] text-[#9CA3AF] shrink-0">
        <ImageOff className="w-3.5 h-3.5 text-[#6B7280]" aria-hidden="true" />
        <span>{label}</span>
      </div>
    );
  }
  return (
    <div className="relative w-28 aspect-video rounded-md overflow-hidden bg-[#0B0D12] border border-white/10 shrink-0">
      <img
        src={parsed.src}
        alt={`${label} cover artwork`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-medium text-[#E5E7EB]">
        {label}
      </span>
    </div>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Delete Permanently',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onCancel, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="w-full max-w-md bg-[#12141A] border border-white/15 rounded-2xl p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#E50914]/15 border border-[#E50914]/40 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4 text-[#FCA5A5]" aria-hidden="true" />
            </div>
            <h3 id="confirm-dialog-title" className="font-display text-lg font-bold text-white">
              {title}
            </h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-[#D1D5DB] leading-relaxed">{description}</p>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-50 text-xs font-medium text-white transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
