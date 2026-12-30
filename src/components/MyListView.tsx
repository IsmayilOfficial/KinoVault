import { useEffect, useMemo, useState } from 'react';
import {
  BellOff,
  CalendarClock,
  ChevronDown,
  Film,
  FolderHeart,
  Heart,
  List,
  Play,
  RotateCcw,
  Search,
  Users,
  X,
} from 'lucide-react';
import type { CollectionItem, MaturityRating, MediaItem, UserProfile } from '../types';
import { CinemaCard } from './CinemaCard';
import { CollectionsTabPanel } from './CollectionsTabPanel';
import { MovieNightPanel } from './MovieNightPanel';

export type MyListTab = 'saved' | 'favorites' | 'collections' | 'matcher' | 'reminders';
type MyListSort = 'featured' | 'newest' | 'rated' | 'title' | 'in_progress';

interface MyListViewProps {
  profileId: string;
  profileName: string;
  maxRating: MaturityRating;
  profiles: UserProfile[];
  items: MediaItem[];
  favoriteItems: MediaItem[];
  upcomingItems: MediaItem[];
  collections: CollectionItem[];
  initialTab?: MyListTab;
  tabNonce?: number;
  highlightedCollectionId?: string | null;
  onPlay: (item: MediaItem) => void;
  onPlayCollection?: (items: MediaItem[], startIndex: number, label: string) => void;
  onMoreInfo: (item: MediaItem) => void;
  onToggleWatchlist: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onToggleReminder: (item: MediaItem) => void;
  onCreateCollection: (payload: {
    title: string;
    description: string;
    isShared: boolean;
    pinToHome: boolean;
  }) => Promise<void>;
  onUpdateCollection: (
    collectionId: string,
    payload: {
      title?: string;
      description?: string;
      isShared?: boolean;
      pinToHome?: boolean;
      mediaIds?: string[];
    }
  ) => Promise<void>;
  onDeleteCollection: (collectionId: string) => Promise<void>;
  onToggleCollectionItem: (collectionId: string, mediaId: string) => Promise<void>;
  onExplore: () => void;
}

