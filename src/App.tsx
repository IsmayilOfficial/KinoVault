import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Film, Loader2, RotateCcw, Search } from 'lucide-react';
import { AdminStudioView } from './components/AdminStudioView';
import { AuthGate } from './components/AuthGate';
import { BrowseSavedBar, type SavedBrowseFilter } from './components/BrowseSavedBar';
import { CinemaCard } from './components/CinemaCard';
import { CinemaRow } from './components/CinemaRow';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { HeroBanner } from './components/HeroBanner';
import { MobileBottomNav } from './components/MobileBottomNav';
import { MyListView, type MyListTab } from './components/MyListView';
import { Navbar, type BrowsePreset, type NavSection } from './components/Navbar';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { ProfileGate } from './components/ProfileGate';
import { ProfileHistoryView } from './components/ProfileHistoryView';
import { SecurityCenterView } from './components/SecurityCenterView';
import { SupportIssuesModal } from './components/SupportIssuesModal';
import { TitleDetailModal } from './components/TitleDetailModal';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { apiRequest, setCsrfToken, setSessionToken } from './lib/api';
import type {
  AccountInfo,
  AuthStateResponse,
  CatalogResponse,
  CatalogSort,
  CollectionItem,
  CollectionsResponse,
  EpisodeItem,
  MediaEpisodesResponse,
  MediaItem,
  NotificationsResponse,
  RecommendationsResponse,
  ReleaseStatus,
  UpcomingCatalogResponse,
  UserIssuesResponse,
  UserProfile,
} from './types';

const BROWSE_PAGE_SIZE = 6;

