import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { AudioTrackOption, MaturityRating, MediaType, ReleaseStatus, SubtitleTrackOption } from './catalog.ts';
import { generateRandomToken, hashSecret } from './security.ts';

export type AvatarKey = 'crimson' | 'obsidian' | 'cobalt' | 'amber' | 'emerald' | 'silver';

export const ALLOWED_AVATARS: AvatarKey[] = ['crimson', 'obsidian', 'cobalt', 'amber', 'emerald', 'silver'];

export interface AccountRecord {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  isDemo: boolean;
  createdAt: number;
}

export interface ProfileRecord {
  id: string;
  accountId: string;
  name: string;
  avatarKey: AvatarKey;
  isKids: boolean;
  maxRating: MaturityRating;
  pinHash: string | null;
  failedPinAttempts: number;
  pinLockedUntil: number;
  isPrimary: boolean;
  defaultSubtitleCode?: string | null;
  blockedGenres?: string[];
  blockedMediaIds?: string[];
  dailyLimitMinutes?: number | null;
  dailyWatchSeconds?: number;
  dailyWatchDate?: string;
  kidsExitPinRequired?: boolean;
  kidsExitPinHash?: string | null;
  failedKidsExitPinAttempts?: number;
  kidsExitPinLockedUntil?: number;
  autoSkipIntro?: boolean;
  autoPlayTrailers?: boolean;
  createdAt: number;
}

export interface SessionRecord {
  id: string;
  tokenHash: string;
  accountId: string;
  activeProfileId: string | null;
  pinUnlockedProfileIds: string[];
  csrfToken: string;
  userAgent: string;
  ipHash: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
}

export interface PasswordResetRecord {
  id: string;
  accountId: string;
  tokenHash: string;
  expiresAt: number;
  usedAt: number | null;
  createdAt: number;
}

export interface WatchlistRecord {
  profileId: string;
  mediaId: string;
  addedAt: number;
}

export interface ReminderRecord {
  profileId: string;
  mediaId: string;
  createdAt: number;
}

