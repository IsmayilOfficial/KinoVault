import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  Clock,
  Film,
  LifeBuoy,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  Shield,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useBackendConnection } from '../hooks/useBackendConnection';
import type { CatalogSort, ReleaseStatus, UserProfile } from '../types';
import { ProfileAvatar } from './ProfileAvatar';

export type NavSection = 'home' | 'browse' | 'watchlist' | 'history' | 'security' | 'admin';
export type MegaMenuKey = 'movies' | 'series' | 'animation';

export interface BrowsePreset {
  mediaType?: 'all' | 'movie' | 'show';
  genre?: string;
  country?: string;
  year?: string;
  status?: 'all' | 'upcoming' | ReleaseStatus;
  sort?: CatalogSort;
  label?: string;
}

interface NavbarProps {
  activeSection: NavSection;
  activeMediaType?: 'all' | 'movie' | 'show';
  activeGenre?: string;
  onNavigate: (section: NavSection) => void;
  onApplyBrowsePreset: (preset: BrowsePreset) => void;
  activeProfile: UserProfile;
  profiles?: UserProfile[];
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSwitchProfile: () => void;
  onQuickSelectProfile?: (profile: UserProfile) => void;
  onOpenSupport: () => void;
  onOpenNotifications?: () => void;
  unreadNotificationsCount?: number;
  onOpenCommandPalette?: () => void;
  onOpenWatchParty?: () => void;
  activeWatchPartyCode?: string | null;
  onOpenAdminIssues?: () => void;
  adminIssueCounts?: {
    open: number;
    inProgress: number;
    resolved: number;
    total: number;
  };
  onSignOut: () => void;
}

interface MegaMenuConfig {
  key: MegaMenuKey;
  label: string;
  subtitle: string;
  collections: { label: string; preset: BrowsePreset }[];
  genres: { label: string; preset: BrowsePreset }[];
  yearsAndRegions: { label: string; preset: BrowsePreset }[];
}

