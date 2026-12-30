import crypto from 'crypto';
import type { Server as HttpServer, IncomingMessage } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  findAccountMediaById,
  getAccountEpisodes,
  isDailyLimitReached,
  isMediaAllowedForProfile,
} from './context.ts';
import {
  hashToken,
  parseCookies,
  sanitizeDisplayText,
  SESSION_COOKIE_NAME,
} from './security.ts';
import {
  loadStore,
  saveStore,
  type AccountRecord,
  type AvatarKey,
  type ProfileRecord,
  type StoreSchema,
  type WatchPartyReactionRecord,
  type WatchPartyRoomRecord,
} from './store.ts';

const PARTY_TTL_MS = 6 * 60 * 60 * 1000;
const ALLOWED_RATES = new Set([0.5, 0.75, 1, 1.25, 1.5, 2]);
const ALLOWED_EMOJIS = new Set(['🍿', '🔥', '❤️', '😂', '😮', '👏', '🎬', '⚡']);

interface LivePartyClient {
  clientId: string;
  ws: WebSocket;
  accountId: string;
  profileId: string;
  profileName: string;
  avatarKey: AvatarKey;
  isHost: boolean;
  positionSec: number;
  joinedAt: number;
  lastPresenceBroadcastAt: number;
}

const roomClients = new Map<string, Map<string, LivePartyClient>>();

export function generateWatchPartyCode(existingCodes: Set<string>): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 25; attempt += 1) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i += 1) {
      code += alphabet[bytes[i] % alphabet.length];
    }
    if (!existingCodes.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

export function normalizePartyCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function cleanupStaleWatchParties(store: StoreSchema): boolean {
  const cutoff = Date.now() - PARTY_TTL_MS;
  const before = store.watchParties.length;
  store.watchParties = store.watchParties.filter((room) => room.updatedAt >= cutoff);
  return store.watchParties.length !== before;
}

export function getEffectiveRoomPosition(room: WatchPartyRoomRecord, maxDurationSec: number): number {
  const clampedBase = Math.max(0, Math.min(maxDurationSec, room.positionSec));
  if (!room.playing) return clampedBase;
  const elapsedSec = Math.max(0, (Date.now() - room.updatedAt) / 1000);
  const projected = clampedBase + elapsedSec * (room.playbackRate || 1);
  return Math.max(0, Math.min(maxDurationSec, Number(projected.toFixed(2))));
}

export function serializeWatchPartyRoom(room: WatchPartyRoomRecord, store: StoreSchema) {
  const media = findAccountMediaById(room.accountId, room.mediaId, store);
  const ep =
    media && room.episodeId
      ? getAccountEpisodes(room.accountId, media.id, store).find((e) => e.id === room.episodeId) ?? null
      : null;
  const maxDur = ep?.durationSeconds || media?.durationSeconds || 36000;
  const liveMap = roomClients.get(room.code);
  const participants = liveMap
    ? Array.from(liveMap.values())
        .map((c) => ({
          clientId: c.clientId,
          profileId: c.profileId,
          profileName: c.profileName,
          avatarKey: c.avatarKey,
          isHost: c.profileId === room.hostProfileId,
          positionSec: c.positionSec,
          joinedAt: c.joinedAt,
        }))
        .sort((a, b) => Number(b.isHost) - Number(a.isHost) || a.joinedAt - b.joinedAt)
    : [];

  return {
    code: room.code,
    hostProfileId: room.hostProfileId,
    hostProfileName: room.hostProfileName,
    mediaId: room.mediaId,
    mediaTitle: media?.title ?? 'Unknown Title',
    mediaType: media?.mediaType ?? 'movie',
    backdropUrl: ep?.thumbnailUrl ?? media?.backdropUrl ?? '',
    maturityRating: media?.maturityRating ?? 'PG-13',
    episodeId: ep?.id ?? null,
    episodeTitle: ep?.title ?? null,
    seasonNumber: ep?.seasonNumber ?? null,
    episodeNumber: ep?.episodeNumber ?? null,
    playing: room.playing,
    positionSec: getEffectiveRoomPosition(room, maxDur),
    playbackRate: room.playbackRate || 1,
    hostOnlyControl: Boolean(room.hostOnlyControl),
    participants,
    reactions: room.reactions.slice(-30),
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function broadcastToWatchParty(code: string, payload: unknown, excludeClientId?: string): void {
  const clients = roomClients.get(code);
  if (!clients) return;
  const serialized = JSON.stringify(payload);
  for (const client of clients.values()) {
    if (excludeClientId && client.clientId === excludeClientId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(serialized);
    }
  }
}

export function closeWatchPartyConnections(code: string, reason: string): void {
  const clients = roomClients.get(code);
  if (!clients) return;
  const payload = JSON.stringify({ type: 'party:ended', code, reason });
  for (const client of clients.values()) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
      client.ws.close(1000, 'Watch party ended');
    }
  }
  roomClients.delete(code);
}

function authenticateUpgradeRequest(
  req: IncomingMessage,
  rawTokenFromQuery: string
): { account: AccountRecord; profile: ProfileRecord } | null {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME] || rawTokenFromQuery;
  if (!rawToken) return null;

  const store = loadStore();
  const now = Date.now();
  const tokenHash = hashToken(rawToken);
  const session = store.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > now);
  if (!session || !session.activeProfileId) return null;

  const account = store.accounts.find((a) => a.id === session.accountId);
  if (!account) return null;

  const profile = store.profiles.find((p) => p.id === session.activeProfileId && p.accountId === account.id);
  if (!profile) return null;
  if (profile.pinHash !== null && !session.pinUnlockedProfileIds.includes(profile.id)) {
    return null;
  }

  return { account, profile };
}

