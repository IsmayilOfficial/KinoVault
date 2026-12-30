import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AdminStudioView } from './components/AdminStudioView';
import { AppModals, type QuickSwitchPromptState } from './components/AppModals';
import { AuthGate } from './components/AuthGate';
import { type SavedBrowseFilter } from './components/BrowseSavedBar';
import { BROWSE_PAGE_SIZE, BrowseView } from './components/BrowseView';
import { HomeView, MOOD_COLLECTIONS } from './components/HomeView';
import { MyListView, type MyListTab } from './components/MyListView';
import { Navbar, type BrowsePreset, type NavSection } from './components/Navbar';
import { ProfileGate } from './components/ProfileGate';
import { ProfileHistoryView } from './components/ProfileHistoryView';
import { SecurityCenterView } from './components/SecurityCenterView';
import { useToast } from './components/ToastContainer';
import { ApiError, apiRequest, setCsrfToken, setSessionToken } from './lib/api';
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
  WatchPartyRoom,
} from './types';

export default function App() {
  const { showToast } = useToast();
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
  const [playingInitialPos, setPlayingInitialPos] = useState<number | null>(null);
  const [playingQueue, setPlayingQueue] = useState<MediaItem[]>([]);
  const [playingQueueIndex, setPlayingQueueIndex] = useState(0);
  const [playingQueueLabel, setPlayingQueueLabel] = useState<string | null>(null);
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
  const [highlightedCollectionId, setHighlightedCollectionId] = useState<string | null>(null);
  const [watchPartyLobbyOpen, setWatchPartyLobbyOpen] = useState(false);
  const [activeWatchPartyCode, setActiveWatchPartyCode] = useState<string | null>(null);
  const [pendingDeepLink, setPendingDeepLink] = useState<{
    titleId: string | null;
    collectionId: string | null;
    partyCode: string | null;
  }>(() => {
    if (typeof window === 'undefined') return { titleId: null, collectionId: null, partyCode: null };
    const params = new URLSearchParams(window.location.search);
    return {
      titleId: params.get('title'),
      collectionId: params.get('collection'),
      partyCode: params.get('party'),
    };
  });
  const [selectedBrowseIndex, setSelectedBrowseIndex] = useState<number | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [savedFilters, setSavedFilters] = useState<SavedBrowseFilter[]>([]);
  const [activeMoodId, setActiveMoodId] = useState<string>('noir');
  const [kidsExitModalOpen, setKidsExitModalOpen] = useState(false);
  const [kidsExitPinInput, setKidsExitPinInput] = useState('');
  const [kidsExitPinError, setKidsExitPinError] = useState('');
  const [kidsExitUnlocking, setKidsExitUnlocking] = useState(false);
  const [quickSwitchPrompt, setQuickSwitchPrompt] = useState<QuickSwitchPromptState | null>(null);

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

  // Resolve shareable deep links (?title=<id> or ?collection=<id>) once data loads
  useEffect(() => {
    if (!activeProfile || catalogLoading) return;
    if (!pendingDeepLink.titleId && !pendingDeepLink.collectionId) return;

    if (pendingDeepLink.titleId) {
      const target = [...catalog, ...upcomingItems].find((m) => m.id === pendingDeepLink.titleId);
      if (target) {
        setDetailItem(target);
      }
      setPendingDeepLink((prev) => ({ ...prev, titleId: null }));
      const params = new URLSearchParams(window.location.search);
      params.delete('title');
      const nextSearch = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
      return;
    }

    if (pendingDeepLink.collectionId) {
      const targetCol = collections.find((c) => c.id === pendingDeepLink.collectionId);
      if (targetCol) {
        setHighlightedCollectionId(targetCol.id);
        setMyListTab('collections');
        setMyListTabNonce((n) => n + 1);
        setSection('watchlist');
        window.setTimeout(() => {
          document.getElementById(`collection-${targetCol.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 120);
      }
      setPendingDeepLink((prev) => ({ ...prev, collectionId: null }));
      const params = new URLSearchParams(window.location.search);
      params.delete('collection');
      const nextSearch = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
    }
  }, [activeProfile, catalog, catalogLoading, collections, pendingDeepLink, upcomingItems]);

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
    setWatchPartyLobbyOpen(false);
    setActiveWatchPartyCode(null);
    setCatalog([]);
    setUpcomingItems([]);
    setCollections([]);
    setNotificationsData({ notifications: [], unreadCount: 0, remindersCount: 0, lastReadAt: 0 });
    setSection('home');
  }

  async function completeSwitchProfileLock(kidsExitPin?: string) {
    try {
      await apiRequest('/api/profiles/lock', {
        method: 'POST',
        body: kidsExitPin ? { kidsExitPin } : {},
      });
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.status === 429)) {
        setKidsExitPinError(err.message);
        setKidsExitModalOpen(true);
        return false;
      }
    }
    setKidsExitModalOpen(false);
    setKidsExitPinInput('');
    setKidsExitPinError('');
    setActiveProfile(null);
    setPlayingItem(null);
    setPlayingEpisode(null);
    setPlayingEpisodes([]);
    setPlayingInitialPos(null);
    setPlayingQueue([]);
    setPlayingQueueIndex(0);
    setPlayingQueueLabel(null);
    setActiveWatchPartyCode(null);
    setWatchPartyLobbyOpen(false);
    setDetailItem(null);
    setSupportModalState({ open: false, preselectedMedia: null });
    setNotificationsOpen(false);
    setCommandPaletteOpen(false);
    setUpcomingItems([]);
    setCollections([]);
    setNotificationsData({ notifications: [], unreadCount: 0, remindersCount: 0, lastReadAt: 0 });
    resetBrowseFilters(false);
    return true;
  }

  async function handleSwitchProfile() {
    if (activeProfile?.isKids && activeProfile.kidsExitPinRequired) {
      setKidsExitPinInput('');
      setKidsExitPinError('');
      setKidsExitModalOpen(true);
      return;
    }
    await completeSwitchProfileLock();
  }

  async function handleSubmitKidsExitPin(e: FormEvent) {
    e.preventDefault();
    const cleaned = kidsExitPinInput.trim();
    if (!/^\d{4,6}$/.test(cleaned)) {
      setKidsExitPinError('Enter the 4–6 digit parent PIN.');
      return;
    }
    setKidsExitUnlocking(true);
    setKidsExitPinError('');
    try {
      const ok = await completeSwitchProfileLock(cleaned);
      if (ok) {
        showToast('Kids Lock unlocked.', 'info');
      }
    } finally {
      setKidsExitUnlocking(false);
    }
  }

  async function executeQuickSelect(
    targetProfile: UserProfile,
    pins?: { pin?: string; kidsExitPin?: string }
  ): Promise<{ ok: boolean; error?: string; needsKidsExitPin?: boolean; needsProfilePin?: boolean }> {
    try {
      const res = await apiRequest<{ ok: boolean; profile: UserProfile }>(
        `/api/profiles/${encodeURIComponent(targetProfile.id)}/select`,
        {
          method: 'POST',
          body: {
            ...(pins?.pin ? { pin: pins.pin } : {}),
            ...(pins?.kidsExitPin ? { kidsExitPin: pins.kidsExitPin } : {}),
          },
        }
      );
      setActiveProfile(res.profile);
      setPlayingItem(null);
      setPlayingEpisode(null);
      setPlayingEpisodes([]);
      setPlayingInitialPos(null);
      setPlayingQueue([]);
      setPlayingQueueIndex(0);
      setPlayingQueueLabel(null);
      setActiveWatchPartyCode(null);
      setWatchPartyLobbyOpen(false);
      setDetailItem(null);
      setNotificationsOpen(false);
      setCommandPaletteOpen(false);
      if (section === 'admin' && (!res.profile.isPrimary || res.profile.isKids)) {
        setSection('home');
      } else if (section === 'security' && res.profile.isKids) {
        setSection('home');
      }
      showToast(`Switched to ${res.profile.name}.`, 'success');
      return { ok: true };
    } catch (err) {
      if (err instanceof ApiError) {
        const data = (err as ApiError & { data?: { kidsExitPinRequired?: boolean; pinRequired?: boolean } }).data;
        return {
          ok: false,
          error: err.message,
          needsKidsExitPin: Boolean(data?.kidsExitPinRequired || /kids/i.test(err.message)),
          needsProfilePin: Boolean(data?.pinRequired || /profile pin/i.test(err.message)),
        };
      }
      return { ok: false, error: 'Unable to switch profile.' };
    }
  }

  function handleQuickSelectProfile(targetProfile: UserProfile) {
    if (!activeProfile || targetProfile.id === activeProfile.id) return;
    const needsKidsExitPin = Boolean(activeProfile.isKids && activeProfile.kidsExitPinRequired);
    const needsProfilePin = Boolean(targetProfile.hasPin);
    if (needsKidsExitPin || needsProfilePin) {
      setQuickSwitchPrompt({
        targetProfile,
        needsKidsExitPin,
        needsProfilePin,
        kidsPinInput: '',
        profilePinInput: '',
        error: '',
        busy: false,
      });
      return;
    }
    void executeQuickSelect(targetProfile).then((result) => {
      if (!result.ok) {
        if (result.needsKidsExitPin || result.needsProfilePin) {
          setQuickSwitchPrompt({
            targetProfile,
            needsKidsExitPin: Boolean(result.needsKidsExitPin),
            needsProfilePin: Boolean(result.needsProfilePin),
            kidsPinInput: '',
            profilePinInput: '',
            error: result.error ?? '',
            busy: false,
          });
        } else {
          showToast(result.error ?? 'Unable to switch profile.', 'error');
        }
      }
    });
  }

  async function handleSubmitQuickSwitchPrompt(e: FormEvent) {
    e.preventDefault();
    if (!quickSwitchPrompt) return;
    setQuickSwitchPrompt({ ...quickSwitchPrompt, busy: true, error: '' });
    const result = await executeQuickSelect(quickSwitchPrompt.targetProfile, {
      pin: quickSwitchPrompt.needsProfilePin ? quickSwitchPrompt.profilePinInput.trim() : undefined,
      kidsExitPin: quickSwitchPrompt.needsKidsExitPin ? quickSwitchPrompt.kidsPinInput.trim() : undefined,
    });
    if (result.ok) {
      setQuickSwitchPrompt(null);
      return;
    }
    setQuickSwitchPrompt((prev) =>
      prev
        ? {
            ...prev,
            busy: false,
            error: result.error ?? 'Unable to switch profile.',
            needsKidsExitPin: prev.needsKidsExitPin || Boolean(result.needsKidsExitPin),
            needsProfilePin: prev.needsProfilePin || Boolean(result.needsProfilePin),
          }
        : null
    );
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
      showToast(
        res.reminderSet ? `Reminder set for "${item.title}".` : `Removed reminder for "${item.title}".`,
        res.reminderSet ? 'success' : 'info'
      );
    } catch (err) {
      applyReminder(!nextReminder);
      showToast(err instanceof ApiError ? err.message : 'Unable to update reminder.', 'error');
    }
  }

  const handleCreateCollection = useCallback(
    async (payload: { title: string; description: string; isShared: boolean; pinToHome: boolean }) => {
      try {
        const res = await apiRequest<{ collection: CollectionItem }>('/api/collections', {
          method: 'POST',
          body: payload,
        });
        setCollections((prev) => [res.collection, ...prev]);
        showToast(`Created collection "${res.collection.title}".`, 'success');
      } catch (err) {
        showToast(err instanceof ApiError ? err.message : 'Unable to create collection.', 'error');
        throw err;
      }
    },
    [showToast]
  );

  const handleUpdateCollection = useCallback(
    async (
      collectionId: string,
      payload: {
        title?: string;
        description?: string;
        isShared?: boolean;
        pinToHome?: boolean;
        mediaIds?: string[];
      }
    ) => {
      try {
        const res = await apiRequest<{ collection: CollectionItem }>(
          `/api/collections/${encodeURIComponent(collectionId)}`,
          { method: 'PATCH', body: payload }
        );
        setCollections((prev) => prev.map((c) => (c.id === collectionId ? res.collection : c)));
        showToast(`Updated "${res.collection.title}".`, 'success');
      } catch (err) {
        showToast(err instanceof ApiError ? err.message : 'Unable to update collection.', 'error');
        throw err;
      }
    },
    [showToast]
  );

  const handleDeleteCollection = useCallback(
    async (collectionId: string) => {
      try {
        await apiRequest(`/api/collections/${encodeURIComponent(collectionId)}`, { method: 'DELETE' });
        setCollections((prev) => prev.filter((c) => c.id !== collectionId));
        showToast('Collection deleted.', 'info');
      } catch (err) {
        showToast(err instanceof ApiError ? err.message : 'Unable to delete collection.', 'error');
        throw err;
      }
    },
    [showToast]
  );

  const handleToggleCollectionItem = useCallback(
    async (collectionId: string, mediaId: string) => {
      try {
        const res = await apiRequest<{ collection: CollectionItem; added: boolean }>(
          `/api/collections/${encodeURIComponent(collectionId)}/items`,
          { method: 'POST', body: { mediaId } }
        );
        setCollections((prev) => prev.map((c) => (c.id === collectionId ? res.collection : c)));
        showToast(
          res.added ? `Added to "${res.collection.title}".` : `Removed from "${res.collection.title}".`,
          res.added ? 'success' : 'info'
        );
      } catch (err) {
        showToast(err instanceof ApiError ? err.message : 'Unable to update collection.', 'error');
        throw err;
      }
    },
    [showToast]
  );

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
      showToast(
        res.inWatchlist ? `Added "${item.title}" to My List.` : `Removed "${item.title}" from My List.`,
        res.inWatchlist ? 'success' : 'info'
      );
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Unable to update My List.', 'error');
    }
  }

  const handleBatchWatchlist = useCallback(
    async (mediaIds: string[], action: 'add' | 'remove') => {
      if (mediaIds.length === 0) return;
      try {
        const res = await apiRequest<{
          action: 'add' | 'remove';
          updatedIds: string[];
          count: number;
        }>('/api/watchlist/batch', {
          method: 'POST',
          body: { mediaIds, action },
        });
        const requestedSet = new Set(mediaIds);
        const nextFlag = res.action === 'add';
        const updateList = (list: MediaItem[]) =>
          list.map((m) => (requestedSet.has(m.id) ? { ...m, inWatchlist: nextFlag } : m));
        setCatalog(updateList);
        setUpcomingItems(updateList);
        setBrowseItems(updateList);
        setDetailItem((prev) =>
          prev && requestedSet.has(prev.id) ? { ...prev, inWatchlist: nextFlag } : prev
        );
        showToast(
          nextFlag
            ? `Added ${res.count} ${res.count === 1 ? 'title' : 'titles'} to My List.`
            : `Removed ${res.count} ${res.count === 1 ? 'title' : 'titles'} from My List.`,
          nextFlag ? 'success' : 'info'
        );
      } catch (err) {
        showToast(
          err instanceof ApiError ? err.message : 'Unable to batch-update My List.',
          'error'
        );
      }
    },
    [showToast]
  );

  const handleBatchAddCollection = useCallback(
    async (collectionId: string, mediaIds: string[]) => {
      if (mediaIds.length === 0) return;
      try {
        const res = await apiRequest<{
          collection: CollectionItem;
          changedCount: number;
        }>(`/api/collections/${encodeURIComponent(collectionId)}/items/batch`, {
          method: 'POST',
          body: { mediaIds, action: 'add' },
        });
        setCollections((prev) =>
          prev.map((col) => (col.id === res.collection.id ? res.collection : col))
        );
        showToast(
          `Added ${res.changedCount} ${res.changedCount === 1 ? 'title' : 'titles'} to "${res.collection.title}".`,
          'success'
        );
      } catch (err) {
        showToast(
          err instanceof ApiError ? err.message : 'Unable to add titles to collection.',
          'error'
        );
      }
    },
    [showToast]
  );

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
      showToast(
        res.isFavorite ? `Favorited "${item.title}".` : `Removed "${item.title}" from Favorites.`,
        res.isFavorite ? 'success' : 'info'
      );
    } catch (err) {
      applyFavorite(!nextFavorite);
      showToast(err instanceof ApiError ? err.message : 'Unable to update Favorites.', 'error');
    }
  }

  const isProfileDailyLimitReached = Boolean(
    activeProfile?.dailyLimitMinutes &&
      activeProfile.dailyLimitMinutes > 0 &&
      (activeProfile.dailyWatchSeconds ?? 0) >= activeProfile.dailyLimitMinutes * 60
  );

  const launchPlayer = useCallback(
    (
      item: MediaItem,
      episode?: EpisodeItem | null,
      allEpisodes?: EpisodeItem[],
      initialPositionSeconds?: number | null
    ) => {
      setPlayingItem(item);
      setPlayingEpisode(episode ?? null);
      setPlayingInitialPos(
        typeof initialPositionSeconds === 'number' && Number.isFinite(initialPositionSeconds)
          ? initialPositionSeconds
          : null
      );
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

  const handlePlayMedia = useCallback(
    (
      item: MediaItem,
      episode?: EpisodeItem | null,
      allEpisodes?: EpisodeItem[],
      initialPositionSeconds?: number | null
    ) => {
      if (isProfileDailyLimitReached) {
        showToast(
          `Daily screen-time limit reached for ${activeProfile?.name ?? 'this profile'}.`,
          'error'
        );
        return;
      }
      setPlayingQueue([]);
      setPlayingQueueIndex(0);
      setPlayingQueueLabel(null);
      setActiveWatchPartyCode(null);
      launchPlayer(item, episode, allEpisodes, initialPositionSeconds);
    },
    [activeProfile?.name, isProfileDailyLimitReached, launchPlayer, showToast]
  );

  const handlePlayCollection = useCallback(
    (items: MediaItem[], startIndex = 0, label = 'Collection Queue') => {
      if (isProfileDailyLimitReached) {
        showToast(
          `Daily screen-time limit reached for ${activeProfile?.name ?? 'this profile'}.`,
          'error'
        );
        return;
      }
      const playable = items.filter((m) => !m.isUpcoming);
      if (playable.length === 0) {
        showToast('No playable titles in this collection yet.', 'info');
        return;
      }
      const safeIndex = Math.max(0, Math.min(playable.length - 1, startIndex));
      setPlayingQueue(playable);
      setPlayingQueueIndex(safeIndex);
      setPlayingQueueLabel(label);
      setActiveWatchPartyCode(null);
      launchPlayer(playable[safeIndex]);
      showToast(`Playing queue: ${label} (${playable.length} titles)`, 'info');
    },
    [activeProfile?.name, isProfileDailyLimitReached, launchPlayer, showToast]
  );

  const handlePlayQueueItem = useCallback(
    (index: number) => {
      const next = playingQueue[index];
      if (!next) return;
      setPlayingQueueIndex(index);
      launchPlayer(next);
    },
    [launchPlayer, playingQueue]
  );

  const handleJoinWatchPartyRoom = useCallback(
    async (room: WatchPartyRoom) => {
      if (isProfileDailyLimitReached) {
        showToast(
          `Daily screen-time limit reached for ${activeProfile?.name ?? 'this profile'}.`,
          'error'
        );
        return;
      }
      const targetMedia = [...catalog, ...upcomingItems].find((m) => m.id === room.mediaId);
      if (!targetMedia) {
        showToast('This Watch Party title is not available for the active profile.', 'error');
        setActiveWatchPartyCode(null);
        return;
      }
      setPlayingQueue([]);
      setPlayingQueueIndex(0);
      setPlayingQueueLabel(null);
      setActiveWatchPartyCode(room.code);
      setWatchPartyLobbyOpen(false);

      if (room.episodeId) {
        try {
          const epRes = await apiRequest<MediaEpisodesResponse>(
            `/api/media/${encodeURIComponent(targetMedia.id)}/episodes`
          );
          const matchedEp =
            epRes.episodes.find((ep) => ep.id === room.episodeId) ?? epRes.episodes[0] ?? null;
          launchPlayer(targetMedia, matchedEp, epRes.episodes, room.positionSec);
          return;
        } catch {
          // Fall back to base media launch
        }
      }
      launchPlayer(targetMedia, null, [], room.positionSec);
    },
    [activeProfile?.name, catalog, isProfileDailyLimitReached, launchPlayer, showToast, upcomingItems]
  );

  const handleStartWatchPartyForMedia = useCallback(
    async (item: MediaItem, episode?: EpisodeItem | null) => {
      if (isProfileDailyLimitReached) {
        showToast(
          `Daily screen-time limit reached for ${activeProfile?.name ?? 'this profile'}.`,
          'error'
        );
        return;
      }
      try {
        const res = await apiRequest<{ room: WatchPartyRoom }>('/api/watch-party', {
          method: 'POST',
          body: {
            mediaId: item.id,
            episodeId: episode?.id ?? null,
            positionSec: episode ? episode.progressSeconds || 0 : item.progressSeconds || 0,
            playing: false,
            hostOnlyControl: false,
          },
        });
        setDetailItem(null);
        await handleJoinWatchPartyRoom(res.room);
        showToast(`Watch Party ${res.room.code} ready.`, 'success');
      } catch (err) {
        showToast(
          err instanceof ApiError ? err.message : 'Unable to start Watch Party.',
          'error'
        );
      }
    },
    [activeProfile?.name, handleJoinWatchPartyRoom, isProfileDailyLimitReached, showToast]
  );

  const handleSwitchWatchPartyMedia = useCallback(
    async (mediaId: string, episodeId?: string | null) => {
      const targetMedia = [...catalog, ...upcomingItems].find((m) => m.id === mediaId);
      if (!targetMedia) return;
      if (episodeId) {
        try {
          const epRes = await apiRequest<MediaEpisodesResponse>(
            `/api/media/${encodeURIComponent(targetMedia.id)}/episodes`
          );
          const matchedEp =
            epRes.episodes.find((ep) => ep.id === episodeId) ?? epRes.episodes[0] ?? null;
          launchPlayer(targetMedia, matchedEp, epRes.episodes, 0);
          return;
        } catch {
          // Fall back to base media launch
        }
      }
      launchPlayer(targetMedia, null, [], 0);
    },
    [catalog, launchPlayer, upcomingItems]
  );

  useEffect(() => {
    if (!activeProfile || catalogLoading || !pendingDeepLink.partyCode) return;
    const rawCode = pendingDeepLink.partyCode.trim().toUpperCase();
    setPendingDeepLink((prev) => ({ ...prev, partyCode: null }));
    const params = new URLSearchParams(window.location.search);
    params.delete('party');
    const nextSearch = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
    if (!rawCode) return;

    void apiRequest<{ room: WatchPartyRoom }>(`/api/watch-party/${encodeURIComponent(rawCode)}`)
      .then((res) => handleJoinWatchPartyRoom(res.room))
      .catch((err) => {
        showToast(
          err instanceof ApiError ? err.message : 'Watch Party invite is unavailable or ended.',
          'error'
        );
      });
  }, [activeProfile, catalogLoading, handleJoinWatchPartyRoom, pendingDeepLink.partyCode, showToast]);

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
          handlePlayMedia(selectedItem);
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

  const heroItems = useMemo(() => {
    if (catalog.length === 0) return [];
    const featured = catalog.filter((item) => item.featured && !item.isUpcoming);
    if (featured.length > 0) return featured.slice(0, 5);
    return [...catalog]
      .filter((item) => !item.isUpcoming)
      .sort((a, b) => (b.popularityScore ?? 0) - (a.popularityScore ?? 0))
      .slice(0, 5);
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

  const recentlyAddedItems = useMemo(() => {
    return [...catalog]
      .filter((item) => !item.isUpcoming)
      .sort(
        (a, b) =>
          Number(Boolean(b.isCustom)) - Number(Boolean(a.isCustom)) ||
          b.year - a.year ||
          (b.popularityScore ?? 0) - (a.popularityScore ?? 0)
      )
      .slice(0, 12);
  }, [catalog]);

  const spotlight4kItems = useMemo(() => {
    return catalog
      .filter((item) => !item.isUpcoming && /4K|HDR|UHD|IMAX|Dolby/i.test(item.quality))
      .sort((a, b) => (b.popularityScore ?? 0) - (a.popularityScore ?? 0))
      .slice(0, 12);
  }, [catalog]);

  const myListItems = useMemo(() => {
    return [...catalog, ...upcomingItems].filter((item) => item.inWatchlist);
  }, [catalog, upcomingItems]);

  const favoriteItems = useMemo(() => {
    return [...catalog, ...upcomingItems].filter((item) => Boolean(item.isFavorite));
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

  const availableMoodRows = useMemo(() => {
    return MOOD_COLLECTIONS.map((preset) => ({
      ...preset,
      items: catalog.filter(
        (item) =>
          !item.isUpcoming && item.genres.some((g) => preset.genres.includes(g))
      ),
    })).filter((entry) => entry.items.length > 0);
  }, [catalog]);

  const selectedMoodRow = useMemo(() => {
    return availableMoodRows.find((m) => m.id === activeMoodId) ?? availableMoodRows[0] ?? null;
  }, [activeMoodId, availableMoodRows]);

  const handleSurpriseMe = useCallback(
    (poolOverride?: MediaItem[]) => {
      if (isProfileDailyLimitReached) {
        showToast(
          `Daily screen-time limit reached for ${activeProfile?.name ?? 'this profile'}.`,
          'error'
        );
        return;
      }
      const source = (poolOverride ?? catalog).filter((item) => !item.isUpcoming);
      if (source.length === 0) {
        showToast('No playable titles match your current profile settings.', 'info');
        return;
      }
      const avoidId = playingItem?.id ?? heroItems[0]?.id;
      const filtered = source.length > 1 && avoidId ? source.filter((m) => m.id !== avoidId) : source;
      const pool = filtered.length > 0 ? filtered : source;
      const pick = pool[Math.floor(Math.random() * pool.length)];
      if (!pick) return;
      showToast(`Surprise play: ${pick.title}`, 'info');
      handlePlayMedia(pick);
    },
    [activeProfile?.name, catalog, handlePlayMedia, heroItems, isProfileDailyLimitReached, playingItem?.id, showToast]
  );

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
        profiles={profiles}
        searchQuery={searchQuery}
        onSearchChange={(q) => {
          setSearchQuery(q);
          setBrowseAppend(false);
          setBrowsePage(1);
        }}
        onSwitchProfile={handleSwitchProfile}
        onQuickSelectProfile={handleQuickSelectProfile}
        onOpenSupport={() => setSupportModalState({ open: true, preselectedMedia: null })}
        onOpenNotifications={() => {
          void loadNotifications();
          setNotificationsOpen(true);
        }}
        unreadNotificationsCount={notificationsData.unreadCount}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onOpenWatchParty={() => setWatchPartyLobbyOpen(true)}
        activeWatchPartyCode={activeWatchPartyCode}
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
            profiles={profiles}
            onProfilesUpdated={(updatedProfiles) => {
              setProfiles(updatedProfiles);
              if (activeProfile) {
                const refreshed = updatedProfiles.find((p) => p.id === activeProfile.id);
                if (refreshed) setActiveProfile(refreshed);
              }
            }}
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
            onHistoryCleared={() => {
              setCatalog((prev) => prev.map((m) => ({ ...m, progressSeconds: 0 })));
              setBrowseItems((prev) => prev.map((m) => ({ ...m, progressSeconds: 0 })));
            }}
            onBrowse={() => setSection('browse')}
          />
        ) : section === 'browse' ? (
          <BrowseView
            profileName={activeProfile.name}
            maxRating={activeProfile.maxRating}
            browseItems={browseItems}
            browseTotalCount={browseTotalCount}
            browseHasMore={browseHasMore}
            browsePage={browsePage}
            browseAppend={browseAppend}
            browseLoading={browseLoading}
            catalogLoading={catalogLoading}
            browseHeadingLabel={browseHeadingLabel}
            selectedGenre={selectedGenre}
            selectedType={selectedType}
            selectedCountry={selectedCountry}
            selectedYear={selectedYear}
            selectedStatus={selectedStatus}
            browseSort={browseSort}
            searchQuery={searchQuery}
            genres={genres}
            countries={countries}
            years={years}
            recentSearches={recentSearches}
            savedFilters={savedFilters}
            selectedBrowseIndex={selectedBrowseIndex}
            browseGridRef={browseGridRef}
            browseSearchInputRef={browseSearchInputRef}
            onSearchChange={(q) => {
              setSearchQuery(q);
              setBrowseAppend(false);
              setBrowsePage(1);
            }}
            onRecordRecentSearch={recordRecentSearch}
            onRemoveRecentSearch={removeRecentSearch}
            onClearRecentSearches={clearRecentSearches}
            onSaveFilter={saveCurrentBrowseFilter}
            onApplySavedFilter={applySavedFilter}
            onRemoveSavedFilter={removeSavedFilter}
            onTypeChange={(next) => {
              setSelectedType(next);
              setBrowseHeadingLabel(null);
              setBrowseAppend(false);
              setBrowsePage(1);
            }}
            onSortChange={(next) => {
              setBrowseSort(next);
              setBrowseAppend(false);
              setBrowsePage(1);
            }}
            onCountryChange={(next) => {
              setSelectedCountry(next);
              setBrowseHeadingLabel(null);
              setBrowseAppend(false);
              setBrowsePage(1);
            }}
            onGenreChange={(next) => {
              setSelectedGenre(next);
              setBrowseHeadingLabel(null);
              setBrowseAppend(false);
              setBrowsePage(1);
            }}
            onYearChange={(next) => {
              setSelectedYear(next);
              setBrowseHeadingLabel(null);
              setBrowseAppend(false);
              setBrowsePage(1);
            }}
            onStatusChange={(next) => {
              setSelectedStatus(next);
              setBrowseHeadingLabel(null);
              setBrowseAppend(false);
              setBrowsePage(1);
            }}
            onResetFilters={() => resetBrowseFilters(true)}
            onLoadMore={() => {
              setBrowseAppend(true);
              setBrowsePage((p) => p + 1);
            }}
            onSelectPage={(pageNum) => {
              setBrowseAppend(false);
              setBrowsePage(pageNum);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onPlay={(item) => handlePlayMedia(item)}
            onMoreInfo={setDetailItem}
            onToggleWatchlist={handleToggleWatchlist}
            onToggleFavorite={handleToggleFavorite}
            collections={collections}
            onBatchWatchlist={handleBatchWatchlist}
            onBatchAddCollection={handleBatchAddCollection}
          />
        ) : section === 'watchlist' ? (
          <MyListView
            profileId={activeProfile.id}
            profileName={activeProfile.name}
            maxRating={activeProfile.maxRating}
            profiles={profiles}
            items={myListItems}
            favoriteItems={favoriteItems}
            upcomingItems={upcomingItems}
            collections={collections}
            initialTab={myListTab}
            tabNonce={myListTabNonce}
            highlightedCollectionId={highlightedCollectionId}
            onPlay={(item) => handlePlayMedia(item)}
            onPlayCollection={handlePlayCollection}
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
          <HomeView
            activeProfile={activeProfile}
            heroItems={heroItems}
            availableGenres={availableGenres}
            availableMoodRows={availableMoodRows}
            selectedMoodRow={selectedMoodRow}
            continueWatching={continueWatching}
            recommendations={recommendations}
            pinnedCollections={pinnedCollections}
            popularItems={popularItems}
            trendingItems={trendingItems}
            recentlyAddedItems={recentlyAddedItems}
            spotlight4kItems={spotlight4kItems}
            myListItems={myListItems}
            moviesRow={moviesRow}
            showsRow={showsRow}
            docFamilyItems={docFamilyItems}
            upcomingItems={upcomingItems}
            onPlay={(item) => handlePlayMedia(item)}
            onPlayCollection={handlePlayCollection}
            onMoreInfo={setDetailItem}
            onToggleWatchlist={handleToggleWatchlist}
            onToggleFavorite={handleToggleFavorite}
            onSurpriseMe={handleSurpriseMe}
            onSelectMood={setActiveMoodId}
            onSelectGenre={(genre) => {
              setSelectedGenre(genre);
              setSelectedType('all');
              setSection('browse');
            }}
          />
        )}
      </main>

      <footer className="border-t border-white/10 py-8 px-6 sm:px-10 max-w-[1440px] w-full mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#6B7280]">
        <span>KinoVault Home Cinema · {account.displayName}</span>
        <span>Profile: {activeProfile.name} ({activeProfile.maxRating})</span>
      </footer>

      <AppModals
        activeProfile={activeProfile}
        isPrimaryAdmin={isPrimaryAdmin}
        section={section}
        catalog={catalog}
        upcomingItems={upcomingItems}
        collections={collections}
        detailItem={detailItem}
        playingItem={playingItem}
        playingEpisode={playingEpisode}
        playingEpisodes={playingEpisodes}
        playingInitialPos={playingInitialPos}
        playingQueue={playingQueue}
        playingQueueIndex={playingQueueIndex}
        playingQueueLabel={playingQueueLabel}
        nextEpisode={nextEpisode}
        nextUpItem={nextUpItem}
        supportModalState={supportModalState}
        notificationsOpen={notificationsOpen}
        notificationsData={notificationsData}
        adminIssueCounts={adminIssueCounts}
        commandPaletteOpen={commandPaletteOpen}
        kidsExitModalOpen={kidsExitModalOpen}
        kidsExitPinInput={kidsExitPinInput}
        kidsExitPinError={kidsExitPinError}
        kidsExitUnlocking={kidsExitUnlocking}
        quickSwitchPrompt={quickSwitchPrompt}
        onSetDetailItem={setDetailItem}
        onPlayMedia={handlePlayMedia}
        onPlayQueueItem={handlePlayQueueItem}
        onClosePlayer={() => {
          setPlayingItem(null);
          setPlayingEpisode(null);
          setPlayingEpisodes([]);
          setPlayingInitialPos(null);
          setPlayingQueue([]);
          setPlayingQueueIndex(0);
          setPlayingQueueLabel(null);
          setActiveWatchPartyCode(null);
        }}
        onProgressUpdated={handleProgressUpdated}
        onDailyUsageUpdated={(usage) => {
          setActiveProfile((prev) =>
            prev
              ? {
                  ...prev,
                  dailyWatchSeconds: usage.dailyWatchSeconds,
                  dailyLimitMinutes: usage.dailyLimitMinutes,
                }
              : prev
          );
          setProfiles((prev) =>
            prev.map((p) =>
              p.id === activeProfile.id
                ? {
                    ...p,
                    dailyWatchSeconds: usage.dailyWatchSeconds,
                    dailyLimitMinutes: usage.dailyLimitMinutes,
                  }
                : p
            )
          );
        }}
        onToggleWatchlist={handleToggleWatchlist}
        onToggleReminder={handleToggleReminder}
        onToggleCollectionItem={handleToggleCollectionItem}
        onOpenMyListTab={openMyListWithTab}
        onRatingUpdated={handleRatingUpdated}
        onOpenSupport={(preselectedMedia) => setSupportModalState({ open: true, preselectedMedia })}
        onCloseSupport={() => setSupportModalState({ open: false, preselectedMedia: null })}
        onIssueSubmitted={() => {
          void loadNotifications();
          if (isPrimaryAdmin) {
            void refreshAdminIssueCounts();
          }
        }}
        onCloseNotifications={() => setNotificationsOpen(false)}
        onMarkNotificationsRead={() => void handleMarkNotificationsRead()}
        onOpenAdminIssues={() => {
          if (!isPrimaryAdmin) return;
          setAdminIssuesNonce((n) => n + 1);
          setSection('admin');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onCloseCommandPalette={() => setCommandPaletteOpen(false)}
        onNavigate={(next) => {
          if (next === 'security' && activeProfile.isKids) return;
          if (next === 'admin' && !isPrimaryAdmin) return;
          if (next === 'admin') setAdminIssuesNonce(0);
          setSection(next);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenNotifications={() => {
          void loadNotifications();
          setNotificationsOpen(true);
        }}
        onCloseKidsExitModal={() => setKidsExitModalOpen(false)}
        onKidsExitPinChange={setKidsExitPinInput}
        onSubmitKidsExitPin={handleSubmitKidsExitPin}
        onChangeQuickSwitchPrompt={setQuickSwitchPrompt}
        onSubmitQuickSwitchPrompt={handleSubmitQuickSwitchPrompt}
        watchPartyLobbyOpen={watchPartyLobbyOpen}
        activeWatchPartyCode={activeWatchPartyCode}
        onCloseWatchPartyLobby={() => setWatchPartyLobbyOpen(false)}
        onJoinWatchPartyRoom={(room) => void handleJoinWatchPartyRoom(room)}
        onStartWatchPartyForMedia={(item, ep) => void handleStartWatchPartyForMedia(item, ep)}
        onWatchPartyCodeChange={setActiveWatchPartyCode}
        onSwitchWatchPartyMedia={(mediaId, episodeId) => void handleSwitchWatchPartyMedia(mediaId, episodeId)}
      />
    </div>
  );
}