const MEGA_MENUS: MegaMenuConfig[] = [
  {
    key: 'movies',
    label: 'Movies',
    subtitle: 'Feature films curated by genre, country & release year',
    collections: [
      { label: 'All Feature Films', preset: { mediaType: 'movie', genre: 'All Titles', country: 'all', year: 'all', status: 'all', sort: 'featured', label: 'Feature Films' } },
      { label: 'Most Popular', preset: { mediaType: 'movie', genre: 'All Titles', country: 'all', year: 'all', status: 'all', sort: 'popular', label: 'Popular Feature Films' } },
      { label: 'Newest Releases', preset: { mediaType: 'movie', genre: 'All Titles', country: 'all', year: 'all', status: 'all', sort: 'newest', label: 'Newest Feature Films' } },
      { label: 'Coming Soon', preset: { mediaType: 'movie', genre: 'All Titles', country: 'all', year: 'all', status: 'upcoming', sort: 'newest', label: 'Upcoming Films' } },
    ],
    genres: [
      { label: 'Sci-Fi', preset: { mediaType: 'movie', genre: 'Sci-Fi', sort: 'popular', label: 'Sci-Fi Movies' } },
      { label: 'Thriller & Noir', preset: { mediaType: 'movie', genre: 'Thriller & Noir', sort: 'popular', label: 'Thriller & Noir Movies' } },
      { label: 'Drama', preset: { mediaType: 'movie', genre: 'Drama', sort: 'popular', label: 'Drama Movies' } },
      { label: 'Documentary', preset: { mediaType: 'movie', genre: 'Documentary', sort: 'popular', label: 'Documentary Films' } },
      { label: 'Family', preset: { mediaType: 'movie', genre: 'Family', sort: 'popular', label: 'Family Films' } },
    ],
    yearsAndRegions: [
      { label: '2025 Releases', preset: { mediaType: 'movie', year: '2025', sort: 'newest', label: '2025 Movies' } },
      { label: '2024 Releases', preset: { mediaType: 'movie', year: '2024', sort: 'newest', label: '2024 Movies' } },
      { label: '2023 & Older', preset: { mediaType: 'movie', year: 'older', sort: 'newest', label: 'Classic Vault Movies' } },
      { label: 'Japan Cinema', preset: { mediaType: 'movie', country: 'Japan', sort: 'popular', label: 'Japanese Films' } },
      { label: 'European Cinema', preset: { mediaType: 'movie', country: 'France', sort: 'popular', label: 'French Films' } },
    ],
  },
  {
    key: 'series',
    label: 'Series',
    subtitle: 'Original multi-episode series, limited arcs & docuseries',
    collections: [
      { label: 'All Series & Shows', preset: { mediaType: 'show', genre: 'All Titles', country: 'all', year: 'all', status: 'all', sort: 'featured', label: 'Series & Limited Shows' } },
      { label: 'Most Popular Series', preset: { mediaType: 'show', genre: 'All Titles', country: 'all', year: 'all', status: 'all', sort: 'popular', label: 'Popular Series' } },
      { label: 'New Season Drops', preset: { mediaType: 'show', genre: 'All Titles', status: 'new_season', sort: 'newest', label: 'New Season Series' } },
      { label: 'New Episodes', preset: { mediaType: 'show', genre: 'All Titles', status: 'new_episode', sort: 'newest', label: 'New Episode Series' } },
      { label: 'Upcoming Series', preset: { mediaType: 'show', genre: 'All Titles', status: 'upcoming', sort: 'newest', label: 'Upcoming Series' } },
    ],
    genres: [
      { label: 'Thriller & Noir', preset: { mediaType: 'show', genre: 'Thriller & Noir', sort: 'popular', label: 'Thriller & Noir Series' } },
      { label: 'Sci-Fi', preset: { mediaType: 'show', genre: 'Sci-Fi', sort: 'popular', label: 'Sci-Fi Series' } },
      { label: 'Drama', preset: { mediaType: 'show', genre: 'Drama', sort: 'popular', label: 'Drama Series' } },
      { label: 'Documentary', preset: { mediaType: 'show', genre: 'Documentary', sort: 'popular', label: 'Docuseries' } },
    ],
    yearsAndRegions: [
      { label: '2025 Series', preset: { mediaType: 'show', year: '2025', sort: 'newest', label: '2025 Series' } },
      { label: '2024 Series', preset: { mediaType: 'show', year: '2024', sort: 'newest', label: '2024 Series' } },
      { label: 'Norway', preset: { mediaType: 'show', country: 'Norway', sort: 'popular', label: 'Norwegian Series' } },
      { label: 'Chile', preset: { mediaType: 'show', country: 'Chile', sort: 'popular', label: 'Chilean Series' } },
    ],
  },
  {
    key: 'animation',
    label: 'Animation',
    subtitle: 'Hand-crafted animated stories & family cinema from around the world',
    collections: [
      { label: 'All Animation', preset: { mediaType: 'all', genre: 'Animation', country: 'all', year: 'all', status: 'all', sort: 'featured', label: 'Animation & Family Cinema' } },
      { label: 'Popular Animation', preset: { mediaType: 'all', genre: 'Animation', sort: 'popular', label: 'Popular Animation' } },
      { label: 'Animated Features', preset: { mediaType: 'movie', genre: 'Animation', sort: 'popular', label: 'Animated Feature Films' } },
      { label: 'Coming Soon', preset: { mediaType: 'all', genre: 'Animation', status: 'upcoming', sort: 'newest', label: 'Upcoming Animation' } },
    ],
    genres: [
      { label: 'Family', preset: { mediaType: 'all', genre: 'Family', sort: 'popular', label: 'Family Cinema' } },
      { label: 'Sci-Fi Animation', preset: { mediaType: 'all', genre: 'Animation', sort: 'newest', label: 'Latest Animation' } },
      { label: 'Documentary Animation', preset: { mediaType: 'show', genre: 'Animation', status: 'upcoming', sort: 'newest', label: 'Animated Docuseries' } },
    ],
    yearsAndRegions: [
      { label: 'Japan', preset: { mediaType: 'all', genre: 'Animation', country: 'Japan', sort: 'popular', label: 'Japanese Animation' } },
      { label: 'Sweden', preset: { mediaType: 'all', genre: 'Animation', country: 'Sweden', status: 'upcoming', sort: 'newest', label: 'Nordic Animation' } },
      { label: '2024 & Newer', preset: { mediaType: 'all', genre: 'Animation', year: '2024', sort: 'newest', label: '2024 Animation' } },
    ],
  },
];