export function MyListView({
  profileId,
  profileName,
  maxRating,
  profiles,
  items,
  favoriteItems,
  upcomingItems,
  collections,
  initialTab = 'saved',
  tabNonce = 0,
  highlightedCollectionId = null,
  onPlay,
  onPlayCollection,
  onMoreInfo,
  onToggleWatchlist,
  onToggleFavorite,
  onToggleReminder,
  onCreateCollection,
  onUpdateCollection,
  onDeleteCollection,
  onToggleCollectionItem,
  onExplore,
}: MyListViewProps) {
  const [activeTab, setActiveTab] = useState<MyListTab>(initialTab);
  const [genreFilter, setGenreFilter] = useState('All Genres');
  const [typeFilter, setTypeFilter] = useState<'all' | 'movie' | 'show'>('all');
  const [sortBy, setSortBy] = useState<MyListSort>('featured');
  const [query, setQuery] = useState('');

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, tabNonce]);

  const reminderItems = useMemo(
    () => upcomingItems.filter((item) => Boolean(item.reminderSet)),
    [upcomingItems]
  );

  const availableGenres = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      for (const g of item.genres) set.add(g);
    }
    return ['All Genres', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = items.filter((item) => {
      if (typeFilter !== 'all' && item.mediaType !== typeFilter) return false;
      if (genreFilter !== 'All Genres' && !item.genres.includes(genreFilter)) return false;
      if (q) {
        const hay = `${item.title} ${item.director} ${item.genres.join(' ')}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'newest') return b.year - a.year || a.title.localeCompare(b.title);
      if (sortBy === 'rated') return (b.averageRating ?? 0) - (a.averageRating ?? 0) || (b.ratingCount ?? 0) - (a.ratingCount ?? 0);
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      if (sortBy === 'in_progress') return (b.progressSeconds ?? 0) - (a.progressSeconds ?? 0) || b.lastWatchedAt - a.lastWatchedAt;
      return Number(b.featured) - Number(a.featured) || (b.popularityScore ?? 0) - (a.popularityScore ?? 0);
    });
  }, [genreFilter, items, query, sortBy, typeFilter]);

  const hasFilters = genreFilter !== 'All Genres' || typeFilter !== 'all' || sortBy !== 'featured' || query.trim() !== '';

  return (
    <section className="max-w-[1440px] mx-auto px-6 sm:px-10 pt-28 pb-20 space-y-6">
      <div className="border-b border-white/10 pb-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-3">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white mb-1.5">
              My List &amp; Collections
            </h1>
            <p className="text-sm text-[#9CA3AF]">
              Saved queue, household collections, and premiere reminders for {profileName}
            </p>
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#12141A] border border-white/10 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('saved')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'saved' ? 'bg-white text-[#08090B]' : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              Saved List
              <span className="font-mono-code tabular-nums opacity-75">({items.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('favorites')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'favorites' ? 'bg-white text-[#08090B]' : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${activeTab === 'favorites' ? 'fill-[#E50914] text-[#E50914]' : ''}`} />
              Favorites
              <span className="font-mono-code tabular-nums opacity-75">({favoriteItems.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('collections')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'collections' ? 'bg-white text-[#08090B]' : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <FolderHeart className="w-3.5 h-3.5" />
              Collections
              <span className="font-mono-code tabular-nums opacity-75">({collections.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('matcher')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'matcher' ? 'bg-white text-[#08090B]' : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Movie Night
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('reminders')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'reminders' ? 'bg-white text-[#08090B]' : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" />
              Reminders
              <span className="font-mono-code tabular-nums opacity-75">({reminderItems.length})</span>
            </button>
          </div>
        </div>

        {activeTab === 'saved' && items.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-52">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search saved titles..."
                aria-label="Search My List"
                className="w-full pl-8 pr-7 py-2 bg-[#12141A] border border-white/15 rounded-lg text-xs text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear My List search"
                  className="p-1 text-[#9CA3AF] hover:text-white absolute right-1.5 top-1/2 -translate-y-1/2"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <label className="relative inline-flex items-center">
              <span className="sr-only">Sort My List</span>
              <select
                aria-label="Sort My List"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as MyListSort)}
                className="appearance-none bg-[#12141A] border border-white/15 hover:border-white/30 rounded-lg pl-3 pr-8 py-2 text-xs text-white focus:outline-none focus:border-[#E50914] cursor-pointer"
              >
                <option value="featured">Sort: Featured</option>
                <option value="newest">Sort: Newest Release</option>
                <option value="rated">Sort: Highest Rated</option>
                <option value="in_progress">Sort: In Progress</option>
                <option value="title">Sort: Title A–Z</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF] pointer-events-none absolute right-2.5" />
            </label>
          </div>
        )}
      </div>

      {activeTab === 'collections' ? (
        <CollectionsTabPanel
          collections={collections}
          highlightedCollectionId={highlightedCollectionId}
          onCreateCollection={onCreateCollection}
          onUpdateCollection={onUpdateCollection}
          onDeleteCollection={onDeleteCollection}
          onToggleCollectionItem={onToggleCollectionItem}
          onPlay={onPlay}
          onPlayAll={
            onPlayCollection
              ? (col) => onPlayCollection(col.items.filter((m) => !m.isUpcoming), 0, col.title)
              : undefined
          }
          onMoreInfo={onMoreInfo}
        />
      ) : activeTab === 'matcher' ? (
        <MovieNightPanel
          profiles={profiles}
          activeProfileId={profileId}
          onPlay={onPlay}
          onMoreInfo={onMoreInfo}
        />
      ) : activeTab === 'favorites' ? (
        favoriteItems.length === 0 ? (
          <div className="py-20 text-center bg-[#12141A] border border-white/10 rounded-2xl space-y-2">
            <Heart className="w-8 h-8 text-[#6B7280] mx-auto" />
            <p className="text-sm font-medium text-white">No favorited titles yet</p>
            <p className="text-xs text-[#9CA3AF] mb-4">
              Tap the heart icon on any film or series to keep your all-time favorites in one quick spot.
            </p>
            <button
              type="button"
              onClick={onExplore}
              className="mt-2 px-5 py-2.5 bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white rounded-lg"
            >
              Explore Library
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {favoriteItems.map((item) => (
              <div
                key={item.id}
                className="bg-[#12141A] border border-white/10 hover:border-white/25 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center gap-4 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onMoreInfo(item)}
                  className="w-full sm:w-44 aspect-video rounded-xl overflow-hidden bg-[#161820] shrink-0"
                >
                  <img
                    src={item.backdropUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover hover:scale-105 transition-transform duration-200"
                  />
                </button>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#9CA3AF] font-mono-code tabular-nums">
                    <span>{item.year}</span>
                    <span>·</span>
                    <span>{item.mediaType === 'show' ? 'Series' : 'Film'}</span>
                    <span>·</span>
                    <span>{item.durationLabel}</span>
                    <span>·</span>
                    <span>{item.maturityRating}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onMoreInfo(item)}
                    className="font-display text-lg font-bold text-white hover:underline text-left block"
                  >
                    {item.title}
                  </button>
                  <p className="text-xs text-[#D1D5DB] line-clamp-2">{item.tagline || item.synopsis}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!item.isUpcoming && (
                    <button
                      type="button"
                      onClick={() => onPlay(item)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      {item.progressSeconds > 0 ? 'Resume' : 'Watch'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(item)}
                    aria-label={`Remove ${item.title} from Favorites`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E50914]/15 hover:bg-[#E50914]/25 border border-[#E50914]/40 text-xs font-medium text-[#FCA5A5]"
                  >
                    <Heart className="w-3.5 h-3.5 fill-current" />
                    Unfavorite
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : activeTab === 'reminders' ? (
        reminderItems.length === 0 ? (
          <div className="py-20 text-center bg-[#12141A] border border-white/10 rounded-2xl space-y-2">
            <CalendarClock className="w-8 h-8 text-[#6B7280] mx-auto" />
            <p className="text-sm font-medium text-white">No active release reminders</p>
            <p className="text-xs text-[#9CA3AF] mb-4">
              Click &ldquo;Remind Me&rdquo; on any Coming Soon title to track its premiere here.
            </p>
            <button
              type="button"
              onClick={onExplore}
              className="mt-2 px-5 py-2.5 bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white rounded-lg"
            >
              Browse Coming Soon
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {reminderItems.map((item) => (
              <div
                key={item.id}
                className="bg-[#12141A] border border-white/10 hover:border-white/25 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center gap-4 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onMoreInfo(item)}
                  className="w-full sm:w-44 aspect-video rounded-xl overflow-hidden bg-[#161820] shrink-0"
                >
                  <img
                    src={item.backdropUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover hover:scale-105 transition-transform duration-200"
                  />
                </button>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-purple-500/20 border border-purple-400/35 text-purple-200">
                      {item.releaseDateLabel ? `Premieres ${item.releaseDateLabel}` : 'Coming Soon'}
                    </span>
                    <span className="text-[11px] font-mono-code text-[#9CA3AF]">{item.maturityRating}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onMoreInfo(item)}
                    className="font-display text-lg font-bold text-white hover:underline text-left"
                  >
                    {item.title}
                  </button>
                  <p className="text-xs text-[#D1D5DB] line-clamp-2">{item.tagline || item.synopsis}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onMoreInfo(item)}
                    className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white"
                  >
                    Details
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleReminder(item)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E50914]/15 hover:bg-[#E50914]/25 border border-[#E50914]/40 text-xs font-medium text-[#FCA5A5]"
                  >
                    <BellOff className="w-3.5 h-3.5" />
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <>
          {items.length > 0 && (
            <div className="bg-[#12141A] border border-white/10 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1 p-0.5 bg-[#08090B] border border-white/10 rounded-lg">
                  {([
                    ['all', 'All'],
                    ['movie', 'Movies'],
                    ['show', 'Series'],
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setTypeFilter(key)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                        typeFilter === key ? 'bg-white text-[#08090B]' : 'text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {availableGenres.map((genre) => (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => setGenreFilter(genre)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                        genreFilter === genre
                          ? 'bg-[#E50914] border-[#E50914] text-white'
                          : 'bg-[#08090B] border-white/10 text-[#D1D5DB] hover:text-white'
                      }`}
                    >
                      {genre}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-3 ml-auto">
                <span className="font-mono-code tabular-nums text-xs text-[#9CA3AF]">
                  {filteredItems.length} of {items.length}
                </span>
                {hasFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setGenreFilter('All Genres');
                      setTypeFilter('all');
                      setSortBy('featured');
                      setQuery('');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs text-white"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                )}
              </div>
            </div>
          )}

          {items.length === 0 ? (
            <div className="py-20 text-center bg-[#12141A] border border-white/10 rounded-2xl">
              <Film className="w-8 h-8 text-[#6B7280] mx-auto mb-3" />
              <p className="text-sm text-white font-medium mb-1">Your list is empty</p>
              <p className="text-xs text-[#9CA3AF] mb-5">
                Add films or shows from Home or Browse to queue them for later viewing.
              </p>
              <button
                type="button"
                onClick={onExplore}
                className="px-5 py-2.5 bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white rounded-lg"
              >
                Explore Library
              </button>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-16 text-center bg-[#12141A] border border-white/10 rounded-2xl text-xs text-[#9CA3AF] space-y-3">
              <p className="text-sm text-white font-medium">No saved titles match your filters</p>
              <button
                type="button"
                onClick={() => {
                  setGenreFilter('All Genres');
                  setTypeFilter('all');
                  setQuery('');
                }}
                className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium"
              >
                Clear Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
              {filteredItems.map((item) => (
                <CinemaCard
                  key={item.id}
                  item={item}
                  onPlay={onPlay}
                  onMoreInfo={onMoreInfo}
                  onToggleWatchlist={onToggleWatchlist}
                  onToggleFavorite={onToggleFavorite}
                  maxRating={maxRating}
                />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
