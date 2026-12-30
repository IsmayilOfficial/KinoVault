import type { FormEvent } from 'react';
import { Lock, X } from 'lucide-react';
import type {
  CollectionItem,
  EpisodeItem,
  MediaItem,
  NotificationsResponse,
  UserProfile,
  WatchPartyRoom,
} from '../types';
import { CommandPaletteModal } from './CommandPaletteModal';
import { MobileBottomNav } from './MobileBottomNav';
import type { MyListTab } from './MyListView';
import type { NavSection } from './Navbar';
import { NotificationsDrawer } from './NotificationsDrawer';
import { SupportIssuesModal } from './SupportIssuesModal';
import { TitleDetailModal } from './TitleDetailModal';
import { VideoPlayerModal } from './VideoPlayerModal';
import { WatchPartyLobbyModal } from './WatchPartyLobbyModal';

export interface QuickSwitchPromptState {
  targetProfile: UserProfile;
  needsKidsExitPin: boolean;
  needsProfilePin: boolean;
  kidsPinInput: string;
  profilePinInput: string;
  error: string;
  busy: boolean;
}

interface AppModalsProps {
  activeProfile: UserProfile;
  isPrimaryAdmin: boolean;
  section: NavSection;
  catalog: MediaItem[];
  upcomingItems: MediaItem[];
  collections: CollectionItem[];
  detailItem: MediaItem | null;
  playingItem: MediaItem | null;
  playingEpisode: EpisodeItem | null;
  playingEpisodes: EpisodeItem[];
  playingInitialPos: number | null;
  playingQueue: MediaItem[];
  playingQueueIndex: number;
  playingQueueLabel: string | null;
  nextEpisode: EpisodeItem | null;
  nextUpItem: MediaItem | null;
  supportModalState: { open: boolean; preselectedMedia: MediaItem | null };
  notificationsOpen: boolean;
  notificationsData: NotificationsResponse;
  adminIssueCounts: { open: number; inProgress: number; resolved: number; total: number };
  commandPaletteOpen: boolean;
  kidsExitModalOpen: boolean;
  kidsExitPinInput: string;
  kidsExitPinError: string;
  kidsExitUnlocking: boolean;
  quickSwitchPrompt: QuickSwitchPromptState | null;
  onSetDetailItem: (item: MediaItem | null) => void;
  onPlayMedia: (
    item: MediaItem,
    episode?: EpisodeItem | null,
    allEpisodes?: EpisodeItem[],
    initialPositionSeconds?: number | null
  ) => void;
  onPlayQueueItem: (index: number) => void;
  onClosePlayer: () => void;
  onProgressUpdated: (mediaId: string, positionSeconds: number, episodeId?: string | null) => void;
  onDailyUsageUpdated: (usage: {
    dailyWatchSeconds: number;
    dailyLimitMinutes: number | null;
    dailyLimitReached: boolean;
  }) => void;
  onToggleWatchlist: (item: MediaItem) => void;
  onToggleReminder: (item: MediaItem) => void;
  onToggleCollectionItem: (collectionId: string, mediaId: string) => Promise<void>;
  onOpenMyListTab: (tab: MyListTab) => void;
  onRatingUpdated: (mediaId: string, averageRating: number | null, ratingCount: number) => void;
  onOpenSupport: (preselectedMedia: MediaItem | null) => void;
  onCloseSupport: () => void;
  onIssueSubmitted: () => void;
  onCloseNotifications: () => void;
  onMarkNotificationsRead: () => void;
  onOpenAdminIssues: () => void;
  onCloseCommandPalette: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenNotifications: () => void;
  onCloseKidsExitModal: () => void;
  onKidsExitPinChange: (value: string) => void;
  onSubmitKidsExitPin: (e: FormEvent) => void;
  onChangeQuickSwitchPrompt: (next: QuickSwitchPromptState | null) => void;
  onSubmitQuickSwitchPrompt: (e: FormEvent) => void;
  watchPartyLobbyOpen: boolean;
  activeWatchPartyCode: string | null;
  onCloseWatchPartyLobby: () => void;
  onJoinWatchPartyRoom: (room: WatchPartyRoom) => void;
  onStartWatchPartyForMedia: (item: MediaItem, episode?: EpisodeItem | null) => void;
  onWatchPartyCodeChange: (code: string | null) => void;
  onSwitchWatchPartyMedia: (mediaId: string, episodeId?: string | null) => void;
}