export function Navbar({
  activeSection,
  activeMediaType = 'all',
  activeGenre = 'All Titles',
  onNavigate,
  onApplyBrowsePreset,
  activeProfile,
  profiles = [],
  searchQuery,
  onSearchChange,
  onSwitchProfile,
  onQuickSelectProfile,
  onOpenSupport,
  onOpenNotifications,
  unreadNotificationsCount = 0,
  onOpenCommandPalette,
  onOpenWatchParty,
  activeWatchPartyCode = null,
  onOpenAdminIssues,
  adminIssueCounts,
  onSignOut,
}: NavbarProps) {
  const [scrolled, setScrolled] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [openMegaMenu, setOpenMegaMenu] = useState<MegaMenuKey | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const { status: connectionStatus, retry: retryConnection } = useBackendConnection();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMegaMenu(null);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setOpenMegaMenu(null);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen]);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  const isAdminProfile = activeProfile.isPrimary && !activeProfile.isKids;
  const dailyLimitSec =
    typeof activeProfile.dailyLimitMinutes === 'number' && activeProfile.dailyLimitMinutes > 0
      ? activeProfile.dailyLimitMinutes * 60
      : null;
  const dailyRemainingSec =
    dailyLimitSec !== null
      ? Math.max(0, dailyLimitSec - (activeProfile.dailyWatchSeconds ?? 0))
      : null;
  const dailyRemainingLabel =
    dailyRemainingSec === null
      ? null
      : dailyRemainingSec <= 0
        ? 'Limit Reached'
        : `${Math.max(1, Math.ceil(dailyRemainingSec / 60))}m left`;

  function openMenuWithIntent(key: MegaMenuKey) {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setOpenMegaMenu(key);
  }

  function closeMenuWithDelay() {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
    }
    hoverTimerRef.current = window.setTimeout(() => {
      setOpenMegaMenu(null);
    }, 140);
  }

  function triggerPreset(preset: BrowsePreset) {
    setOpenMegaMenu(null);
    setMenuOpen(false);
    onApplyBrowsePreset(preset);
  }

  const activeMegaConfig = MEGA_MENUS.find((m) => m.key === openMegaMenu) ?? null;

  const isMoviesActive = activeSection === 'browse' && activeMediaType === 'movie' && activeGenre !== 'Animation';
  const isSeriesActive = activeSection === 'browse' && activeMediaType === 'show' && activeGenre !== 'Animation';
  const isAnimationActive = activeSection === 'browse' && activeGenre === 'Animation';

  return (
    <header
      ref={navRef}
      onMouseLeave={closeMenuWithDelay}
      className={`fixed top-0 inset-x-0 z-40 transition-colors duration-200 ${
        scrolled || openMegaMenu
          ? 'bg-[#08090B]/95 backdrop-blur-md border-b border-white/10'
          : 'bg-gradient-to-b from-[#08090B]/90 via-[#08090B]/55 to-transparent'
      }`}
    >
      <div className="max-w-[1440px] mx-auto px-6 sm:px-10 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => {
            setOpenMegaMenu(null);
            onNavigate('home');
          }}
          className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#E50914] rounded"
        >
          KinoVault
        </button>

        {/* Zone 2: Clean Single-Row Primary Navigation Links with Category Mega-Menus */}
        <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
          <button
            type="button"
            onMouseEnter={() => setOpenMegaMenu(null)}
            onClick={() => {
              setOpenMegaMenu(null);
              onNavigate('home');
            }}
            className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeSection === 'home'
                ? 'text-white border-[#E50914]'
                : 'text-[#D1D5DB] border-transparent hover:text-white'
            }`}
          >
            Home
          </button>

          {MEGA_MENUS.map((menu) => {
            const isActive =
              (menu.key === 'movies' && isMoviesActive) ||
              (menu.key === 'series' && isSeriesActive) ||
              (menu.key === 'animation' && isAnimationActive);
            const isOpen = openMegaMenu === menu.key;

            return (
              <div
                key={menu.key}
                className="relative"
                onMouseEnter={() => openMenuWithIntent(menu.key)}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-haspopup="true"
                  onClick={() => {
                    if (isOpen) {
                      triggerPreset(menu.collections[0].preset);
                    } else {
                      openMenuWithIntent(menu.key);
                    }
                  }}
                  className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 inline-flex items-center gap-1 ${
                    isActive || isOpen
                      ? 'text-white border-[#E50914]'
                      : 'text-[#D1D5DB] border-transparent hover:text-white'
                  }`}
                >
                  <span>{menu.label}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      isOpen ? 'rotate-180 text-[#E50914]' : 'text-[#9CA3AF]'
                    }`}
                  />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onMouseEnter={() => setOpenMegaMenu(null)}
            onClick={() => {
              setOpenMegaMenu(null);
              onNavigate('watchlist');
            }}
            className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeSection === 'watchlist'
                ? 'text-white border-[#E50914]'
                : 'text-[#D1D5DB] border-transparent hover:text-white'
            }`}
          >
            My List
          </button>
        </nav>

        {/* Zone 3: Search + Connection Status + Active Profile Switcher */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={retryConnection}
            role="status"
            aria-live="polite"
            aria-label={
              connectionStatus === 'connected'
                ? 'Connected to KinoVault backend'
                : connectionStatus === 'reconnecting'
                ? 'Reconnecting to KinoVault backend'
                : 'Connection lost to KinoVault backend. Click to retry.'
            }
            title={
              connectionStatus === 'connected'
                ? 'KinoVault backend connected (click to verify)'
                : 'Connection to KinoVault backend lost. Click to retry.'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
              connectionStatus === 'connected'
                ? 'bg-white/5 border-white/10 text-[#9CA3AF] hover:text-white hover:bg-white/10'
                : connectionStatus === 'reconnecting'
                ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                : 'bg-[#E50914]/20 border-[#E50914]/60 text-[#FCA5A5] hover:bg-[#E50914]/30'
            }`}
          >
            {connectionStatus === 'connected' ? (
              <>
                <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
                <span className="hidden lg:inline">Online</span>
              </>
            ) : connectionStatus === 'reconnecting' ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Reconnecting...</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-[#FCA5A5] shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Offline · Retry</span>
              </>
            )}
          </button>

          {onOpenCommandPalette && !searchOpen && (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label="Quick search command palette"
              className="hidden lg:inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-[#9CA3AF] hover:text-white transition-colors whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span>Quick Find</span>
              <kbd className="font-mono-code text-[10px] text-[#D1D5DB] bg-[#08090B] border border-white/15 rounded px-1 py-0.5 leading-none">
                ⌘K
              </kbd>
            </button>
          )}

          {onOpenWatchParty && (
            <button
              type="button"
              onClick={() => {
                setOpenMegaMenu(null);
                setMenuOpen(false);
                onOpenWatchParty();
              }}
              aria-label={activeWatchPartyCode ? `Watch Party ${activeWatchPartyCode}` : 'Open Watch Party lobby'}
              title="Household Watch Party"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                activeWatchPartyCode
                  ? 'bg-[#E50914]/20 border-[#E50914]/60 text-white hover:bg-[#E50914]/30'
                  : 'bg-white/5 hover:bg-white/10 border-white/10 text-[#D1D5DB] hover:text-white'
              }`}
            >
              <Users className={`w-3.5 h-3.5 shrink-0 ${activeWatchPartyCode ? 'text-[#E50914]' : ''}`} />
              <span className="hidden xl:inline">
                {activeWatchPartyCode ? `Party · ${activeWatchPartyCode}` : 'Watch Party'}
              </span>
            </button>
          )}

          {searchOpen ? (
            <div className="flex items-center bg-[#12141A] border border-white/20 rounded-lg px-2.5 py-1.5">
              <Search className="w-4 h-4 text-[#9CA3AF] shrink-0 mr-2" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  if (activeSection !== 'browse' && e.target.value.trim()) {
                    onNavigate('browse');
                  }
                }}
                placeholder="Titles, directors, countries..."
                className="w-36 sm:w-52 bg-transparent text-xs text-white placeholder-[#6B7280] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  setSearchOpen(false);
                }}
                aria-label="Clear search"
                className="p-0.5 text-[#9CA3AF] hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search library"
              className={`p-2 text-[#D1D5DB] hover:text-white rounded-lg hover:bg-white/5 transition-colors ${
                onOpenCommandPalette ? 'lg:hidden' : ''
              }`}
            >
              <Search className="w-4 h-4" />
            </button>
          )}

          {(() => {
            const adminOpen = isAdminProfile ? (adminIssueCounts?.open ?? 0) : 0;
            const totalBadge = unreadNotificationsCount + adminOpen;
            const inProgressOnly = totalBadge === 0 && isAdminProfile && (adminIssueCounts?.inProgress ?? 0) > 0;
            return (
              <button
                type="button"
                onClick={() => {
                  setOpenMegaMenu(null);
                  setMenuOpen(false);
                  if (onOpenNotifications) {
                    onOpenNotifications();
                  } else if (isAdminProfile && onOpenAdminIssues) {
                    onOpenAdminIssues();
                  }
                }}
                aria-label={
                  totalBadge > 0
                    ? `${totalBadge} unread notification${totalBadge === 1 ? '' : 's'}. Open Notifications.`
                    : 'Open Notifications'
                }
                title={
                  totalBadge > 0
                    ? `${totalBadge} unread alert${totalBadge === 1 ? '' : 's'}`
                    : 'Notifications'
                }
                className={`relative p-2 rounded-lg transition-colors shrink-0 ${
                  totalBadge > 0
                    ? 'text-white bg-[#E50914]/15 hover:bg-[#E50914]/25 border border-[#E50914]/45'
                    : 'text-[#D1D5DB] hover:text-white hover:bg-white/5 border border-transparent'
                }`}
              >
                <Bell className="w-4 h-4" aria-hidden="true" />
                {totalBadge > 0 ? (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E50914] text-white font-mono-code tabular-nums text-[10px] font-bold leading-none flex items-center justify-center ring-2 ring-[#08090B]">
                    {totalBadge > 99 ? '99+' : totalBadge}
                  </span>
                ) : inProgressOnly ? (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-[#08090B]"
                  />
                ) : null}
              </button>
            );
          })()}

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => {
                setOpenMegaMenu(null);
                setMenuOpen((o) => !o);
              }}
              aria-expanded={menuOpen}
              className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            >
              <ProfileAvatar name={activeProfile.name} avatarKey={activeProfile.avatarKey} size="sm" />
              <span className="hidden sm:inline text-xs font-medium text-white max-w-[100px] truncate">
                {activeProfile.name}
              </span>
              {dailyRemainingLabel && (
                <span
                  title="Daily screen-time remaining"
                  className={`hidden md:inline font-mono-code tabular-nums text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                    dailyRemainingSec === 0
                      ? 'bg-[#E50914]/20 border-[#E50914]/50 text-[#FCA5A5]'
                      : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                  }`}
                >
                  {dailyRemainingLabel}
                </span>
              )}
              <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF]" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-[#12141A] border border-white/15 rounded-xl shadow-2xl py-1.5 z-50">
                <div className="px-3.5 py-2.5 border-b border-white/10">
                  <div className="text-xs font-semibold text-white truncate">{activeProfile.name}</div>
                  <div className="text-xs text-[#9CA3AF]">
                    {activeProfile.isKids ? `Kids Mode · Max ${activeProfile.maxRating}` : `Rated up to ${activeProfile.maxRating}`}
                  </div>
                  {dailyRemainingLabel && (
                    <div className="mt-1 text-[11px] font-mono-code text-amber-300">
                      Screen time: {dailyRemainingLabel}
                    </div>
                  )}
                </div>

                <div className="md:hidden py-1 border-b border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate('home');
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2 text-xs text-[#D1D5DB] hover:text-white hover:bg-white/5"
                  >
                    Home
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerPreset({ mediaType: 'movie', genre: 'All Titles', sort: 'featured', label: 'Feature Films' })}
                    className="w-full text-left px-3.5 py-2 text-xs text-[#D1D5DB] hover:text-white hover:bg-white/5"
                  >
                    Movies
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerPreset({ mediaType: 'show', genre: 'All Titles', sort: 'featured', label: 'Series & Limited Shows' })}
                    className="w-full text-left px-3.5 py-2 text-xs text-[#D1D5DB] hover:text-white hover:bg-white/5"
                  >
                    Series
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerPreset({ mediaType: 'all', genre: 'Animation', sort: 'featured', label: 'Animation & Family Cinema' })}
                    className="w-full text-left px-3.5 py-2 text-xs text-[#D1D5DB] hover:text-white hover:bg-white/5"
                  >
                    Animation
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate('watchlist');
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2 text-xs text-[#D1D5DB] hover:text-white hover:bg-white/5"
                  >
                    My List
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate('history');
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-[#D1D5DB] hover:text-white hover:bg-white/5"
                >
                  <Clock className="w-3.5 h-3.5" />
                  Profile &amp; Watch History
                </button>

                {profiles.filter((p) => p.id !== activeProfile.id).length > 0 && onQuickSelectProfile && (
                  <div className="py-1.5 border-b border-white/10">
                    <div className="px-3.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                      Quick Switch Profile
                    </div>
                    {profiles
                      .filter((p) => p.id !== activeProfile.id)
                      .map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            onQuickSelectProfile(p);
                          }}
                          className="w-full flex items-center justify-between gap-2 px-3.5 py-1.5 text-xs text-[#D1D5DB] hover:text-white hover:bg-white/5"
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <ProfileAvatar name={p.name} avatarKey={p.avatarKey} size="sm" />
                            <span className="truncate font-medium">{p.name}</span>
                          </span>
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono-code text-[#9CA3AF] shrink-0">
                            {p.hasPin && <Lock className="w-3 h-3 text-amber-300" />}
                            {p.isKids ? 'KIDS' : p.maxRating}
                          </span>
                        </button>
                      ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onSwitchProfile();
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-[#D1D5DB] hover:text-white hover:bg-white/5"
                >
                  <Users className="w-3.5 h-3.5" />
                  All Profiles &amp; Manage
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSupport();
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-[#D1D5DB] hover:text-white hover:bg-white/5"
                >
                  <LifeBuoy className="w-3.5 h-3.5" />
                  Report Issue &amp; Support
                </button>

                {isAdminProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onNavigate('admin');
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-xs text-[#D1D5DB] hover:text-white hover:bg-white/5"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Film className="w-3.5 h-3.5" />
                      Admin Studio (Upload Video)
                    </span>
                    {(adminIssueCounts?.open ?? 0) > 0 && (
                      <span className="font-mono-code tabular-nums text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#E50914] text-white">
                        {adminIssueCounts!.open}
                      </span>
                    )}
                  </button>
                )}

                {!activeProfile.isKids && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onNavigate('security');
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-[#D1D5DB] hover:text-white hover:bg-white/5"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    Security &amp; Sessions
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onSignOut();
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-[#FCA5A5] hover:text-white hover:bg-[#E50914]/15"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Category Mega-Menu Panel */}
      {activeMegaConfig && (
        <div
          onMouseEnter={() => openMenuWithIntent(activeMegaConfig.key)}
          className="hidden md:block border-t border-white/10 bg-[#12141A]/98 backdrop-blur-lg shadow-2xl"
          role="region"
          aria-label={`${activeMegaConfig.label} category menu`}
        >
          <div className="max-w-[1440px] mx-auto px-6 sm:px-10 py-6 grid grid-cols-12 gap-8">
            <div className="col-span-3 pr-6 border-r border-white/10 flex flex-col justify-between">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-widest text-[#E50914] mb-1.5">
                  Category Directory
                </div>
                <h2 className="font-display text-xl font-bold text-white mb-2">
                  {activeMegaConfig.label}
                </h2>
                <p className="text-xs text-[#9CA3AF] leading-relaxed">
                  {activeMegaConfig.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => triggerPreset(activeMegaConfig.collections[0].preset)}
                className="mt-4 self-start px-3.5 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white transition-colors"
              >
                Browse All {activeMegaConfig.label}
              </button>
            </div>

            <div className="col-span-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF] mb-3">
                Curated Collections
              </div>
              <ul className="space-y-1.5">
                {activeMegaConfig.collections.map((item) => (
                  <li key={item.label}>
                    <button
                      type="button"
                      onClick={() => triggerPreset(item.preset)}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-sm text-[#D1D5DB] hover:text-white hover:bg-white/5 transition-colors"
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div className="col-span-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF] mb-3">
                Genres
              </div>
              <ul className="space-y-1.5">
                {activeMegaConfig.genres.map((item) => (
                  <li key={item.label}>
                    <button
                      type="button"
                      onClick={() => triggerPreset(item.preset)}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-sm text-[#D1D5DB] hover:text-white hover:bg-white/5 transition-colors"
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div className="col-span-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF] mb-3">
                Years &amp; Countries
              </div>
              <ul className="space-y-1.5">
                {activeMegaConfig.yearsAndRegions.map((item) => (
                  <li key={item.label}>
                    <button
                      type="button"
                      onClick={() => triggerPreset(item.preset)}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-sm text-[#D1D5DB] hover:text-white hover:bg-white/5 transition-colors"
                    >
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {connectionStatus !== 'connected' && (
        <div
          role="alert"
          className="bg-[#E50914]/90 backdrop-blur-md border-b border-white/15 px-6 sm:px-10 py-2 text-xs text-white flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-2 font-medium">
            <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              {connectionStatus === 'reconnecting'
                ? 'Reconnecting to the KinoVault backend...'
                : 'Connection to the KinoVault backend was lost. Playback and library updates may be unavailable.'}
            </span>
          </div>
          <button
            type="button"
            onClick={retryConnection}
            className="px-2.5 py-1 rounded bg-black/35 hover:bg-black/55 text-xs font-semibold whitespace-nowrap transition-colors"
          >
            Retry Now
          </button>
        </div>
      )}
    </header>
  );
}