export interface CollectionRecord {
  id: string;
  accountId: string;
  createdByProfileId: string;
  createdByName: string;
  title: string;
  description: string;
  isShared: boolean;
  pinToHome: boolean;
  mediaIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface FavoriteRecord {
  profileId: string;
  mediaId: string;
  favoritedAt: number;
}

export interface ProgressRecord {
  profileId: string;
  mediaId: string;
  episodeId?: string | null;
  positionSeconds: number;
  durationSeconds: number;
  updatedAt: number;
}

export interface WatchHistoryRecord {
  profileId: string;
  mediaId: string;
  episodeId?: string | null;
  lastPositionSeconds: number;
  durationSeconds: number;
  completed: boolean;
  watchedAt: number;
}

export interface SecurityAuditRecord {
  id: string;
  accountId: string;
  event: string;
  detail: string;
  timestamp: number;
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

export interface MediaActivityRecord {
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

export interface CustomMediaRecord {
  id: string;
  accountId: string;
  mediaType: MediaType;
  seasonsLabel?: string;
  title: string;
  tagline: string;
  synopsis: string;
  explanation: string;
  director: string;
  cast: string[];
  year: number;
  country?: string;
  durationLabel: string;
  durationSeconds: number;
  maturityRating: MaturityRating;
  genres: string[];
  quality: '4K HDR' | '1080p HD';
  audio: 'Dolby Atmos' | '5.1 Surround';
  audioTracks?: AudioTrackOption[];
  subtitleTracks?: SubtitleTrackOption[];
  backdropUrl: string;
  mediaFilename?: string;
  featured: boolean;
  trendingRank?: number;
  viewCount: number;
  popularityScore: number;
  isUpcoming: boolean;
  releaseDateLabel?: string;
  releaseStatus?: ReleaseStatus | null;
  createdAt: number;
}

export type IssueCategory = 'playback' | 'subtitles_audio' | 'catalog' | 'account' | 'feedback';
export type IssueStatus = 'open' | 'in_progress' | 'resolved';

export interface UserIssueRecord {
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

export interface MediaCommentRecord {
  id: string;
  accountId: string;
  mediaId: string;
  mediaTitle: string;
  profileId: string;
  profileName: string;
  avatarKey: AvatarKey;
  body: string;
  flaggedByProfileIds: string[];
  createdAt: number;
}

export interface MediaRatingRecord {
  accountId: string;
  profileId: string;
  mediaId: string;
  rating: number;
  updatedAt: number;
}

export interface CustomEpisodeRecord {
  id: string;
  accountId: string;
  mediaId: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  synopsis: string;
  durationLabel: string;
  durationSeconds: number;
  thumbnailUrl: string;
  mediaFilename: string;
  introStartSec?: number | null;
  introEndSec?: number | null;
  recapEndSec?: number | null;
  createdAt: number;
}

export interface MediaOverrideRecord {
  accountId: string;
  mediaId: string;
  episodeId?: string | null;
  featured?: boolean;
  maturityRating?: MaturityRating;
  introStartSec?: number | null;
  introEndSec?: number | null;
  recapEndSec?: number | null;
  updatedAt: number;
}

export interface ChapterOverrideRecord {
  id: string;
  accountId: string;
  mediaId: string;
  episodeId: string | null;
  title: string;
  description?: string;
  startSec: number;
}

export interface MediaBookmarkRecord {
  id: string;
  accountId: string;
  profileId: string;
  mediaId: string;
  episodeId: string | null;
  positionSec: number;
  note: string;
  createdAt: number;
}

export interface SubtitleTrackRecord {
  id: string;
  accountId: string;
  mediaId: string;
  episodeId: string | null;
  code: string;
  label: string;
  vttContent: string;
  updatedAt: number;
}

export interface WatchPartyReactionRecord {
  id: string;
  profileId: string;
  profileName: string;
  avatarKey: AvatarKey;
  emoji: string;
  message?: string;
  createdAt: number;
}

export interface WatchPartyRoomRecord {
  code: string;
  accountId: string;
  hostProfileId: string;
  hostProfileName: string;
  mediaId: string;
  episodeId: string | null;
  playing: boolean;
  positionSec: number;
  playbackRate: number;
  hostOnlyControl: boolean;
  reactions: WatchPartyReactionRecord[];
  createdAt: number;
  updatedAt: number;
}

export interface StoreSchema {
  accounts: AccountRecord[];
  profiles: ProfileRecord[];
  sessions: SessionRecord[];
  passwordResets: PasswordResetRecord[];
  watchlist: WatchlistRecord[];
  reminders: ReminderRecord[];
  collections: CollectionRecord[];
  notificationReads: Record<string, number>;
  favorites: FavoriteRecord[];
  progress: ProgressRecord[];
  watchHistory: WatchHistoryRecord[];
  bookmarks: MediaBookmarkRecord[];
  subtitles: SubtitleTrackRecord[];
  auditLogs: SecurityAuditRecord[];
  libraryActivity: MediaActivityRecord[];
  customMedia: CustomMediaRecord[];
  episodes: CustomEpisodeRecord[];
  mediaOverrides: MediaOverrideRecord[];
  chapters: ChapterOverrideRecord[];
  userIssues: UserIssueRecord[];
  comments: MediaCommentRecord[];
  ratings: MediaRatingRecord[];
  watchParties: WatchPartyRoomRecord[];
}

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

const EMPTY_STORE: StoreSchema = {
  accounts: [],
  profiles: [],
  sessions: [],
  passwordResets: [],
  watchlist: [],
  reminders: [],
  collections: [],
  notificationReads: {},
  favorites: [],
  progress: [],
  watchHistory: [],
  bookmarks: [],
  subtitles: [],
  auditLogs: [],
  libraryActivity: [],
  customMedia: [],
  episodes: [],
  mediaOverrides: [],
  chapters: [],
  userIssues: [],
  comments: [],
  ratings: [],
  watchParties: [],
};

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

export function loadStore(): StoreSchema {
  ensureDataDir();
  if (!fs.existsSync(STORE_PATH)) {
    saveStore(EMPTY_STORE);
    return structuredClone(EMPTY_STORE);
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreSchema>;
    return {
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
      profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      passwordResets: Array.isArray(parsed.passwordResets) ? parsed.passwordResets : [],
      watchlist: Array.isArray(parsed.watchlist) ? parsed.watchlist : [],
      reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
      collections: Array.isArray(parsed.collections) ? parsed.collections : [],
      notificationReads:
        parsed.notificationReads && typeof parsed.notificationReads === 'object'
          ? parsed.notificationReads
          : {},
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      progress: Array.isArray(parsed.progress) ? parsed.progress : [],
      watchHistory: Array.isArray(parsed.watchHistory) ? parsed.watchHistory : [],
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
      subtitles: Array.isArray(parsed.subtitles) ? parsed.subtitles : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      libraryActivity: Array.isArray(parsed.libraryActivity) ? parsed.libraryActivity : [],
      customMedia: Array.isArray(parsed.customMedia) ? parsed.customMedia : [],
      episodes: Array.isArray(parsed.episodes) ? parsed.episodes : [],
      mediaOverrides: Array.isArray(parsed.mediaOverrides) ? parsed.mediaOverrides : [],
      chapters: Array.isArray(parsed.chapters) ? parsed.chapters : [],
      userIssues: Array.isArray(parsed.userIssues) ? parsed.userIssues : [],
      comments: Array.isArray(parsed.comments) ? parsed.comments : [],
      ratings: Array.isArray(parsed.ratings) ? parsed.ratings : [],
      watchParties: Array.isArray(parsed.watchParties) ? parsed.watchParties : [],
    };
  } catch {
    return structuredClone(EMPTY_STORE);
  }
}

export function saveStore(store: StoreSchema): void {
  ensureDataDir();
  const tmpPath = `${STORE_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, STORE_PATH);
}

export function appendAuditLog(store: StoreSchema, accountId: string, event: string, detail: string): void {
  store.auditLogs.unshift({
    id: crypto.randomUUID(),
    accountId,
    event,
    detail,
    timestamp: Date.now(),
  });
  const accountLogs: SecurityAuditRecord[] = [];
  const otherLogs: SecurityAuditRecord[] = [];
  for (const entry of store.auditLogs) {
    if (entry.accountId === accountId) {
      if (accountLogs.length < 60) accountLogs.push(entry);
    } else {
      otherLogs.push(entry);
    }
  }
  store.auditLogs = [...accountLogs, ...otherLogs].sort((a, b) => b.timestamp - a.timestamp);
}

export function appendMediaActivity(
  store: StoreSchema,
  entry: Omit<MediaActivityRecord, 'id' | 'timestamp'> & { timestamp?: number }
): MediaActivityRecord {
  const record: MediaActivityRecord = {
    id: crypto.randomUUID(),
    accountId: entry.accountId,
    adminAccountId: entry.adminAccountId,
    adminProfileName: entry.adminProfileName,
    action: entry.action,
    mediaId: entry.mediaId,
    mediaTitle: entry.mediaTitle,
    summary: entry.summary,
    changedFields: entry.changedFields,
    imageChanged: entry.imageChanged,
    previousImageUrl: entry.previousImageUrl,
    nextImageUrl: entry.nextImageUrl,
    timestamp: entry.timestamp ?? Date.now(),
  };

  store.libraryActivity.unshift(record);
  const accountEntries: MediaActivityRecord[] = [];
  const otherEntries: MediaActivityRecord[] = [];
  for (const item of store.libraryActivity) {
    if (item.accountId === entry.accountId) {
      if (accountEntries.length < 200) accountEntries.push(item);
    } else {
      otherEntries.push(item);
    }
  }
  store.libraryActivity = [...accountEntries, ...otherEntries].sort((a, b) => b.timestamp - a.timestamp);
  return record;
}

export function ensureDemoHousehold(store: StoreSchema): AccountRecord {
  const existing = store.accounts.find((a) => a.email === 'household@kinovault.local' && a.isDemo);
  if (existing) {
    if (store.watchHistory.length === 0) {
      const primary = store.profiles.find((p) => p.accountId === existing.id && p.isPrimary);
      if (primary) {
        const now = Date.now();
        store.watchHistory.push(
          {
            profileId: primary.id,
            mediaId: 'meridian-nine',
            lastPositionSeconds: 9,
            durationSeconds: 24,
            completed: false,
            watchedAt: now - 3600_000,
          },
          {
            profileId: primary.id,
            mediaId: 'velvet-alibi',
            lastPositionSeconds: 14,
            durationSeconds: 24,
            completed: false,
            watchedAt: now - 7200_000,
          },
          {
            profileId: primary.id,
            mediaId: 'svalbard-echoes',
            lastPositionSeconds: 24,
            durationSeconds: 24,
            completed: true,
            watchedAt: now - 86400_000,
          }
        );
        saveStore(store);
      }
    }
    const existingAccountComments = store.comments.filter((c) => c.accountId === existing.id);
    const existingAccountRatings = store.ratings.filter((r) => r.accountId === existing.id);
    if (existingAccountComments.length === 0 && existingAccountRatings.length === 0) {
      const primary = store.profiles.find((p) => p.accountId === existing.id && p.isPrimary);
      const guest = store.profiles.find((p) => p.accountId === existing.id && p.name === 'Guest');
      const kids = store.profiles.find((p) => p.accountId === existing.id && p.isKids);
      if (primary && guest && kids) {
        const now = Date.now();
        store.ratings.push(
          { accountId: existing.id, profileId: primary.id, mediaId: 'meridian-nine', rating: 5, updatedAt: now - 3200_000 },
          { accountId: existing.id, profileId: guest.id, mediaId: 'meridian-nine', rating: 4, updatedAt: now - 2500_000 },
          { accountId: existing.id, profileId: primary.id, mediaId: 'velvet-alibi', rating: 4, updatedAt: now - 6000_000 },
          { accountId: existing.id, profileId: kids.id, mediaId: 'clockwork-harbor', rating: 5, updatedAt: now - 4000_000 }
        );
        store.comments.push(
          {
            id: crypto.randomUUID(),
            accountId: existing.id,
            mediaId: 'meridian-nine',
            mediaTitle: 'Meridian Nine',
            profileId: primary.id,
            profileName: primary.name,
            avatarKey: primary.avatarKey,
            body: 'The orbital sound design and pacing in the final act feel genuinely theatrical.',
            flaggedByProfileIds: [],
            createdAt: now - 3100_000,
          },
          {
            id: crypto.randomUUID(),
            accountId: existing.id,
            mediaId: 'velvet-alibi',
            mediaTitle: 'The Velvet Alibi',
            profileId: guest.id,
            profileName: guest.name,
            avatarKey: guest.avatarKey,
            body: 'Great noir atmosphere! Watch out for the harbor twist around the midpoint.',
            flaggedByProfileIds: [primary.id],
            createdAt: now - 2000_000,
          },
          {
            id: crypto.randomUUID(),
            accountId: existing.id,
            mediaId: 'clockwork-harbor',
            mediaTitle: 'Clockwork Harbor',
            profileId: kids.id,
            profileName: kids.name,
            avatarKey: kids.avatarKey,
            body: 'The brass submarine and lighthouse finale were amazing!',
            flaggedByProfileIds: [],
            createdAt: now - 3800_000,
          }
        );
        saveStore(store);
      }
    }
    return existing;
  }

  const now = Date.now();
  const accountId = crypto.randomUUID();
  const randomPassword = generateRandomToken(24) + 'Aa1';
  const account: AccountRecord = {
    id: accountId,
    email: 'household@kinovault.local',
    displayName: 'KinoVault Household',
    passwordHash: hashSecret(randomPassword),
    isDemo: true,
    createdAt: now,
  };
  store.accounts.push(account);

  const primaryProfileId = crypto.randomUUID();
  const guestProfileId = crypto.randomUUID();
  const kidsProfileId = crypto.randomUUID();
  const vaultProfileId = crypto.randomUUID();

  store.profiles.push(
    {
      id: primaryProfileId,
      accountId,
      name: 'Alex',
      avatarKey: 'crimson',
      isKids: false,
      maxRating: 'R',
      pinHash: null,
      failedPinAttempts: 0,
      pinLockedUntil: 0,
      isPrimary: true,
      createdAt: now,
    },
    {
      id: guestProfileId,
      accountId,
      name: 'Guest',
      avatarKey: 'cobalt',
      isKids: false,
      maxRating: 'PG-13',
      pinHash: null,
      failedPinAttempts: 0,
      pinLockedUntil: 0,
      isPrimary: false,
      createdAt: now + 1,
    },
    {
      id: kidsProfileId,
      accountId,
      name: 'Kids',
      avatarKey: 'amber',
      isKids: true,
      maxRating: 'PG',
      pinHash: null,
      failedPinAttempts: 0,
      pinLockedUntil: 0,
      isPrimary: false,
      createdAt: now + 2,
    },
    {
      id: vaultProfileId,
      accountId,
      name: 'Private Vault',
      avatarKey: 'obsidian',
      isKids: false,
      maxRating: 'R',
      pinHash: hashSecret('1984'),
      failedPinAttempts: 0,
      pinLockedUntil: 0,
      isPrimary: false,
      createdAt: now + 3,
    }
  );

  store.progress.push(
    {
      profileId: primaryProfileId,
      mediaId: 'meridian-nine',
      positionSeconds: 9,
      durationSeconds: 24,
      updatedAt: now - 3600_000,
    },
    {
      profileId: primaryProfileId,
      mediaId: 'velvet-alibi',
      positionSeconds: 14,
      durationSeconds: 24,
      updatedAt: now - 7200_000,
    }
  );

  store.watchHistory.push(
    {
      profileId: primaryProfileId,
      mediaId: 'meridian-nine',
      lastPositionSeconds: 9,
      durationSeconds: 24,
      completed: false,
      watchedAt: now - 3600_000,
    },
    {
      profileId: primaryProfileId,
      mediaId: 'velvet-alibi',
      lastPositionSeconds: 14,
      durationSeconds: 24,
      completed: false,
      watchedAt: now - 7200_000,
    },
    {
      profileId: primaryProfileId,
      mediaId: 'svalbard-echoes',
      lastPositionSeconds: 24,
      durationSeconds: 24,
      completed: true,
      watchedAt: now - 86400_000,
    }
  );

  store.watchlist.push(
    { profileId: primaryProfileId, mediaId: 'kepler-signal', addedAt: now - 5000_000 },
    { profileId: primaryProfileId, mediaId: 'svalbard-echoes', addedAt: now - 4000_000 },
    { profileId: kidsProfileId, mediaId: 'clockwork-harbor', addedAt: now - 3000_000 }
  );

  store.favorites.push({
    profileId: primaryProfileId,
    mediaId: 'meridian-nine',
    favoritedAt: now - 3500_000,
  });

  store.userIssues.push(
    {
      id: crypto.randomUUID(),
      accountId,
      profileId: guestProfileId,
      profileName: 'Guest',
      mediaId: 'velvet-alibi',
      mediaTitle: 'The Velvet Alibi',
      category: 'subtitles_audio',
      subject: 'English [CC] timing slightly early in Episode 2',
      message: 'Captions appear about one second before dialogue during the harbor scene.',
      status: 'open',
      adminReply: '',
      resolvedByProfileName: null,
      createdAt: now - 1800_000,
      updatedAt: now - 1800_000,
      resolvedAt: null,
    },
    {
      id: crypto.randomUUID(),
      accountId,
      profileId: kidsProfileId,
      profileName: 'Kids',
      mediaId: 'clockwork-harbor',
      mediaTitle: 'Clockwork Harbor',
      category: 'feedback',
      subject: 'Requesting more animated adventure titles',
      message: 'Loved Clockwork Harbor! Could we add more animated sea-voyage films to Family Cinema?',
      status: 'resolved',
      adminReply: 'Added two upcoming animated titles to Coming Soon — Kyoto Solstice and Amber Observatory.',
      resolvedByProfileName: 'Alex',
      createdAt: now - 172_800_000,
      updatedAt: now - 86_400_000,
      resolvedAt: now - 86_400_000,
    }
  );

  store.ratings.push(
    { accountId, profileId: primaryProfileId, mediaId: 'meridian-nine', rating: 5, updatedAt: now - 3200_000 },
    { accountId, profileId: guestProfileId, mediaId: 'meridian-nine', rating: 4, updatedAt: now - 2500_000 },
    { accountId, profileId: primaryProfileId, mediaId: 'velvet-alibi', rating: 4, updatedAt: now - 6000_000 },
    { accountId, profileId: kidsProfileId, mediaId: 'clockwork-harbor', rating: 5, updatedAt: now - 4000_000 }
  );

  store.comments.push(
    {
      id: crypto.randomUUID(),
      accountId,
      mediaId: 'meridian-nine',
      mediaTitle: 'Meridian Nine',
      profileId: primaryProfileId,
      profileName: 'Alex',
      avatarKey: 'crimson',
      body: 'The orbital sound design and pacing in the final act feel genuinely theatrical.',
      flaggedByProfileIds: [],
      createdAt: now - 3100_000,
    },
    {
      id: crypto.randomUUID(),
      accountId,
      mediaId: 'velvet-alibi',
      mediaTitle: 'The Velvet Alibi',
      profileId: guestProfileId,
      profileName: 'Guest',
      avatarKey: 'cobalt',
      body: 'Great noir atmosphere! Watch out for the harbor twist around the midpoint.',
      flaggedByProfileIds: [primaryProfileId],
      createdAt: now - 2000_000,
    },
    {
      id: crypto.randomUUID(),
      accountId,
      mediaId: 'clockwork-harbor',
      mediaTitle: 'Clockwork Harbor',
      profileId: kidsProfileId,
      profileName: 'Kids',
      avatarKey: 'amber',
      body: 'The brass submarine and lighthouse finale were amazing!',
      flaggedByProfileIds: [],
      createdAt: now - 3800_000,
    }
  );

  store.collections.push(
    {
      id: crypto.randomUUID(),
      accountId,
      createdByProfileId: primaryProfileId,
      createdByName: 'Alex',
      title: 'Weekend Sci-Fi Night',
      description: 'Atmospheric orbital mysteries and deep-space transmissions.',
      isShared: true,
      pinToHome: true,
      mediaIds: ['meridian-nine', 'kepler-signal', 'svalbard-echoes'],
      createdAt: now - 7200_000,
      updatedAt: now - 3600_000,
    },
    {
      id: crypto.randomUUID(),
      accountId,
      createdByProfileId: kidsProfileId,
      createdByName: 'Kids',
      title: 'Family Adventure Picks',
      description: 'Cozy animated voyages and discoveries for everyone.',
      isShared: true,
      pinToHome: false,
      mediaIds: ['clockwork-harbor'],
      createdAt: now - 5400_000,
      updatedAt: now - 5400_000,
    }
  );

  appendAuditLog(store, accountId, 'HOUSEHOLD_CREATED', 'Demo household initialized with profile maturity controls.');
  saveStore(store);
  return account;
}
