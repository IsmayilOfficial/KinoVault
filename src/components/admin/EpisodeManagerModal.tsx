import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import type { AdminMediaItemSummary, EpisodeItem, MediaEpisodesResponse } from '../../types';
import { ConfirmDialog } from './adminUtils';

interface EpisodeManagerModalProps {
  series: AdminMediaItemSummary;
  studioVideos: string[];
  onClose: () => void;
  onChanged: (message: string) => void;
  onError: (message: string) => void;
}

export function EpisodeManagerModal({
  series,
  studioVideos,
  onClose,
  onChanged,
  onError,
}: EpisodeManagerModalProps) {
  const [episodes, setEpisodes] = useState<EpisodeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [epSeason, setEpSeason] = useState('1');
  const [epNumber, setEpNumber] = useState('1');
  const [epTitle, setEpTitle] = useState('');
  const [epSynopsis, setEpSynopsis] = useState('');
  const [epDurationLabel, setEpDurationLabel] = useState('48m');
  const [epDurationSeconds, setEpDurationSeconds] = useState('24');
  const [epMediaFilename, setEpMediaFilename] = useState(series.mediaFilename || studioVideos[0] || '');
  const [epSaving, setEpSaving] = useState(false);
  const [confirmDeleteEp, setConfirmDeleteEp] = useState<EpisodeItem | null>(null);
  const [deletingEp, setDeletingEp] = useState(false);

  const loadEpisodes = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<MediaEpisodesResponse>(
        `/api/media/${encodeURIComponent(series.id)}/episodes`
      );
      setEpisodes(res.episodes);
      const lastSeason = res.seasons[res.seasons.length - 1] ?? 1;
      const maxEp = res.episodes.reduce(
        (acc, e) => (e.seasonNumber === lastSeason ? Math.max(acc, e.episodeNumber) : acc),
        0
      );
      setEpSeason(String(lastSeason));
      setEpNumber(String(maxEp + 1));
      setEpMediaFilename(series.mediaFilename || studioVideos[0] || '');
    } catch {
      setEpisodes([]);
    } finally {
      setLoading(false);
    }
  }, [series.id, series.mediaFilename, studioVideos]);

  useEffect(() => {
    void loadEpisodes();
  }, [loadEpisodes]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !confirmDeleteEp) {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDeleteEp, onClose]);

  async function handleAddEpisode(e: FormEvent) {
    e.preventDefault();
    setEpSaving(true);
    try {
      await apiRequest(`/api/admin/media/${encodeURIComponent(series.id)}/episodes`, {
        method: 'POST',
        body: {
          seasonNumber: Number(epSeason) || 1,
          episodeNumber: Number(epNumber) || 1,
          title: epTitle,
          synopsis: epSynopsis,
          durationLabel: epDurationLabel,
          durationSeconds: Number(epDurationSeconds) || 24,
          mediaFilename: epMediaFilename || series.mediaFilename || undefined,
        },
      });
      setEpTitle('');
      setEpSynopsis('');
      await loadEpisodes();
      onChanged(`Added episode to "${series.title}".`);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Unable to add episode.');
    } finally {
      setEpSaving(false);
    }
  }

  async function handleDeleteEpisode(ep: EpisodeItem) {
    setDeletingEp(true);
    try {
      await apiRequest(
        `/api/admin/media/${encodeURIComponent(series.id)}/episodes/${encodeURIComponent(ep.id)}`,
        { method: 'DELETE' }
      );
      setConfirmDeleteEp(null);
      await loadEpisodes();
      onChanged(`Removed S${ep.seasonNumber} E${ep.episodeNumber} "${ep.title}".`);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Unable to delete episode.');
    } finally {
      setDeletingEp(false);
    }
  }

  return (
    <>
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 px-4 py-8 overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-label={`Manage episodes for ${series.title}`}
        onClick={onClose}
      >
        <div
          className="w-full max-w-2xl bg-[#12141A] border border-white/15 rounded-2xl p-6 shadow-2xl space-y-5 my-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-widest text-[#E50914]">
                Episode Manager
              </div>
              <h3 className="font-display text-xl font-bold text-white mt-0.5">
                {series.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close episode manager"
              className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleAddEpisode} className="bg-[#0B0D12] border border-white/10 rounded-xl p-4 space-y-3">
            <div className="text-xs font-semibold text-white">Add Episode</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">Season</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  required
                  value={epSeason}
                  onChange={(e) => setEpSeason(e.target.value)}
                  className="w-full bg-[#12141A] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">Episode #</label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  required
                  value={epNumber}
                  onChange={(e) => setEpNumber(e.target.value)}
                  className="w-full bg-[#12141A] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">Runtime Label</label>
                <input
                  type="text"
                  value={epDurationLabel}
                  onChange={(e) => setEpDurationLabel(e.target.value)}
                  className="w-full bg-[#12141A] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">Clip Seconds</label>
                <input
                  type="number"
                  min={5}
                  max={36000}
                  value={epDurationSeconds}
                  onChange={(e) => setEpDurationSeconds(e.target.value)}
                  className="w-full bg-[#12141A] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                minLength={2}
                value={epTitle}
                onChange={(e) => setEpTitle(e.target.value)}
                placeholder="Episode title *"
                className="w-full bg-[#12141A] border border-white/15 rounded-lg px-3 py-2 text-xs text-white"
              />
              <select
                value={epMediaFilename}
                onChange={(e) => setEpMediaFilename(e.target.value)}
                className="w-full bg-[#12141A] border border-white/15 rounded-lg px-3 py-2 text-xs text-white"
              >
                {studioVideos.map((f) => (
                  <option key={f} value={f}>
                    Stream: {f}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              rows={2}
              value={epSynopsis}
              onChange={(e) => setEpSynopsis(e.target.value)}
              placeholder="Episode synopsis..."
              className="w-full bg-[#12141A] border border-white/15 rounded-lg px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={epSaving || epTitle.trim().length < 2}
              className="px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              {epSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              Add Episode
            </button>
          </form>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {loading ? (
              <div className="py-6 text-center text-xs text-[#9CA3AF]">Loading episodes...</div>
            ) : episodes.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#9CA3AF]">No episodes yet for this series.</div>
            ) : (
              episodes.map((ep) => (
                <div
                  key={ep.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#0B0D12] border border-white/10 p-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono-code tabular-nums font-semibold text-[#E50914]">
                        S{ep.seasonNumber} E{ep.episodeNumber}
                      </span>
                      <span className="font-semibold text-white truncate">{ep.title}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-[#9CA3AF]">
                        {ep.isCustom ? 'Custom' : 'Studio'}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#9CA3AF] truncate mt-0.5">
                      {ep.durationLabel} · {ep.synopsis}
                    </div>
                  </div>
                  {ep.isCustom && (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteEp(ep)}
                      aria-label={`Delete S${ep.seasonNumber} E${ep.episodeNumber}`}
                      className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#FCA5A5] hover:bg-[#E50914]/15 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(confirmDeleteEp)}
        title="Delete Episode"
        description={`Remove S${confirmDeleteEp?.seasonNumber ?? 1} E${confirmDeleteEp?.episodeNumber ?? 1} "${confirmDeleteEp?.title ?? ''}" from "${series.title}"? This will be logged in the Activity Log.`}
        confirmLabel="Delete Episode"
        busy={deletingEp}
        onCancel={() => {
          if (!deletingEp) setConfirmDeleteEp(null);
        }}
        onConfirm={() => {
          if (confirmDeleteEp) void handleDeleteEpisode(confirmDeleteEp);
        }}
      />
    </>
  );
}
