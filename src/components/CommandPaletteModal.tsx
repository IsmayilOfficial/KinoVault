import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CalendarClock,
  Clock,
  Compass,
  Film,
  FolderHeart,
  Heart,
  Home,
  LifeBuoy,
  List,
  Play,
  Search,
  Shield,
  Tv,
  X,
} from 'lucide-react';
import type { CollectionItem, MediaItem } from '../types';
import type { NavSection } from './Navbar';

interface CommandEntry {
  id: string;
  group: 'Titles' | 'Collections' | 'Quick Actions';
  label: string;
  meta: string;
  badge?: string;
  thumbnailUrl?: string;
  action: () => void;
  iconKey?: 'home' | 'browse' | 'list' | 'favorites' | 'collections' | 'reminders' | 'history' | 'support' | 'notifications' | 'admin' | 'upcoming' | 'show' | 'movie';
}

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  catalogItems: MediaItem[];
  upcomingItems: MediaItem[];
  collections: CollectionItem[];
  isPrimaryAdmin: boolean;
  unreadNotifications: number;
  remindersCount: number;
  onPlayMedia: (item: MediaItem) => void;
  onSelectMedia: (item: MediaItem) => void;
  onNavigate: (section: NavSection) => void;
  onOpenMyListTab: (tab: 'saved' | 'favorites' | 'collections' | 'reminders') => void;
  onOpenSupport: () => void;
  onOpenNotifications: () => void;
}

function renderEntryIcon(iconKey: CommandEntry['iconKey']) {
  const cls = 'w-4 h-4 text-[#9CA3AF] shrink-0';
  switch (iconKey) {
    case 'home': return <Home className={cls} />;
    case 'browse': return <Compass className={cls} />;
    case 'list': return <List className={cls} />;
    case 'favorites': return <Heart className="w-4 h-4 text-[#E50914] shrink-0" />;
    case 'collections': return <FolderHeart className={cls} />;
    case 'reminders': return <CalendarClock className={cls} />;
    case 'history': return <Clock className={cls} />;
    case 'support': return <LifeBuoy className={cls} />;
    case 'notifications': return <Bell className={cls} />;
    case 'admin': return <Shield className={cls} />;
    case 'upcoming': return <CalendarClock className="w-4 h-4 text-purple-300 shrink-0" />;
    case 'show': return <Tv className={cls} />;
    default: return <Film className={cls} />;
  }
}

