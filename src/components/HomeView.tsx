import { Shuffle, Sparkles } from 'lucide-react';
import type {
  CollectionItem,
  MediaItem,
  RecommendationsResponse,
  UserProfile,
} from '../types';
import { CinemaRow } from './CinemaRow';
import { HeroBanner } from './HeroBanner';

export interface MoodPreset {
  id: string;
  label: string;
  tagline: string;
  genres: string[];
}

export const MOOD_COLLECTIONS: MoodPreset[] = [
  {
    id: 'noir',
    label: 'Late Night Noir',
    tagline: 'Shadowy investigations, moral tension & slow-burn suspense',
    genres: ['Thriller & Noir'],
  },
  {
    id: 'cosmic',
    label: 'Cosmic Tension',
    tagline: 'Orbital mysteries, speculative futures & high-concept sci-fi',
    genres: ['Sci-Fi'],
  },
  {
    id: 'family',
    label: 'Family Matinee',
    tagline: 'Heartfelt animated worlds & stories the whole household shares',
    genres: ['Family', 'Animation'],
  },
  {
    id: 'docs',
    label: 'True Worlds',
    tagline: 'Expeditions, deep-sea frontiers & real-world cinema',
    genres: ['Documentary'],
  },
  {
    id: 'drama',
    label: 'Prestige Drama',
    tagline: 'Character-driven cinema & acclaimed limited arcs',
    genres: ['Drama'],
  },
];

export interface HomeMoodRow extends MoodPreset {
  items: MediaItem[];
}

interface HomeViewProps {
  activeProfile: UserProfile;
  heroItems: MediaItem[];
  availableGenres: string[];
  availableMoodRows: HomeMoodRow[];
  selectedMoodRow: HomeMoodRow | null;
  continueWatching: MediaItem[];
  recommendations: RecommendationsResponse;
  pinnedCollections: CollectionItem[];
  popularItems: MediaItem[];
  trendingItems: MediaItem[];
  recentlyAddedItems: MediaItem[];
  spotlight4kItems: MediaItem[];
  myListItems: MediaItem[];
  moviesRow: MediaItem[];
  showsRow: MediaItem[];
  docFamilyItems: MediaItem[];
  upcomingItems: MediaItem[];
  onPlay: (item: MediaItem) => void;
  onPlayCollection: (items: MediaItem[], startIndex: number, label: string) => void;
  onMoreInfo: (item: MediaItem) => void;
  onToggleWatchlist: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onSurpriseMe: (pool?: MediaItem[]) => void;
  onSelectMood: (moodId: string) => void;
  onSelectGenre: (genre: string) => void;
}

