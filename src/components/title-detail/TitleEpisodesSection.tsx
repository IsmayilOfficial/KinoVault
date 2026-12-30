import { CheckCircle2, Layers, Play } from 'lucide-react';
import type { EpisodeItem } from '../../types';

interface TitleEpisodesSectionProps {
  episodes: EpisodeItem[];
  seasons: number[];
  selectedSeason: number;
  loading: boolean;
  onSelectSeason: (season: number) => void;
  onPlayEpisode: (episode: EpisodeItem) => void;
}

export function TitleEpisodesSection({
  episodes,
  seasons,
  selectedSeason,
  loading,
  onSelectSeason,
  onPlayEpisode,
}: TitleEpisodesSectionProps) {
  return (
    <div className="border-t border-white/10 pt-6 space-y-4" id="episodes">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-display text-base font-semibold text-white inline-flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#E50914]" />
          Episodes
          {episodes.length > 0 && (
            <span className="font-mono-code tabular-nums text-xs text-[#9CA3AF] font-normal">
              ({episodes.length} total)
            </span>
          )}
        </h3>

        {seasons.length > 1 && (
          <div className="inline-flex items-center gap-1 p-1 bg-[#08090B] border border-white/10 rounded-xl">
            {seasons.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onSelectSeason(s)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  selectedSeason === s
                    ? 'bg-white text-[#08090B]'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                Season {s}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <div className="py-6 text-center text-xs text-[#9CA3AF]">Loading episodes...</div>
      ) : episodes.length === 0 ? (
        <div className="py-6 text-center rounded-xl bg-[#0B0D12] border border-white/10 text-xs text-[#9CA3AF]">
          No individual episodes listed yet. Click Play above to stream this series.
        </div>
      ) : (
        <div className="space-y-2.5">
          {episodes
            .filter((ep) => ep.seasonNumber === selectedSeason)
            .map((ep) => {
              const pct =
                ep.durationSeconds > 0
                  ? Math.min(100, Math.round(((ep.progressSeconds ?? 0) / ep.durationSeconds) * 100))
                  : 0;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => onPlayEpisode(ep)}
                  className="w-full text-left rounded-xl bg-[#0B0D12] hover:bg-[#161922] border border-white/10 hover:border-white/25 p-3 flex flex-col sm:flex-row sm:items-center gap-4 transition-colors group"
                >
                  <div className="relative w-full sm:w-36 aspect-video rounded-lg overflow-hidden bg-[#161820] shrink-0">
                    <img
                      src={ep.thumbnailUrl}
                      alt={`S${ep.seasonNumber} E${ep.episodeNumber} ${ep.title}`}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                    />
                    <div className="absolute inset-0 bg-black/35 group-hover:bg-black/20 flex items-center justify-center transition-colors">
                      <span className="w-8 h-8 rounded-full bg-black/75 border border-white/25 flex items-center justify-center text-white">
                        <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                      </span>
                    </div>
                    {(pct > 0 || ep.completed) && (
                      <div className="absolute bottom-0 inset-x-0 h-1 bg-white/20">
                        <div
                          className="h-full bg-[#E50914]"
                          style={{ width: `${ep.completed ? 100 : pct}%` }}
                        />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono-code tabular-nums text-[11px] font-semibold text-[#E50914] shrink-0">
                          S{ep.seasonNumber} E{ep.episodeNumber}
                        </span>
                        <span className="text-sm font-semibold text-white truncate">
                          {ep.title}
                        </span>
                        {ep.completed && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-medium text-emerald-300 shrink-0">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            Watched
                          </span>
                        )}
                      </div>
                      <span className="font-mono-code tabular-nums text-[11px] text-[#9CA3AF] shrink-0">
                        {ep.durationLabel}
                      </span>
                    </div>
                    <p className="text-xs text-[#9CA3AF] line-clamp-2 leading-relaxed">
                      {ep.synopsis}
                    </p>
                  </div>
                </button>
              );
            })}
        </div>
      )}
    </div>
  );
}