export function CommandPaletteModal({
  open,
  onClose,
  catalogItems,
  upcomingItems,
  collections,
  isPrimaryAdmin,
  unreadNotifications,
  remindersCount,
  onPlayMedia,
  onSelectMedia,
  onNavigate,
  onOpenMyListTab,
  onOpenSupport,
  onOpenNotifications,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const entries = useMemo<CommandEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const results: CommandEntry[] = [];

    const allMedia = [...catalogItems, ...upcomingItems];
    const matchedMedia = allMedia
      .filter((item) => {
        if (!q) return true;
        const hay = `${item.title} ${item.director} ${item.genres.join(' ')} ${item.country} ${item.year}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, q ? 12 : 6);

    for (const item of matchedMedia) {
      results.push({
        id: `media-${item.id}`,
        group: 'Titles',
        label: item.title,
        meta: `${item.year} · ${item.mediaType === 'show' ? 'Series' : 'Film'} · ${item.maturityRating}${
          item.isUpcoming ? ` · ${item.releaseDateLabel || 'Coming Soon'}` : ''
        }`,
        badge: item.isUpcoming ? 'Soon' : undefined,
        thumbnailUrl: item.backdropUrl,
        iconKey: item.isUpcoming ? 'upcoming' : item.mediaType === 'show' ? 'show' : 'movie',
        action: () => {
          onClose();
          if (item.isUpcoming) {
            onSelectMedia(item);
          } else {
            onSelectMedia(item);
          }
        },
      });
    }

    const matchedCols = collections
      .filter((col) => {
        if (!q) return true;
        return `${col.title} ${col.description} ${col.createdByName}`.toLowerCase().includes(q);
      })
      .slice(0, 5);

    for (const col of matchedCols) {
      results.push({
        id: `col-${col.id}`,
        group: 'Collections',
        label: col.title,
        meta: `${col.items.length} title${col.items.length === 1 ? '' : 's'} · ${col.isShared ? 'Household' : 'Personal'}${
          col.pinToHome ? ' · Pinned to Home' : ''
        }`,
        iconKey: 'collections',
        action: () => {
          onClose();
          onOpenMyListTab('collections');
        },
      });
    }

    const quickActions: CommandEntry[] = [
      {
        id: 'act-home',
        group: 'Quick Actions',
        label: 'Go to Home',
        meta: 'Featured hero, recommendations & pinned rows',
        iconKey: 'home',
        action: () => { onClose(); onNavigate('home'); },
      },
      {
        id: 'act-browse',
        group: 'Quick Actions',
        label: 'Browse Full Library',
        meta: 'Filter by genre, country, year & format',
        iconKey: 'browse',
        action: () => { onClose(); onNavigate('browse'); },
      },
      {
        id: 'act-list',
        group: 'Quick Actions',
        label: 'Open My List',
        meta: 'Saved watchlist titles',
        iconKey: 'list',
        action: () => { onClose(); onOpenMyListTab('saved'); },
      },
      {
        id: 'act-favorites',
        group: 'Quick Actions',
        label: 'View Favorites',
        meta: 'Hearted films and series with quick unfavorite',
        iconKey: 'favorites',
        action: () => { onClose(); onOpenMyListTab('favorites'); },
      },
      {
        id: 'act-collections',
        group: 'Quick Actions',
        label: 'Manage Custom Collections',
        meta: 'Create playlists & pin rows to Home',
        iconKey: 'collections',
        action: () => { onClose(); onOpenMyListTab('collections'); },
      },
      {
        id: 'act-reminders',
        group: 'Quick Actions',
        label: 'Manage Release Reminders',
        meta: `${remindersCount} active Coming Soon reminder${remindersCount === 1 ? '' : 's'}`,
        iconKey: 'reminders',
        action: () => { onClose(); onOpenMyListTab('reminders'); },
      },
      {
        id: 'act-notifications',
        group: 'Quick Actions',
        label: 'Open Notifications',
        meta: unreadNotifications > 0 ? `${unreadNotifications} unread alert${unreadNotifications === 1 ? '' : 's'}` : 'Replies & reminders',
        iconKey: 'notifications',
        action: () => { onClose(); onOpenNotifications(); },
      },
      {
        id: 'act-history',
        group: 'Quick Actions',
        label: 'Profile & Watch History',
        meta: 'Resume or remove recently watched titles',
        iconKey: 'history',
        action: () => { onClose(); onNavigate('history'); },
      },
      {
        id: 'act-support',
        group: 'Quick Actions',
        label: 'Report Issue & Support',
        meta: 'Send playback or catalog feedback',
        iconKey: 'support',
        action: () => { onClose(); onOpenSupport(); },
      },
    ];
    if (isPrimaryAdmin) {
      quickActions.push({
        id: 'act-admin',
        group: 'Quick Actions',
        label: 'Open Admin Studio',
        meta: 'Manage catalog, episodes, analytics & exports',
        iconKey: 'admin',
        action: () => { onClose(); onNavigate('admin'); },
      });
    }

    for (const act of quickActions) {
      if (!q || `${act.label} ${act.meta}`.toLowerCase().includes(q)) {
        results.push(act);
      }
    }

    return results;
  }, [
    catalogItems,
    collections,
    isPrimaryAdmin,
    onClose,
    onNavigate,
    onOpenMyListTab,
    onOpenNotifications,
    onOpenSupport,
    onSelectMedia,
    query,
    remindersCount,
    unreadNotifications,
    upcomingItems,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (entries.length === 0 ? 0 : (prev + 1) % entries.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (entries.length === 0 ? 0 : (prev - 1 + entries.length) % entries.length));
      } else if (e.key === 'Enter' && entries[activeIndex]) {
        e.preventDefault();
        entries[activeIndex].action();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, entries, onClose, open]);

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-cmd-idx="${activeIndex}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  if (!open) return null;

  const grouped: { group: CommandEntry['group']; items: { entry: CommandEntry; flatIdx: number }[] }[] = [];
  entries.forEach((entry, flatIdx) => {
    let bucket = grouped.find((g) => g.group === entry.group);
    if (!bucket) {
      bucket = { group: entry.group, items: [] };
      grouped.push(bucket);
    }
    bucket.items.push({ entry, flatIdx });
  });

  const playableById = new Map(catalogItems.map((m) => [m.id, m]));

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/80 backdrop-blur-[2px] px-4 pt-[12vh] pb-8"
      role="dialog"
      aria-modal="true"
      aria-label="Quick search command palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#12141A] border border-white/15 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[72vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3.5 border-b border-white/10 flex items-center gap-3">
          <Search className="w-4 h-4 text-[#E50914] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search movies, series, collections, or jump anywhere..."
            aria-label="Search command palette"
            className="flex-1 bg-transparent text-sm text-white placeholder-[#6B7280] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search query"
              className="p-1 text-[#9CA3AF] hover:text-white rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd className="hidden sm:inline-block font-mono-code text-[10px] text-[#9CA3AF] bg-[#08090B] border border-white/15 rounded px-1.5 py-0.5">
            Esc
          </kbd>
        </div>

        <div ref={listRef} className="flex-1 overflow-y-auto p-2 space-y-3">
          {entries.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#9CA3AF]">
              No matches for &ldquo;{query.trim()}&rdquo;.
            </div>
          ) : (
            grouped.map((sec) => (
              <div key={sec.group}>
                <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-widest text-[#9CA3AF]">
                  {sec.group}
                </div>
                <div className="space-y-0.5">
                  {sec.items.map(({ entry, flatIdx }) => {
                    const isActive = flatIdx === activeIndex;
                    const mediaId = entry.id.startsWith('media-') ? entry.id.slice(6) : null;
                    const playable = mediaId ? playableById.get(mediaId) : undefined;
                    return (
                      <div
                        key={entry.id}
                        data-cmd-idx={flatIdx}
                        onMouseEnter={() => setActiveIndex(flatIdx)}
                        className={`flex items-center gap-3 px-3 py-2 rounded-xl cursor-pointer transition-colors ${
                          isActive ? 'bg-white/10 text-white' : 'text-[#D1D5DB] hover:bg-white/5'
                        }`}
                        onClick={entry.action}
                      >
                        {entry.thumbnailUrl ? (
                          <img
                            src={entry.thumbnailUrl}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-12 aspect-video rounded object-cover bg-[#08090B] shrink-0"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-lg bg-[#08090B] border border-white/10 flex items-center justify-center shrink-0">
                            {renderEntryIcon(entry.iconKey)}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-white truncate">{entry.label}</span>
                            {entry.badge && (
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200 border border-purple-400/30">
                                {entry.badge}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#9CA3AF] truncate">{entry.meta}</div>
                        </div>
                        {playable && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onClose();
                              onPlayMedia(playable);
                            }}
                            title={`Play ${playable.title}`}
                            aria-label={`Play ${playable.title}`}
                            className="px-2.5 py-1 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            Play
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="px-4 py-2 border-t border-white/10 bg-[#0B0D12] flex items-center justify-between text-[11px] text-[#9CA3AF]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="font-mono-code bg-[#12141A] border border-white/15 rounded px-1.5 py-0.5 text-white">↑↓</kbd>
              Navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="font-mono-code bg-[#12141A] border border-white/15 rounded px-1.5 py-0.5 text-white">↵</kbd>
              Open
            </span>
          </div>
          <span className="font-mono-code tabular-nums">
            {entries.length} result{entries.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>
    </div>
  );
}
