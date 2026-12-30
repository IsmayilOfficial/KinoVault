import { useState, type FormEvent } from 'react';
import { Check, Copy, Lock, LockOpen, Power, RefreshCw, Send, Users, X } from 'lucide-react';
import type { WatchPartyRoom } from '../../types';
import { ProfileAvatar } from '../ProfileAvatar';
import { formatTime, WATCH_PARTY_EMOJIS } from './playerTypes';

interface WatchPartyDrawerProps {
  open: boolean;
  roomCode: string | null;
  room: WatchPartyRoom | null;
  connected: boolean;
  reconnecting: boolean;
  creating: boolean;
  profileId?: string;
  onStartWatchParty: () => void;
  onLeaveWatchParty: () => void;
  onEndWatchParty: () => void;
  onRequestSync: () => void;
  onToggleHostLock: (locked: boolean) => void;
  onSendReaction: (emoji: string, message?: string) => void;
  onClose: () => void;
}

export function WatchPartyDrawer({
  open,
  roomCode,
  room,
  connected,
  reconnecting,
  creating,
  profileId,
  onStartWatchParty,
  onLeaveWatchParty,
  onEndWatchParty,
  onRequestSync,
  onToggleHostLock,
  onSendReaction,
  onClose,
}: WatchPartyDrawerProps) {
  const [messageText, setMessageText] = useState('');
  const [selectedEmoji, setSelectedEmoji] = useState<string>(WATCH_PARTY_EMOJIS[0]);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);

  if (!open) return null;

  const isHost = Boolean(room && profileId && room.hostProfileId === profileId);

  const handleCopy = (kind: 'code' | 'link') => {
    if (!roomCode) return;
    const text =
      kind === 'code'
        ? roomCode
        : `${window.location.origin}${window.location.pathname}?party=${encodeURIComponent(roomCode)}`;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedType(kind);
    window.setTimeout(() => setCopiedType(null), 1800);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = messageText.trim();
    if (!trimmed) return;
    onSendReaction(selectedEmoji, trimmed);
    setMessageText('');
  };

  return (
    <aside
      aria-label="Watch Party panel"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute right-3 sm:right-5 top-16 bottom-24 z-30 w-[min(92vw,350px)] rounded-2xl bg-[#12141A]/95 backdrop-blur-md border border-white/15 shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Users className="w-4 h-4 text-[#E50914] shrink-0" />
          <span className="font-display text-sm font-bold text-white truncate">
            Watch Party
          </span>
          {roomCode && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${
                connected
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                  : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'}`} />
              {connected ? 'Live' : reconnecting ? 'Reconnecting' : 'Connecting'}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Watch Party panel"
          className="p-1 text-[#9CA3AF] hover:text-white rounded transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {!roomCode ? (
        <div className="flex-1 p-5 flex flex-col justify-center items-center text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#E50914]/15 border border-[#E50914]/40 flex items-center justify-center">
            <Users className="w-6 h-6 text-[#E50914]" />
          </div>
          <div className="space-y-1.5">
            <h3 className="font-display text-base font-bold text-white">Watch Together in Sync</h3>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Start a household Watch Party for this title to share an invite code, sync play/pause &amp; seeks in real time, and send live reactions.
            </p>
          </div>
          <button
            type="button"
            disabled={creating}
            onClick={onStartWatchParty}
            className="w-full py-2.5 px-4 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
          >
            {creating ? 'Creating Room...' : 'Start Watch Party Room'}
          </button>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Room Header & Invite Code */}
          <div className="px-4 py-3 bg-[#08090B]/70 border-b border-white/10 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#9CA3AF]">Invite Code</div>
                <div className="font-mono-code text-base font-bold tracking-[0.18em] text-white">
                  {roomCode}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleCopy('code')}
                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white inline-flex items-center gap-1 transition-colors"
                >
                  {copiedType === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  Code
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy('link')}
                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white inline-flex items-center gap-1 transition-colors"
                >
                  {copiedType === 'link' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  Link
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={onRequestSync}
                className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-medium text-[#E5E7EB] inline-flex items-center gap-1 transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
                Resync
              </button>

              {isHost ? (
                <button
                  type="button"
                  onClick={() => onToggleHostLock(!room?.hostOnlyControl)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border inline-flex items-center gap-1 transition-colors ${
                    room?.hostOnlyControl
                      ? 'bg-[#E50914]/20 border-[#E50914]/50 text-white'
                      : 'bg-white/10 border-transparent text-[#D1D5DB] hover:bg-white/20'
                  }`}
                >
                  {room?.hostOnlyControl ? <Lock className="w-3 h-3" /> : <LockOpen className="w-3 h-3" />}
                  {room?.hostOnlyControl ? 'Host Lock On' : 'Anyone Controls'}
                </button>
              ) : room?.hostOnlyControl ? (
                <span className="px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-400/30 text-[11px] text-amber-200 inline-flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  Host controls locked
                </span>
              ) : null}

              {isHost ? (
                <button
                  type="button"
                  onClick={onEndWatchParty}
                  className="ml-auto px-2.5 py-1 rounded-md bg-[#E50914]/20 hover:bg-[#E50914] border border-[#E50914]/40 text-[11px] font-medium text-white inline-flex items-center gap-1 transition-colors"
                >
                  <Power className="w-3 h-3" />
                  End
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onLeaveWatchParty}
                  className="ml-auto px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-medium text-[#D1D5DB] transition-colors"
                >
                  Leave
                </button>
              )}
            </div>
          </div>

          {/* Participants */}
          <div className="px-4 py-2.5 border-b border-white/10">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF] mb-2">
              In Room ({room?.participants.length ?? 0})
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
              {(room?.participants ?? []).map((participant) => (
                <div
                  key={participant.clientId}
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#08090B] border border-white/10 text-[11px]"
                >
                  <ProfileAvatar
                    name={participant.profileName}
                    avatarKey={participant.avatarKey}
                    size="sm"
                    className="!w-5 !h-5 !text-[10px]"
                  />
                  <span className="text-white font-medium truncate max-w-[90px]">
                    {participant.profileName}
                  </span>
                  {participant.isHost && (
                    <span className="text-[9px] font-semibold uppercase text-[#E50914]">Host</span>
                  )}
                  <span className="font-mono-code tabular-nums text-[10px] text-[#9CA3AF]">
                    {formatTime(participant.positionSec)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Live Reactions Feed */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5 min-h-0">
            {(!room || room.reactions.length === 0) ? (
              <div className="text-xs text-[#9CA3AF] text-center py-6">
                Tap an emoji below or post a quick reaction for everyone watching.
              </div>
            ) : (
              room.reactions.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-start gap-2 rounded-lg bg-[#08090B]/80 border border-white/10 px-2.5 py-2"
                >
                  <ProfileAvatar
                    name={entry.profileName}
                    avatarKey={entry.avatarKey}
                    size="sm"
                    className="!w-6 !h-6 !text-[10px] mt-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-white truncate">
                        {entry.profileName}
                      </span>
                      <span className="text-sm leading-none">{entry.emoji}</span>
                    </div>
                    {entry.message && (
                      <p className="text-xs text-[#D1D5DB] mt-0.5 break-words">{entry.message}</p>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Quick Emoji Bar & Short Note Composer */}
          <div className="p-3 border-t border-white/10 bg-[#08090B]/80 space-y-2">
            <div className="flex items-center justify-between gap-1">
              {WATCH_PARTY_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    setSelectedEmoji(emoji);
                    onSendReaction(emoji);
                  }}
                  title={`Send ${emoji} reaction`}
                  className={`flex-1 py-1.5 rounded-md text-base leading-none transition-colors border ${
                    selectedEmoji === emoji
                      ? 'bg-[#E50914]/20 border-[#E50914]/50'
                      : 'bg-white/5 hover:bg-white/15 border-transparent'
                  }`}
                >
                  {emoji}
                </button>
              ))}
            </div>
            <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
              <input
                type="text"
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                maxLength={120}
                placeholder={`Say something with ${selectedEmoji}...`}
                className="flex-1 min-w-0 rounded-lg bg-[#12141A] border border-white/15 px-3 py-1.5 text-xs text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
              />
              <button
                type="submit"
                disabled={!messageText.trim()}
                aria-label="Send Watch Party message"
                className="p-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-40 text-white transition-colors shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </aside>
  );
}
