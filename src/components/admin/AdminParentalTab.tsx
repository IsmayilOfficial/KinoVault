import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Ban, Check, Clock, Lock, RotateCcw, Search, Shield, X } from 'lucide-react';
import { ApiError, apiRequest } from '../../lib/api';
import type { AdminMediaItemSummary, MaturityRating, UserProfile } from '../../types';
import { ProfileAvatar } from '../ProfileAvatar';
import { useToast } from '../ToastContainer';

interface AdminParentalTabProps {
  profiles: UserProfile[];
  allMedia: AdminMediaItemSummary[];
  onProfilesUpdated: (profiles: UserProfile[]) => void;
  onCatalogChanged: () => Promise<void>;
  onSuccess?: (message: string) => void;
  onError?: (message: string) => void;
}

const MATURITY_OPTIONS: { value: MaturityRating; label: string; desc: string }[] = [
  { value: 'G', label: 'G', desc: 'All ages' },
  { value: 'PG', label: 'PG', desc: 'Parental guidance' },
  { value: 'PG-13', label: 'PG-13', desc: 'Teens & up' },
  { value: 'R', label: 'R', desc: 'Unrestricted vault' },
];

const GENRE_OPTIONS = ['Sci-Fi', 'Thriller & Noir', 'Drama', 'Documentary', 'Animation', 'Family'];

const DAILY_LIMIT_OPTIONS: { value: number | null; label: string }[] = [
  { value: null, label: 'Unlimited screen time' },
  { value: 15, label: '15 minutes / day' },
  { value: 30, label: '30 minutes / day' },
  { value: 45, label: '45 minutes / day' },
  { value: 60, label: '1 hour / day' },
  { value: 90, label: '1.5 hours / day' },
  { value: 120, label: '2 hours / day' },
  { value: 180, label: '3 hours / day' },
  { value: 240, label: '4 hours / day' },
];

