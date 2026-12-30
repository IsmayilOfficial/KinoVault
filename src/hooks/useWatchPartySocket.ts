import { useCallback, useEffect, useRef, useState } from 'react';
import { getSessionToken } from '../lib/api';
import type {
  WatchPartyReaction,
  WatchPartyRoom,
  WatchPartyServerEvent,
} from '../types';

export interface FloatingPartyReaction {
  id: string;
  emoji: string;
  profileName: string;
  message?: string;
}

export interface RemoteSyncPayload {
  type: 'init' | 'sync';
  playing: boolean;
  positionSec: number;
  playbackRate: number;
  hostOnlyControl: boolean;
  mediaId: string;
  episodeId: string | null;
  reason?: string;
  updatedByProfileName?: string;
}

interface UseWatchPartySocketOptions {
  code: string | null;
  onRemoteSync: (payload: RemoteSyncPayload) => void;
  onPartyEnded: (reason: string) => void;
  onError?: (message: string) => void;
}

export function useWatchPartySocket({
  code,
  onRemoteSync,
  onPartyEnded,
  onError,
}: UseWatchPartySocketOptions) {
  const [room, setRoom] = useState<WatchPartyRoom | null>(null);
  const [selfClientId, setSelfClientId] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [floatingReactions, setFloatingReactions] = useState<FloatingPartyReaction[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const attemptRef = useRef(0);
  const seenReactionIdsRef = useRef<Set<string>>(new Set());
  const reactionTimersRef = useRef<number[]>([]);

  const onRemoteSyncRef = useRef(onRemoteSync);
  onRemoteSyncRef.current = onRemoteSync;
  const onPartyEndedRef = useRef(onPartyEnded);
  onPartyEndedRef.current = onPartyEnded;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    seenReactionIdsRef.current.clear();
    setFloatingReactions([]);
    if (!code) {
      setRoom(null);
      setSelfClientId(null);
      setConnected(false);
      setReconnecting(false);
      return;
    }

    let cancelled = false;

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getSessionToken();
      const qs = new URLSearchParams({ room: code });
      if (token) qs.set('token', token);
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/watch-party?${qs.toString()}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) {
          ws.close();
          return;
        }
        attemptRef.current = 0;
        setConnected(true);
        setReconnecting(false);
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        let parsed: WatchPartyServerEvent;
        try {
          parsed = JSON.parse(String(event.data)) as WatchPartyServerEvent;
        } catch {
          return;
        }

        if (parsed.type === 'party:init') {
          for (const r of parsed.room.reactions) {
            seenReactionIdsRef.current.add(r.id);
          }
          setRoom(parsed.room);
          setSelfClientId(parsed.selfClientId);
          onRemoteSyncRef.current({
            type: 'init',
            playing: parsed.room.playing,
            positionSec: parsed.room.positionSec,
            playbackRate: parsed.room.playbackRate,
            hostOnlyControl: parsed.room.hostOnlyControl,
            mediaId: parsed.room.mediaId,
            episodeId: parsed.room.episodeId,
          });
          return;
        }

        if (parsed.type === 'party:presence') {
          setRoom((prev) => {
            if (!prev) return parsed.room;
            return {
              ...parsed.room,
              reactions: parsed.room.reactions.length >= prev.reactions.length ? parsed.room.reactions : prev.reactions,
            };
          });
          return;
        }

        if (parsed.type === 'party:sync') {
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  playing: parsed.playing,
                  positionSec: parsed.positionSec,
                  playbackRate: parsed.playbackRate,
                  hostOnlyControl: parsed.hostOnlyControl,
                  mediaId: parsed.mediaId,
                  episodeId: parsed.episodeId,
                  updatedAt: parsed.updatedAt,
                }
              : prev
          );
          onRemoteSyncRef.current({
            type: 'sync',
            playing: parsed.playing,
            positionSec: parsed.positionSec,
            playbackRate: parsed.playbackRate,
            hostOnlyControl: parsed.hostOnlyControl,
            mediaId: parsed.mediaId,
            episodeId: parsed.episodeId,
            reason: parsed.reason,
            updatedByProfileName: parsed.updatedByProfileName,
          });
          return;
        }

        if (parsed.type === 'party:reaction') {
          const reaction: WatchPartyReaction = parsed.reaction;
          if (seenReactionIdsRef.current.has(reaction.id)) return;
          seenReactionIdsRef.current.add(reaction.id);
          setRoom((prev) => {
            if (!prev) return prev;
            if (prev.reactions.some((r) => r.id === reaction.id)) return prev;
            return {
              ...prev,
              reactions: [...prev.reactions, reaction].slice(-40),
            };
          });
          setFloatingReactions((prev) => [
            ...prev.slice(-7),
            {
              id: reaction.id,
              emoji: reaction.emoji,
              profileName: reaction.profileName,
              message: reaction.message,
            },
          ]);
          const t = window.setTimeout(() => {
            setFloatingReactions((prev) => prev.filter((item) => item.id !== reaction.id));
          }, 3600);
          reactionTimersRef.current.push(t);
          return;
        }

        if (parsed.type === 'party:ended') {
          setRoom(null);
          setConnected(false);
          setReconnecting(false);
          onPartyEndedRef.current(parsed.reason || 'Watch Party ended.');
          return;
        }

        if (parsed.type === 'party:error') {
          onErrorRef.current?.(parsed.message);
        }
      };

      ws.onclose = (ev) => {
        wsRef.current = null;
        setConnected(false);
        if (cancelled) return;
        if (ev.code === 1000) return;
        setReconnecting(true);
        const delay = Math.min(10000, 1000 * Math.pow(2, attemptRef.current));
        attemptRef.current += 1;
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      for (const t of reactionTimersRef.current) {
        window.clearTimeout(t);
      }
      reactionTimersRef.current = [];
      if (wsRef.current) {
        wsRef.current.close(1000, 'Left Watch Party');
        wsRef.current = null;
      }
    };
  }, [code]);

  const sendMessage = useCallback((payload: Record<string, unknown>): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(payload));
    return true;
  }, []);

  const sendPlayback = useCallback(
    (payload: {
      action: 'play' | 'pause' | 'seek' | 'rate' | 'media' | 'lock' | 'sync';
      playing?: boolean;
      positionSec?: number;
      playbackRate?: number;
      hostOnlyControl?: boolean;
      mediaId?: string;
      episodeId?: string | null;
    }) => sendMessage({ type: 'playback', ...payload }),
    [sendMessage]
  );

  const sendReaction = useCallback(
    (emoji: string, message?: string) =>
      sendMessage({
        type: 'reaction',
        emoji,
        ...(message && message.trim() ? { message: message.trim() } : {}),
      }),
    [sendMessage]
  );

  const sendHeartbeat = useCallback(
    (positionSec: number) => sendMessage({ type: 'heartbeat', positionSec }),
    [sendMessage]
  );

  const requestSync = useCallback(() => sendMessage({ type: 'sync_request' }), [sendMessage]);

  const endParty = useCallback(() => sendMessage({ type: 'end_party' }), [sendMessage]);

  return {
    room,
    selfClientId,
    connected,
    reconnecting,
    floatingReactions,
    sendPlayback,
    sendReaction,
    sendHeartbeat,
    requestSync,
    endParty,
  };
}
