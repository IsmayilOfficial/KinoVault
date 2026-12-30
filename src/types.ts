export type MaturityRating = 'G' | 'PG' | 'PG-13' | 'R';
export type AvatarKey = 'crimson' | 'obsidian' | 'cobalt' | 'amber' | 'emerald' | 'silver';
export type MediaType = 'movie' | 'show';
export type ReleaseStatus = 'new_season' | 'new_episode' | 'announcement' | 'live';
export type CatalogSort = 'featured' | 'popular' | 'newest' | 'title';
export type IssueCategory = 'playback' | 'subtitles_audio' | 'catalog' | 'account' | 'feedback';
export type IssueStatus = 'open' | 'in_progress' | 'resolved';

export interface UserIssueItem {
  id: string;
  accountId: string;
  profileId: string;
  profileName: string;
  mediaId: string | null;
  mediaTitle: string | null;
  category: IssueCategory;
  subject: string;
  message: string;
  status: IssueStatus;
  adminReply: string;
  resolvedByProfileName: string | null;
  createdAt: number;
  updatedAt: number;
  resolvedAt: number | null;
}

export interface UserIssuesResponse {
  issues: UserIssueItem[];
  counts: {
    open: number;
    inProgress: number;
    resolved: number;
    total: number;
  };
}

export interface AccountInfo {
  id: string;
  email: string;
  displayName: string;
  isDemo: boolean;
}

export interface UserProfile {
  id: string;
  name: string;
  avatarKey: AvatarKey;
  isKids: boolean;
  maxRating: MaturityRating;
  hasPin: boolean;
  isPrimary: boolean;
  pinLockedUntil: number;
  defaultSubtitleCode?: string | null;
  blockedGenres?: string[];
  blockedMediaIds?: string[];
  dailyLimitMinutes?: number | null;
  dailyWatchSeconds?: number;
  dailyWatchDate?: string;
  kidsExitPinRequired?: boolean;
  hasKidsExitPin?: boolean;
  autoSkipIntro?: boolean;
  autoPlayTrailers?: boolean;
}

export interface ProfileTopGenreStat {
  genre: string;
  titlesCount: number;
  watchSeconds: number;
  sharePercent: number;
}

export interface ProfileStatsResponse {
  totalWatched: number;
  completedCount: number;
  inProgressCount: number;
  totalWatchSeconds: number;
  ratingsCount: number;
  commentsCount: number;
  bookmarksCount: number;
  watchlistCount: number;
  favoritesCount: number;
  dailyLimitMinutes: number | null;
  dailyWatchSeconds: number;
  dailyWatchDate: string;
  topGenres: ProfileTopGenreStat[];
}

export interface AuthStateResponse {
  authenticated: boolean;
  csrfToken?: string;
  sessionToken?: string;
  sessionWatermarkId?: string;
  account?: AccountInfo;
  profiles?: UserProfile[];
  activeProfile?: UserProfile | null;
}

export interface AudioTrackOption {
  code: string;
  label: string;
  channelFormat?: string;
}

export interface SubtitleTrackOption {
  code: string;
  label: string;
}

export interface MediaItem {
  id: string;
  mediaType: MediaType;
  seasonsLabel: string | null;
  title: string;
  tagline: string;
  synopsis: string;
  explanation?: string;
  director: string;
  cast: string[];
  year: number;
  country: string;
  durationLabel: string;
  durationSeconds: number;
  maturityRating: MaturityRating;
  genres: string[];
  quality: '4K HDR' | '1080p HD';
  audio: 'Dolby Atmos' | '5.1 Surround';
  audioTracks?: AudioTrackOption[];
  subtitleTracks?: SubtitleTrackOption[];
  backdropUrl: string;
  featured: boolean;
  trendingRank: number | null;
  viewCount?: number;
  popularityScore?: number;
  inWatchlist: boolean;
  isFavorite?: boolean;
  progressSeconds: number;
  lastWatchedAt: number;
  isUpcoming?: boolean;
  releaseDateLabel?: string | null;
  releaseStatus?: ReleaseStatus | null;
  isCustom?: boolean;
  averageRating?: number | null;
  ratingCount?: number;
  episodeCount?: number;
  introStartSec?: number | null;
  introEndSec?: number | null;
  recapEndSec?: number | null;
  reminderSet?: boolean;
}

