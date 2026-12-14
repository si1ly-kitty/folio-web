import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  CheckSquare,
  ChevronRight,
  CornerDownRight,
  Image as ImageIcon,
  Link2,
  ListChecks,
  Lock,
  MoveVertical,
  Plus,
  Smile,
  Tag,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import type { BacklinkEntry, NotionColor, PagePropertyDef, PageRecord } from '../../types';
import { COVER_PRESETS, NOTION_COLOR_ORDER, NOTION_COLORS } from '../../core/palette';
import { saveAssetBlob } from '../../core/storage';
import { useWorkspace } from '../../store/WorkspaceContext';
import { AssetImage } from '../common/AssetImage';
import { EmojiPicker, PageIcon } from '../common/EmojiPicker';

interface PageHeaderProps {
  page: PageRecord;
  backlinks: BacklinkEntry[];
  onTitleEnter: () => void;
}

export const PageHeader: React.FC<PageHeaderProps> = memo(({ page, backlinks, onTitleEnter }) => {
  const { updatePage, selectPage } = useWorkspace();
  const coverUploadRef = useRef<HTMLInputElement | null>(null);
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const coverDragRef = useRef<{
    active: boolean;
    startY: number;
    startPosY: number;
    initialPosY: number;
  } | null>(null);

  const [headerHovered, setHeaderHovered] = useState(false);
  const [coverHovered, setCoverHovered] = useState(false);
  const [repositioningCover, setRepositioningCover] = useState(false);
  const [dragCoverPosY, setDragCoverPosY] = useState<number | null>(null);
  const [emojiMenuOpen, setEmojiMenuOpen] = useState(false);
  const [coverMenuOpen, setCoverMenuOpen] = useState(false);
  const [addPropOpen, setAddPropOpen] = useState(false);
  const [editingPropId, setEditingPropId] = useState<string | null>(null);
  const [newPropName, setNewPropName] = useState('');
  const [newPropType, setNewPropType] = useState<PagePropertyDef['type']>('text');
  const [tagDraftByProp, setTagDraftByProp] = useState<Record<string, string>>({});
  const [backlinksOpen, setBacklinksOpen] = useState(false);
  const [titleDraft, setTitleDraft] = useState(page.title);
  const titleDebounceRef = useRef<number | null>(null);
  const latestTitleDraftRef = useRef(page.title);
  const latestPageIdRef = useRef(page.id);
  const latestServerTitleRef = useRef(page.title);

  latestServerTitleRef.current = page.title;

  const flushTitleDraft = useCallback(() => {
    if (titleDebounceRef.current !== null) {
      window.clearTimeout(titleDebounceRef.current);
      titleDebounceRef.current = null;
    }
    const pending = latestTitleDraftRef.current;
    if (pending !== latestServerTitleRef.current) {
      updatePage(latestPageIdRef.current, { title: pending });
    }
  }, [updatePage]);

  // Flush pending title when switching pages or unmounting
  useEffect(() => {
    if (latestPageIdRef.current !== page.id) {
      flushTitleDraft();
      latestPageIdRef.current = page.id;
    }
    setTitleDraft(page.title);
    latestTitleDraftRef.current = page.title;
  }, [page.id, page.title, flushTitleDraft]);

  useEffect(() => () => flushTitleDraft(), [flushTitleDraft]);

  const readOnly = page.locked;
  const hasCover = Boolean(page.cover);
  const hasIcon = Boolean(page.icon);

  // Auto-size wrapping H1 title textarea (tracks width changes too)
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    const syncHeight = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    syncHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, [titleDraft, page.smallText, page.fullWidth]);

  // Focus newly created blank page title automatically
  useEffect(() => {
    if (!readOnly && !page.title && Date.now() - page.createdAt < 2500) {
      window.requestAnimationFrame(() => titleRef.current?.focus());
    }
  }, [page.id, page.createdAt, page.title, readOnly]);

  useEffect(() => {
    setRepositioningCover(false);
    setDragCoverPosY(null);
    setEmojiMenuOpen(false);
    setCoverMenuOpen(false);
    setAddPropOpen(false);
    setEditingPropId(null);
  }, [page.id]);

  useEffect(() => {
    if (!emojiMenuOpen && !coverMenuOpen && !addPropOpen && !repositioningCover && !editingPropId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setEmojiMenuOpen(false);
        setCoverMenuOpen(false);
        setAddPropOpen(false);
        setRepositioningCover(false);
        setDragCoverPosY(null);
        setEditingPropId(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [emojiMenuOpen, coverMenuOpen, addPropOpen, repositioningCover, editingPropId]);

  const handleUploadCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const assetSrc = await saveAssetBlob(file);
    updatePage(page.id, {
      cover: { type: 'image', value: assetSrc, positionY: 50 },
    });
    setCoverMenuOpen(false);
  };

  const handleAddProperty = () => {
    const cleanName = newPropName.trim() || 'Property';
    const color: NotionColor =
      NOTION_COLOR_ORDER[(page.pageProperties.length + 4) % NOTION_COLOR_ORDER.length];
    const nextProp: PagePropertyDef = {
      id: `prop-${Date.now().toString(36)}`,
      name: cleanName,
      type: newPropType,
      color,
      value:
        newPropType === 'checkbox'
          ? false
          : newPropType === 'multiSelect'
          ? []
          : newPropType === 'date'
          ? new Date().toISOString().slice(0, 10)
          : '',
    };
    updatePage(page.id, { pageProperties: [...page.pageProperties, nextProp] });
    setNewPropName('');
    setAddPropOpen(false);
  };

  const updateSingleProperty = (propId: string, patch: Partial<PagePropertyDef>) => {
    updatePage(page.id, {
      pageProperties: page.pageProperties.map((p) => (p.id === propId ? { ...p, ...patch } : p)),
    });
  };

  const removeProperty = (propId: string) => {
    updatePage(page.id, {
      pageProperties: page.pageProperties.filter((p) => p.id !== propId),
    });
  };

  const fontClass =
    page.fontStyle === 'serif'
      ? 'font-serif-notion'
      : page.fontStyle === 'mono'
      ? 'font-mono-notion'
      : 'font-sans-notion';

  const isWide = page.fullWidth || page.kind === 'database';
  const columnWidthClass = isWide
    ? 'max-w-none px-6 sm:px-[96px]'
    : 'max-w-[788px] mx-auto px-6 sm:px-10';
  const displayCoverPosY = dragCoverPosY ?? page.cover?.positionY ?? 50;

  return (
    <div className={fontClass}>
      <input
        ref={coverUploadRef}
        type="file"
        accept="image/*"
        onChange={handleUploadCover}
        className="hidden"
      />

      {/* Full-Bleed Cover Banner */}
      {hasCover && page.cover && (
        <div
          onMouseEnter={() => setCoverHovered(true)}
          onMouseLeave={() => setCoverHovered(false)}
          onPointerDown={(e) => {
            if (!repositioningCover || page.cover?.type !== 'image') return;
            if ((e.target as HTMLElement).closest('button')) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            const curPos = page.cover.positionY ?? 50;
            coverDragRef.current = {
              active: true,
              startY: e.clientY,
              startPosY: curPos,
              initialPosY: coverDragRef.current?.initialPosY ?? curPos,
            };
          }}
            onPointerMove={(e) => {
              if (!coverDragRef.current?.active || !page.cover) return;
              const dy = e.clientY - coverDragRef.current.startY;
              const nextPos = Math.max(0, Math.min(100, Math.round(coverDragRef.current.startPosY - dy * 0.45)));
              setDragCoverPosY(nextPos);
            }}
            onPointerUp={() => {
              if (coverDragRef.current) coverDragRef.current.active = false;
            }}
            onPointerCancel={() => {
              if (coverDragRef.current) coverDragRef.current.active = false;
            }}
            className={`relative h-[24vh] min-h-[168px] max-h-[240px] w-full overflow-hidden border-b border-[var(--border)]/50 bg-[var(--sidebar-bg)] select-none ${
              repositioningCover && page.cover.type === 'image' ? 'cursor-ns-resize touch-none' : ''
            }`}
          >
            {page.cover.type === 'image' ? (
              <AssetImage
                src={page.cover.value}
                alt={`${page.title || 'Page'} cover`}
                draggable={false}
                style={{ objectPosition: `center ${displayCoverPosY}%` }}
                className="pointer-events-none h-full w-full object-cover"
              />
            ) : (
              <div className="h-full w-full" style={{ background: page.cover.value }} />
            )}

            {/* Hover-only Cover Controls & Direct Pointer-Drag Reposition Mode */}
            {!readOnly && page.cover.type === 'image' && repositioningCover ? (
              <>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-black/55 px-3 py-1 text-xs font-medium text-white backdrop-blur-sm">
                    <MoveVertical className="h-3.5 w-3.5" />
                    Drag image to reposition
                  </span>
                </div>
                <div className="absolute bottom-3 right-4 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (dragCoverPosY !== null && page.cover) {
                        updatePage(page.id, { cover: { ...page.cover, positionY: dragCoverPosY } });
                      }
                      coverDragRef.current = null;
                      setDragCoverPosY(null);
                      setRepositioningCover(false);
                    }}
                    className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-white shadow-sm hover:bg-[var(--accent-hover)]"
                  >
                    Save position
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      coverDragRef.current = null;
                      setDragCoverPosY(null);
                      setRepositioningCover(false);
                    }}
                    className="rounded-md border border-black/15 bg-white/90 px-2.5 py-1 text-xs font-medium text-[#37352F] shadow-sm hover:bg-white dark:border-white/15 dark:bg-[#202020]/90 dark:text-[#EBEBEB]"
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              !readOnly && (
                <div
                  className={`notion-hover-reveal absolute bottom-3 right-4 flex items-center gap-1.5 transition-opacity duration-150 focus-within:opacity-100 focus-within:pointer-events-auto ${
                    coverHovered || coverMenuOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  }`}
                >
                <button
                  type="button"
                  onClick={() => setCoverMenuOpen((v) => !v)}
                  className="rounded-md border border-black/15 bg-white/90 px-2.5 py-1 text-xs font-medium text-[#37352F] shadow-sm hover:bg-white dark:border-white/15 dark:bg-[#202020]/90 dark:text-[#EBEBEB] dark:hover:bg-[#2B2B2B]"
                >
                  Change cover
                </button>
                {page.cover.type === 'image' && (
                  <button
                    type="button"
                    onClick={() => {
                      coverDragRef.current = {
                        active: false,
                        startY: 0,
                        startPosY: page.cover?.positionY ?? 50,
                        initialPosY: page.cover?.positionY ?? 50,
                      };
                      setRepositioningCover(true);
                    }}
                    className="rounded-md border border-black/15 bg-white/90 px-2.5 py-1 text-xs font-medium text-[#37352F] shadow-sm hover:bg-white dark:border-white/15 dark:bg-[#202020]/90 dark:text-[#EBEBEB] dark:hover:bg-[#2B2B2B]"
                  >
                    Reposition
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => updatePage(page.id, { cover: null })}
                  className="rounded-md border border-black/15 bg-white/90 px-2 py-1 text-xs font-medium text-[#37352F] shadow-sm hover:bg-white dark:border-white/15 dark:bg-[#202020]/90 dark:text-[#EBEBEB] dark:hover:bg-[#2B2B2B]"
                >
                  Remove
                </button>
              </div>
            )
          )}
        </div>
      )}

      {/* Header Content Column */}
      <div
        onMouseEnter={() => setHeaderHovered(true)}
        onMouseLeave={() => setHeaderHovered(false)}
        className={`relative ${columnWidthClass} ${hasCover ? 'pt-0' : 'pt-10'}`}
      >
        {/* Cover Picker Popover */}
        {coverMenuOpen && !readOnly && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setCoverMenuOpen(false)} />
            <div
              className={`absolute z-40 w-80 max-w-[calc(100vw-2rem)] rounded-lg bg-[var(--popover-bg)] p-3 notion-popover ${
                hasCover ? 'right-6 top-2' : 'left-6 sm:left-14 top-16'
              }`}
            >
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--foreground)]">Page Cover</span>
              <button
                type="button"
                aria-label="Close cover picker"
                onClick={() => setCoverMenuOpen(false)}
                className="rounded p-0.5 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mb-1.5 text-[11px] font-medium text-[var(--muted-foreground)]">
              Editorial Art
            </div>
            <div className="mb-3 grid grid-cols-2 gap-2">
              {COVER_PRESETS.filter((p) => p.category === 'Art').map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    updatePage(page.id, {
                      cover: { type: 'image', value: preset.value, positionY: 50 },
                    });
                    setCoverMenuOpen(false);
                  }}
                  className="group relative h-14 overflow-hidden rounded-md border border-[var(--border)]"
                >
                  <img
                    src={preset.value}
                    alt={preset.label}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform group-hover:scale-105"
                  />
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-1.5 py-0.5 text-left text-[10px] font-medium text-white">
                    {preset.label}
                  </span>
                </button>
              ))}
            </div>

            <div className="mb-1.5 text-[11px] font-medium text-[var(--muted-foreground)]">
              Gradients
            </div>
            <div className="mb-3 grid grid-cols-3 gap-1.5">
              {COVER_PRESETS.filter((p) => p.category === 'Gradient').map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.label}
                  aria-label={`Select ${preset.label} cover`}
                  onClick={() => {
                    updatePage(page.id, {
                      cover: { type: 'gradient', value: preset.value, positionY: 50 },
                    });
                    setCoverMenuOpen(false);
                  }}
                  className="h-10 rounded-md border border-black/10 hover:opacity-90"
                  style={{ background: preset.value }}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={() => coverUploadRef.current?.click()}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[var(--border)] py-1.5 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload local image</span>
            </button>
            </div>
          </>
        )}

        {/* Floating Overlapping Page Icon (78x78px above H1) */}
        {hasIcon && (
          <div className={`relative z-10 inline-block ${hasCover ? '-mt-[40px] mb-1' : 'mb-2'}`}>
            <button
              type="button"
              disabled={readOnly}
              aria-label="Change page icon"
              onClick={() => setEmojiMenuOpen((v) => !v)}
              className="flex h-[78px] w-[78px] items-center justify-center rounded-xl text-[54px] leading-none hover:bg-black/5 dark:hover:bg-white/10 transition-colors disabled:cursor-default"
            >
              <PageIcon icon={page.icon} className="h-[58px] w-[58px] text-[54px] leading-none" />
            </button>

            {emojiMenuOpen && !readOnly && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setEmojiMenuOpen(false)} />
                <div className="absolute left-0 top-[82px] z-40">
                  <EmojiPicker
                    allowCustomUpload
                    onSelect={(em) => updatePage(page.id, { icon: em })}
                    onRemove={() => updatePage(page.id, { icon: '' })}
                    onClose={() => setEmojiMenuOpen(false)}
                  />
                </div>
              </>
            )}
          </div>
        )}

        {/* Hover-Revealed Notion Header Action Bar (fixed height so title never jumps) */}
        <div
          className={`notion-hover-reveal flex h-7 select-none items-center gap-1.5 transition-opacity duration-150 focus-within:opacity-100 focus-within:pointer-events-auto ${
            hasCover && !hasIcon ? 'mt-3' : 'mt-1'
          } ${
            readOnly
              ? 'opacity-100'
              : headerHovered || addPropOpen || coverMenuOpen
              ? 'opacity-100'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          {readOnly && (
            <span className="inline-flex items-center gap-1 rounded bg-[var(--sidebar-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted-foreground)] border border-[var(--border)]">
              <Lock className="h-3 w-3" />
              <span>Locked · View only</span>
            </span>
          )}
          {!readOnly && !hasIcon && (
            <button
              type="button"
              onClick={() => {
                updatePage(page.id, { icon: '📄' });
                setEmojiMenuOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <Smile className="h-3.5 w-3.5" />
              <span>Add icon</span>
            </button>
          )}
          {!readOnly && !hasCover && (
            <button
              type="button"
              onClick={() => setCoverMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span>Add cover</span>
            </button>
          )}
          {!readOnly && page.kind === 'page' && (
            <button
              type="button"
              onClick={() => setAddPropOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add property</span>
            </button>
          )}
        </div>

        {/* Inline Wrapping H1 Page Title */}
        <textarea
          ref={titleRef}
          rows={1}
          aria-label="Page title"
          value={titleDraft}
          disabled={readOnly}
          onChange={(e) => {
            const next = e.target.value.replace(/\r?\n/g, '');
            setTitleDraft(next);
            latestTitleDraftRef.current = next;
            if (titleDebounceRef.current !== null) {
              window.clearTimeout(titleDebounceRef.current);
            }
            titleDebounceRef.current = window.setTimeout(() => {
              titleDebounceRef.current = null;
              updatePage(latestPageIdRef.current, { title: latestTitleDraftRef.current });
            }, 140);
          }}
          onBlur={() => flushTitleDraft()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              e.preventDefault();
              flushTitleDraft();
              onTitleEnter();
            }
          }}
          placeholder="Untitled"
          className={`mt-1 w-full resize-none overflow-hidden bg-transparent font-bold tracking-[-0.02em] text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/35 focus:outline-none ${
            page.smallText ? 'text-[32px] leading-[1.2]' : 'text-[40px] leading-[1.2]'
          }`}
        />

        {/* Unified Two-Column Notion Property Table */}
        {page.kind === 'page' && (page.pageProperties.length > 0 || addPropOpen) && (
          <div className="mt-4 space-y-1 border-b border-[var(--border)]/70 pb-4">
            {page.pageProperties.map((prop) => {
              const st = NOTION_COLORS[prop.color ?? 'default'];
              return (
                <div
                  key={prop.id}
                  className="group/prop flex items-center gap-3 rounded px-1 py-1 hover:bg-[var(--surface-hover)]/40"
                >
                  {/* 150px interactive muted icon + label column */}
                  <div className="relative w-[150px] shrink-0">
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => setEditingPropId((cur) => (cur === prop.id ? null : prop.id))}
                      className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-[13px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] disabled:hover:bg-transparent"
                    >
                      {prop.type === 'checkbox' ? (
                        <CheckSquare className="h-3.5 w-3.5 shrink-0" />
                      ) : prop.type === 'date' ? (
                        <Calendar className="h-3.5 w-3.5 shrink-0" />
                      ) : prop.type === 'multiSelect' ? (
                        <ListChecks className="h-3.5 w-3.5 shrink-0" />
                      ) : prop.type === 'select' ? (
                        <Tag className="h-3.5 w-3.5 shrink-0" />
                      ) : prop.type === 'url' ? (
                        <Link2 className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <Type className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span className="truncate">{prop.name}</span>
                    </button>

                    {editingPropId === prop.id && !readOnly && (
                      <>
                        <div className="fixed inset-0 z-30" onClick={() => setEditingPropId(null)} />
                        <div className="absolute left-0 top-7 z-40 w-52 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-2 text-xs notion-popover">
                          <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                            Property name
                            <input
                              type="text"
                              autoFocus
                              value={prop.name}
                              onChange={(e) =>
                                updateSingleProperty(prop.id, { name: e.target.value })
                              }
                              className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                            />
                          </label>
                          {(prop.type === 'select' || prop.type === 'multiSelect') && (
                            <div className="mt-2">
                              <div className="mb-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                                Pill color
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {NOTION_COLOR_ORDER.map((c) => (
                                  <button
                                    key={c}
                                    type="button"
                                    title={NOTION_COLORS[c].label}
                                    onClick={() => updateSingleProperty(prop.id, { color: c })}
                                    className={`h-4 w-4 rounded-full border border-black/15 dark:border-white/20 ${NOTION_COLORS[c].dotClass} ${
                                      (prop.color ?? 'default') === c
                                        ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--popover-bg)]'
                                        : ''
                                    }`}
                                  />
                                ))}
                              </div>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              removeProperty(prop.id);
                              setEditingPropId(null);
                            }}
                            className="mt-2 flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[#D44C47] hover:bg-[#FDEBEC] dark:hover:bg-[#3A2222]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete property</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Right value column */}
                  <div className="min-w-0 flex-1">
                    {prop.type === 'checkbox' ? (
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={prop.value === true}
                        disabled={readOnly}
                        onClick={() => updateSingleProperty(prop.id, { value: prop.value !== true })}
                        className={`flex h-4 w-4 items-center justify-center rounded-[3px] border ${
                          prop.value === true
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border-strong)]'
                        }`}
                      >
                        {prop.value === true && <Check className="h-3 w-3 stroke-[3]" />}
                      </button>
                    ) : prop.type === 'multiSelect' ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(Array.isArray(prop.value) ? prop.value : []).map((tag) => (
                          <span
                            key={tag}
                            className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[12px] font-medium ${st.pillClass}`}
                          >
                            <span>{tag}</span>
                            {!readOnly && (
                              <button
                                type="button"
                                aria-label={`Remove tag ${tag}`}
                                onClick={() =>
                                  updateSingleProperty(prop.id, {
                                    value: (Array.isArray(prop.value) ? prop.value : []).filter(
                                      (t) => t !== tag
                                    ),
                                  })
                                }
                                className="opacity-70 hover:opacity-100"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </span>
                        ))}
                        {!readOnly && (
                          <input
                            type="text"
                            aria-label={`Add tag to ${prop.name}`}
                            value={tagDraftByProp[prop.id] ?? ''}
                            onChange={(e) =>
                              setTagDraftByProp((prev) => ({ ...prev, [prop.id]: e.target.value }))
                            }
                            onBlur={() => {
                              const nextTag = (tagDraftByProp[prop.id] ?? '').trim();
                              if (!nextTag) return;
                              const cur = Array.isArray(prop.value) ? prop.value : [];
                              if (!cur.includes(nextTag)) {
                                updateSingleProperty(prop.id, { value: [...cur, nextTag] });
                              }
                              setTagDraftByProp((prev) => ({ ...prev, [prop.id]: '' }));
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && (tagDraftByProp[prop.id] ?? '').trim()) {
                                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                e.preventDefault();
                                const nextTag = tagDraftByProp[prop.id].trim();
                                const cur = Array.isArray(prop.value) ? prop.value : [];
                                if (!cur.includes(nextTag)) {
                                  updateSingleProperty(prop.id, { value: [...cur, nextTag] });
                                }
                                setTagDraftByProp((prev) => ({ ...prev, [prop.id]: '' }));
                              }
                            }}
                            placeholder="+ Add tag"
                            className="w-24 bg-transparent text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/60 focus:outline-none"
                          />
                        )}
                      </div>
                    ) : prop.type === 'select' ? (
                      <div className="relative inline-grid max-w-full items-center">
                        <span
                          aria-hidden="true"
                          className="invisible whitespace-pre px-2 py-0.5 text-[12.5px] font-medium"
                        >
                          {(typeof prop.value === 'string' && prop.value) || 'Empty'}
                        </span>
                        <input
                          type="text"
                          size={1}
                          aria-label={prop.name}
                          disabled={readOnly}
                          value={typeof prop.value === 'string' ? prop.value : ''}
                          onChange={(e) => updateSingleProperty(prop.id, { value: e.target.value })}
                          placeholder="Empty"
                          className={`col-start-1 row-start-1 min-w-0 w-full rounded-[4px] px-2 py-0.5 text-[12.5px] font-medium focus:outline-none ${
                            typeof prop.value === 'string' && prop.value
                              ? st.pillClass
                              : 'bg-transparent text-[var(--muted-foreground)]'
                          }`}
                        />
                      </div>
                    ) : prop.type === 'date' ? (
                      <input
                        type="date"
                        aria-label={prop.name}
                        disabled={readOnly}
                        value={typeof prop.value === 'string' ? prop.value : ''}
                        onChange={(e) => updateSingleProperty(prop.id, { value: e.target.value })}
                        className="bg-transparent font-mono text-[12.5px] tabular-nums text-[var(--foreground)] focus:outline-none"
                      />
                    ) : (
                      <input
                        type={prop.type === 'url' ? 'url' : 'text'}
                        aria-label={prop.name}
                        disabled={readOnly}
                        value={typeof prop.value === 'string' ? prop.value : ''}
                        onChange={(e) => updateSingleProperty(prop.id, { value: e.target.value })}
                        placeholder="Empty"
                        className="w-full bg-transparent text-[13.5px] text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/50 focus:outline-none"
                      />
                    )}
                  </div>

                  {!readOnly && (
                    <button
                      type="button"
                      aria-label={`Remove ${prop.name} property`}
                      onClick={() => removeProperty(prop.id)}
                      className="notion-hover-reveal rounded p-1 text-[var(--muted-foreground)] opacity-0 group-hover/prop:opacity-100 focus-visible:opacity-100 hover:bg-[var(--surface-hover)] hover:text-[#D44C47]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}

            {/* Add Property inline creator */}
            {addPropOpen && !readOnly && (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] p-2 text-xs">
                <input
                  type="text"
                  autoFocus
                  value={newPropName}
                  onChange={(e) => setNewPropName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      e.preventDefault();
                      handleAddProperty();
                    }
                    if (e.key === 'Escape') setAddPropOpen(false);
                  }}
                  placeholder="Property name..."
                  className="w-36 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                />
                <select
                  aria-label="New property type"
                  value={newPropType}
                  onChange={(e) => setNewPropType(e.target.value as PagePropertyDef['type'])}
                  className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-[var(--foreground)] focus:outline-none"
                >
                  <option value="text">Text</option>
                  <option value="select">Select</option>
                  <option value="multiSelect">Multi-select</option>
                  <option value="date">Date</option>
                  <option value="checkbox">Checkbox</option>
                  <option value="url">URL</option>
                </select>
                <button
                  type="button"
                  onClick={handleAddProperty}
                  className="rounded bg-[var(--accent)] px-2.5 py-1 font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setAddPropOpen(false)}
                  className="rounded px-2 py-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        {/* Subtle Collapsible Inline Backlinks Strip */}
        {backlinks.length > 0 && (
          <div className="mt-3">
            <button
              type="button"
              aria-expanded={backlinksOpen}
              onClick={() => setBacklinksOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-[12.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                  backlinksOpen ? 'rotate-90' : ''
                }`}
              />
              <CornerDownRight className="h-3.5 w-3.5" />
              <span>
                {backlinks.length} {backlinks.length === 1 ? 'backlink' : 'backlinks'}
              </span>
            </button>

            {backlinksOpen && (
              <div className="mt-1.5 space-y-1 rounded-lg border border-[var(--border)] bg-[var(--sidebar-bg)]/60 p-2">
                {backlinks.map((bl) => (
                  <button
                    key={bl.sourcePageId}
                    type="button"
                    onClick={() => selectPage(bl.sourcePageId)}
                    className="flex w-full flex-col gap-0.5 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--foreground)]">
                      <PageIcon icon={bl.sourceIcon} className="text-sm leading-none h-3.5 w-3.5" />
                      <span>{bl.sourceTitle}</span>
                    </div>
                    {bl.snippet && (
                      <div className="truncate text-[12px] text-[var(--muted-foreground)]">
                        {bl.snippet}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