export function AppModals({
  activeProfile,
  isPrimaryAdmin,
  section,
  catalog,
  upcomingItems,
  collections,
  detailItem,
  playingItem,
  playingEpisode,
  playingEpisodes,
  playingInitialPos,
  playingQueue,
  playingQueueIndex,
  playingQueueLabel,
  nextEpisode,
  nextUpItem,
  supportModalState,
  notificationsOpen,
  notificationsData,
  adminIssueCounts,
  commandPaletteOpen,
  kidsExitModalOpen,
  kidsExitPinInput,
  kidsExitPinError,
  kidsExitUnlocking,
  quickSwitchPrompt,
  onSetDetailItem,
  onPlayMedia,
  onPlayQueueItem,
  onClosePlayer,
  onProgressUpdated,
  onDailyUsageUpdated,
  onToggleWatchlist,
  onToggleReminder,
  onToggleCollectionItem,
  onOpenMyListTab,
  onRatingUpdated,
  onOpenSupport,
  onCloseSupport,
  onIssueSubmitted,
  onCloseNotifications,
  onMarkNotificationsRead,
  onOpenAdminIssues,
  onCloseCommandPalette,
  onNavigate,
  onOpenNotifications,
  onCloseKidsExitModal,
  onKidsExitPinChange,
  onSubmitKidsExitPin,
  onChangeQuickSwitchPrompt,
  onSubmitQuickSwitchPrompt,
  watchPartyLobbyOpen,
  activeWatchPartyCode,
  onCloseWatchPartyLobby,
  onJoinWatchPartyRoom,
  onStartWatchPartyForMedia,
  onWatchPartyCodeChange,
  onSwitchWatchPartyMedia,
}: AppModalsProps) {
  return (
    <>
      {detailItem && (
        <TitleDetailModal
          item={detailItem}
          catalogItems={[...catalog, ...upcomingItems]}
          collections={collections}
          autoPlayTrailers={Boolean(activeProfile.autoPlayTrailers)}
          onClose={() => onSetDetailItem(null)}
          onPlay={onPlayMedia}
          onStartWatchParty={onStartWatchPartyForMedia}
          onToggleWatchlist={onToggleWatchlist}
          onToggleReminder={onToggleReminder}
          onToggleCollectionItem={onToggleCollectionItem}
          onOpenCollections={() => onOpenMyListTab('collections')}
          onReportIssue={(item) => onOpenSupport(item)}
          onSelectRelated={(rel) => onSetDetailItem(rel)}
          onRatingUpdated={onRatingUpdated}
        />
      )}

      {playingItem && (
        <VideoPlayerModal
          item={playingItem}
          episode={playingEpisode}
          nextEpisode={nextEpisode}
          nextItem={nextUpItem}
          queueItems={playingQueue.length > 1 ? playingQueue : undefined}
          queueIndex={playingQueue.length > 1 ? playingQueueIndex : undefined}
          queueLabel={playingQueueLabel}
          onPlayQueueItem={onPlayQueueItem}
          profileId={activeProfile.id}
          defaultSubtitleCode={activeProfile.defaultSubtitleCode ?? null}
          autoSkipIntro={Boolean(activeProfile.autoSkipIntro)}
          dailyLimitMinutes={activeProfile.dailyLimitMinutes ?? null}
          dailyWatchSeconds={activeProfile.dailyWatchSeconds ?? 0}
          initialPositionSeconds={playingInitialPos}
          watchPartyCode={activeWatchPartyCode}
          onWatchPartyCodeChange={onWatchPartyCodeChange}
          onSwitchWatchPartyMedia={onSwitchWatchPartyMedia}
          onClose={onClosePlayer}
          onProgressUpdated={onProgressUpdated}
          onDailyUsageUpdated={onDailyUsageUpdated}
          onPlayNext={(next) => onPlayMedia(next)}
          onPlayEpisode={(item, ep) => onPlayMedia(item, ep, playingEpisodes)}
          onReportIssue={(item) => {
            onClosePlayer();
            onOpenSupport(item);
          }}
        />
      )}

      {kidsExitModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Kids Lock exit verification"
        >
          <form
            onSubmit={onSubmitKidsExitPin}
            className="w-full max-w-sm bg-[#12141A] border border-white/15 rounded-2xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center">
                  <Lock className="w-4 h-4 text-sky-300" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-white">Kids Lock Enabled</h2>
                  <p className="text-xs text-[#9CA3AF]">Enter parent PIN to leave {activeProfile.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!kidsExitUnlocking) onCloseKidsExitModal();
                }}
                aria-label="Cancel profile switch"
                className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {kidsExitPinError && (
              <div role="alert" className="px-3 py-2 rounded-lg bg-[#E50914]/15 border border-[#E50914]/45 text-xs text-[#FCA5A5]">
                {kidsExitPinError}
              </div>
            )}

            <div>
              <label htmlFor="kids-exit-unlock-pin" className="block text-xs font-medium text-[#D1D5DB] mb-1.5">
                4–6 Digit Parent PIN
              </label>
              <input
                id="kids-exit-unlock-pin"
                type="password"
                inputMode="numeric"
                pattern="\d{4,6}"
                maxLength={6}
                autoFocus
                required
                value={kidsExitPinInput}
                onChange={(e) => onKidsExitPinChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••"
                className="w-full px-3.5 py-2.5 bg-[#08090B] border border-white/15 rounded-lg text-sm font-mono-code tracking-widest text-white focus:outline-none focus:border-[#E50914]"
              />
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={kidsExitUnlocking}
                onClick={onCloseKidsExitModal}
                className="flex-1 py-2.5 rounded-lg bg-[#08090B] hover:bg-white/10 border border-white/15 text-xs font-medium text-[#D1D5DB] hover:text-white transition-colors"
              >
                Stay in Kids Mode
              </button>
              <button
                type="submit"
                disabled={kidsExitUnlocking}
                className="flex-1 py-2.5 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-xs font-semibold text-white transition-colors"
              >
                {kidsExitUnlocking ? 'Unlocking...' : 'Unlock & Switch'}
              </button>
            </div>
          </form>
        </div>
      )}

      {quickSwitchPrompt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Switch to ${quickSwitchPrompt.targetProfile.name}`}
        >
          <form
            onSubmit={onSubmitQuickSwitchPrompt}
            className="w-full max-w-sm bg-[#12141A] border border-white/15 rounded-2xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#E50914]/15 border border-[#E50914]/40 flex items-center justify-center">
                  <Lock className="w-4 h-4 text-[#E50914]" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-white">
                    Switch to {quickSwitchPrompt.targetProfile.name}
                  </h2>
                  <p className="text-xs text-[#9CA3AF]">
                    PIN verification required to change profiles
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!quickSwitchPrompt.busy) onChangeQuickSwitchPrompt(null);
                }}
                aria-label="Cancel quick profile switch"
                className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {quickSwitchPrompt.error && (
              <div role="alert" className="px-3 py-2 rounded-lg bg-[#E50914]/15 border border-[#E50914]/45 text-xs text-[#FCA5A5]">
                {quickSwitchPrompt.error}
              </div>
            )}

            {quickSwitchPrompt.needsKidsExitPin && (
              <div>
                <label htmlFor="qs-kids-pin" className="block text-xs font-medium text-[#D1D5DB] mb-1.5">
                  Parent Kids-Exit PIN (leaving {activeProfile.name})
                </label>
                <input
                  id="qs-kids-pin"
                  type="password"
                  inputMode="numeric"
                  pattern="\d{4,6}"
                  maxLength={6}
                  autoFocus
                  required
                  value={quickSwitchPrompt.kidsPinInput}
                  onChange={(e) =>
                    onChangeQuickSwitchPrompt({
                      ...quickSwitchPrompt,
                      kidsPinInput: e.target.value.replace(/\D/g, '').slice(0, 6),
                    })
                  }
                  placeholder="••••"
                  className="w-full px-3.5 py-2.5 bg-[#08090B] border border-white/15 rounded-lg text-sm font-mono-code tracking-widest text-white focus:outline-none focus:border-[#E50914]"
                />
              </div>
            )}

            {quickSwitchPrompt.needsProfilePin && (
              <div>
                <label htmlFor="qs-target-pin" className="block text-xs font-medium text-[#D1D5DB] mb-1.5">
                  {quickSwitchPrompt.targetProfile.name} Profile PIN
                </label>
                <input
                  id="qs-target-pin"
                  type="password"
                  inputMode="numeric"
                  pattern="\d{4,6}"
                  maxLength={6}
                  autoFocus={!quickSwitchPrompt.needsKidsExitPin}
                  required
                  value={quickSwitchPrompt.profilePinInput}
                  onChange={(e) =>
                    onChangeQuickSwitchPrompt({
                      ...quickSwitchPrompt,
                      profilePinInput: e.target.value.replace(/\D/g, '').slice(0, 6),
                    })
                  }
                  placeholder="••••"
                  className="w-full px-3.5 py-2.5 bg-[#08090B] border border-white/15 rounded-lg text-sm font-mono-code tracking-widest text-white focus:outline-none focus:border-[#E50914]"
                />
              </div>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={quickSwitchPrompt.busy}
                onClick={() => onChangeQuickSwitchPrompt(null)}
                className="flex-1 py-2.5 rounded-lg bg-[#08090B] hover:bg-white/10 border border-white/15 text-xs font-medium text-[#D1D5DB] hover:text-white transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={quickSwitchPrompt.busy}
                className="flex-1 py-2.5 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-xs font-semibold text-white transition-colors"
              >
                {quickSwitchPrompt.busy ? 'Switching...' : 'Switch Profile'}
              </button>
            </div>
          </form>
        </div>
      )}

      <SupportIssuesModal
        open={supportModalState.open}
        onClose={onCloseSupport}
        activeProfile={activeProfile}
        catalogItems={[...catalog, ...upcomingItems]}
        preselectedMedia={supportModalState.preselectedMedia}
        onIssueSubmitted={onIssueSubmitted}
      />

      <NotificationsDrawer
        open={notificationsOpen}
        onClose={onCloseNotifications}
        notifications={notificationsData.notifications}
        unreadCount={notificationsData.unreadCount}
        remindersCount={notificationsData.remindersCount}
        isPrimaryAdmin={isPrimaryAdmin}
        adminOpenIssuesCount={adminIssueCounts.open}
        onMarkAllRead={onMarkNotificationsRead}
        onSelectMediaId={(mediaId) => {
          const found = [...catalog, ...upcomingItems].find((m) => m.id === mediaId);
          if (found) onSetDetailItem(found);
        }}
        onOpenReminders={() => onOpenMyListTab('reminders')}
        onOpenSupport={() => onOpenSupport(null)}
        onOpenAdminIssues={onOpenAdminIssues}
      />

      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={onCloseCommandPalette}
        catalogItems={catalog}
        upcomingItems={upcomingItems}
        collections={collections}
        isPrimaryAdmin={isPrimaryAdmin}
        unreadNotifications={notificationsData.unreadCount}
        remindersCount={notificationsData.remindersCount}
        onPlayMedia={(item) => onPlayMedia(item)}
        onSelectMedia={(item) => onSetDetailItem(item)}
        onNavigate={onNavigate}
        onOpenMyListTab={onOpenMyListTab}
        onOpenSupport={() => onOpenSupport(null)}
        onOpenNotifications={onOpenNotifications}
      />

      <WatchPartyLobbyModal
        open={watchPartyLobbyOpen}
        catalogItems={catalog}
        activeRoomCode={activeWatchPartyCode}
        onClose={onCloseWatchPartyLobby}
        onJoinRoom={onJoinWatchPartyRoom}
        onCreateRoom={onJoinWatchPartyRoom}
      />

      <MobileBottomNav
        activeSection={section}
        isPrimaryAdmin={isPrimaryAdmin}
        openIssuesCount={adminIssueCounts.open}
        onNavigate={onNavigate}
      />
    </>
  );
}