function formatWatchMinutes(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0m';
  const mins = Math.floor(seconds / 60);
  const remSec = Math.floor(seconds % 60);
  if (mins === 0) return `${remSec}s`;
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${mins}m`;
}

export function AdminParentalTab({
  profiles,
  allMedia,
  onProfilesUpdated,
  onCatalogChanged,
  onSuccess,
  onError,
}: AdminParentalTabProps) {
  const { showToast } = useToast();
  const [selectedProfileId, setSelectedProfileId] = useState<string>(() => {
    const nonPrimary = profiles.find((p) => !p.isPrimary);
    return nonPrimary?.id ?? profiles[0]?.id ?? '';
  });

  const selectedProfile = useMemo(
    () => profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null,
    [profiles, selectedProfileId]
  );

  const [maxRating, setMaxRating] = useState<MaturityRating>('R');
  const [blockedGenres, setBlockedGenres] = useState<string[]>([]);
  const [blockedMediaIds, setBlockedMediaIds] = useState<string[]>([]);
  const [dailyLimitMinutes, setDailyLimitMinutes] = useState<number | null>(null);
  const [kidsExitPinRequired, setKidsExitPinRequired] = useState(false);
  const [kidsExitPin, setKidsExitPin] = useState('');
  const [titleSearch, setTitleSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [resettingTimer, setResettingTimer] = useState(false);

  useEffect(() => {
    if (!selectedProfile) return;
    setMaxRating(selectedProfile.isKids ? 'PG' : selectedProfile.maxRating);
    setBlockedGenres(selectedProfile.blockedGenres ?? []);
    setBlockedMediaIds(selectedProfile.blockedMediaIds ?? []);
    setDailyLimitMinutes(
      typeof selectedProfile.dailyLimitMinutes === 'number' && selectedProfile.dailyLimitMinutes > 0
        ? selectedProfile.dailyLimitMinutes
        : null
    );
    setKidsExitPinRequired(Boolean(selectedProfile.kidsExitPinRequired));
    setKidsExitPin('');
  }, [selectedProfile]);

  const filteredTitles = useMemo(() => {
    const q = titleSearch.trim().toLowerCase();
    const sorted = [...allMedia].sort((a, b) => a.title.localeCompare(b.title));
    if (!q) return sorted;
    return sorted.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.genres.some((g) => g.toLowerCase().includes(q)) ||
        item.maturityRating.toLowerCase().includes(q)
    );
  }, [allMedia, titleSearch]);

  if (!selectedProfile) {
    return (
      <div className="bg-[#12141A] border border-white/10 rounded-2xl p-8 text-center text-sm text-[#9CA3AF]">
        No household profiles available to configure.
      </div>
    );
  }

  const dailyWatchSec = selectedProfile.dailyWatchSeconds ?? 0;
  const dailyLimitSec = dailyLimitMinutes ? dailyLimitMinutes * 60 : null;
  const dailyPercent = dailyLimitSec
    ? Math.min(100, Math.round((dailyWatchSec / dailyLimitSec) * 100))
    : 0;

  function toggleGenre(genre: string) {
    setBlockedGenres((prev) =>
      prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre]
    );
  }

  function toggleBlockedMedia(mediaId: string) {
    setBlockedMediaIds((prev) =>
      prev.includes(mediaId) ? prev.filter((id) => id !== mediaId) : [...prev, mediaId]
    );
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!selectedProfile) return;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        blockedGenres,
        blockedMediaIds,
        dailyLimitMinutes,
      };
      if (!selectedProfile.isKids) {
        payload.maxRating = maxRating;
      } else {
        payload.kidsExitPinRequired = kidsExitPinRequired;
        if (kidsExitPin.trim() !== '') {
          payload.kidsExitPin = kidsExitPin.trim();
        }
      }

      const res = await apiRequest<{ profile: UserProfile; profiles: UserProfile[] }>(
        `/api/profiles/${encodeURIComponent(selectedProfile.id)}/parental`,
        {
          method: 'PATCH',
          body: payload,
        }
      );
      onProfilesUpdated(res.profiles);
      await onCatalogChanged();
      setKidsExitPin('');
      const msg = `Parental controls updated for ${res.profile.name}.`;
      onSuccess?.(msg);
      showToast(msg, 'success');
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to save parental controls.';
      onError?.(msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleResetDailyTimer() {
    if (!selectedProfile) return;
    setResettingTimer(true);
    try {
      const res = await apiRequest<{ profile: UserProfile; profiles: UserProfile[] }>(
        `/api/profiles/${encodeURIComponent(selectedProfile.id)}/parental`,
        {
          method: 'PATCH',
          body: { resetDailyWatch: true },
        }
      );
      onProfilesUpdated(res.profiles);
      const msg = `Reset today's screen-time counter for ${res.profile.name}.`;
      onSuccess?.(msg);
      showToast(msg, 'success');
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to reset screen-time timer.';
      onError?.(msg);
      showToast(msg, 'error');
    } finally {
      setResettingTimer(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Profile Selector List */}
      <aside className="lg:col-span-4 bg-[#12141A] border border-white/10 rounded-2xl p-5 space-y-3">
        <div>
          <h2 className="font-display text-base font-bold text-white">Household Profiles</h2>
          <p className="text-xs text-[#9CA3AF] mt-0.5">
            Select a viewer profile to configure content blocks, daily limits, or Kids Lock.
          </p>
        </div>

        <div className="space-y-2 pt-1">
          {profiles.map((prof) => {
            const active = prof.id === selectedProfile.id;
            const genreCount = prof.blockedGenres?.length ?? 0;
            const titleCount = prof.blockedMediaIds?.length ?? 0;
            return (
              <button
                key={prof.id}
                type="button"
                onClick={() => setSelectedProfileId(prof.id)}
                className={`w-full text-left p-3 rounded-xl border transition-colors flex items-center gap-3 ${
                  active
                    ? 'bg-[#1D2029] border-[#E50914] text-white'
                    : 'bg-[#08090B] border-white/10 text-[#D1D5DB] hover:border-white/25 hover:text-white'
                }`}
              >
                <ProfileAvatar name={prof.name} avatarKey={prof.avatarKey} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold truncate">{prof.name}</span>
                    {prof.isKids && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-400/30">
                        Kids
                      </span>
                    )}
                    {prof.isPrimary && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#E50914]/20 text-[#FCA5A5] border border-[#E50914]/35">
                        Primary
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[#9CA3AF] mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span>Max {prof.maxRating}</span>
                    {prof.dailyLimitMinutes ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{prof.dailyLimitMinutes}m/day</span>
                      </>
                    ) : null}
                    {genreCount > 0 ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{genreCount} genre{genreCount === 1 ? '' : 's'} blocked</span>
                      </>
                    ) : null}
                    {titleCount > 0 ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{titleCount} title{titleCount === 1 ? '' : 's'} blocked</span>
                      </>
                    ) : null}
                    {prof.isKids && prof.kidsExitPinRequired ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-300">Kids Lock ON</span>
                      </>
                    ) : null}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Selected Profile Rules Editor */}
      <form
        onSubmit={handleSave}
        className="lg:col-span-8 bg-[#12141A] border border-white/10 rounded-2xl p-6 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <ProfileAvatar
              name={selectedProfile.name}
              avatarKey={selectedProfile.avatarKey}
              size="md"
            />
            <div>
              <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
                <span>{selectedProfile.name}</span>
                <Shield className="w-4 h-4 text-[#E50914]" />
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                Enforced server-side across Browse, Search, Collections, Recommendations, and Streaming.
              </p>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-xs font-semibold text-white transition-colors"
          >
            {saving ? 'Saving Rules...' : 'Save Parental Rules'}
          </button>
        </div>

        {/* Maturity Cap */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold uppercase tracking-wider text-[#D1D5DB]">
              Maximum Maturity Rating
            </label>
            {selectedProfile.isKids && (
              <span className="text-[11px] text-sky-300">Locked to PG in Kids Mode</span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {MATURITY_OPTIONS.map((opt) => {
              const selected = maxRating === opt.value;
              const disabled = selectedProfile.isKids && (opt.value === 'PG-13' || opt.value === 'R');
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={disabled}
                  onClick={() => setMaxRating(opt.value)}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    selected
                      ? 'bg-[#E50914]/15 border-[#E50914] text-white'
                      : disabled
                        ? 'bg-[#08090B]/50 border-white/5 text-[#6B7280] opacity-50 cursor-not-allowed'
                        : 'bg-[#08090B] border-white/10 text-[#D1D5DB] hover:border-white/30'
                  }`}
                >
                  <div className="font-mono-code text-sm font-bold">{opt.label}</div>
                  <div className="text-[11px] text-[#9CA3AF] mt-0.5">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Daily Screen-Time Limit */}
        <div className="space-y-3 pt-2 border-t border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="parental-daily-limit" className="text-xs font-semibold uppercase tracking-wider text-[#D1D5DB] inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#E50914]" />
              Daily Screen-Time Limit
            </label>
            <button
              type="button"
              disabled={resettingTimer || dailyWatchSec === 0}
              onClick={() => void handleResetDailyTimer()}
              className="px-2.5 py-1 rounded-lg bg-[#08090B] hover:bg-white/10 disabled:opacity-40 border border-white/15 text-[11px] font-medium text-[#D1D5DB] hover:text-white inline-flex items-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Today&apos;s Usage ({formatWatchMinutes(dailyWatchSec)})
            </button>
          </div>

          <select
            id="parental-daily-limit"
            value={dailyLimitMinutes === null ? '' : String(dailyLimitMinutes)}
            onChange={(e) => {
              const v = e.target.value;
              setDailyLimitMinutes(v === '' ? null : Number(v));
            }}
            className="w-full sm:w-72 px-3.5 py-2.5 bg-[#08090B] border border-white/15 rounded-lg text-sm text-white focus:outline-none focus:border-[#E50914]"
          >
            {DAILY_LIMIT_OPTIONS.map((opt) => (
              <option key={opt.label} value={opt.value === null ? '' : String(opt.value)}>
                {opt.label}
              </option>
            ))}
          </select>

          {dailyLimitSec !== null && (
            <div className="p-3 rounded-xl bg-[#08090B] border border-white/10 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#9CA3AF]">Watched today</span>
                <span className="font-mono-code tabular-nums text-white">
                  {formatWatchMinutes(dailyWatchSec)} / {dailyLimitMinutes}m ({dailyPercent}%)
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    dailyPercent >= 100 ? 'bg-[#E50914]' : dailyPercent >= 80 ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${dailyPercent}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Kids Exit PIN Lock */}
        {selectedProfile.isKids && (
          <div className="p-4 rounded-xl bg-[#08090B] border border-sky-500/25 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-white inline-flex items-center gap-2">
                  <Lock className="w-4 h-4 text-sky-400" />
                  Kids Lock (Require PIN to Exit Kids Profile)
                </div>
                <p className="text-xs text-[#9CA3AF] mt-1">
                  Prevents switching out of {selectedProfile.name} without entering a 4–6 digit parent PIN.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={kidsExitPinRequired}
                  onChange={(e) => setKidsExitPinRequired(e.target.checked)}
                  className="w-4 h-4 accent-[#E50914] rounded"
                />
                <span className="text-xs font-medium text-white">
                  {kidsExitPinRequired ? 'Enabled' : 'Disabled'}
                </span>
              </label>
            </div>

            {kidsExitPinRequired && (
              <div className="pt-1">
                <label htmlFor="kids-exit-pin" className="block text-xs font-medium text-[#D1D5DB] mb-1.5">
                  {selectedProfile.hasKidsExitPin
                    ? 'Update Kids Exit PIN (leave blank to keep existing PIN)'
                    : 'Set 4–6 Digit Kids Exit PIN'}
                </label>
                <input
                  id="kids-exit-pin"
                  type="password"
                  inputMode="numeric"
                  pattern="\d{4,6}"
                  maxLength={6}
                  value={kidsExitPin}
                  onChange={(e) => setKidsExitPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder={selectedProfile.hasKidsExitPin ? '••••' : '4–6 digits'}
                  className="w-full sm:w-56 px-3.5 py-2 bg-[#12141A] border border-white/15 rounded-lg text-sm font-mono-code text-white focus:outline-none focus:border-[#E50914]"
                />
              </div>
            )}
          </div>
        )}

        {/* Blocked Genres */}
        <div className="space-y-2.5 pt-2 border-t border-white/10">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#D1D5DB]">
              Blocked Genres
            </span>
            <span className="text-xs text-[#9CA3AF]">
              {blockedGenres.length === 0 ? 'None blocked' : `${blockedGenres.length} hidden`}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {GENRE_OPTIONS.map((genre) => {
              const blocked = blockedGenres.includes(genre);
              return (
                <button
                  key={genre}
                  type="button"
                  onClick={() => toggleGenre(genre)}
                  aria-pressed={blocked}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 transition-colors ${
                    blocked
                      ? 'bg-[#E50914]/20 border-[#E50914]/60 text-[#FCA5A5]'
                      : 'bg-[#08090B] border-white/15 text-[#D1D5DB] hover:text-white hover:border-white/30'
                  }`}
                >
                  {blocked ? <Ban className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5 opacity-40" />}
                  <span>{genre}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Blocked Specific Titles */}
        <div className="space-y-3 pt-2 border-t border-white/10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-[#D1D5DB]">
                Block Specific Titles ({blockedMediaIds.length})
              </span>
              <p className="text-[11px] text-[#9CA3AF] mt-0.5">
                Hide individual films or series from {selectedProfile.name} regardless of rating.
              </p>
            </div>
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={titleSearch}
                onChange={(e) => setTitleSearch(e.target.value)}
                placeholder="Filter titles..."
                aria-label="Filter titles to block"
                className="w-full pl-8 pr-7 py-1.5 bg-[#08090B] border border-white/15 rounded-lg text-xs text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
              />
              {titleSearch && (
                <button
                  type="button"
                  onClick={() => setTitleSearch('')}
                  aria-label="Clear title filter"
                  className="p-1 text-[#9CA3AF] hover:text-white absolute right-1 top-1/2 -translate-y-1/2"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-60 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-1">
            {filteredTitles.map((media) => {
              const blocked = blockedMediaIds.includes(media.id);
              return (
                <button
                  key={media.id}
                  type="button"
                  onClick={() => toggleBlockedMedia(media.id)}
                  aria-pressed={blocked}
                  className={`p-2.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                    blocked
                      ? 'bg-[#E50914]/15 border-[#E50914]/60 text-white'
                      : 'bg-[#08090B] border-white/10 text-[#D1D5DB] hover:border-white/25'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{media.title}</div>
                    <div className="text-[11px] text-[#9CA3AF] truncate">
                      {media.maturityRating} · {media.genres.slice(0, 2).join(', ')}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded shrink-0 ${
                      blocked
                        ? 'bg-[#E50914] text-white'
                        : 'bg-white/10 text-[#9CA3AF]'
                    }`}
                  >
                    {blocked ? 'Blocked' : 'Allowed'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </form>
    </div>
  );
}
