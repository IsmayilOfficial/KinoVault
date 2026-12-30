import { useEffect, useState, type RefObject } from 'react';
import { CheckSquare, ChevronDown, Film, FolderPlus, Loader2, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import type { CatalogSort, CollectionItem, MaturityRating, MediaItem, ReleaseStatus } from '../types';
import { BrowseSavedBar, type SavedBrowseFilter } from './BrowseSavedBar';
import { CinemaCard } from './CinemaCard';

export const BROWSE_PAGE_SIZE = 6;

interface BrowseViewProps {
  profileName: string;
  maxRating: MaturityRating;
  browseItems: MediaItem[];
  browseTotalCount: number;
  browseHasMore: boolean;
  browsePage: number;
  browseAppend: boolean;
  browseLoading: boolean;
  catalogLoading: boolean;
  browseHeadingLabel: string | null;
  selectedGenre: string;
  selectedType: 'all' | 'movie' | 'show';
  selectedCountry: string;
  selectedYear: string;
  selectedStatus: 'all' | 'upcoming' | ReleaseStatus;
  browseSort: CatalogSort;
  searchQuery: string;
  genres: string[];
  countries: string[];
  years: number[];
  recentSearches: string[];
  savedFilters: SavedBrowseFilter[];
  selectedBrowseIndex: number | null;
  browseGridRef: RefObject<HTMLDivElement | null>;
  browseSearchInputRef: RefObject<HTMLInputElement | null>;
  onSearchChange: (q: string) => void;
  onRecordRecentSearch: (q: string) => void;
  onRemoveRecentSearch: (term: string) => void;
  onClearRecentSearches: () => void;
  onSaveFilter: (name: string) => void;
  onApplySavedFilter: (preset: SavedBrowseFilter) => void;
  onRemoveSavedFilter: (id: string) => void;
  onTypeChange: (next: 'all' | 'movie' | 'show') => void;
  onSortChange: (next: CatalogSort) => void;
  onCountryChange: (next: string) => void;
  onGenreChange: (next: string) => void;
  onYearChange: (next: string) => void;
  onStatusChange: (next: 'all' | 'upcoming' | ReleaseStatus) => void;
  onResetFilters: () => void;
  onLoadMore: () => void;
  onSelectPage: (pageNum: number) => void;
  onPlay: (item: MediaItem) => void;
  onMoreInfo: (item: MediaItem) => void;
  onToggleWatchlist: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
  collections?: CollectionItem[];
  onBatchWatchlist?: (mediaIds: string[], action: 'add' | 'remove') => Promise<void>;
  onBatchAddCollection?: (collectionId: string, mediaIds: string[]) => Promise<void>;
}

export function BrowseView({
  profileName,
  maxRating,
  browseItems,
  browseTotalCount,
  browseHasMore,
  browsePage,
  browseAppend,
  browseLoading,
  catalogLoading,
  browseHeadingLabel,
  selectedGenre,
  selectedType,
  selectedCountry,
  selectedYear,
  selectedStatus,
  browseSort,
  searchQuery,
  genres,
  countries,
  years,
  recentSearches,
  savedFilters,
  selectedBrowseIndex,
  browseGridRef,
  browseSearchInputRef,
  onSearchChange,
  onRecordRecentSearch,
  onRemoveRecentSearch,
  onClearRecentSearches,
  onSaveFilter,
  onApplySavedFilter,
  onRemoveSavedFilter,
  onTypeChange,
  onSortChange,
  onCountryChange,
  onGenreChange,
  onYearChange,
  onStatusChange,
  onResetFilters,
  onLoadMore,
  onSelectPage,
  onPlay,
  onMoreInfo,
  onToggleWatchlist,
  onToggleFavorite,
  collections = [],
  onBatchWatchlist,
  onBatchAddCollection,
}: BrowseViewProps) {
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const editableCollections = collections.filter((c) => c.canEdit);
  const [targetCollectionId, setTargetCollectionId] = useState<string>(editableCollections[0]?.id ?? '');

  useEffect(() => {
    if (!targetCollectionId && editableCollections[0]?.id) {
      setTargetCollectionId(editableCollections[0].id);
    }
  }, [editableCollections, targetCollectionId]);

  useEffect(() => {
    if (!selectMode) {
      setSelectedIds([]);
    }
  }, [selectMode]);

  const toggleSelectItem = (item: MediaItem) => {
    setSelectedIds((prev) =>
      prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id]
    );
  };

  const hasActiveFilters =
    selectedGenre !== 'All Titles' ||
    selectedType !== 'all' ||
    selectedCountry !== 'all' ||
    selectedYear !== 'all' ||
    selectedStatus !== 'all' ||
    browseSort !== 'featured' ||
    searchQuery.trim() !== '';

  return (
    <section className="max-w-[1440px] mx-auto px-6 sm:px-10 pt-28 pb-20">
      <div className="flex flex-col gap-5 mb-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/10 pb-6">
          <div className="max-w-2xl">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-[#E50914] mb-1.5">
              {selectedType === 'movie'
                ? 'Movies Catalog'
                : selectedType === 'show'
                  ? 'Series Catalog'
                  : selectedGenre === 'Animation'
                    ? 'Animation & Family'
                    : 'Cinema Directory'}
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white mb-2 [text-wrap:balance]">
              {browseHeadingLabel
                ? browseHeadingLabel
                : selectedGenre !== 'All Titles'
                  ? `${selectedGenre} ${selectedType === 'movie' ? 'Movies' : selectedType === 'show' ? 'Series' : 'Cinema'}`
                  : selectedType === 'movie'
                    ? 'Feature Films in Your Vault'
                    : selectedType === 'show'
                      ? 'Series & Limited Shows'
                      : 'Browse Cinema Library'}
            </h1>
            <p className="text-sm text-[#9CA3AF] leading-relaxed">
              Explore titles approved for {profileName} (rated up to {maxRating}) — sort by popularity or release year and filter across countries, genres, and formats.
            </p>
          </div>

          {/* Inline Browse Search */}
          <div className="relative w-full md:w-72 shrink-0">
            <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={browseSearchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchQuery.trim().length >= 2) {
                  onRecordRecentSearch(searchQuery);
                }
              }}
              onBlur={() => {
                if (searchQuery.trim().length >= 2) {
                  onRecordRecentSearch(searchQuery);
                }
              }}
              placeholder="Title, director, country..."
              aria-label="Search movies and shows"
              className="w-full pl-10 pr-4 py-2.5 bg-[#12141A] border border-white/15 rounded-xl text-xs text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
            />
          </div>
        </div>

        {/* Multi-Facet Filter Toolbar: Type + Sort + Country + Genre + Year + Reset */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#12141A] border border-white/10 rounded-xl p-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Format Segmented Control */}
            <div className="inline-flex items-center gap-1 p-1 bg-[#08090B] border border-white/10 rounded-lg">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'movie', label: 'Movies' },
                  { id: 'show', label: 'Series' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onTypeChange(t.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    selectedType === t.id
                      ? 'bg-white text-[#08090B]'
                      : 'text-[#D1D5DB] hover:text-white hover:bg-white/5'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Sort Select */}
            <label className="relative inline-flex items-center">
              <span className="sr-only">Sort titles</span>
              <select
                aria-label="Sort titles"
                value={browseSort}
                onChange={(e) => onSortChange(e.target.value as CatalogSort)}
                className="appearance-none bg-[#08090B] border border-white/15 hover:border-white/30 rounded-lg pl-3 pr-8 py-2 text-xs text-white focus:outline-none focus:border-[#E50914] cursor-pointer"
              >
                <option value="featured">Sort: Featured</option>
                <option value="popular">Sort: Most Popular</option>
                <option value="newest">Sort: Newest Year</option>
                <option value="title">Sort: Title A–Z</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF] pointer-events-none absolute right-2.5" />
            </label>

            {/* Country Select */}
            <label className="relative inline-flex items-center">
              <span className="sr-only">Filter by country</span>
              <select
                aria-label="Filter by country"
                value={selectedCountry}
                onChange={(e) => onCountryChange(e.target.value)}
                className="appearance-none bg-[#08090B] border border-white/15 hover:border-white/30 rounded-lg pl-3 pr-8 py-2 text-xs text-white focus:outline-none focus:border-[#E50914] cursor-pointer"
              >
                <option value="all">Country: All</option>
                {countries.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF] pointer-events-none absolute right-2.5" />
            </label>

            {/* Genre Select */}
            <label className="relative inline-flex items-center">
              <span className="sr-only">Filter by genre</span>
              <select
                aria-label="Filter by genre"
                value={selectedGenre}
                onChange={(e) => onGenreChange(e.target.value)}
                className="appearance-none bg-[#08090B] border border-white/15 hover:border-white/30 rounded-lg pl-3 pr-8 py-2 text-xs text-white focus:outline-none focus:border-[#E50914] cursor-pointer"
              >
                {genres.map((g) => (
                  <option key={g} value={g}>
                    {g === 'All Titles' ? 'Genre: All Titles' : g}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF] pointer-events-none absolute right-2.5" />
            </label>

            {/* Release Year Select */}
            <label className="relative inline-flex items-center">
              <span className="sr-only">Filter by release year</span>
              <select
                aria-label="Filter by release year"
                value={selectedYear}
                onChange={(e) => onYearChange(e.target.value)}
                className="appearance-none bg-[#08090B] border border-white/15 hover:border-white/30 rounded-lg pl-3 pr-8 py-2 text-xs text-white focus:outline-none focus:border-[#E50914] cursor-pointer"
              >
                <option value="all">Year: All</option>
                {years.map((y) => (
                  <option key={y} value={String(y)}>
                    {y}
                  </option>
                ))}
                <option value="older">2023 &amp; Older</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF] pointer-events-none absolute right-2.5" />
            </label>

            {/* Release Status Select */}
            <label className="relative inline-flex items-center">
              <span className="sr-only">Filter by release status</span>
              <select
                aria-label="Filter by release status"
                value={selectedStatus}
                onChange={(e) => onStatusChange(e.target.value as 'all' | 'upcoming' | ReleaseStatus)}
                className="appearance-none bg-[#08090B] border border-white/15 hover:border-white/30 rounded-lg pl-3 pr-8 py-2 text-xs text-white focus:outline-none focus:border-[#E50914] cursor-pointer"
              >
                <option value="all">Release: Released Only</option>
                <option value="new_season">New Season</option>
                <option value="new_episode">New Episode</option>
                <option value="upcoming">Coming Soon</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF] pointer-events-none absolute right-2.5" />
            </label>
          </div>

          <div className="flex items-center gap-2.5 ml-auto">
            <span className="font-mono-code tabular-nums text-xs text-[#9CA3AF] whitespace-nowrap">
              {browseItems.length} of {browseTotalCount}
            </span>
            {(onBatchWatchlist || onBatchAddCollection) && browseItems.length > 0 && (
              <button
                type="button"
                aria-pressed={selectMode}
                onClick={() => setSelectMode((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  selectMode
                    ? 'bg-[#E50914] border-[#E50914] text-white'
                    : 'bg-[#1D2029] hover:bg-[#262A36] border-white/15 text-white'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                {selectMode ? 'Done Selecting' : 'Select Titles'}
              </button>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D2029] hover:bg-[#262A36] border border-white/15 text-xs font-medium text-white transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Filters
              </button>
            )}
          </div>
        </div>

        {selectMode && (
          <div
            role="region"
            aria-label="Batch selection actions"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#161922] border border-[#E50914]/45 px-4 py-3 shadow-lg"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono-code tabular-nums text-xs font-semibold text-white">
                {selectedIds.length} selected
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds(browseItems.map((m) => m.id))}
                className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-xs text-white transition-colors"
              >
                Select All Visible
              </button>
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="px-2.5 py-1 rounded-md bg-white/5 hover:bg-white/15 text-xs text-[#D1D5DB] transition-colors"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onBatchWatchlist && (
                <>
                  <button
                    type="button"
                    disabled={batchBusy || selectedIds.length === 0}
                    onClick={async () => {
                      setBatchBusy(true);
                      try {
                        await onBatchWatchlist(selectedIds, 'add');
                      } finally {
                        setBatchBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-45 text-xs font-semibold text-white transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add to My List
                  </button>
                  <button
                    type="button"
                    disabled={batchBusy || selectedIds.length === 0}
                    onClick={async () => {
                      setBatchBusy(true);
                      try {
                        await onBatchWatchlist(selectedIds, 'remove');
                      } finally {
                        setBatchBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#08090B] hover:bg-white/10 disabled:opacity-45 border border-white/15 text-xs font-medium text-[#FCA5A5] transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove from My List
                  </button>
                </>
              )}

              {onBatchAddCollection && editableCollections.length > 0 && (
                <div className="inline-flex items-center gap-1.5">
                  <select
                    aria-label="Target collection for batch add"
                    value={targetCollectionId}
                    onChange={(e) => setTargetCollectionId(e.target.value)}
                    className="bg-[#08090B] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#E50914]"
                  >
                    {editableCollections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={batchBusy || selectedIds.length === 0 || !targetCollectionId}
                    onClick={async () => {
                      if (!targetCollectionId) return;
                      setBatchBusy(true);
                      try {
                        await onBatchAddCollection(targetCollectionId, selectedIds);
                      } finally {
                        setBatchBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-45 text-xs font-medium text-white transition-colors"
                  >
                    <FolderPlus className="w-3.5 h-3.5 text-[#E50914]" />
                    Add to Collection
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setSelectMode(false)}
                aria-label="Exit selection mode"
                className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <BrowseSavedBar
          recentSearches={recentSearches}
          savedFilters={savedFilters}
          hasActiveFilters={hasActiveFilters}
          onSelectSearch={(term) => {
            onSearchChange(term);
            onRecordRecentSearch(term);
          }}
          onRemoveSearch={onRemoveRecentSearch}
          onClearSearches={onClearRecentSearches}
          onSaveFilter={onSaveFilter}
          onApplySavedFilter={onApplySavedFilter}
          onRemoveSavedFilter={onRemoveSavedFilter}
        />

        {/* Compact Keyboard Shortcut Hint Strip */}
        <div
          aria-label="Browse keyboard shortcuts"
          className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-[#12141A]/75 border border-white/10 text-xs text-[#9CA3AF]"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="inline-flex items-center gap-1.5">
              <kbd className="font-mono-code text-[11px] text-white bg-[#08090B] border border-white/15 rounded px-1.5 py-0.5">
                Arrows
              </kbd>
              <span>Navigate</span>
            </span>
            <span aria-hidden="true" className="text-white/25">·</span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="font-mono-code text-[11px] text-white bg-[#08090B] border border-white/15 rounded px-1.5 py-0.5">
                Enter
              </kbd>
              <span>Play</span>
            </span>
            <span aria-hidden="true" className="text-white/25">·</span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="font-mono-code text-[11px] text-white bg-[#08090B] border border-white/15 rounded px-1.5 py-0.5">
                I
              </kbd>
              <span>Details</span>
            </span>
            <span aria-hidden="true" className="text-white/25">·</span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="font-mono-code text-[11px] text-white bg-[#08090B] border border-white/15 rounded px-1.5 py-0.5">
                L
              </kbd>
              <span>My List</span>
            </span>
            <span aria-hidden="true" className="text-white/25">·</span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="font-mono-code text-[11px] text-white bg-[#08090B] border border-white/15 rounded px-1.5 py-0.5">
                F
              </kbd>
              <span>Favorite</span>
            </span>
            <span aria-hidden="true" className="text-white/25">·</span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="font-mono-code text-[11px] text-white bg-[#08090B] border border-white/15 rounded px-1.5 py-0.5">
                /
              </kbd>
              <span>Search</span>
            </span>
            <span aria-hidden="true" className="text-white/25">·</span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="font-mono-code text-[11px] text-white bg-[#08090B] border border-white/15 rounded px-1.5 py-0.5">
                Esc
              </kbd>
              <span>Clear</span>
            </span>
          </div>
          {selectedBrowseIndex !== null && browseItems[selectedBrowseIndex] && (
            <span className="font-mono-code tabular-nums text-[11px] text-[#F5F5F7]">
              Selected {selectedBrowseIndex + 1} of {browseItems.length}
            </span>
          )}
        </div>
      </div>

      {catalogLoading || (browseLoading && browseItems.length === 0) ? (
        <div className="py-20 text-center text-sm text-[#9CA3AF]">Loading catalog...</div>
      ) : browseItems.length === 0 ? (
        <div className="py-20 text-center bg-[#12141A] border border-white/10 rounded-2xl">
          <Film className="w-8 h-8 text-[#6B7280] mx-auto mb-3" />
          <p className="text-sm text-white font-medium mb-1">No matching titles found</p>
          <p className="text-xs text-[#9CA3AF] mb-4">
            Try clearing your search filter or resetting one of the active facets.
          </p>
          <button
            type="button"
            onClick={onResetFilters}
            className="px-4 py-2 bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white rounded-lg"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <>
          <div ref={browseGridRef} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
            {browseItems.map((item, idx) => (
              <CinemaCard
                key={item.id}
                item={item}
                variant="browse"
                isKeyboardSelected={selectedBrowseIndex === idx}
                selectable={selectMode}
                selected={selectedIds.includes(item.id)}
                onToggleSelect={toggleSelectItem}
                onPlay={onPlay}
                onMoreInfo={onMoreInfo}
                onToggleWatchlist={onToggleWatchlist}
                onToggleFavorite={onToggleFavorite}
                maxRating={maxRating}
              />
            ))}
          </div>

          {/* Pagination Footer: Load More + Numbered Page Buttons */}
          {browseTotalCount > BROWSE_PAGE_SIZE && (
            <div className="mt-10 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="font-mono-code tabular-nums text-xs text-[#9CA3AF]">
                Showing {browseItems.length} of {browseTotalCount} matching titles
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {browseHasMore && (
                  <button
                    type="button"
                    disabled={browseLoading}
                    onClick={onLoadMore}
                    className="px-5 py-2.5 rounded-xl bg-[#E50914] hover:bg-[#C80812] disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    {browseLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Load More Titles
                  </button>
                )}

                <nav aria-label="Catalog pages" className="inline-flex items-center gap-1.5">
                  {Array.from(
                    { length: Math.max(1, Math.ceil(browseTotalCount / BROWSE_PAGE_SIZE)) },
                    (_, idx) => idx + 1
                  ).map((pageNum) => {
                    const isCurrent = !browseAppend && browsePage === pageNum;
                    return (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => onSelectPage(pageNum)}
                        aria-current={isCurrent ? 'page' : undefined}
                        className={`w-8 h-8 rounded-lg font-mono-code tabular-nums text-xs font-semibold border transition-colors ${
                          isCurrent
                            ? 'bg-white text-[#08090B] border-white'
                            : 'bg-[#12141A] text-[#D1D5DB] border-white/15 hover:text-white hover:border-white/35'
                        }`}
                      >
                        {pageNum}
                      </button>
                    );
                  })}
                </nav>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