export default function App() {
  const [booting, setBooting] = useState(true);
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [activeProfile, setActiveProfile] = useState<UserProfile | null>(null);

  const [catalog, setCatalog] = useState<MediaItem[]>([]);
  const [upcomingItems, setUpcomingItems] = useState<MediaItem[]>([]);
  const [recommendations, setRecommendations] = useState<RecommendationsResponse>({
    basisTitle: null,
    reason: 'Recommended for You',
    items: [],
  });
  const [browseItems, setBrowseItems] = useState<MediaItem[]>([]);
  const [genres, setGenres] = useState<string[]>(['All Titles']);
  const [countries, setCountries] = useState<string[]>([]);
  const [years, setYears] = useState<number[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [browseLoading, setBrowseLoading] = useState(false);

  const [section, setSection] = useState<NavSection>('home');
  const [selectedGenre, setSelectedGenre] = useState('All Titles');
  const [selectedType, setSelectedType] = useState<'all' | 'movie' | 'show'>('all');
  const [selectedCountry, setSelectedCountry] = useState('all');
  const [selectedYear, setSelectedYear] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState<'all' | 'upcoming' | ReleaseStatus>('all');
  const [browseSort, setBrowseSort] = useState<CatalogSort>('featured');
  const [browsePage, setBrowsePage] = useState(1);
  const [browseAppend, setBrowseAppend] = useState(false);
  const [browseTotalCount, setBrowseTotalCount] = useState(0);
  const [browseHasMore, setBrowseHasMore] = useState(false);
  const [browseHeadingLabel, setBrowseHeadingLabel] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [detailItem, setDetailItem] = useState<MediaItem | null>(null);
  const [playingItem, setPlayingItem] = useState<MediaItem | null>(null);
  const [playingEpisode, setPlayingEpisode] = useState<EpisodeItem | null>(null);
  const [playingEpisodes, setPlayingEpisodes] = useState<EpisodeItem[]>([]);
  const [supportModalState, setSupportModalState] = useState<{
    open: boolean;
    preselectedMedia: MediaItem | null;
  }>({ open: false, preselectedMedia: null });
  const [adminIssueCounts, setAdminIssueCounts] = useState({
    open: 0,
    inProgress: 0,
    resolved: 0,
    total: 0,
  });
  const [adminIssuesNonce, setAdminIssuesNonce] = useState(0);
  const [collections, setCollections] = useState<CollectionItem[]>([]);
  const [notificationsData, setNotificationsData] = useState<NotificationsResponse>({
    notifications: [],
    unreadCount: 0,
    remindersCount: 0,
    lastReadAt: 0,
  });
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [myListTab, setMyListTab] = useState<MyListTab>('saved');
  const [myListTabNonce, setMyListTabNonce] = useState(0);
  const [selectedBrowseIndex, setSelectedBrowseIndex] = useState<number | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [savedFilters, setSavedFilters] = useState<SavedBrowseFilter[]>([]);

  const browseGridRef = useRef<HTMLDivElement>(null);
  const browseSearchInputRef = useRef<HTMLInputElement>(null);

  const recentSearchesKey = activeProfile ? `kv_recent_searches_${activeProfile.id}` : null;
  const savedFiltersKey = activeProfile ? `kv_saved_filters_${activeProfile.id}` : null;

  useEffect(() => {
    if (!recentSearchesKey || !savedFiltersKey) {
      setRecentSearches([]);
      setSavedFilters([]);
      return;
    }
    try {
      const rawSearches = window.localStorage.getItem(recentSearchesKey);
      const parsedSearches = rawSearches ? JSON.parse(rawSearches) : [];
      setRecentSearches(Array.isArray(parsedSearches) ? parsedSearches.slice(0, 6) : []);
    } catch {
      setRecentSearches([]);
    }
    try {
      const rawFilters = window.localStorage.getItem(savedFiltersKey);
      const parsedFilters = rawFilters ? JSON.parse(rawFilters) : [];
      setSavedFilters(Array.isArray(parsedFilters) ? parsedFilters.slice(0, 8) : []);
    } catch {
      setSavedFilters([]);
    }
  }, [recentSearchesKey, savedFiltersKey]);

  const recordRecentSearch = useCallback(
    (raw: string) => {
      const cleaned = raw.trim().slice(0, 64);
      if (cleaned.length < 2 || !recentSearchesKey) return;
      setRecentSearches((prev) => {
        const next = [cleaned, ...prev.filter((t) => t.toLowerCase() !== cleaned.toLowerCase())].slice(0, 6);
        try {
          window.localStorage.setItem(recentSearchesKey, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    [recentSearchesKey]
  );

  const removeRecentSearch = useCallback(
    (term: string) => {
      if (!recentSearchesKey) return;
      setRecentSearches((prev) => {
        const next = prev.filter((t) => t !== term);
        try {
          window.localStorage.setItem(recentSearchesKey, JSON.stringify(next));
        } catch {
          // Ignore
        }
        return next;
      });
    },
    [recentSearchesKey]
  );

  const clearRecentSearches = useCallback(() => {
    if (!recentSearchesKey) return;
    setRecentSearches([]);
    try {
      window.localStorage.removeItem(recentSearchesKey);
    } catch {
      // Ignore
    }
  }, [recentSearchesKey]);

  const saveCurrentBrowseFilter = useCallback(
    (name: string) => {
      if (!savedFiltersKey) return;
      const preset: SavedBrowseFilter = {
        id: `${Date.now()}`,
        name: name.slice(0, 32),
        type: selectedType,
        genre: selectedGenre,
        country: selectedCountry,
        year: selectedYear,
        status: selectedStatus,
        sort: browseSort,
        q: searchQuery.trim(),
      };
      setSavedFilters((prev) => {
        const next = [preset, ...prev.filter((f) => f.name.toLowerCase() !== preset.name.toLowerCase())].slice(0, 8);
        try {
          window.localStorage.setItem(savedFiltersKey, JSON.stringify(next));
        } catch {
          // Ignore
        }
        return next;
      });
    },
    [browseSort, savedFiltersKey, searchQuery, selectedCountry, selectedGenre, selectedStatus, selectedType, selectedYear]
  );

  const removeSavedFilter = useCallback(
    (id: string) => {
      if (!savedFiltersKey) return;
      setSavedFilters((prev) => {
        const next = prev.filter((f) => f.id !== id);
        try {
          window.localStorage.setItem(savedFiltersKey, JSON.stringify(next));
        } catch {
          // Ignore
        }
        return next;
      });
    },
    [savedFiltersKey]
  );

  const applySavedFilter = useCallback((preset: SavedBrowseFilter) => {
    setSelectedType(preset.type);
    setSelectedGenre(preset.genre);
    setSelectedCountry(preset.country);
    setSelectedYear(preset.year);
    setSelectedStatus(preset.status);
    setBrowseSort(preset.sort);
    setSearchQuery(preset.q);
    setBrowseHeadingLabel(preset.name);
    setBrowseAppend(false);
    setBrowsePage(1);
    if (preset.q) {
      recordRecentSearch(preset.q);
    }
  }, [recordRecentSearch]);

  const syncAuthState = useCallback(async () => {
    try {
      const data = await apiRequest<AuthStateResponse>('/api/auth/me');
      if (data.authenticated && data.account) {
        setCsrfToken(data.csrfToken);
        setAccount(data.account);
        setProfiles(data.profiles ?? []);
        setActiveProfile(data.activeProfile ?? null);
      } else {
        setCsrfToken('');
        setSessionToken('');
        setAccount(null);
        setProfiles([]);
        setActiveProfile(null);
      }
    } catch {
      setAccount(null);
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    void syncAuthState();
  }, [syncAuthState]);

  const loadNotifications = useCallback(async () => {
    if (!activeProfile) return;
    try {
      const res = await apiRequest<NotificationsResponse>('/api/notifications');
      setNotificationsData(res);
    } catch {
      // Preserve existing state on transient errors
    }
  }, [activeProfile]);

  const loadCatalog = useCallback(async () => {
    if (!activeProfile) return;
    setCatalogLoading(true);
    try {
      const [catalogResult, upcomingResult, recResult, colResult, notifResult] = await Promise.allSettled([
        apiRequest<CatalogResponse>('/api/catalog'),
        apiRequest<UpcomingCatalogResponse>('/api/catalog/upcoming'),
        apiRequest<RecommendationsResponse>('/api/catalog/recommendations'),
        apiRequest<CollectionsResponse>('/api/collections'),
        apiRequest<NotificationsResponse>('/api/notifications'),
      ]);

      if (catalogResult.status === 'fulfilled') {
        setCatalog(catalogResult.value.items);
        setGenres(catalogResult.value.genres);
        setCountries(catalogResult.value.countries ?? []);
        setYears(catalogResult.value.years ?? []);
      } else {
        setCatalog([]);
      }

      if (upcomingResult.status === 'fulfilled') {
        setUpcomingItems(upcomingResult.value.items);
      } else {
        setUpcomingItems([]);
      }

      if (recResult.status === 'fulfilled') {
        setRecommendations(recResult.value);
      } else {
        setRecommendations({ basisTitle: null, reason: 'Recommended for You', items: [] });
      }

      if (colResult.status === 'fulfilled') {
        setCollections(colResult.value.collections);
      }
      if (notifResult.status === 'fulfilled') {
        setNotificationsData(notifResult.value);
      }
    } finally {
      setCatalogLoading(false);
    }
  }, [activeProfile]);

  useEffect(() => {
    if (activeProfile) {
      void loadCatalog();
    } else {
      setCatalog([]);
      setUpcomingItems([]);
      setCollections([]);
      setNotificationsData({ notifications: [], unreadCount: 0, remindersCount: 0, lastReadAt: 0 });
      setRecommendations({ basisTitle: null, reason: 'Recommended for You', items: [] });
    }
  }, [activeProfile, loadCatalog]);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    if (!activeProfile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeProfile]);

  const isPrimaryAdmin = Boolean(activeProfile?.isPrimary && !activeProfile.isKids);

  const refreshAdminIssueCounts = useCallback(async () => {
    if (!isPrimaryAdmin) {
      setAdminIssueCounts({ open: 0, inProgress: 0, resolved: 0, total: 0 });
      return;
    }
    try {
      const res = await apiRequest<UserIssuesResponse>('/api/admin/issues');
      setAdminIssueCounts(res.counts);
    } catch {
      // Keep prior counts if transient network failure occurs
    }
  }, [isPrimaryAdmin]);

  useEffect(() => {
    if (!isPrimaryAdmin) {
      setAdminIssueCounts({ open: 0, inProgress: 0, resolved: 0, total: 0 });
      return;
    }

    void refreshAdminIssueCounts();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshAdminIssueCounts();
      }
    }, 15_000);

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshAdminIssueCounts();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [isPrimaryAdmin, refreshAdminIssueCounts]);

  // Server-backed CMS query for Browse (type + multi-facet filters + sort + scored search + pagination)
  useEffect(() => {
    if (!activeProfile || section !== 'browse') return;
    const params = new URLSearchParams();
    if (selectedGenre !== 'All Titles') params.set('genre', selectedGenre);
    if (selectedType !== 'all') params.set('type', selectedType);
    if (selectedCountry !== 'all') params.set('country', selectedCountry);
    if (selectedYear !== 'all') params.set('year', selectedYear);
    if (selectedStatus !== 'all') params.set('status', selectedStatus);
    if (browseSort !== 'featured') params.set('sort', browseSort);
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    params.set('page', String(browsePage));
    params.set('limit', String(BROWSE_PAGE_SIZE));

    let active = true;
    setBrowseLoading(true);
    apiRequest<CatalogResponse>(`/api/catalog?${params.toString()}`)
      .then((data) => {
        if (!active) return;
        setGenres(data.genres);
        setCountries(data.countries ?? []);
        setYears(data.years ?? []);
        setBrowseTotalCount(data.totalCount);
        setBrowseHasMore(data.hasMore);
        setBrowseItems((prev) => {
          if (!browseAppend || browsePage <= 1) {
            return data.items;
          }
          const existingIds = new Set(prev.map((m) => m.id));
          return [...prev, ...data.items.filter((m) => !existingIds.has(m.id))];
        });
      })
      .catch(() => {
        if (!active) return;
        if (!browseAppend) {
          setBrowseItems([]);
          setBrowseTotalCount(0);
          setBrowseHasMore(false);
        }
      })
      .finally(() => {
        if (active) setBrowseLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    activeProfile,
    section,
    selectedGenre,
    selectedType,
    selectedCountry,
    selectedYear,
    selectedStatus,
    browseSort,
    browsePage,
    browseAppend,
    searchQuery,
  ]);

  function resetBrowseFilters(keepSection = true) {
    setSelectedGenre('All Titles');
    setSelectedType('all');
    setSelectedCountry('all');
    setSelectedYear('all');
    setSelectedStatus('all');
    setBrowseSort('featured');
    setSearchQuery('');
    setBrowseHeadingLabel(null);
    setBrowseAppend(false);
    setBrowsePage(1);
    if (!keepSection) setSection('home');
  }

  function handleApplyBrowsePreset(preset: BrowsePreset) {
    setSelectedType(preset.mediaType ?? 'all');
    setSelectedGenre(preset.genre ?? 'All Titles');
    setSelectedCountry(preset.country ?? 'all');
    setSelectedYear(preset.year ?? 'all');
    setSelectedStatus(preset.status ?? 'all');
    setBrowseSort(preset.sort ?? 'featured');
    setBrowseHeadingLabel(preset.label ?? null);
    setBrowseAppend(false);
    setBrowsePage(1);
    setSection('browse');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSignOut() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore if session already expired
    }
    setCsrfToken('');
    setSessionToken('');
    setAccount(null);
    setProfiles([]);
    setActiveProfile(null);
    setSupportModalState({ open: false, preselectedMedia: null });
    setNotificationsOpen(false);
    setCommandPaletteOpen(false);
    setCatalog([]);
    setUpcomingItems([]);
    setCollections([]);
    setNotificationsData({ notifications: [], unreadCount: 0, remindersCount: 0, lastReadAt: 0 });
    setSection('home');
  }

  async function handleSwitchProfile() {
    try {
      await apiRequest('/api/profiles/lock', { method: 'POST' });
    } catch {
      // Fallback
    }
    setActiveProfile(null);
    setPlayingItem(null);
    setPlayingEpisode(null);
    setPlayingEpisodes([]);
    setDetailItem(null);
    setSupportModalState({ open: false, preselectedMedia: null });
    setNotificationsOpen(false);
    setCommandPaletteOpen(false);
    setUpcomingItems([]);
    setCollections([]);
    setNotificationsData({ notifications: [], unreadCount: 0, remindersCount: 0, lastReadAt: 0 });
    resetBrowseFilters(false);
  }

  async function handleToggleReminder(item: MediaItem) {
    const nextReminder = !Boolean(item.reminderSet);
    const applyReminder = (value: boolean) => {
      const updateList = (list: MediaItem[]) =>
        list.map((m) => (m.id === item.id ? { ...m, reminderSet: value } : m));
      setUpcomingItems(updateList);
      setBrowseItems(updateList);
      setDetailItem((prev) => (prev && prev.id === item.id ? { ...prev, reminderSet: value } : prev));
    };

    applyReminder(nextReminder);
    try {
      const res = await apiRequest<{ mediaId: string; reminderSet: boolean }>(
        `/api/reminders/${encodeURIComponent(item.id)}`,
        { method: 'POST' }
      );
      applyReminder(res.reminderSet);
      void loadNotifications();
    } catch {
      applyReminder(!nextReminder);
    }
  }

  const handleCreateCollection = useCallback(
    async (payload: { title: string; description: string; isShared: boolean; pinToHome: boolean }) => {
      const res = await apiRequest<{ collection: CollectionItem }>('/api/collections', {
        method: 'POST',
        body: payload,
      });
      setCollections((prev) => [res.collection, ...prev]);
    },
    []
  );

  const handleUpdateCollection = useCallback(
    async (
      collectionId: string,
      payload: { title?: string; description?: string; isShared?: boolean; pinToHome?: boolean }
    ) => {
      const res = await apiRequest<{ collection: CollectionItem }>(
        `/api/collections/${encodeURIComponent(collectionId)}`,
        { method: 'PATCH', body: payload }
      );
      setCollections((prev) => prev.map((c) => (c.id === collectionId ? res.collection : c)));
    },
    []
  );

  const handleDeleteCollection = useCallback(async (collectionId: string) => {
    await apiRequest(`/api/collections/${encodeURIComponent(collectionId)}`, { method: 'DELETE' });
    setCollections((prev) => prev.filter((c) => c.id !== collectionId));
  }, []);

  const handleToggleCollectionItem = useCallback(async (collectionId: string, mediaId: string) => {
    const res = await apiRequest<{ collection: CollectionItem; added: boolean }>(
      `/api/collections/${encodeURIComponent(collectionId)}/items`,
      { method: 'POST', body: { mediaId } }
    );
    setCollections((prev) => prev.map((c) => (c.id === collectionId ? res.collection : c)));
  }, []);

  const handleMarkNotificationsRead = useCallback(async () => {
    try {
      const res = await apiRequest<{ ok: boolean; lastReadAt: number }>('/api/notifications/mark-read', {
        method: 'POST',
      });
      setNotificationsData((prev) => ({
        ...prev,
        unreadCount: 0,
        lastReadAt: res.lastReadAt,
        notifications: prev.notifications.map((n) => ({ ...n, unread: false })),
      }));
    } catch {
      // Ignore
    }
  }, []);

  const openMyListWithTab = useCallback((tab: MyListTab) => {
    setMyListTab(tab);
    setMyListTabNonce((n) => n + 1);
    setSection('watchlist');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  async function handleToggleWatchlist(item: MediaItem) {
    try {
      const res = await apiRequest<{ mediaId: string; inWatchlist: boolean }>(`/api/watchlist/${item.id}`, {
        method: 'POST',
      });
      const updateList = (list: MediaItem[]) =>
        list.map((m) => (m.id === item.id ? { ...m, inWatchlist: res.inWatchlist } : m));
      setCatalog(updateList);
      setUpcomingItems(updateList);
      setBrowseItems(updateList);
      setDetailItem((prev) => (prev && prev.id === item.id ? { ...prev, inWatchlist: res.inWatchlist } : prev));
    } catch {
      // No-op
    }
  }

  async function handleToggleFavorite(item: MediaItem) {
    const nextFavorite = !Boolean(item.isFavorite);
    const applyFavorite = (value: boolean) => {
      const updateList = (list: MediaItem[]) =>
        list.map((m) => (m.id === item.id ? { ...m, isFavorite: value } : m));
      setCatalog(updateList);
      setUpcomingItems(updateList);
      setBrowseItems(updateList);
      setDetailItem((prev) => (prev && prev.id === item.id ? { ...prev, isFavorite: value } : prev));
    };

    applyFavorite(nextFavorite);
    try {
      const res = await apiRequest<{ mediaId: string; isFavorite: boolean }>(`/api/favorites/${item.id}`, {
        method: 'POST',
      });
      applyFavorite(res.isFavorite);
    } catch {
      applyFavorite(!nextFavorite);
    }
  }

  const handlePlayMedia = useCallback(
    (item: MediaItem, episode?: EpisodeItem | null, allEpisodes?: EpisodeItem[]) => {
      setPlayingItem(item);
      setPlayingEpisode(episode ?? null);
      if (allEpisodes && allEpisodes.length > 0) {
        setPlayingEpisodes(allEpisodes);
      } else {
        setPlayingEpisodes([]);
        if (episode) {
          void apiRequest<MediaEpisodesResponse>(
            `/api/media/${encodeURIComponent(item.id)}/episodes`
          )
            .then((res) => {
              setPlayingEpisodes(res.episodes);
            })
            .catch(() => {
              // Ignore silent preload failures
            });
        }
      }
    },
    []
  );

  function handleProgressUpdated(
    mediaId: string,
    positionSeconds: number,
    episodeId?: string | null
  ) {
    const updateList = (list: MediaItem[]) =>
      list.map((m) =>
        m.id === mediaId ? { ...m, progressSeconds: positionSeconds, lastWatchedAt: Date.now() } : m
      );
    setCatalog(updateList);
    setBrowseItems(updateList);
    if (episodeId) {
      setPlayingEpisodes((prev) =>
        prev.map((ep) =>
          ep.id === episodeId
            ? {
                ...ep,
                progressSeconds: positionSeconds,
                completed: positionSeconds >= Math.max(10, ep.durationSeconds - 3),
                lastWatchedAt: Date.now(),
              }
            : ep
        )
      );
    }
  }

  function handleRatingUpdated(mediaId: string, averageRating: number | null, ratingCount: number) {
    const updateList = (list: MediaItem[]) =>
      list.map((m) => (m.id === mediaId ? { ...m, averageRating, ratingCount } : m));
    setCatalog(updateList);
    setUpcomingItems(updateList);
    setBrowseItems(updateList);
    setDetailItem((prev) =>
      prev && prev.id === mediaId ? { ...prev, averageRating, ratingCount } : prev
    );
  }

  // Clear keyboard selection when switching views or changing filter/search/page parameters
  useEffect(() => {
    if (!browseAppend) {
      setSelectedBrowseIndex(null);
    }
  }, [
    section,
    selectedGenre,
    selectedType,
    selectedCountry,
    selectedYear,
    selectedStatus,
    browseSort,
    searchQuery,
    browsePage,
    browseAppend,
  ]);

  // Clamp or clear selection if catalog results shrink or empty out
  useEffect(() => {
    setSelectedBrowseIndex((prev) => {
      if (prev === null) return null;
      if (browseItems.length === 0) return null;
      return Math.min(prev, browseItems.length - 1);
    });
  }, [browseItems.length]);

  // Global Browse grid keyboard navigation & quick actions
  useEffect(() => {
    if (!activeProfile || section !== 'browse' || detailItem || playingItem || supportModalState.open) {
      return;
    }

    const getColumnCount = () => {
      const gridEl = browseGridRef.current;
      if (!gridEl) return 1;
      const cols = window.getComputedStyle(gridEl).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length;
      return Math.max(1, cols);
    };

    const isEditableElement = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const scrollCardIntoView = (index: number) => {
      const gridEl = browseGridRef.current;
      const cardEl = gridEl?.children.item(index) as HTMLElement | null;
      if (!cardEl) return;
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      cardEl.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'nearest',
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;

      const activeEl = document.activeElement;
      if (browseSearchInputRef.current && activeEl === browseSearchInputRef.current) {
        if (e.key === 'Escape') {
          e.preventDefault();
          browseSearchInputRef.current.blur();
        }
        return;
      }

      if (isEditableElement(e.target) || isEditableElement(activeEl)) {
        return;
      }

      if (activeEl instanceof HTMLElement && activeEl.closest('[role="menu"]')) {
        return;
      }

      if (e.key === '/') {
        if (browseSearchInputRef.current) {
          e.preventDefault();
          browseSearchInputRef.current.focus();
          browseSearchInputRef.current.select();
        }
        return;
      }

      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (browseItems.length === 0) return;
        e.preventDefault();
        const cols = getColumnCount();
        setSelectedBrowseIndex((prev) => {
          let nextIdx: number;
          if (prev === null) {
            nextIdx = 0;
          } else if (e.key === 'ArrowRight') {
            nextIdx = Math.min(browseItems.length - 1, prev + 1);
          } else if (e.key === 'ArrowLeft') {
            nextIdx = Math.max(0, prev - 1);
          } else if (e.key === 'ArrowDown') {
            nextIdx = Math.min(browseItems.length - 1, prev + cols);
          } else {
            nextIdx = Math.max(0, prev - cols);
          }
          window.requestAnimationFrame(() => scrollCardIntoView(nextIdx));
          return nextIdx;
        });
        return;
      }

      if (e.key === 'Escape') {
        if (selectedBrowseIndex !== null) {
          e.preventDefault();
          setSelectedBrowseIndex(null);
        }
        return;
      }

      if (selectedBrowseIndex === null || !browseItems[selectedBrowseIndex]) {
        return;
      }

      const selectedItem = browseItems[selectedBrowseIndex];

      if (e.key === 'Enter') {
        const focusedOutsideGrid =
          activeEl instanceof HTMLElement &&
          (activeEl.tagName === 'BUTTON' || activeEl.tagName === 'A') &&
          !browseGridRef.current?.contains(activeEl);
        if (focusedOutsideGrid) return;

        e.preventDefault();
        if (selectedItem.isUpcoming) {
          setDetailItem(selectedItem);
        } else {
          setPlayingItem(selectedItem);
        }
        return;
      }

      const lower = e.key.toLowerCase();
      if (lower === 'i') {
        e.preventDefault();
        setDetailItem(selectedItem);
      } else if (lower === 'l') {
        e.preventDefault();
        void handleToggleWatchlist(selectedItem);
      } else if (lower === 'f') {
        e.preventDefault();
        void handleToggleFavorite(selectedItem);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeProfile, section, detailItem, playingItem, supportModalState.open, browseItems, selectedBrowseIndex]);

  const availableGenres = useMemo(() => {
    return genres.filter(
      (g) => g === 'All Titles' || catalog.some((item) => item.genres.includes(g))
    );
  }, [catalog, genres]);

  const heroItem = useMemo(() => {
    if (catalog.length === 0) return null;
    return catalog.find((item) => item.featured) ?? catalog[0];
  }, [catalog]);

  const continueWatching = useMemo(() => {
    return catalog
      .filter((item) => item.progressSeconds > 0)
      .sort((a, b) => b.lastWatchedAt - a.lastWatchedAt);
  }, [catalog]);

  const popularItems = useMemo(() => {
    return catalog
      .filter((item) => (item.popularityScore ?? 0) >= 85 || (item.viewCount ?? 0) >= 100_000)
      .sort(
        (a, b) =>
          (b.popularityScore ?? 0) - (a.popularityScore ?? 0) ||
          (b.viewCount ?? 0) - (a.viewCount ?? 0)
      );
  }, [catalog]);

  const trendingItems = useMemo(() => {
    return catalog
      .filter((item) => item.trendingRank !== null)
      .sort((a, b) => (a.trendingRank ?? 99) - (b.trendingRank ?? 99));
  }, [catalog]);

  const myListItems = useMemo(() => {
    return [...catalog, ...upcomingItems].filter((item) => item.inWatchlist);
  }, [catalog, upcomingItems]);

  const pinnedCollections = useMemo(() => {
    return collections.filter((col) => col.pinToHome && col.items.length > 0);
  }, [collections]);

  const moviesRow = useMemo(() => {
    return catalog.filter((item) => item.mediaType === 'movie');
  }, [catalog]);

  const showsRow = useMemo(() => {
    return catalog.filter((item) => item.mediaType === 'show');
  }, [catalog]);

  const docFamilyItems = useMemo(() => {
    return catalog.filter(
      (item) => item.genres.includes('Documentary') || item.genres.includes('Family')
    );
  }, [catalog]);

  const nextEpisode = useMemo(() => {
    if (!playingEpisode || playingEpisodes.length === 0) return null;
    const idx = playingEpisodes.findIndex((ep) => ep.id === playingEpisode.id);
    if (idx === -1 || idx + 1 >= playingEpisodes.length) return null;
    return playingEpisodes[idx + 1];
  }, [playingEpisode, playingEpisodes]);

  const nextUpItem = useMemo(() => {
    if (!playingItem) return null;
    const candidates = catalog.filter((c) => c.id !== playingItem.id && !c.isUpcoming);
    if (candidates.length === 0) return null;
    const currentGenres = new Set(playingItem.genres);
    const sameGenre = candidates.find((c) => c.genres.some((g) => currentGenres.has(g)));
    return sameGenre ?? candidates[0];
  }, [catalog, playingItem]);

  if (booting) {
    return (
      <div className="min-h-screen bg-[#08090B] flex items-center justify-center text-sm text-[#9CA3AF]">
        Loading KinoVault...
      </div>
    );
  }

  if (!account) {
    return (
      <AuthGate
        onAuthenticated={(state) => {
          setAccount(state.account ?? null);
          setProfiles(state.profiles ?? []);
          setActiveProfile(state.activeProfile ?? null);
        }}
      />
    );
  }

  if (!activeProfile) {
    return (
      <ProfileGate
        account={account}
        profiles={profiles}
        onProfileSelected={(profile) => {
          setActiveProfile(profile);
          setSection('home');
        }}
        onProfilesChanged={syncAuthState}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#08090B] text-[#F5F5F7] flex flex-col pb-16 md:pb-0">
      <Navbar
        activeSection={section}
        activeMediaType={selectedType}
        activeGenre={selectedGenre}
        onNavigate={(next) => {
          if (next === 'security' && activeProfile.isKids) return;
          if (next === 'admin' && (!activeProfile.isPrimary || activeProfile.isKids)) return;
          if (next === 'admin') {
            setAdminIssuesNonce(0);
          }
          setSection(next);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onApplyBrowsePreset={handleApplyBrowsePreset}
        activeProfile={activeProfile}
        searchQuery={searchQuery}
        onSearchChange={(q) => {
          setSearchQuery(q);
          setBrowseAppend(false);
          setBrowsePage(1);
        }}
        onSwitchProfile={handleSwitchProfile}
        onOpenSupport={() => setSupportModalState({ open: true, preselectedMedia: null })}
        onOpenNotifications={() => {
          void loadNotifications();
          setNotificationsOpen(true);
        }}
        unreadNotificationsCount={notificationsData.unreadCount}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        adminIssueCounts={isPrimaryAdmin ? adminIssueCounts : undefined}
        onOpenAdminIssues={() => {
          if (!isPrimaryAdmin) return;
          setAdminIssuesNonce((n) => n + 1);
          setSection('admin');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onSignOut={handleSignOut}
      />

      <main className="flex-1">
        {section === 'admin' && isPrimaryAdmin ? (
          <AdminStudioView
            onCatalogChanged={loadCatalog}
            onPlayMedia={(item) => handlePlayMedia(item)}
            openIssuesNonce={adminIssuesNonce}
            externalIssueCounts={adminIssueCounts}
            onIssueCountsChanged={setAdminIssueCounts}
          />
        ) : section === 'security' && !activeProfile.isKids ? (
          <SecurityCenterView account={account} onSwitchProfile={handleSwitchProfile} />
        ) : section === 'history' ? (
          <ProfileHistoryView
            account={account}
            activeProfile={activeProfile}
            catalog={catalog}
            onProfileUpdated={(updatedProfile, updatedAccount) => {
              setActiveProfile(updatedProfile);
              setAccount(updatedAccount);
              setProfiles((prev) => prev.map((p) => (p.id === updatedProfile.id ? updatedProfile : p)));
            }}
            onPlayMedia={handlePlayMedia}
            onBrowse={() => setSection('browse')}
          />
        ) : section === 'browse' ? (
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
                    Explore titles approved for {activeProfile.name} (rated up to {activeProfile.maxRating}) — sort by popularity or release year and filter across countries, genres, and formats.
                  </p>
                </div>

                {/* Inline Browse Search */}
                <div className="relative w-full md:w-72 shrink-0">
                  <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={browseSearchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setBrowseAppend(false);
                      setBrowsePage(1);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && searchQuery.trim().length >= 2) {
                        recordRecentSearch(searchQuery);
                      }
                    }}
                    onBlur={() => {
                      if (searchQuery.trim().length >= 2) {
                        recordRecentSearch(searchQuery);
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
                        onClick={() => {
                          setSelectedType(t.id);
                          setBrowseHeadingLabel(null);
                          setBrowseAppend(false);
                          setBrowsePage(1);
                        }}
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
                      onChange={(e) => {
                        setBrowseSort(e.target.value as CatalogSort);
                        setBrowseAppend(false);
                        setBrowsePage(1);
                      }}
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
                      onChange={(e) => {
                        setSelectedCountry(e.target.value);
                        setBrowseHeadingLabel(null);
                        setBrowseAppend(false);
                        setBrowsePage(1);
                      }}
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
                      onChange={(e) => {
                        setSelectedGenre(e.target.value);
                        setBrowseHeadingLabel(null);
                        setBrowseAppend(false);
                        setBrowsePage(1);
                      }}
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
                      onChange={(e) => {
                        setSelectedYear(e.target.value);
                        setBrowseHeadingLabel(null);
                        setBrowseAppend(false);
                        setBrowsePage(1);
                      }}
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
                      onChange={(e) => {
                        setSelectedStatus(e.target.value as 'all' | 'upcoming' | ReleaseStatus);
                        setBrowseHeadingLabel(null);
                        setBrowseAppend(false);
                        setBrowsePage(1);
                      }}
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

                <div className="flex items-center gap-3 ml-auto">
                  <span className="font-mono-code tabular-nums text-xs text-[#9CA3AF] whitespace-nowrap">
                    {browseItems.length} of {browseTotalCount}
                  </span>
                  {(selectedGenre !== 'All Titles' ||
                    selectedType !== 'all' ||
                    selectedCountry !== 'all' ||
                    selectedYear !== 'all' ||
                    selectedStatus !== 'all' ||
                    browseSort !== 'featured' ||
                    searchQuery.trim() !== '') && (
                    <button
                      type="button"
                      onClick={() => resetBrowseFilters(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D2029] hover:bg-[#262A36] border border-white/15 text-xs font-medium text-white transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Filters
                    </button>
                  )}
                </div>
              </div>
              <BrowseSavedBar
                recentSearches={recentSearches}
                savedFilters={savedFilters}
                hasActiveFilters={
                  selectedGenre !== 'All Titles' ||
                  selectedType !== 'all' ||
                  selectedCountry !== 'all' ||
                  selectedYear !== 'all' ||
                  selectedStatus !== 'all' ||
                  browseSort !== 'featured' ||
                  searchQuery.trim() !== ''
                }
                onSelectSearch={(term) => {
                  setSearchQuery(term);
                  recordRecentSearch(term);
                  setBrowseAppend(false);
                  setBrowsePage(1);
                }}
                onRemoveSearch={removeRecentSearch}
                onClearSearches={clearRecentSearches}
                onSaveFilter={saveCurrentBrowseFilter}
                onApplySavedFilter={applySavedFilter}
                onRemoveSavedFilter={removeSavedFilter}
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
                  onClick={() => resetBrowseFilters(true)}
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
                      onPlay={setPlayingItem}
                      onMoreInfo={setDetailItem}
                      onToggleWatchlist={handleToggleWatchlist}
                      onToggleFavorite={handleToggleFavorite}
                      maxRating={activeProfile.maxRating}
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
                          onClick={() => {
                            setBrowseAppend(true);
                            setBrowsePage((p) => p + 1);
                          }}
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
                              onClick={() => {
                                setBrowseAppend(false);
                                setBrowsePage(pageNum);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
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
        ) : section === 'watchlist' ? (
          <MyListView
            profileName={activeProfile.name}
            maxRating={activeProfile.maxRating}
            items={myListItems}
            upcomingItems={upcomingItems}
            collections={collections}
            initialTab={myListTab}
            tabNonce={myListTabNonce}
            onPlay={(item) => handlePlayMedia(item)}
            onMoreInfo={setDetailItem}
            onToggleWatchlist={handleToggleWatchlist}
            onToggleFavorite={handleToggleFavorite}
            onToggleReminder={handleToggleReminder}
            onCreateCollection={handleCreateCollection}
            onUpdateCollection={handleUpdateCollection}
            onDeleteCollection={handleDeleteCollection}
            onToggleCollectionItem={handleToggleCollectionItem}
            onExplore={() => setSection('browse')}
          />
        ) : (
          <div className="pb-20">
            {heroItem && (
              <HeroBanner
                item={heroItem}
                onPlay={setPlayingItem}
                onMoreInfo={setDetailItem}
                onToggleWatchlist={handleToggleWatchlist}
              />
            )}

            <div className="max-w-[1440px] mx-auto px-6 sm:px-10 pt-2 pb-6 flex flex-wrap items-center gap-2">
              {availableGenres.map((genre) => (
                <button
                  key={genre}
                  type="button"
                  onClick={() => {
                    setSelectedGenre(genre);
                    setSelectedType('all');
                    setSection('browse');
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#12141A] hover:bg-[#1D2029] border border-white/10 text-[#D1D5DB] hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  {genre}
                </button>
              ))}
            </div>

            <div className="space-y-4">
              <CinemaRow
                title="Continue Watching"
                subtitle={`Resume where ${activeProfile.name} left off`}
                items={continueWatching}
                onPlay={setPlayingItem}
                onMoreInfo={setDetailItem}
                onToggleWatchlist={handleToggleWatchlist}
                onToggleFavorite={handleToggleFavorite}
                maxRating={activeProfile.maxRating}
              />

              {recommendations.items.length > 0 && (
                <CinemaRow
                  title={recommendations.basisTitle ? 'Because You Watched' : 'Recommended for You'}
                  subtitle={recommendations.reason}
                  items={recommendations.items}
                  onPlay={(item) => handlePlayMedia(item)}
                  onMoreInfo={setDetailItem}
                  onToggleWatchlist={handleToggleWatchlist}
                  onToggleFavorite={handleToggleFavorite}
                  maxRating={activeProfile.maxRating}
                />
              )}

              {pinnedCollections.map((col) => (
                <CinemaRow
                  key={col.id}
                  title={col.title}
                  subtitle={col.description || `Curated by ${col.createdByName}`}
                  items={col.items}
                  onPlay={(item) => (item.isUpcoming ? setDetailItem(item) : handlePlayMedia(item))}
                  onMoreInfo={setDetailItem}
                  onToggleWatchlist={handleToggleWatchlist}
                  onToggleFavorite={handleToggleFavorite}
                  maxRating={activeProfile.maxRating}
                />
              ))}

              <CinemaRow
                title="Popular"
                subtitle="Most-watched films and series across the vault"
                items={popularItems}
                onPlay={setPlayingItem}
                onMoreInfo={setDetailItem}
                onToggleWatchlist={handleToggleWatchlist}
                onToggleFavorite={handleToggleFavorite}
                maxRating={activeProfile.maxRating}
              />

              <CinemaRow
                title="Trending in Your Household"
                items={trendingItems}
                showRanks
                onPlay={setPlayingItem}
                onMoreInfo={setDetailItem}
                onToggleWatchlist={handleToggleWatchlist}
                onToggleFavorite={handleToggleFavorite}
                maxRating={activeProfile.maxRating}
              />

              <CinemaRow
                title="My List"
                items={myListItems}
                onPlay={setPlayingItem}
                onMoreInfo={setDetailItem}
                onToggleWatchlist={handleToggleWatchlist}
                onToggleFavorite={handleToggleFavorite}
                maxRating={activeProfile.maxRating}
              />

              <CinemaRow
                title="Feature Films"
                items={moviesRow}
                onPlay={setPlayingItem}
                onMoreInfo={setDetailItem}
                onToggleWatchlist={handleToggleWatchlist}
                onToggleFavorite={handleToggleFavorite}
                maxRating={activeProfile.maxRating}
              />

              <CinemaRow
                title="Series & Limited Shows"
                items={showsRow}
                onPlay={setPlayingItem}
                onMoreInfo={setDetailItem}
                onToggleWatchlist={handleToggleWatchlist}
                onToggleFavorite={handleToggleFavorite}
                maxRating={activeProfile.maxRating}
              />

              <CinemaRow
                title="Documentary & Family Cinema"
                items={docFamilyItems}
                onPlay={setPlayingItem}
                onMoreInfo={setDetailItem}
                onToggleWatchlist={handleToggleWatchlist}
                onToggleFavorite={handleToggleFavorite}
                maxRating={activeProfile.maxRating}
              />

              <CinemaRow
                title="Coming Soon"
                subtitle="Upcoming premieres arriving in your household vault"
                items={upcomingItems}
                onPlay={setDetailItem}
                onMoreInfo={setDetailItem}
                onToggleWatchlist={handleToggleWatchlist}
                onToggleFavorite={handleToggleFavorite}
                maxRating={activeProfile.maxRating}
              />
            </div>
          </div>
        )}
      </main>

      <footer className="border-t border-white/10 py-8 px-6 sm:px-10 max-w-[1440px] w-full mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#6B7280]">
        <span>KinoVault Home Cinema · {account.displayName}</span>
        <span>Profile: {activeProfile.name} ({activeProfile.maxRating})</span>
      </footer>

      {detailItem && (
        <TitleDetailModal
          item={detailItem}
          catalogItems={[...catalog, ...upcomingItems]}
          collections={collections}
          onClose={() => setDetailItem(null)}
          onPlay={handlePlayMedia}
          onToggleWatchlist={handleToggleWatchlist}
          onToggleReminder={handleToggleReminder}
          onToggleCollectionItem={handleToggleCollectionItem}
          onOpenCollections={() => openMyListWithTab('collections')}
          onReportIssue={(item) => setSupportModalState({ open: true, preselectedMedia: item })}
          onSelectRelated={(rel) => setDetailItem(rel)}
          onRatingUpdated={handleRatingUpdated}
        />
      )}

      {playingItem && (
        <VideoPlayerModal
          item={playingItem}
          episode={playingEpisode}
          nextEpisode={nextEpisode}
          nextItem={nextUpItem}
          profileId={activeProfile.id}
          onClose={() => {
            setPlayingItem(null);
            setPlayingEpisode(null);
            setPlayingEpisodes([]);
          }}
          onProgressUpdated={handleProgressUpdated}
          onPlayNext={(next) => handlePlayMedia(next)}
          onPlayEpisode={(item, ep) => handlePlayMedia(item, ep, playingEpisodes)}
          onReportIssue={(item) => {
            setPlayingItem(null);
            setPlayingEpisode(null);
            setPlayingEpisodes([]);
            setSupportModalState({ open: true, preselectedMedia: item });
          }}
        />
      )}

      <SupportIssuesModal
        open={supportModalState.open}
        onClose={() => setSupportModalState({ open: false, preselectedMedia: null })}
        activeProfile={activeProfile}
        catalogItems={[...catalog, ...upcomingItems]}
        preselectedMedia={supportModalState.preselectedMedia}
        onIssueSubmitted={() => {
          void loadNotifications();
          if (isPrimaryAdmin) {
            void refreshAdminIssueCounts();
          }
        }}
      />

      <NotificationsDrawer
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        notifications={notificationsData.notifications}
        unreadCount={notificationsData.unreadCount}
        remindersCount={notificationsData.remindersCount}
        isPrimaryAdmin={isPrimaryAdmin}
        adminOpenIssuesCount={adminIssueCounts.open}
        onMarkAllRead={() => void handleMarkNotificationsRead()}
        onSelectMediaId={(mediaId) => {
          const found = [...catalog, ...upcomingItems].find((m) => m.id === mediaId);
          if (found) setDetailItem(found);
        }}
        onOpenReminders={() => openMyListWithTab('reminders')}
        onOpenSupport={() => setSupportModalState({ open: true, preselectedMedia: null })}
        onOpenAdminIssues={() => {
          if (!isPrimaryAdmin) return;
          setAdminIssuesNonce((n) => n + 1);
          setSection('admin');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />

      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        catalogItems={catalog}
        upcomingItems={upcomingItems}
        collections={collections}
        isPrimaryAdmin={isPrimaryAdmin}
        unreadNotifications={notificationsData.unreadCount}
        remindersCount={notificationsData.remindersCount}
        onPlayMedia={(item) => handlePlayMedia(item)}
        onSelectMedia={(item) => setDetailItem(item)}
        onNavigate={(next) => {
          if (next === 'security' && activeProfile.isKids) return;
          if (next === 'admin' && !isPrimaryAdmin) return;
          if (next === 'admin') setAdminIssuesNonce(0);
          setSection(next);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenMyListTab={openMyListWithTab}
        onOpenSupport={() => setSupportModalState({ open: true, preselectedMedia: null })}
        onOpenNotifications={() => {
          void loadNotifications();
          setNotificationsOpen(true);
        }}
      />

      <MobileBottomNav
        activeSection={section}
        isPrimaryAdmin={isPrimaryAdmin}
        openIssuesCount={adminIssueCounts.open}
        onNavigate={(next) => {
          if (next === 'security' && activeProfile.isKids) return;
          if (next === 'admin' && !isPrimaryAdmin) return;
          if (next === 'admin') setAdminIssuesNonce(0);
          setSection(next);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />
    </div>
  );
}