export function attachWatchPartyWs(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname !== '/ws/watch-party') {
      socket.destroy();
      return;
    }

    const code = normalizePartyCode(url.searchParams.get('room'));
    const tokenParam = (url.searchParams.get('token') || '').trim();
    const auth = authenticateUpgradeRequest(req, tokenParam);
    if (!auth) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const store = loadStore();
    cleanupStaleWatchParties(store);
    const room = store.watchParties.find((r) => r.code === code && r.accountId === auth.account.id);
    if (!room) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    const media = findAccountMediaById(auth.account.id, room.mediaId, store);
    if (!media || !isMediaAllowedForProfile(media, auth.profile) || isDailyLimitReached(auth.profile)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, {
        code: room.code,
        accountId: auth.account.id,
        profileId: auth.profile.id,
        profileName: auth.profile.name,
        avatarKey: auth.profile.avatarKey,
      });
    });
  });

  wss.on(
    'connection',
    (
      ws: WebSocket,
      ctx: {
        code: string;
        accountId: string;
        profileId: string;
        profileName: string;
        avatarKey: AvatarKey;
      }
    ) => {
      const store = loadStore();
      const room = store.watchParties.find((r) => r.code === ctx.code && r.accountId === ctx.accountId);
      if (!room) {
        sendJson(ws, { type: 'party:ended', code: ctx.code, reason: 'Watch Party room no longer exists.' });
        ws.close();
        return;
      }

      const clientId = crypto.randomUUID();
      const client: LivePartyClient = {
        clientId,
        ws,
        accountId: ctx.accountId,
        profileId: ctx.profileId,
        profileName: ctx.profileName,
        avatarKey: ctx.avatarKey,
        isHost: room.hostProfileId === ctx.profileId,
        positionSec: room.positionSec,
        joinedAt: Date.now(),
        lastPresenceBroadcastAt: 0,
      };

      let clients = roomClients.get(room.code);
      if (!clients) {
        clients = new Map();
        roomClients.set(room.code, clients);
      }
      clients.set(clientId, client);

      const initialSerialized = serializeWatchPartyRoom(room, store);
      sendJson(ws, {
        type: 'party:init',
        room: initialSerialized,
        selfClientId: clientId,
      });
      broadcastToWatchParty(
        room.code,
        {
          type: 'party:presence',
          room: initialSerialized,
        },
        clientId
      );

      ws.on('message', (raw) => {
        const text = typeof raw === 'string' ? raw : raw.toString('utf8');
        if (text.length > 8192) {
          sendJson(ws, { type: 'party:error', message: 'Message too large.' });
          return;
        }
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(text) as Record<string, unknown>;
        } catch {
          sendJson(ws, { type: 'party:error', message: 'Invalid JSON message.' });
          return;
        }

        const currentStore = loadStore();
        const currentRoom = currentStore.watchParties.find(
          (r) => r.code === ctx.code && r.accountId === ctx.accountId
        );
        if (!currentRoom) {
          sendJson(ws, { type: 'party:ended', code: ctx.code, reason: 'Host ended the Watch Party.' });
          ws.close();
          return;
        }

        const type = typeof msg.type === 'string' ? msg.type : '';

        if (type === 'sync_request') {
          sendJson(ws, {
            type: 'party:init',
            room: serializeWatchPartyRoom(currentRoom, currentStore),
            selfClientId: clientId,
          });
          return;
        }

        if (type === 'heartbeat') {
          const pos = Number(msg.positionSec);
          if (Number.isFinite(pos) && pos >= 0) {
            client.positionSec = Number(Math.min(86400, pos).toFixed(1));
          }
          const now = Date.now();
          if (now - client.lastPresenceBroadcastAt > 3500) {
            client.lastPresenceBroadcastAt = now;
            broadcastToWatchParty(currentRoom.code, {
              type: 'party:presence',
              room: serializeWatchPartyRoom(currentRoom, currentStore),
            });
          }
          return;
        }

        if (type === 'playback') {
          const action =
            msg.action === 'play' ||
            msg.action === 'pause' ||
            msg.action === 'seek' ||
            msg.action === 'rate' ||
            msg.action === 'media' ||
            msg.action === 'lock'
              ? msg.action
              : 'sync';

          if (action === 'lock' && currentRoom.hostProfileId !== client.profileId) {
            sendJson(ws, { type: 'party:error', message: 'Only the Watch Party host can change room lock.' });
            return;
          }
          if (currentRoom.hostOnlyControl && currentRoom.hostProfileId !== client.profileId) {
            sendJson(ws, { type: 'party:error', message: 'Host-only playback control is enabled for this room.' });
            return;
          }

          let media = findAccountMediaById(ctx.accountId, currentRoom.mediaId, currentStore);
          if (action === 'media' && typeof msg.mediaId === 'string') {
            const candidate = findAccountMediaById(ctx.accountId, msg.mediaId.trim(), currentStore);
            const senderProfile = currentStore.profiles.find(
              (p) => p.id === client.profileId && p.accountId === ctx.accountId
            );
            if (!candidate || !senderProfile || !isMediaAllowedForProfile(candidate, senderProfile)) {
              sendJson(ws, { type: 'party:error', message: 'Requested title cannot be played in this room.' });
              return;
            }
            currentRoom.mediaId = candidate.id;
            media = candidate;
            const rawEpId = typeof msg.episodeId === 'string' ? msg.episodeId.trim() : '';
            if (rawEpId) {
              const ep = getAccountEpisodes(ctx.accountId, candidate.id, currentStore).find((e) => e.id === rawEpId);
              currentRoom.episodeId = ep ? ep.id : null;
            } else {
              currentRoom.episodeId = null;
            }
          }

          const activeEp =
            media && currentRoom.episodeId
              ? getAccountEpisodes(ctx.accountId, media.id, currentStore).find((e) => e.id === currentRoom.episodeId) ?? null
              : null;
          const maxDur = activeEp?.durationSeconds || media?.durationSeconds || 36000;

          if (typeof msg.playing === 'boolean') {
            currentRoom.playing = msg.playing;
          } else if (action === 'play') {
            currentRoom.playing = true;
          } else if (action === 'pause') {
            currentRoom.playing = false;
          }

          const rawPos = Number(msg.positionSec);
          if (Number.isFinite(rawPos) && rawPos >= 0) {
            currentRoom.positionSec = Math.max(0, Math.min(maxDur, Number(rawPos.toFixed(2))));
            client.positionSec = currentRoom.positionSec;
          } else {
            currentRoom.positionSec = getEffectiveRoomPosition(currentRoom, maxDur);
          }

          if (typeof msg.playbackRate === 'number' && ALLOWED_RATES.has(msg.playbackRate)) {
            currentRoom.playbackRate = msg.playbackRate;
          }

          if (typeof msg.hostOnlyControl === 'boolean' && currentRoom.hostProfileId === client.profileId) {
            currentRoom.hostOnlyControl = msg.hostOnlyControl;
          }

          currentRoom.updatedAt = Date.now();
          saveStore(currentStore);

          broadcastToWatchParty(currentRoom.code, {
            type: 'party:sync',
            playing: currentRoom.playing,
            positionSec: currentRoom.positionSec,
            playbackRate: currentRoom.playbackRate,
            hostOnlyControl: currentRoom.hostOnlyControl,
            mediaId: currentRoom.mediaId,
            episodeId: currentRoom.episodeId,
            updatedByProfileId: client.profileId,
            updatedByProfileName: client.profileName,
            updatedAt: currentRoom.updatedAt,
            reason: action,
          });
          return;
        }

        if (type === 'reaction') {
          const rawEmoji = typeof msg.emoji === 'string' ? msg.emoji.trim() : '🍿';
          const emoji = ALLOWED_EMOJIS.has(rawEmoji) ? rawEmoji : '🍿';
          const cleanMsg =
            typeof msg.message === 'string' ? sanitizeDisplayText(msg.message, 120) : '';

          const reaction: WatchPartyReactionRecord = {
            id: crypto.randomUUID(),
            profileId: client.profileId,
            profileName: client.profileName,
            avatarKey: client.avatarKey,
            emoji,
            ...(cleanMsg ? { message: cleanMsg } : {}),
            createdAt: Date.now(),
          };

          currentRoom.reactions.push(reaction);
          if (currentRoom.reactions.length > 40) {
            currentRoom.reactions = currentRoom.reactions.slice(-40);
          }
          currentRoom.updatedAt = Date.now();
          saveStore(currentStore);

          broadcastToWatchParty(currentRoom.code, {
            type: 'party:reaction',
            reaction,
          });
          return;
        }

        if (type === 'end_party') {
          const senderProfile = currentStore.profiles.find(
            (p) => p.id === client.profileId && p.accountId === ctx.accountId
          );
          const isAdmin = Boolean(senderProfile?.isPrimary && !senderProfile.isKids);
          if (currentRoom.hostProfileId !== client.profileId && !isAdmin) {
            sendJson(ws, { type: 'party:error', message: 'Only the host can end this Watch Party.' });
            return;
          }
          currentStore.watchParties = currentStore.watchParties.filter((r) => r.code !== currentRoom.code);
          saveStore(currentStore);
          closeWatchPartyConnections(currentRoom.code, `${client.profileName} ended the Watch Party.`);
        }
      });

      ws.on('close', () => {
        const currentClients = roomClients.get(ctx.code);
        if (currentClients) {
          currentClients.delete(clientId);
          if (currentClients.size === 0) {
            roomClients.delete(ctx.code);
          } else {
            const latestStore = loadStore();
            const latestRoom = latestStore.watchParties.find(
              (r) => r.code === ctx.code && r.accountId === ctx.accountId
            );
            if (latestRoom) {
              broadcastToWatchParty(ctx.code, {
                type: 'party:presence',
                room: serializeWatchPartyRoom(latestRoom, latestStore),
              });
            }
          }
        }
      });
    }
  );
}
