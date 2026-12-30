import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Info, Loader2, Play, Shield, Shuffle, Sparkles, Users } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api';
import type { MaturityRating, MediaItem, MovieNightResponse, UserProfile } from '../types';
import { ProfileAvatar } from './ProfileAvatar';

interface MovieNightPanelProps {
  profiles: UserProfile[];
  activeProfileId: string;
  onPlay: (item: MediaItem) => void;
  onMoreInfo: (item: MediaItem) => void;
}

const RATING_ORDER: Record<MaturityRating, number> = {
  G: 1,
  PG: 2,
  'PG-13': 3,
  R: 4,
};

const SIGNAL_LABEL: Record<'favorite' | 'watchlist' | 'rated' | 'genre_affinity', string> = {
  favorite: 'Favorited',
  watchlist: 'In List',
  rated: 'Highly Rated',
  genre_affinity: 'Genre Fit',
};

export function MovieNightPanel({
  profiles,
  activeProfileId,
  onPlay,
  onMoreInfo,
}: MovieNightPanelProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    const others = profiles.filter((p) => p.id !== activeProfileId).slice(0, 1);
    return [activeProfileId, ...others.map((o) => o.id)];
  });
  const [data, setData] = useState<MovieNightResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pickedId, setPickedId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedIds((prev) => {
      const valid = prev.filter((id) => profiles.some((p) => p.id === id));
      if (valid.length > 0) return valid;
      const fallback = profiles.slice(0, 2).map((p) => p.id);
      return fallback.length > 0 ? fallback : [activeProfileId];
    });
  }, [activeProfileId, profiles]);

  const fetchMatches = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<MovieNightResponse>(
        `/api/household/movie-night?profileIds=${encodeURIComponent(ids.join(','))}`
      );
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to compute household overlap.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchMatches(selectedIds);
  }, [fetchMatches, selectedIds]);

  const strictestCeiling = useMemo(() => {
    const activeSet = profiles.filter((p) => selectedIds.includes(p.id));
    if (activeSet.length === 0) return 'R' as MaturityRating;
    return activeSet.reduce<MaturityRating>(
      (lowest, p) => (RATING_ORDER[p.maxRating] < RATING_ORDER[lowest] ? p.maxRating : lowest),
      'R'
    );
  }, [profiles, selectedIds]);

  function toggleProfile(id: string) {
    setPickedId(null);
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev;
        return prev.filter((x) => x !== id);
      }
      return [...prev, id];
    });
  }

  function handlePickWinner() {
    const playable = (data?.matches ?? []).filter((m) => !m.item.isUpcoming);
    if (playable.length === 0) return;
    const topPool = playable.slice(0, Math.min(5, playable.length));
    const chosen = topPool[Math.floor(Math.random() * topPool.length)];
    if (chosen) {
      setPickedId(chosen.item.id);
      document.getElementById(`movie-night-${chosen.item.id}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-[#12141A] border border-white/10 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#E50914]">
              <Users className="w-3.5 h-3.5" />
              Household Movie Night Overlap Finder
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              Select who&apos;s watching tonight
            </h2>
            <p className="text-xs text-[#9CA3AF]">
              Finds titles overlapping across everyone&apos;s favorites, saved lists, ratings, and genre affinity while respecting the strictest parental controls.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#08090B] border border-white/15 text-xs text-[#D1D5DB]">
              <Shield className="w-3.5 h-3.5 text-emerald-400" />
              Strictest Ceiling:{' '}
              <span className="font-mono-code font-semibold text-white">{strictestCeiling}</span>
            </span>
            <button
              type="button"
              onClick={handlePickWinner}
              disabled={!data || data.matches.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-40 text-xs font-semibold text-white transition-colors"
            >
              <Shuffle className="w-3.5 h-3.5" />
              Pick Winner
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {profiles.map((profile) => {
            const active = selectedIds.includes(profile.id);
            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => toggleProfile(profile.id)}
                aria-pressed={active}
                className={`inline-flex items-center gap-2.5 px-3 py-2 rounded-xl border text-left transition-all ${
                  active
                    ? 'bg-[#E50914]/15 border-[#E50914] text-white'
                    : 'bg-[#08090B] border-white/10 text-[#9CA3AF] hover:text-white hover:border-white/25'
                }`}
              >
                <ProfileAvatar name={profile.name} avatarKey={profile.avatarKey} size="sm" />
                <div>
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    <span>{profile.name}</span>
                    {active && <Check className="w-3 h-3 text-[#E50914]" />}
                  </div>
                  <div className="text-[10px] font-mono-code opacity-80">
                    {profile.isKids ? `Kids · ${profile.maxRating}` : `Max ${profile.maxRating}`}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-[#E50914]/15 border border-[#E50914]/40 px-4 py-3 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-16 text-center bg-[#12141A] border border-white/10 rounded-2xl text-xs text-[#9CA3AF] flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#E50914]" />
          Finding shared picks across {selectedIds.length} profile{selectedIds.length === 1 ? '' : 's'}...
        </div>
      ) : !data || data.matches.length === 0 ? (
        <div className="py-16 text-center bg-[#12141A] border border-white/10 rounded-2xl space-y-2">
          <Sparkles className="w-8 h-8 text-[#6B7280] mx-auto" />
          <p className="text-sm font-medium text-white">No compatible matches found</p>
          <p className="text-xs text-[#9CA3AF]">
            Try selecting fewer genre restrictions or different profiles to uncover overlapping picks.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.matches.map((match) => {
            const isPicked = pickedId === match.item.id;
            const totalProfiles = data.selectedProfileIds.length;
            return (
              <div
                key={match.item.id}
                id={`movie-night-${match.item.id}`}
                className={`bg-[#12141A] border rounded-2xl overflow-hidden flex flex-col sm:flex-row transition-all ${
                  isPicked
                    ? 'border-[#E50914] ring-2 ring-[#E50914]/50 shadow-2xl'
                    : 'border-white/10 hover:border-white/25'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onMoreInfo(match.item)}
                  className="relative sm:w-48 aspect-video sm:aspect-auto bg-[#161820] shrink-0 overflow-hidden"
                >
                  <img
                    src={match.item.backdropUrl}
                    alt={match.item.title}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="w-full h-full object-cover hover:scale-105 transition-transform duration-200"
                  />
                  {isPicked && (
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-[#E50914] text-white text-[10px] font-bold uppercase tracking-wider shadow">
                      Tonight&apos;s Pick
                    </span>
                  )}
                </button>

                <div className="p-4 flex-1 min-w-0 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono-code tabular-nums text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-emerald-200">
                        {match.matchedProfileIds.length}/{totalProfiles} Match · Score {match.matchScore}
                      </span>
                      <span className="font-mono-code text-[11px] text-[#9CA3AF]">
                        {match.item.year} · {match.item.maturityRating} · {match.item.durationLabel}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onMoreInfo(match.item)}
                      className="font-display text-base font-bold text-white hover:underline text-left block truncate w-full"
                    >
                      {match.item.title}
                    </button>

                    <div className="flex flex-wrap gap-1.5">
                      {match.reasons.map((r, idx) => (
                        <span
                          key={`${r.profileId}-${r.signal}-${idx}`}
                          className="text-[10px] px-2 py-0.5 rounded bg-[#08090B] border border-white/10 text-[#D1D5DB]"
                        >
                          <span className="text-white font-semibold">{r.profileName}</span>: {SIGNAL_LABEL[r.signal]}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onPlay(match.item)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Play Now
                    </button>
                    <button
                      type="button"
                      onClick={() => onMoreInfo(match.item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white"
                    >
                      <Info className="w-3.5 h-3.5" />
                      Details
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
