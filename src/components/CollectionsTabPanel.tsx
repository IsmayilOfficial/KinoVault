import { useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Edit3,
  FolderHeart,
  Globe,
  Link2,
  Loader2,
  Lock,
  Pin,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { CollectionItem, MediaItem } from '../types';
import { ConfirmDialog } from './admin/adminUtils';

interface CollectionsTabPanelProps {
  collections: CollectionItem[];
  highlightedCollectionId?: string | null;
  onCreateCollection: (payload: {
    title: string;
    description: string;
    isShared: boolean;
    pinToHome: boolean;
  }) => Promise<void>;
  onUpdateCollection: (
    collectionId: string,
    payload: {
      title?: string;
      description?: string;
      isShared?: boolean;
      pinToHome?: boolean;
      mediaIds?: string[];
    }
  ) => Promise<void>;
  onDeleteCollection: (collectionId: string) => Promise<void>;
  onToggleCollectionItem: (collectionId: string, mediaId: string) => Promise<void>;
  onPlay: (item: MediaItem) => void;
  onPlayAll?: (collection: CollectionItem) => void;
  onMoreInfo: (item: MediaItem) => void;
}

export function CollectionsTabPanel({
  collections,
  highlightedCollectionId = null,
  onCreateCollection,
  onUpdateCollection,
  onDeleteCollection,
  onToggleCollectionItem,
  onPlay,
  onPlayAll,
  onMoreInfo,
}: CollectionsTabPanelProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isShared, setIsShared] = useState(true);
  const [pinToHome, setPinToHome] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<CollectionItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [reorderingId, setReorderingId] = useState<string | null>(null);

  async function handleCopyLink(collectionId: string) {
    const url = `${window.location.origin}/?collection=${encodeURIComponent(collectionId)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(collectionId);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === collectionId ? null : curr));
      }, 2200);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  }

  async function handleMoveItem(col: CollectionItem, index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= col.items.length || reorderingId === col.id) return;
    const nextIds = col.items.map((it) => it.id);
    const temp = nextIds[index];
    nextIds[index] = nextIds[target];
    nextIds[target] = temp;
    setReorderingId(col.id);
    try {
      await onUpdateCollection(col.id, { mediaIds: nextIds });
    } finally {
      setReorderingId(null);
    }
  }

  function resetForm() {
    setFormOpen(false);
    setEditingId(null);
    setTitle('');
    setDescription('');
    setIsShared(true);
    setPinToHome(false);
    setError('');
  }

  function startEdit(col: CollectionItem) {
    setEditingId(col.id);
    setTitle(col.title);
    setDescription(col.description);
    setIsShared(col.isShared);
    setPinToHome(col.pinToHome);
    setError('');
    setFormOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanedTitle = title.trim();
    if (cleanedTitle.length < 2) {
      setError('Collection title must be at least 2 characters.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (editingId) {
        await onUpdateCollection(editingId, {
          title: cleanedTitle,
          description: description.trim(),
          isShared,
          pinToHome,
        });
      } else {
        await onCreateCollection({
          title: cleanedTitle,
          description: description.trim(),
          isShared,
          pinToHome,
        });
      }
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save collection.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteConfirmed() {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await onDeleteCollection(confirmDelete.id);
      setConfirmDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#9CA3AF]">
          Build custom playlists for your profile or share curated rows across the household. Pin collections to feature them on Home.
        </p>
        {!formOpen && (
          <button
            type="button"
            onClick={() => {
              resetForm();
              setFormOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-xs font-semibold text-white transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            New Collection
          </button>
        )}
      </div>

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="bg-[#12141A] border border-white/15 rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-white">
              {editingId ? 'Edit Collection' : 'Create Custom Collection'}
            </h2>
            <button
              type="button"
              onClick={resetForm}
              aria-label="Cancel collection form"
              className="p-1 text-[#9CA3AF] hover:text-white rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {error && (
            <div role="alert" className="text-xs text-[#FCA5A5] bg-[#E50914]/15 border border-[#E50914]/40 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Collection Title *</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={48}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Rainy Sunday Noir"
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3 py-2 text-sm text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Short Description</label>
              <input
                type="text"
                maxLength={180}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional note shown under the Home row title"
                className="w-full bg-[#08090B] border border-white/15 rounded-lg px-3 py-2 text-sm text-white placeholder-[#6B7280] focus:outline-none focus:border-[#E50914]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
              <input
                type="checkbox"
                checked={isShared}
                onChange={(e) => setIsShared(e.target.checked)}
                className="accent-[#E50914]"
              />
              Share with household (maturity-filtered per profile)
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
              <input
                type="checkbox"
                checked={pinToHome}
                onChange={(e) => setPinToHome(e.target.checked)}
                className="accent-[#E50914]"
              />
              Pin as featured row on Home
            </label>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-[#E50914] hover:bg-[#C80812] disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              {editingId ? 'Save Changes' : 'Create Collection'}
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium text-[#D1D5DB]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {collections.length === 0 ? (
        <div className="py-16 text-center bg-[#12141A] border border-white/10 rounded-2xl space-y-2">
          <FolderHeart className="w-8 h-8 text-[#6B7280] mx-auto" />
          <p className="text-sm font-medium text-white">No collections yet</p>
          <p className="text-xs text-[#9CA3AF]">
            Create your first playlist, then add titles from any film or series details modal.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {collections.map((col) => {
            const isHighlighted = highlightedCollectionId === col.id;
            return (
            <div
              key={col.id}
              id={`collection-${col.id}`}
              className={`bg-[#12141A] border rounded-2xl p-5 space-y-4 transition-colors ${
                isHighlighted ? 'border-[#E50914] ring-1 ring-[#E50914]/40' : 'border-white/10'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-lg font-bold text-white truncate">{col.title}</h3>
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[#D1D5DB]">
                      {col.isShared ? <Globe className="w-3 h-3 text-emerald-300" /> : <Lock className="w-3 h-3 text-[#9CA3AF]" />}
                      {col.isShared ? 'Household' : 'Personal'}
                    </span>
                    {col.pinToHome && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded bg-[#E50914]/15 border border-[#E50914]/40 text-[#FCA5A5]">
                        <Pin className="w-3 h-3" />
                        Pinned on Home
                      </span>
                    )}
                  </div>
                  {col.description && (
                    <p className="text-xs text-[#D1D5DB]">{col.description}</p>
                  )}
                  <p className="text-[11px] text-[#9CA3AF]">
                    Curated by {col.createdByName} ·{' '}
                    <span className="font-mono-code tabular-nums">
                      {col.items.length} title{col.items.length === 1 ? '' : 's'}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {onPlayAll && col.items.some((it) => !it.isUpcoming) && (
                    <button
                      type="button"
                      onClick={() => onPlayAll(col)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#E50914] hover:bg-[#C80812] text-white transition-colors"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      Play All
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyLink(col.id)}
                    aria-label={`Copy shareable link for ${col.title}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#08090B] border border-white/10 text-[#D1D5DB] hover:text-white transition-colors"
                  >
                    {copiedId === col.id ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Link2 className="w-3 h-3" />
                        Copy Link
                      </>
                    )}
                  </button>
                  {col.canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={() => void onUpdateCollection(col.id, { pinToHome: !col.pinToHome })}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                          col.pinToHome
                            ? 'bg-[#E50914]/15 border-[#E50914]/40 text-[#FCA5A5] hover:bg-[#E50914]/25'
                            : 'bg-[#08090B] border-white/10 text-[#D1D5DB] hover:text-white'
                        }`}
                      >
                        <Pin className="w-3 h-3" />
                        {col.pinToHome ? 'Unpin' : 'Pin Home'}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(col)}
                        aria-label={`Edit ${col.title}`}
                        className="p-1.5 rounded-lg bg-[#08090B] border border-white/10 text-[#D1D5DB] hover:text-white"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(col)}
                        aria-label={`Delete ${col.title}`}
                        className="p-1.5 rounded-lg bg-[#08090B] border border-white/10 text-[#9CA3AF] hover:text-[#FCA5A5] hover:border-[#E50914]/40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {col.items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 p-4 text-xs text-[#9CA3AF]">
                  No titles visible for this profile yet. Open any title&apos;s Details modal and click &ldquo;Collection&rdquo; to add it here.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {col.items.map((item, idx) => (
                    <div
                      key={item.id}
                      className="group rounded-xl bg-[#0B0D12] border border-white/10 hover:border-white/25 overflow-hidden flex flex-col"
                    >
                      <button
                        type="button"
                        onClick={() => onMoreInfo(item)}
                        className="relative aspect-video w-full overflow-hidden bg-[#161820]"
                      >
                        <img
                          src={item.backdropUrl}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                        <span className="absolute top-2 left-2 font-mono-code tabular-nums text-[10px] font-semibold px-1.5 py-0.5 rounded bg-black/75 border border-white/15 text-white">
                          #{idx + 1}
                        </span>
                      </button>
                      <div className="p-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => onMoreInfo(item)}
                            className="text-xs font-semibold text-white truncate block hover:underline text-left w-full"
                          >
                            {item.title}
                          </button>
                          <div className="font-mono-code tabular-nums text-[10px] text-[#9CA3AF]">
                            {item.year} · {item.maturityRating}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {col.canEdit && col.items.length > 1 && (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0 || reorderingId === col.id}
                                onClick={() => void handleMoveItem(col, idx, -1)}
                                title="Move earlier"
                                aria-label={`Move ${item.title} earlier in ${col.title}`}
                                className="p-1 rounded-md bg-white/5 hover:bg-white/15 text-[#D1D5DB] disabled:opacity-30"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === col.items.length - 1 || reorderingId === col.id}
                                onClick={() => void handleMoveItem(col, idx, 1)}
                                title="Move later"
                                aria-label={`Move ${item.title} later in ${col.title}`}
                                className="p-1 rounded-md bg-white/5 hover:bg-white/15 text-[#D1D5DB] disabled:opacity-30"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                            </>
                          )}
                          {!item.isUpcoming && (
                            <button
                              type="button"
                              onClick={() => onPlay(item)}
                              aria-label={`Play ${item.title}`}
                              className="p-1.5 rounded-lg bg-[#E50914] hover:bg-[#C80812] text-white"
                            >
                              <Play className="w-3 h-3 fill-current" />
                            </button>
                          )}
                          {col.canEdit && (
                            <button
                              type="button"
                              onClick={() => void onToggleCollectionItem(col.id, item.id)}
                              title={`Remove from ${col.title}`}
                              aria-label={`Remove ${item.title} from ${col.title}`}
                              className="p-1.5 rounded-lg bg-white/5 hover:bg-[#E50914]/20 text-[#9CA3AF] hover:text-[#FCA5A5]"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Delete Collection"
        description={`Delete "${confirmDelete?.title ?? ''}"? Titles inside remain in the KinoVault catalog.`}
        confirmLabel="Delete Collection"
        busy={deleting}
        onCancel={() => {
          if (!deleting) setConfirmDelete(null);
        }}
        onConfirm={() => void handleDeleteConfirmed()}
      />
    </div>
  );
}
