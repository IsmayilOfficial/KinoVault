import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Clock, ListOrdered, Loader2, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import type { AdminMediaItemSummary, EpisodeItem, MediaEpisodesResponse } from '../../types';

interface ChapterDraft {
  id: string;
  title: string;
  startSec: string;
  description: string;
}

interface AdminChaptersResponse {
  mediaId: string;
  episodeId: string | null;
  durationSeconds: number;
  isCustom: boolean;
  introStartSec: number | null;
  introEndSec: number | null;
  recapEndSec: number | null;
  chapters: Array<{ id: string; title: string; startSec: number; description?: string }>;
}

interface ChapterMarkersModalProps {
  media: AdminMediaItemSummary;
  onClose: () => void;
  onChanged: (message: string) => void;
  onError: (message: string) => void;
}

function formatSeconds(raw: number): string {
  const safe = Math.max(0, Math.floor(raw));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function ChapterMarkersModal({
  media,
  onClose,
  onChanged,
  onError,
}: ChapterMarkersModalProps) {
  const [episodes, setEpisodes] = useState<EpisodeItem[]>([]);
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [durationSeconds, setDurationSeconds] = useState(media.durationSeconds || 24);
  const [isCustomChapters, setIsCustomChapters] = useState(false);

  const [introStart, setIntroStart] = useState('');
  const [introEnd, setIntroEnd] = useState('');
  const [recapEnd, setRecapEnd] = useState('');
  const [savingMarkers, setSavingMarkers] = useState(false);

  const [chapters, setChapters] = useState<ChapterDraft[]>([]);
  const [savingChapters, setSavingChapters] = useState(false);

  useEffect(() => {
    if (media.mediaType !== 'show') return;
    let active = true;
    apiRequest<MediaEpisodesResponse>(`/api/media/${encodeURIComponent(media.id)}/episodes`)
      .then((res) => {
        if (active) setEpisodes(res.episodes);
      })
      .catch(() => {
        if (active) setEpisodes([]);
      });
    return () => {
      active = false;
    };
  }, [media.id, media.mediaType]);

  const loadTarget = useCallback(
    async (episodeId: string) => {
      setLoading(true);
      try {
        const qs = episodeId ? `?episodeId=${encodeURIComponent(episodeId)}` : '';
        const res = await apiRequest<AdminChaptersResponse>(
          `/api/admin/media/${encodeURIComponent(media.id)}/chapters${qs}`
        );
        setDurationSeconds(res.durationSeconds || media.durationSeconds || 24);
        setIsCustomChapters(res.isCustom);
        setIntroStart(res.introStartSec !== null && res.introStartSec !== undefined ? String(res.introStartSec) : '');
        setIntroEnd(res.introEndSec !== null && res.introEndSec !== undefined ? String(res.introEndSec) : '');
        setRecapEnd(res.recapEndSec !== null && res.recapEndSec !== undefined ? String(res.recapEndSec) : '');
        setChapters(
          (res.chapters ?? []).map((c) => ({
            id: c.id,
            title: c.title,
            startSec: String(c.startSec),
            description: c.description ?? '',
          }))
        );
      } catch (err) {
        onError(err instanceof ApiError ? err.message : 'Unable to load chapters and markers.');
      } finally {
        setLoading(false);
      }
    },
    [media.durationSeconds, media.id, onError]
  );

  useEffect(() => {
    void loadTarget(selectedEpisodeId);
  }, [loadTarget, selectedEpisodeId]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  async function handleSaveMarkers(e: FormEvent) {
    e.preventDefault();
    setSavingMarkers(true);
    try {
      const toVal = (s: string) => (s.trim() === '' ? null : Number(s));
      await apiRequest(`/api/admin/media/${encodeURIComponent(media.id)}/markers`, {
        method: 'PATCH',
        body: {
          episodeId: selectedEpisodeId || null,
          introStartSec: toVal(introStart),
          introEndSec: toVal(introEnd),
          recapEndSec: toVal(recapEnd),
        },
      });
      onChanged(`Saved skip timestamps for "${media.title}".`);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Unable to save skip timestamps.');
    } finally {
      setSavingMarkers(false);
    }
  }

  async function handleSaveChapters(e: FormEvent) {
    e.preventDefault();
    setSavingChapters(true);
    try {
      const payload = chapters
        .map((c) => ({
          id: c.id,
          title: c.title.trim(),
          startSec: Math.max(0, Number(c.startSec) || 0),
          description: c.description.trim() || undefined,
        }))
        .filter((c) => c.title.length >= 2)
        .sort((a, b) => a.startSec - b.startSec);

      await apiRequest(`/api/admin/media/${encodeURIComponent(media.id)}/chapters`, {
        method: 'PUT',
        body: {
          episodeId: selectedEpisodeId || null,
          chapters: payload,
        },
      });
      setIsCustomChapters(payload.length > 0);
      await loadTarget(selectedEpisodeId);
      onChanged(`Saved ${payload.length} chapter${payload.length === 1 ? '' : 's'} for "${media.title}".`);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Unable to save chapters.');
    } finally {
      setSavingChapters(false);
    }
  }

  async function handleResetChapters() {
    setSavingChapters(true);
    try {
      await apiRequest(`/api/admin/media/${encodeURIComponent(media.id)}/chapters`, {
        method: 'PUT',
        body: {
          episodeId: selectedEpisodeId || null,
          chapters: [],
        },
      });
      await loadTarget(selectedEpisodeId);
      onChanged(`Reset chapters for "${media.title}" to studio defaults.`);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Unable to reset chapters.');
    } finally {
      setSavingChapters(false);
    }
  }

  function addChapterRow() {
    const lastSec = chapters.reduce((acc, c) => Math.max(acc, Number(c.startSec) || 0), 0);
    const nextSec = Math.min(durationSeconds, lastSec + (chapters.length === 0 ? 0 : 4));
    setChapters((prev) => [
      ...prev,
      {
        id: `draft-${Date.now()}-${prev.length}`,
        title: `Chapter ${prev.length + 1}`,
        startSec: String(nextSec),
        description: '',
      },
    ]);
  }

  function updateChapter(id: string, patch: Partial<ChapterDraft>) {
    setChapters((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  function removeChapter(id: string) {
    setChapters((prev) => prev.filter((c) => c.id !== id));
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 px-4 py-8 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Chapters and skip markers for ${media.title}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#12141A] border border-white/15 rounded-2xl p-6 shadow-2xl space-y-5 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-[#E50914]">
              Chapters &amp; Skip Markers
            </div>
            <h3 className="font-display text-xl font-bold text-white mt-0.5 truncate">
              {media.title}
            </h3>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Stream length:{' '}
              <span className="font-mono-code tabular-nums text-white">{durationSeconds}s</span>{' '}
              ({formatSeconds(durationSeconds)})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chapters and markers editor"
            className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {media.mediaType === 'show' && episodes.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 bg-[#0B0D12] border border-white/10 rounded-xl p-3">
            <label htmlFor="chapter-episode-select" className="text-xs font-medium text-[#D1D5DB] shrink-0">
              Target
            </label>
            <select
              id="chapter-episode-select"
              value={selectedEpisodeId}
              onChange={(e) => setSelectedEpisodeId(e.target.value)}
              className="flex-1 bg-[#12141A] border border-white/15 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#E50914]"
            >
              <option value="">Series Default (All episodes without overrides)</option>
              {episodes.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  S{ep.seasonNumber} E{ep.episodeNumber} — {ep.title} ({ep.durationSeconds}s)
                </option>
              ))}
            </select>
          </div>
        )}

        {loading ? (
          <div className="py-10 text-center text-xs text-[#9CA3AF] flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#E50914]" />
            Loading timeline markers...
          </div>
        ) : (
          <div className="space-y-5">
            {/* Skip Intro & Recap Form */}
            <form
              onSubmit={handleSaveMarkers}
              className="bg-[#0B0D12] border border-white/10 rounded-xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#E50914]" />
                  Skip Intro &amp; Skip Recap Timestamps
                </div>
                <span className="text-[11px] text-[#9CA3AF]">Leave blank to disable</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Intro Start (sec)</label>
                  <input
                    type="number"
                    min={0}
                    max={durationSeconds}
                    value={introStart}
                    onChange={(e) => setIntroStart(e.target.value)}
                    placeholder="e.g. 1"
                    className="w-full bg-[#12141A] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono-code tabular-nums text-white focus:outline-none focus:border-[#E50914]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Intro End (sec)</label>
                  <input
                    type="number"
                    min={0}
                    max={durationSeconds}
                    value={introEnd}
                    onChange={(e) => setIntroEnd(e.target.value)}
                    placeholder="e.g. 6"
                    className="w-full bg-[#12141A] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono-code tabular-nums text-white focus:outline-none focus:border-[#E50914]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Recap End (sec)</label>
                  <input
                    type="number"
                    min={0}
                    max={durationSeconds}
                    value={recapEnd}
                    onChange={(e) => setRecapEnd(e.target.value)}
                    placeholder="Optional"
                    className="w-full bg-[#12141A] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono-code tabular-nums text-white focus:outline-none focus:border-[#E50914]"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingMarkers}
                  className="px-3.5 py-1.5 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
                >
                  {savingMarkers ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Save Skip Markers
                </button>
              </div>
            </form>

            {/* Timeline Chapters Form */}
            <form
              onSubmit={handleSaveChapters}
              className="bg-[#0B0D12] border border-white/10 rounded-xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <ListOrdered className="w-3.5 h-3.5 text-[#E50914]" />
                  Timeline Chapters
                  <span className="text-[11px] font-normal text-[#9CA3AF]">
                    ({isCustomChapters ? 'Custom' : 'Studio Default'})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {isCustomChapters && (
                    <button
                      type="button"
                      onClick={() => void handleResetChapters()}
                      disabled={savingChapters}
                      className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-[#D1D5DB] inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset Defaults
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={addChapterRow}
                    disabled={chapters.length >= 40}
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    <Plus className="w-3 h-3" />
                    Add Chapter
                  </button>
                </div>
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {chapters.length === 0 ? (
                  <div className="py-5 text-center text-xs text-[#9CA3AF]">
                    No chapters defined. Add a row or save to revert to studio defaults.
                  </div>
                ) : (
                  chapters.map((ch) => (
                    <div
                      key={ch.id}
                      className="grid grid-cols-12 gap-2 items-center bg-[#12141A] border border-white/10 rounded-lg p-2"
                    >
                      <input
                        type="number"
                        min={0}
                        max={durationSeconds}
                        value={ch.startSec}
                        onChange={(e) => updateChapter(ch.id, { startSec: e.target.value })}
                        aria-label="Chapter start seconds"
                        className="col-span-3 sm:col-span-2 bg-[#08090B] border border-white/15 rounded px-2 py-1.5 text-xs font-mono-code tabular-nums text-white"
                      />
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={80}
                        value={ch.title}
                        onChange={(e) => updateChapter(ch.id, { title: e.target.value })}
                        placeholder="Chapter title"
                        aria-label="Chapter title"
                        className="col-span-7 sm:col-span-5 bg-[#08090B] border border-white/15 rounded px-2.5 py-1.5 text-xs text-white"
                      />
                      <input
                        type="text"
                        maxLength={180}
                        value={ch.description}
                        onChange={(e) => updateChapter(ch.id, { description: e.target.value })}
                        placeholder="Short note (optional)"
                        aria-label="Chapter note"
                        className="hidden sm:block sm:col-span-4 bg-[#08090B] border border-white/15 rounded px-2.5 py-1.5 text-xs text-[#D1D5DB]"
                      />
                      <button
                        type="button"
                        onClick={() => removeChapter(ch.id)}
                        aria-label="Remove chapter"
                        className="col-span-2 sm:col-span-1 flex items-center justify-center p-1.5 rounded text-[#9CA3AF] hover:text-[#FCA5A5] hover:bg-[#E50914]/15"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={savingChapters}
                  className="px-4 py-1.5 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
                >
                  {savingChapters ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Save Chapters
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