export function HomeView({
  activeProfile,
  heroItems,
  availableGenres,
  availableMoodRows,
  selectedMoodRow,
  continueWatching,
  recommendations,
  pinnedCollections,
  popularItems,
  trendingItems,
  recentlyAddedItems,
  spotlight4kItems,
  myListItems,
  moviesRow,
  showsRow,
  docFamilyItems,
  upcomingItems,
  onPlay,
  onPlayCollection,
  onMoreInfo,
  onToggleWatchlist,
  onToggleFavorite,
  onSurpriseMe,
  onSelectMood,
  onSelectGenre,
}: HomeViewProps) {
  return (
    <div className="pb-20">
      {heroItems.length > 0 && (
        <HeroBanner
          items={heroItems}
          autoPlayTrailers={Boolean(activeProfile.autoPlayTrailers)}
          onPlay={onPlay}
          onMoreInfo={onMoreInfo}
          onToggleWatchlist={onToggleWatchlist}
          onSurpriseMe={() => onSurpriseMe()}
        />
      )}

      <div className="max-w-[1440px] mx-auto px-6 sm:px-10 pt-2 pb-6 flex flex-wrap items-center gap-2">
        {availableGenres.map((genre) => (
          <button
            key={genre}
            type="button"
            onClick={() => onSelectGenre(genre)}
            className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#12141A] hover:bg-[#1D2029] border border-white/10 text-[#D1D5DB] hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            {genre}
          </button>
        ))}
      </div>

      {availableMoodRows.length > 0 && selectedMoodRow && (
        <section className="mb-6" aria-label="Curated mood and vibe collections">
          <div className="max-w-[1440px] mx-auto px-6 sm:px-10 mb-2 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#E50914] mr-1">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                Mood &amp; Vibe
              </span>
              {availableMoodRows.map((mood) => {
                const active = mood.id === selectedMoodRow.id;
                return (
                  <button
                    key={mood.id}
                    type="button"
                    onClick={() => onSelectMood(mood.id)}
                    aria-pressed={active}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#E50914] border-[#E50914] text-white'
                        : 'bg-[#12141A] border-white/10 text-[#D1D5DB] hover:text-white hover:border-white/25'
                    }`}
                  >
                    {mood.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => onSurpriseMe(selectedMoodRow.items)}
              className="px-3 py-1.5 rounded-lg bg-[#12141A] hover:bg-[#1D2029] border border-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Shuffle className="w-3.5 h-3.5 text-[#E50914]" />
              <span>Shuffle {selectedMoodRow.label}</span>
            </button>
          </div>

          <CinemaRow
            title={selectedMoodRow.label}
            subtitle={selectedMoodRow.tagline}
            items={selectedMoodRow.items}
            onPlay={onPlay}
            onMoreInfo={onMoreInfo}
            onToggleWatchlist={onToggleWatchlist}
            onToggleFavorite={onToggleFavorite}
            maxRating={activeProfile.maxRating}
          />
        </section>
      )}

      <div className="space-y-4">
        <CinemaRow
          title="Continue Watching"
          subtitle={`Resume where ${activeProfile.name} left off`}
          items={continueWatching}
          onPlay={onPlay}
          onMoreInfo={onMoreInfo}
          onToggleWatchlist={onToggleWatchlist}
          onToggleFavorite={onToggleFavorite}
          maxRating={activeProfile.maxRating}
        />

        {recommendations.items.length > 0 && (
          <CinemaRow
            title={recommendations.basisTitle ? 'Because You Watched' : 'Recommended for You'}
            subtitle={recommendations.reason}
            items={recommendations.items}
            onPlay={onPlay}
            onMoreInfo={onMoreInfo}
            onToggleWatchlist={onToggleWatchlist}
            onToggleFavorite={onToggleFavorite}
            maxRating={activeProfile.maxRating}
          />
        )}

        {pinnedCollections.map((col) => (
          <CinemaRow
            key={col.id}
            title={col.title}
            subtitle={col.description || `Curated by ${col.createdByName}`}
            items={col.items}
            onPlay={(item) => (item.isUpcoming ? onMoreInfo(item) : onPlay(item))}
            onPlayAll={() => onPlayCollection(col.items.filter((m) => !m.isUpcoming), 0, col.title)}
            onMoreInfo={onMoreInfo}
            onToggleWatchlist={onToggleWatchlist}
            onToggleFavorite={onToggleFavorite}
            maxRating={activeProfile.maxRating}
          />
        ))}

        <CinemaRow
          title="Popular"
          subtitle="Most-watched films and series across the vault"
          items={popularItems}
          onPlay={onPlay}
          onMoreInfo={onMoreInfo}
          onToggleWatchlist={onToggleWatchlist}
          onToggleFavorite={onToggleFavorite}
          maxRating={activeProfile.maxRating}
        />

        <CinemaRow
          title="Trending in Your Household"
          items={trendingItems}
          showRanks
          onPlay={onPlay}
          onMoreInfo={onMoreInfo}
          onToggleWatchlist={onToggleWatchlist}
          onToggleFavorite={onToggleFavorite}
          maxRating={activeProfile.maxRating}
        />

        {recentlyAddedItems.length > 0 && (
          <CinemaRow
            title="Recently Added"
            subtitle="Newest arrivals and freshly uploaded releases in your vault"
            items={recentlyAddedItems}
            onPlay={onPlay}
            onMoreInfo={onMoreInfo}
            onToggleWatchlist={onToggleWatchlist}
            onToggleFavorite={onToggleFavorite}
            maxRating={activeProfile.maxRating}
          />
        )}

        {spotlight4kItems.length > 0 && (
          <CinemaRow
            title="4K HDR Spotlight"
            subtitle="Reference-grade UHD, HDR10, and cinema audio showcases"
            items={spotlight4kItems}
            onPlay={onPlay}
            onMoreInfo={onMoreInfo}
            onToggleWatchlist={onToggleWatchlist}
            onToggleFavorite={onToggleFavorite}
            maxRating={activeProfile.maxRating}
          />
        )}

        <CinemaRow
          title="My List"
          items={myListItems}
          onPlay={onPlay}
          onMoreInfo={onMoreInfo}
          onToggleWatchlist={onToggleWatchlist}
          onToggleFavorite={onToggleFavorite}
          maxRating={activeProfile.maxRating}
        />

        <CinemaRow
          title="Feature Films"
          items={moviesRow}
          onPlay={onPlay}
          onMoreInfo={onMoreInfo}
          onToggleWatchlist={onToggleWatchlist}
          onToggleFavorite={onToggleFavorite}
          maxRating={activeProfile.maxRating}
        />

        <CinemaRow
          title="Series & Limited Shows"
          items={showsRow}
          onPlay={onPlay}
          onMoreInfo={onMoreInfo}
          onToggleWatchlist={onToggleWatchlist}
          onToggleFavorite={onToggleFavorite}
          maxRating={activeProfile.maxRating}
        />

        <CinemaRow
          title="Documentary & Family Cinema"
          items={docFamilyItems}
          onPlay={onPlay}
          onMoreInfo={onMoreInfo}
          onToggleWatchlist={onToggleWatchlist}
          onToggleFavorite={onToggleFavorite}
          maxRating={activeProfile.maxRating}
        />

        <CinemaRow
          title="Coming Soon"
          subtitle="Upcoming premieres arriving in your household vault"
          items={upcomingItems}
          onPlay={onMoreInfo}
          onMoreInfo={onMoreInfo}
          onToggleWatchlist={onToggleWatchlist}
          onToggleFavorite={onToggleFavorite}
          maxRating={activeProfile.maxRating}
        />
      </div>
    </div>
  );
}
