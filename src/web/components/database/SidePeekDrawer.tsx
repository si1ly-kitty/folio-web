import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronsRight,
  ChevronUp,
  Clock,
  Columns2,
  Expand,
  Hash,
  Image as ImageIcon,
  Kanban,
  Link2,
  ListChecks,
  Lock,
  Mail,
  Maximize2,
  MoreHorizontal,
  Phone,
  Plus,
  Sigma,
  Tag,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import type { PageRecord, PropertyType } from '../../types';
import { COVER_PRESETS } from '../../core/palette';
import { applyFilters, applySorts, getRowCellValue } from '../../core/databaseEngine';
import { evaluateFormulaColumn } from '../../core/formulaEngine';
import { saveAssetBlob } from '../../core/storage';
import { useWorkspace } from '../../store/WorkspaceContext';
import { EditorBridgeProvider } from '../../editor/EditorBridgeContext';
import { NotionEditor } from '../../editor/NotionEditor';
import { PageOptionsPopover } from '../chrome/PageOptionsPopover';
import { AssetImage } from '../common/AssetImage';
import { EmojiPicker, PageIcon } from '../common/EmojiPicker';
import { PropertyCell } from './PropertyCell';

const DatabaseSurface = lazy(() =>
  import('./DatabaseSurface').then((m) => ({ default: m.DatabaseSurface }))
);

const PEEK_PROP_TYPES: Array<{ type: PropertyType; label: string; icon: React.ReactNode }> = [
  { type: 'text', label: 'Text', icon: <Type className="h-3.5 w-3.5" /> },
  { type: 'number', label: 'Number', icon: <Hash className="h-3.5 w-3.5" /> },
  { type: 'select', label: 'Select', icon: <Tag className="h-3.5 w-3.5" /> },
  { type: 'multiSelect', label: 'Multi-select', icon: <ListChecks className="h-3.5 w-3.5" /> },
  { type: 'status', label: 'Status', icon: <Kanban className="h-3.5 w-3.5" /> },
  { type: 'date', label: 'Date', icon: <Calendar className="h-3.5 w-3.5" /> },
  { type: 'checkbox', label: 'Checkbox', icon: <CheckSquare className="h-3.5 w-3.5" /> },
  { type: 'url', label: 'URL', icon: <Link2 className="h-3.5 w-3.5" /> },
  { type: 'email', label: 'Email', icon: <Mail className="h-3.5 w-3.5" /> },
  { type: 'phone', label: 'Phone', icon: <Phone className="h-3.5 w-3.5" /> },
  { type: 'formula', label: 'Formula', icon: <Sigma className="h-3.5 w-3.5" /> },
  { type: 'relation', label: 'Relation', icon: <Link2 className="h-3.5 w-3.5" /> },
  { type: 'rollup', label: 'Rollup', icon: <Sigma className="h-3.5 w-3.5" /> },
  { type: 'createdTime', label: 'Created time', icon: <Clock className="h-3.5 w-3.5" /> },
  { type: 'lastEditedTime', label: 'Last edited', icon: <Clock className="h-3.5 w-3.5" /> },
];

interface SidePeekDrawerProps {
  findTrigger?: number;
  findReplaceTrigger?: number;
}

