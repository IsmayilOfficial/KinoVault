import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Lock, Play, RefreshCw, Users, X } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api';
import type { MediaItem, WatchPartyListResponse, WatchPartyRoom } from '../types';
import { formatTime } from './player/playerTypes';

interface WatchPartyLobbyModalProps {
  open: boolean;
  catalogItems: MediaItem[];
  activeRoomCode: string | null;
  onClose: () => void;
  onJoinRoom: (room: WatchPartyRoom) => void;
  onCreateRoom: (room: WatchPartyRoom) => void;
}

export function WatchPartyLobbyModal({
  open,
  catalogItems,
  activeRoomCode,
  onClose,
  onJoinRoom,
  onCreateRoom,
}: WatchPartyLobbyModalProps) {
  const playableItems = catalogItems.filter((m) => !m.isUpcoming);
  const [rooms, setRooms] = useState<WatchPartyRoom[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [selectedMediaId, setSelectedMediaId] = useState<string>(playableItems[0]?.id ?? '');
  const [hostOnlyControl, setHostOnlyControl] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!selectedMediaId && playableItems[0]?.id) {
      setSelectedMediaId(playableItems[0].id);
    }
  }, [playableItems, selectedMediaId]);

  const loadRooms = useCallback(async () => {
    setLoadingRooms(true);
    setError('');
    try {
      const res = await apiRequest<WatchPartyListResponse>('/api/watch-party');
      setRooms(res.rooms);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load Watch Party rooms.');
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setError('');
    void loadRooms();
  }, [loadRooms, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose, open]);

  if (!open) return null;

  const handleJoinByCode = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 4) {
      setError('Enter a valid Watch Party invite code.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ room: WatchPartyRoom }>(`/api/watch-party/${encodeURIComponent(cleaned)}`);
      onJoinRoom(res.room);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Room not found or ended.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRoom = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedMediaId) {
      setError('Select a title to start a Watch Party.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ room: WatchPartyRoom }>('/api/watch-party', {
        method: 'POST',
        body: {
          mediaId: selectedMediaId,
          positionSec: 0,
          playing: false,
          hostOnlyControl,
        },
      });
      onCreateRoom(res.room);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create Watch Party.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 py-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Household Watch Party lobby"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#12141A] border border-white/15 rounded-2xl shadow-2xl overflow-hidden max-h-[88vh] flex flex-col"
      >
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#E50914]/15 border border-[#E50914]/40 flex items-center justify-center">
              <Users className="w-4 h-4 text-[#E50914]" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-white">Household Watch Party</h2>
              <p className="text-xs text-[#9CA3AF]">
                Watch films &amp; episodes in real-time sync with live reactions across profiles.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Watch Party lobby"
            className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto">
          {error && (
            <div role="alert" className="px-3.5 py-2.5 rounded-xl bg-[#E50914]/15 border border-[#E50914]/45 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}

          {/* Join with Code + Host New Room */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <form onSubmit={handleJoinByCode} className="rounded-xl bg-[#08090B] border border-white/10 p-4 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-white">
                Join by Invite Code
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
                  placeholder="6-CHAR CODE"
                  aria-label="Watch Party invite code"
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#12141A] border border-white/15 font-mono-code text-sm tracking-widest text-white uppercase focus:outline-none focus:border-[#E50914]"
                />
                <button
                  type="submit"
                  disabled={busy || joinCode.trim().length < 4}
                  className="px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-xs font-semibold text-white transition-colors shrink-0"
                >
                  Join
                </button>
              </div>
            </form>

            <form onSubmit={handleCreateRoom} className="rounded-xl bg-[#08090B] border border-white/10 p-4 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-white">
                Host a New Party
              </div>
              <select
                value={selectedMediaId}
                onChange={(e) => setSelectedMediaId(e.target.value)}
                aria-label="Choose title for Watch Party"
                className="w-full px-3 py-2 rounded-lg bg-[#12141A] border border-white/15 text-xs text-white focus:outline-none focus:border-[#E50914]"
              >
                {playableItems.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title} ({m.year})
                  </option>
                ))}
              </select>
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hostOnlyControl}
                    onChange={(e) => setHostOnlyControl(e.target.checked)}
                    className="accent-[#E50914] rounded"
                  />
                  <span>Host-only playback lock</span>
                </label>
                <button
                  type="submit"
                  disabled={busy || !selectedMediaId}
                  className="px-4 py-2 rounded-lg bg-white hover:bg-[#E5E7EB] disabled:opacity-50 text-xs font-semibold text-[#08090B] transition-colors shrink-0"
                >
                  Host Room
                </button>
              </div>
            </form>
          </div>

          {/* Active Household Rooms */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Active Household Rooms ({rooms.length})
              </h3>
              <button
                type="button"
                onClick={() => void loadRooms()}
                disabled={loadingRooms}
                className="inline-flex items-center gap-1 text-xs text-[#D1D5DB] hover:text-white disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {loadingRooms && rooms.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#9CA3AF]">Checking active rooms...</div>
            ) : rooms.length === 0 ? (
              <div className="py-8 text-center rounded-xl bg-[#08090B] border border-white/10 text-xs text-[#9CA3AF]">
                No Watch Party rooms are active right now. Start one above!
              </div>
            ) : (
              <div className="space-y-2.5">
                {rooms.map((room) => (
                  <div
                    key={room.code}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-[#08090B] border border-white/10 p-3.5"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={room.backdropUrl}
                        alt={room.mediaTitle}
                        referrerPolicy="no-referrer"
                        className="w-20 aspect-video rounded-lg object-cover border border-white/10 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-white truncate">{room.mediaTitle}</span>
                          <span className="font-mono-code text-[11px] font-bold px-2 py-0.5 rounded bg-[#E50914]/20 border border-[#E50914]/40 text-[#FCA5A5]">
                            {room.code}
                          </span>
                          {room.hostOnlyControl && (
                            <Lock className="w-3.5 h-3.5 text-amber-300" aria-label="Host controls locked" />
                          )}
                        </div>
                        <div className="text-xs text-[#9CA3AF] mt-0.5 flex flex-wrap items-center gap-2">
                          <span>Hosted by {room.hostProfileName}</span>
                          <span>·</span>
                          <span className="font-mono-code tabular-nums">
                            {room.playing ? 'Playing' : 'Paused'} at {formatTime(room.positionSec)}
                          </span>
                          <span>·</span>
                          <span>{room.participants.length} live</span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onJoinRoom(room);
                        onClose();
                      }}
                      className="px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      {activeRoomCode === room.code ? 'Return to Room' : 'Join Sync'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