export interface CatalogResponse {
  genres: string[];
  countries: string[];
  years: number[];
  items: MediaItem[];
  totalAllowedCount: number;
  totalCount: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface UpcomingCatalogResponse {
  items: MediaItem[];
  totalAllowedCount: number;
}

export interface AdminMediaItemSummary {
  id: string;
  title: string;
  mediaType: MediaType;
  seasonsLabel: string | null;
  tagline: string;
  synopsis: string;
  explanation: string;
  director: string;
  cast: string[];
  year: number;
  country: string;
  durationLabel: string;
  durationSeconds: number;
  maturityRating: MaturityRating;
  genres: string[];
  quality: '4K HDR' | '1080p HD';
  audio: 'Dolby Atmos' | '5.1 Surround';
  audioTracks: AudioTrackOption[];
  subtitleTracks: SubtitleTrackOption[];
  backdropUrl: string;
  mediaFilename: string | null;
  featured: boolean;
  popularityScore: number;
  viewCount: number;
  isUpcoming: boolean;
  releaseDateLabel: string | null;
  releaseStatus: ReleaseStatus | null;
  isCustom: boolean;
}

export interface AdminMediaOverviewResponse {
  items: AdminMediaItemSummary[];
  genres: string[];
  studioVideos: string[];
  curatedBackdrops: { label: string; url: string }[];
}

export interface WatchHistoryEntry {
  mediaId: string;
  title: string;
  mediaType: MediaType;
  year: number;
  durationLabel: string;
  maturityRating: MaturityRating;
  backdropUrl: string;
  lastPositionSeconds: number;
  durationSeconds: number;
  completed: boolean;
  watchedAt: number;
  episodeId?: string | null;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  episodeTitle?: string | null;
}

export interface StreamTicketResponse {
  ticket: string;
  expiresAt: number;
  streamUrl: string;
  watermark: string;
}

export interface ActiveSessionInfo {
  id: string;
  isCurrent: boolean;
  device: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
}

export interface SecurityAuditEntry {
  id: string;
  accountId: string;
  event: string;
  detail: string;
  timestamp: number;
}

export interface SecurityOverviewResponse {
  sessions: ActiveSessionInfo[];
  auditLogs: SecurityAuditEntry[];
  controls: {
    passwordKdf: string;
    sessionCookie: string;
    csrfProtection: string;
    streamGuard: string;
    maturityGuard: string;
    pinBruteForceLockout: string;
  };
}

export type MediaActivityAction =
  | 'added'
  | 'updated'
  | 'deleted'
  | 'image_changed'
  | 'video_uploaded'
  | 'comment_deleted';

export interface MediaActivityFieldDiff {
  field: string;
  label: string;
  previousValue: string;
  nextValue: string;
}

export interface MediaActivityItem {
  id: string;
  accountId: string;
  adminAccountId: string;
  adminProfileName: string;
  action: MediaActivityAction;
  mediaId: string | null;
  mediaTitle: string;
  summary: string;
  changedFields: MediaActivityFieldDiff[];
  imageChanged: boolean;
  previousImageUrl: string | null;
  nextImageUrl: string | null;
  timestamp: number;
}

export interface MediaActivityCounts {
  all: number;
  added: number;
  updated: number;
  deleted: number;
  image_changed: number;
  video_uploaded: number;
  comment_deleted: number;
}

export interface MediaActivityResponse {
  entries: MediaActivityItem[];
  counts: MediaActivityCounts;
}

export interface MediaRatingSummary {
  averageRating: number | null;
  ratingCount: number;
  userRating: number | null;
}

export interface MediaCommentItem {
  id: string;
  mediaId: string;
  mediaTitle: string;
  profileId: string;
  profileName: string;
  avatarKey: AvatarKey;
  body: string;
  flaggedCount: number;
  hasFlagged: boolean;
  canDelete: boolean;
  createdAt: number;
}

export interface MediaCommentsResponse {
  comments: MediaCommentItem[];
  rating: MediaRatingSummary;
}

export interface EpisodeItem {
  id: string;
  mediaId: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  synopsis: string;
  durationLabel: string;
  durationSeconds: number;
  thumbnailUrl: string;
  mediaFilename?: string | null;
  introStartSec?: number | null;
  introEndSec?: number | null;
  recapEndSec?: number | null;
  progressSeconds?: number;
  completed?: boolean;
  lastWatchedAt?: number;
  isCustom?: boolean;
}

export interface MediaEpisodesResponse {
  mediaId: string;
  seasons: number[];
  episodes: EpisodeItem[];
  nextEpisode: EpisodeItem | null;
}

export interface AdminCommentsResponse {
  comments: MediaCommentItem[];
  counts: {
    all: number;
    flagged: number;
  };
}

export interface AdminAnalyticsResponse {
  summary: {
    totalTitles: number;
    moviesCount: number;
    showsCount: number;
    upcomingCount: number;
    customCount: number;
    totalEpisodes: number;
    totalViews: number;
    totalWatchSessions: number;
    completedSessions: number;
    completionRate: number;
    averageRating: number | null;
    totalRatings: number;
    totalComments: number;
    flaggedComments: number;
    openIssues: number;
    recentActivity7d: number;
  };
  topWatched: {
    id: string;
    title: string;
    mediaType: MediaType;
    maturityRating: MaturityRating;
    backdropUrl: string;
    viewCount: number;
    watchSessions: number;
    completionRate: number;
  }[];
  topRated: {
    id: string;
    title: string;
    mediaType: MediaType;
    maturityRating: MaturityRating;
    backdropUrl: string;
    averageRating: number;
    ratingCount: number;
  }[];
  genreBreakdown: {
    genre: string;
    titleCount: number;
    viewCount: number;
    sharePercent: number;
  }[];
}

export interface ChapterMarker {
  id: string;
  title: string;
  startSec: number;
  description?: string;
}

export interface MediaChaptersResponse {
  mediaId: string;
  episodeId: string | null;
  chapters: ChapterMarker[];
}

export interface RecommendationsResponse {
  basisTitle: string | null;
  reason: string;
  items: MediaItem[];
}

export interface CollectionItem {
  id: string;
  title: string;
  description: string;
  createdByProfileId: string;
  createdByName: string;
  isShared: boolean;
  pinToHome: boolean;
  canEdit: boolean;
  mediaIds: string[];
  items: MediaItem[];
  createdAt: number;
  updatedAt: number;
}

export interface CollectionsResponse {
  collections: CollectionItem[];
}

export interface NotificationItem {
  id: string;
  type: 'issue_reply' | 'reminder';
  title: string;
  message: string;
  mediaId: string | null;
  issueStatus?: IssueStatus;
  createdAt: number;
  unread: boolean;
}

export interface NotificationsResponse {
  notifications: NotificationItem[];
  unreadCount: number;
  remindersCount: number;
  lastReadAt: number;
}

export interface MediaBookmarkItem {
  id: string;
  mediaId: string;
  episodeId: string | null;
  title: string;
  mediaType: MediaType;
  backdropUrl: string;
  maturityRating: MaturityRating;
  episodeTitle?: string | null;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  positionSec: number;
  note: string;
  createdAt: number;
}

export interface BookmarksResponse {
  bookmarks: MediaBookmarkItem[];
}

export interface SubtitleCueItem {
  startSec: number;
  endSec: number;
  text: string;
}

export interface MediaSubtitlesResponse {
  mediaId: string;
  episodeId: string | null;
  code: string;
  label: string;
  isCustom: boolean;
  vtt: string;
  cues: SubtitleCueItem[];
}

export interface AdminSubtitleTrackSummary {
  code: string;
  label: string;
  isCustom: boolean;
  cueCount: number;
  updatedAt: number | null;
  vttContent: string;
}

export interface AdminSubtitlesResponse {
  mediaId: string;
  episodeId: string | null;
  tracks: AdminSubtitleTrackSummary[];
}

export interface MovieNightMatchItem {
  item: MediaItem;
  matchedProfileIds: string[];
  matchScore: number;
  reasons: {
    profileId: string;
    profileName: string;
    signal: 'favorite' | 'watchlist' | 'rated' | 'genre_affinity';
  }[];
  exactOverlapCount: number;
}

export interface MovieNightResponse {
  selectedProfileIds: string[];
  profiles: Pick<UserProfile, 'id' | 'name' | 'avatarKey' | 'isKids' | 'maxRating'>[];
  matches: MovieNightMatchItem[];
}

export interface WatchPartyParticipant {
  clientId: string;
  profileId: string;
  profileName: string;
  avatarKey: AvatarKey;
  isHost: boolean;
  positionSec: number;
  joinedAt: number;
}

export interface WatchPartyReaction {
  id: string;
  profileId: string;
  profileName: string;
  avatarKey: AvatarKey;
  emoji: string;
  message?: string;
  createdAt: number;
}

export interface WatchPartyRoom {
  code: string;
  hostProfileId: string;
  hostProfileName: string;
  mediaId: string;
  mediaTitle: string;
  mediaType: MediaType;
  backdropUrl: string;
  maturityRating: MaturityRating;
  episodeId: string | null;
  episodeTitle: string | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  playing: boolean;
  positionSec: number;
  playbackRate: number;
  hostOnlyControl: boolean;
  participants: WatchPartyParticipant[];
  reactions: WatchPartyReaction[];
  createdAt: number;
  updatedAt: number;
}

export interface WatchPartyListResponse {
  rooms: WatchPartyRoom[];
}

export type WatchPartyServerEvent =
  | { type: 'party:init'; room: WatchPartyRoom; selfClientId: string }
  | { type: 'party:presence'; room: WatchPartyRoom }
  | {
      type: 'party:sync';
      playing: boolean;
      positionSec: number;
      playbackRate: number;
      hostOnlyControl: boolean;
      mediaId: string;
      episodeId: string | null;
      updatedByProfileId: string;
      updatedByProfileName: string;
      updatedAt: number;
      reason: 'play' | 'pause' | 'seek' | 'rate' | 'media' | 'lock' | 'sync';
    }
  | { type: 'party:reaction'; reaction: WatchPartyReaction }
  | { type: 'party:ended'; code: string; reason: string }
  | { type: 'party:error'; message: string };

