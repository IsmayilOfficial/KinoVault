import { useState, type FormEvent } from 'react';
import { Bookmark, BookmarkPlus, Clock, X } from 'lucide-react';
import type { CatalogSort, ReleaseStatus } from '../types';

export interface SavedBrowseFilter {
  id: string;
  name: string;
  type: 'all' | 'movie' | 'show';
  genre: string;
  country: string;
  year: string;
  status: 'all' | 'upcoming' | ReleaseStatus;
  sort: CatalogSort;
  q: string;
}

interface BrowseSavedBarProps {
  recentSearches: string[];
  savedFilters: SavedBrowseFilter[];
  hasActiveFilters: boolean;
  onSelectSearch: (q: string) => void;
  onRemoveSearch: (q: string) => void;
  onClearSearches: () => void;
  onSaveFilter: (name: string) => void;
  onApplySavedFilter: (filter: SavedBrowseFilter) => void;
  onRemoveSavedFilter: (id: string) => void;
}

export function BrowseSavedBar({
  recentSearches,
  savedFilters,
  hasActiveFilters,
  onSelectSearch,
  onRemoveSearch,
  onClearSearches,
  onSaveFilter,
  onApplySavedFilter,
  onRemoveSavedFilter,
}: BrowseSavedBarProps) {
  const [savingOpen, setSavingOpen] = useState(false);
  const [presetName, setPresetName] = useState('');

  if (recentSearches.length === 0 && savedFilters.length === 0 && !hasActiveFilters) {
    return null;
  }

  function handleSaveSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = presetName.trim();
    if (!cleaned) return;
    onSaveFilter(cleaned);
    setPresetName('');
    setSavingOpen(false);
  }

  return (
    <div className="flex flex-col gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#12141A]/75 border border-white/10 text-xs">
      {/* Saved Filter Presets Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9CA3AF] mr-1">
            <Bookmark className="w-3 h-3 text-[#E50914]" />
            Saved Views:
          </span>
          {savedFilters.length === 0 ? (
            <span className="text-[11px] text-[#6B7280]">None saved yet</span>
          ) : (
            savedFilters.map((preset) => (
              <span
                key={preset.id}
                className="inline-flex items-center rounded-md bg-[#08090B] border border-white/15 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => onApplySavedFilter(preset)}
                  className="px-2.5 py-1 text-[11px] font-medium text-[#E5E7EB] hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap"
                >
                  {preset.name}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveSavedFilter(preset.id)}
                  aria-label={`Remove saved view ${preset.name}`}
                  className="px-1.5 py-1 text-[#6B7280] hover:text-[#FCA5A5] hover:bg-white/5 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))
          )}
        </div>

        {hasActiveFilters && !savingOpen && (
          <button
            type="button"
            onClick={() => setSavingOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white transition-colors whitespace-nowrap"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-[#E50914]" />
            Save Current Filters
          </button>
        )}

        {savingOpen && (
          <form onSubmit={handleSaveSubmit} className="inline-flex items-center gap-1.5">
            <input
              type="text"
              autoFocus
              maxLength={32}
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="Preset name..."
              aria-label="Saved filter preset name"
              className="w-36 px-2.5 py-1 rounded-md bg-[#08090B] border border-white/20 text-[11px] text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
            />
            <button
              type="submit"
              disabled={!presetName.trim()}
              className="px-2.5 py-1 rounded-md bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-[11px] font-semibold text-white"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setSavingOpen(false);
                setPresetName('');
              }}
              aria-label="Cancel saving preset"
              className="p-1 text-[#9CA3AF] hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        )}
      </div>

      {/* Recent Searches Row */}
      {recentSearches.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9CA3AF] mr-1">
              <Clock className="w-3 h-3" />
              Recent Searches:
            </span>
            {recentSearches.map((term) => (
              <span
                key={term}
                className="inline-flex items-center rounded-md bg-[#08090B] border border-white/10 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => onSelectSearch(term)}
                  className="px-2.5 py-0.5 text-[11px] text-[#D1D5DB] hover:text-white hover:bg-white/10 transition-colors"
                >
                  {term}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveSearch(term)}
                  aria-label={`Remove recent search ${term}`}
                  className="px-1.5 py-0.5 text-[#6B7280] hover:text-white hover:bg-white/5 transition-colors"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={onClearSearches}
            className="text-[11px] text-[#9CA3AF] hover:text-white transition-colors whitespace-nowrap"
          >
            Clear All
          </button>
        </div>
      )}
    </div>
  );
}