export const SidePeekDrawer: React.FC<SidePeekDrawerProps> = ({
  findTrigger = 0,
  findReplaceTrigger = 0,
}) => {
  const {
    workspace,
    workspaceResetEpoch,
    sidePeekPageId,
    setSidePeekPageId,
    selectPage,
    updatePage,
    updateDatabaseRowValue,
    addDatabaseColumn,
    updateDatabaseColumn,
    trashPage,
    showToast,
  } = useWorkspace();

  const [peekMode, setPeekMode] = useState<'side' | 'center'>('side');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [addPropOpen, setAddPropOpen] = useState(false);
  const [newPropName, setNewPropName] = useState('');
  const [newPropType, setNewPropType] = useState<PropertyType>('text');
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const titleRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setEmojiOpen(false);
    setCoverPickerOpen(false);
    setOptionsOpen(false);
    setAddPropOpen(false);
  }, [sidePeekPageId]);

  useEffect(() => {
    if (!emojiOpen && !coverPickerOpen && !optionsOpen && !addPropOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setEmojiOpen(false);
        setCoverPickerOpen(false);
        setOptionsOpen(false);
        setAddPropOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [emojiOpen, coverPickerOpen, optionsOpen, addPropOpen]);

  const peekPage = sidePeekPageId ? workspace.pages[sidePeekPageId] : undefined;
  const peekDb = peekPage?.databaseId ? workspace.databases[peekPage.databaseId] : null;
  const activeSiblingRowIds = useMemo(() => {
    if (!peekDb) return [];
    const activeRows = peekDb.rowIds
      .map((id) => workspace.pages[id])
      .filter((p): p is PageRecord => Boolean(p && p.trashedAt === null));
    const view =
      peekDb.views.find((v) => v.id === peekDb.activeViewId) ?? peekDb.views[0] ?? null;
    if (!view) return activeRows.map((r) => r.id);
    const filtered = applyFilters(
      activeRows,
      peekDb.columns,
      view.filters,
      undefined,
      workspace.pages,
      workspace.databases
    );
    return applySorts(filtered, peekDb.columns, view.sorts, workspace.pages, workspace.databases).map(
      (r) => r.id
    );
  }, [peekDb, workspace.pages, workspace.databases]);

  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    const syncHeight = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    syncHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [peekPage?.id, peekPage?.title, peekMode]);

  if (!sidePeekPageId) return null;
  const page = peekPage;
  if (!page || page.trashedAt !== null) return null;

  const db = peekDb;
  const currentRowIdx = activeSiblingRowIds.indexOf(page.id);
  const prevRowId = currentRowIdx > 0 ? activeSiblingRowIds[currentRowIdx - 1] : null;
  const nextRowId =
    currentRowIdx >= 0 && currentRowIdx < activeSiblingRowIds.length - 1
      ? activeSiblingRowIds[currentRowIdx + 1]
      : null;

  const handleUploadCoverFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const assetUri = await saveAssetBlob(file);
      updatePage(page.id, { cover: { type: 'image', value: assetUri, positionY: 50 } });
      setCoverPickerOpen(false);
    } catch {
      showToast('Failed to save cover image locally');
    }
  };

  const handleAddProperty = () => {
    if (!db || !newPropName.trim()) return;
    addDatabaseColumn(db.id, newPropName.trim(), newPropType);
    setNewPropName('');
    setAddPropOpen(false);
  };

  return (
    <div
      className={`fixed inset-0 z-40 flex bg-black/20 dark:bg-black/45 ${
        peekMode === 'center' ? 'items-center justify-center p-4 sm:p-8' : 'justify-end'
      }`}
      onClick={() => setSidePeekPageId(null)}
    >
      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        onChange={handleUploadCoverFile}
        className="hidden"
      />
      <aside
        aria-label={peekMode === 'center' ? 'Page center-peek' : 'Page side-peek'}
        onClick={(e) => e.stopPropagation()}
        className={`relative flex flex-col border-[var(--border)] bg-[var(--background)] notion-popover transition-all ${
          peekMode === 'center'
            ? 'h-[88vh] w-full max-w-[820px] rounded-xl border shadow-2xl overflow-hidden'
            : 'h-full w-full max-w-[580px] border-l'
        }`}
      >
        {/* Top bar */}
        <div className="relative flex h-11 shrink-0 items-center justify-between border-b border-[var(--border)] px-3">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Close peek"
              onClick={() => setSidePeekPageId(null)}
              className="flex h-7 w-7 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <ChevronsRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Open as full page"
              title="Open in full page"
              onClick={() => selectPage(page.id)}
              className="flex h-7 w-7 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={peekMode === 'side' ? 'Switch to center peek' : 'Switch to side peek'}
              title={peekMode === 'side' ? 'Center peek' : 'Side peek'}
              onClick={() => setPeekMode((m) => (m === 'side' ? 'center' : 'side'))}
              className="hidden sm:flex h-7 w-7 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              {peekMode === 'side' ? (
                <Expand className="h-3.5 w-3.5" />
              ) : (
                <Columns2 className="h-3.5 w-3.5" />
              )}
            </button>

            {db && activeSiblingRowIds.length > 1 && (
              <>
                <div className="mx-1 h-4 w-px bg-[var(--border)]" />
                <button
                  type="button"
                  disabled={!prevRowId}
                  aria-label="Previous item"
                  onClick={() => prevRowId && setSidePeekPageId(prevRowId)}
                  className="flex h-7 w-7 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] disabled:opacity-30"
                >
                  <ChevronUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={!nextRowId}
                  aria-label="Next item"
                  onClick={() => nextRowId && setSidePeekPageId(nextRowId)}
                  className="flex h-7 w-7 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] disabled:opacity-30"
                >
                  <ChevronDown className="h-4 w-4" />
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-1">
            {page.locked && (
              <button
                type="button"
                title="Page is locked — click to unlock"
                onClick={() => updatePage(page.id, { locked: false })}
                className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface-hover)]/70 px-2 py-0.5 text-[11px] font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              >
                <Lock className="h-3 w-3" />
                <span>Locked</span>
              </button>
            )}
            {!page.locked && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setCoverPickerOpen((v) => !v)}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span>{page.cover ? 'Change cover' : 'Add cover'}</span>
                </button>
                {coverPickerOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      onClick={() => setCoverPickerOpen(false)}
                    />
                    <div className="absolute right-0 top-8 z-40 w-72 rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] p-2.5 text-xs notion-popover">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="font-medium text-[var(--foreground)]">Page cover</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => coverInputRef.current?.click()}
                            className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                          >
                            <Upload className="h-3 w-3" />
                            <span>Upload</span>
                          </button>
                          {page.cover && (
                            <button
                              type="button"
                              onClick={() => {
                                updatePage(page.id, { cover: null });
                                setCoverPickerOpen(false);
                              }}
                              className="rounded px-1.5 py-0.5 text-[11px] text-[var(--muted-foreground)] hover:text-[#D44C47]"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {COVER_PRESETS.map((preset) => (
                          <button
                            key={preset.value}
                            type="button"
                            onClick={() => {
                              updatePage(page.id, {
                                cover: { type: preset.type, value: preset.value, positionY: 50 },
                              });
                              setCoverPickerOpen(false);
                            }}
                            className="h-10 overflow-hidden rounded border border-[var(--border)] hover:ring-2 hover:ring-[var(--accent)]"
                          >
                            {preset.type === 'image' ? (
                              <AssetImage
                                src={preset.value}
                                alt="Cover preset"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="h-full w-full" style={{ background: preset.value }} />
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
            {!page.locked && (
              <button
                type="button"
                aria-label="Move item to trash"
                onClick={() => trashPage(page.id)}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[#FDEBEC] hover:text-[#D44C47] dark:hover:bg-[#3A2222]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Item options"
              onClick={() => setOptionsOpen((v) => !v)}
              className="flex h-7 w-7 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </div>

          {optionsOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setOptionsOpen(false)} />
              <PageOptionsPopover page={page} onClose={() => setOptionsOpen(false)} />
            </>
          )}
        </div>

        {/* Scrollable Sheet */}
        <div className="flex-1 overflow-y-auto overscroll-contain">
          {page.cover && (
            <div className="h-36 w-full overflow-hidden border-b border-[var(--border)]/60">
              {page.cover.type === 'image' ? (
                <AssetImage
                  src={page.cover.value}
                  alt={page.title || 'Page cover'}
                  style={{ objectPosition: `center ${page.cover.positionY ?? 50}%` }}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="h-full w-full" style={{ background: page.cover.value }} />
              )}
            </div>
          )}

          <div className="px-8 pb-24 pt-6">
            {/* Icon + Title */}
            <div className="relative mb-4">
              <button
                type="button"
                disabled={page.locked}
                aria-label="Change item icon"
                onClick={() => setEmojiOpen((v) => !v)}
                className="mb-2 flex h-12 w-12 items-center justify-center rounded-lg text-3xl hover:bg-[var(--surface-hover)] disabled:cursor-default"
              >
                <PageIcon icon={page.icon} className="h-9 w-9 text-3xl" />
              </button>
              {emojiOpen && !page.locked && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setEmojiOpen(false)} />
                  <div className="absolute left-0 top-13 z-30">
                    <EmojiPicker
                      allowCustomUpload
                      title="Page icon"
                      onSelect={(em) => {
                        updatePage(page.id, { icon: em });
                        setEmojiOpen(false);
                      }}
                      onRemove={() => {
                        updatePage(page.id, { icon: '' });
                        setEmojiOpen(false);
                      }}
                      onClose={() => setEmojiOpen(false)}
                    />
                  </div>
                </>
              )}

              <textarea
                ref={titleRef}
                rows={1}
                value={page.title}
                disabled={page.locked}
                onChange={(e) => updatePage(page.id, { title: e.target.value.replace(/\n/g, '') })}
                placeholder="Untitled"
                className="w-full resize-none overflow-hidden bg-transparent text-[26px] font-bold leading-snug tracking-tight text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/40 focus:outline-none"
              />
            </div>

            {/* Database Property Table */}
            {db && (
              <div className="mb-6 space-y-1 border-b border-[var(--border)] pb-5">
                {db.columns
                  .filter((c) => c.type !== 'title')
                  .map((col) => {
                    const formulaResult =
                      col.type === 'formula' ? evaluateFormulaColumn(page, col, db.columns) : null;
                    const cellValue = formulaResult
                      ? formulaResult.value
                      : getRowCellValue(page, col, db.columns, workspace.pages, workspace.databases);
                    return (
                      <div key={col.id} className="flex items-center gap-3 py-1">
                        <div className="w-36 shrink-0 truncate text-[13px] text-[var(--muted-foreground)]">
                          {col.name}
                        </div>
                        <div className="min-w-0 flex-1">
                          <PropertyCell
                            column={col}
                            value={cellValue}
                            formulaError={formulaResult?.error}
                            align="left"
                            readOnly={page.locked}
                            allPages={workspace.pages}
                            allDatabases={workspace.databases}
                            onOpenLinkedPage={setSidePeekPageId}
                            onChange={(next) => updateDatabaseRowValue(page.id, col.id, next)}
                            onAddOption={(opt) =>
                              updateDatabaseColumn(db.id, col.id, {
                                options: [...(col.options ?? []), opt],
                              })
                            }
                          />
                        </div>
                      </div>
                    );
                  })}

                {!page.locked && (
                  <div className="pt-2">
                    {addPropOpen ? (
                      <div className="mt-1 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-2.5 text-xs space-y-2">
                        <input
                          type="text"
                          autoFocus
                          value={newPropName}
                          onChange={(e) => setNewPropName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              setAddPropOpen(false);
                              setNewPropName('');
                            } else if (e.key === 'Enter') {
                              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                              e.preventDefault();
                              handleAddProperty();
                            }
                          }}
                          placeholder="Property name..."
                          className="w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                        />
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
                          {PEEK_PROP_TYPES.map((pt) => (
                            <button
                              key={pt.type}
                              type="button"
                              onClick={() => setNewPropType(pt.type)}
                              className={`flex items-center gap-1.5 rounded px-2 py-1 text-[11px] ${
                                newPropType === pt.type
                                  ? 'bg-[var(--accent)]/15 text-[var(--accent)] font-medium'
                                  : 'text-[var(--foreground)] hover:bg-[var(--surface-hover)]'
                              }`}
                            >
                              {pt.icon}
                              <span>{pt.label}</span>
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setAddPropOpen(false);
                              setNewPropName('');
                            }}
                            className="rounded px-2 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={handleAddProperty}
                            className="rounded bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-white"
                          >
                            Add property
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setAddPropOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-[12.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add a property</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Rich-Text Body */}
            <div>
              <EditorBridgeProvider
                renderInlineDatabase={(dbId) => (
                  <Suspense
                    fallback={
                      <div className="my-4 h-24 rounded-lg border border-[var(--border)] bg-[var(--surface-hover)]/30" />
                    }
                  >
                    <DatabaseSurface databaseId={dbId} inline />
                  </Suspense>
                )}
              >
                <NotionEditor
                  key={`${page.id}-${workspaceResetEpoch}`}
                  pageId={page.id}
                  content={page.content}
                  readOnly={page.locked}
                  fontStyle={page.fontStyle}
                  smallText={page.smallText}
                  findTrigger={findTrigger}
                  findReplaceTrigger={findReplaceTrigger}
                  onChange={(nextDoc) => updatePage(page.id, { content: nextDoc })}
                />
              </EditorBridgeProvider>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
