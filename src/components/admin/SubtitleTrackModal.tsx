import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { CheckCircle2, Loader2, RotateCcw, Save, Subtitles, Upload, X } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import type {
  AdminMediaItemSummary,
  AdminSubtitleTrackSummary,
  AdminSubtitlesResponse,
  EpisodeItem,
  MediaEpisodesResponse,
} from '../../types';

interface SubtitleTrackModalProps {
  media: AdminMediaItemSummary;
  onClose: () => void;
  onChanged: (message: string) => void;
  onError: (message: string) => void;
}

const DEFAULT_SAMPLE_VTT = `WEBVTT

00:00:00.500 --> 00:00:05.000
Opening title sequence.

00:00:05.500 --> 00:00:11.000
Scene dialogue or narration begins.`;

export function SubtitleTrackModal({
  media,
  onClose,
  onChanged,
  onError,
}: SubtitleTrackModalProps) {
  const [episodes, setEpisodes] = useState<EpisodeItem[]>([]);
  const [selectedEpisodeId, setSelectedEpisodeId] = useState('');
  const [tracks, setTracks] = useState<AdminSubtitleTrackSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCode, setSelectedCode] = useState('en-cc');
  const [customCode, setCustomCode] = useState('');
  const [label, setLabel] = useState('English [CC]');
  const [content, setContent] = useState(DEFAULT_SAMPLE_VTT);
  const [saving, setSaving] = useState(false);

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

  const loadSubtitles = useCallback(
    async (episodeId: string) => {
      setLoading(true);
      try {
        const qs = episodeId ? `?episodeId=${encodeURIComponent(episodeId)}` : '';
        const res = await apiRequest<AdminSubtitlesResponse>(
          `/api/admin/media/${encodeURIComponent(media.id)}/subtitles${qs}`
        );
        setTracks(res.tracks ?? []);
        const current =
          res.tracks.find((t) => t.code === selectedCode) ?? res.tracks[0] ?? null;
        if (current) {
          setSelectedCode(current.code);
          setLabel(current.label);
          setContent(current.vttContent || DEFAULT_SAMPLE_VTT);
        }
      } catch (err) {
        onError(err instanceof ApiError ? err.message : 'Unable to load subtitle tracks.');
      } finally {
        setLoading(false);
      }
    },
    [media.id, onError, selectedCode]
  );

  useEffect(() => {
    void loadSubtitles(selectedEpisodeId);
  }, [loadSubtitles, selectedEpisodeId]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  function handleSelectTrack(track: AdminSubtitleTrackSummary) {
    setSelectedCode(track.code);
    setCustomCode('');
    setLabel(track.label);
    setContent(track.vttContent || DEFAULT_SAMPLE_VTT);
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 512 * 1024) {
      onError('Subtitle file must be smaller than 512KB.');
      return;
    }
    try {
      const text = await file.text();
      setContent(text);
    } catch {
      onError('Unable to read subtitle file.');
    }
  }

  const effectiveCode = selectedCode === '__custom__' ? customCode.trim().toLowerCase() : selectedCode;
  const activeSummary = tracks.find((t) => t.code === effectiveCode) ?? null;

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!/^[a-z]{2,8}(-[a-z0-9]{1,8})?$/i.test(effectiveCode)) {
      onError('Language code must look like en-cc, es, fr, or ja.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest(
        `/api/admin/media/${encodeURIComponent(media.id)}/subtitles/${encodeURIComponent(effectiveCode)}`,
        {
          method: 'PUT',
          body: {
            episodeId: selectedEpisodeId || null,
            label: label.trim() || effectiveCode.toUpperCase(),
            content,
          },
        }
      );
      setSelectedCode(effectiveCode);
      setCustomCode('');
      await loadSubtitles(selectedEpisodeId);
      onChanged(`Saved ${label.trim() || effectiveCode} subtitles for "${media.title}".`);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Unable to save subtitle track.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRevertTrack() {
    if (!effectiveCode || !activeSummary?.isCustom) return;
    setSaving(true);
    try {
      const qs = selectedEpisodeId ? `?episodeId=${encodeURIComponent(selectedEpisodeId)}` : '';
      await apiRequest(
        `/api/admin/media/${encodeURIComponent(media.id)}/subtitles/${encodeURIComponent(effectiveCode)}${qs}`,
        { method: 'DELETE' }
      );
      await loadSubtitles(selectedEpisodeId);
      onChanged(`Reverted "${effectiveCode}" subtitles to studio default.`);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Unable to revert subtitle track.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 px-4 py-8 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Subtitle tracks for ${media.title}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-[#12141A] border border-white/15 rounded-2xl p-6 shadow-2xl space-y-5 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-[#E50914] inline-flex items-center gap-1.5">
              <Subtitles className="w-3.5 h-3.5" />
              WebVTT &amp; SRT Subtitles
            </div>
            <h3 className="font-display text-xl font-bold text-white mt-0.5 truncate">
              {media.title}
            </h3>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Upload `.vtt` or `.srt` subtitle files or edit cues directly. SRT timestamps convert automatically to WebVTT.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close subtitle editor"
            className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {media.mediaType === 'show' && episodes.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 bg-[#0B0D12] border border-white/10 rounded-xl p-3">
            <label htmlFor="subtitle-episode-select" className="text-xs font-medium text-[#D1D5DB] shrink-0">
              Target
            </label>
            <select
              id="subtitle-episode-select"
              value={selectedEpisodeId}
              onChange={(e) => setSelectedEpisodeId(e.target.value)}
              className="flex-1 bg-[#12141A] border border-white/15 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#E50914]"
            >
              <option value="">Series Default (Used when episode has no override)</option>
              {episodes.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  S{ep.seasonNumber} E{ep.episodeNumber} — {ep.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {loading ? (
          <div className="py-12 text-center text-xs text-[#9CA3AF] flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#E50914]" />
            Loading subtitle tracks...
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {tracks.map((track) => {
                const active = selectedCode === track.code;
                return (
                  <button
                    key={track.code}
                    type="button"
                    onClick={() => handleSelectTrack(track)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-[#E50914] border-[#E50914] text-white'
                        : 'bg-[#0B0D12] border-white/10 text-[#D1D5DB] hover:text-white'
                    }`}
                  >
                    <span>{track.label}</span>
                    <span className="font-mono-code text-[10px] opacity-75">({track.cueCount})</span>
                    {track.isCustom && <CheckCircle2 className="w-3 h-3 text-emerald-300" />}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setSelectedCode('__custom__');
                  setCustomCode('de');
                  setLabel('Deutsch');
                  setContent(DEFAULT_SAMPLE_VTT);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  selectedCode === '__custom__'
                    ? 'bg-[#E50914] border-[#E50914] text-white'
                    : 'bg-white/5 border-white/15 text-[#D1D5DB] hover:text-white'
                }`}
              >
                + Add Language
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#0B0D12] border border-white/10 rounded-xl p-4">
              {selectedCode === '__custom__' ? (
                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Language Code *</label>
                  <input
                    type="text"
                    required
                    value={customCode}
                    onChange={(e) => setCustomCode(e.target.value)}
                    placeholder="e.g. de, pt-br, ja"
                    className="w-full bg-[#12141A] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono-code text-white focus:outline-none focus:border-[#E50914]"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] text-[#9CA3AF] mb-1">Track Code</label>
                  <div className="bg-[#12141A] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs font-mono-code text-[#D1D5DB]">
                    {effectiveCode}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">Display Label *</label>
                <input
                  type="text"
                  required
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="English [CC]"
                  className="w-full bg-[#12141A] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#E50914]"
                />
              </div>

              <div className="flex items-end">
                <label className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D2029] hover:bg-[#262A36] border border-white/15 text-xs font-medium text-white cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5 text-[#E50914]" />
                  <span>Import .VTT / .SRT</span>
                  <input
                    type="file"
                    accept=".vtt,.srt,text/vtt,application/x-subrip,text/plain"
                    onChange={(e) => void handleFileUpload(e)}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1.5">
                <span>Timed Cues (WebVTT or SRT format)</span>
                <span className="font-mono-code">
                  {activeSummary ? (activeSummary.isCustom ? 'Custom Track' : 'Studio Default') : 'New Track'}
                </span>
              </div>
              <textarea
                rows={9}
                required
                value={content}
                onChange={(e) => setContent(e.target.value)}
                className="w-full bg-[#08090B] border border-white/15 rounded-xl p-3 text-xs font-mono-code text-white focus:outline-none focus:border-[#E50914] leading-relaxed"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              {activeSummary?.isCustom ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleRevertTrack()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-[#D1D5DB] disabled:opacity-40"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Revert to Default
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium text-[#D1D5DB]"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-xs font-semibold text-white"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Save Subtitle Track
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
