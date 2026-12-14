import React from 'react';
import {
  ClipboardCopy,
  Copy,
  Download,
  FileCode2,
  History,
  Lock,
  Monitor,
  Moon,
  Printer,
  Sun,
  Trash2,
} from 'lucide-react';
import type { PageFontStyle, PageRecord, ThemeMode } from '../../types';
import { exportPageToStandaloneHtml } from '../../core/htmlExporter';
import {
  countWordsInDoc,
  exportPageToMarkdown,
  extractPlainTextFromDoc,
} from '../../core/markdownCodec';
import { triggerFileDownload } from '../../core/storage';
import { useWorkspace } from '../../store/WorkspaceContext';

interface PageOptionsPopoverProps {
  page: PageRecord;
  onClose: () => void;
  onOpenHistory?: () => void;
}

const ToggleSwitch: React.FC<{ checked: boolean; onChange: (val: boolean) => void; label: string }> = ({
  checked,
  onChange,
  label,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors ${
      checked ? 'bg-[var(--accent)]' : 'bg-[#D3D1CB] dark:bg-[#4A4A48]'
    }`}
  >
    <span
      className={`inline-block h-[14px] w-[14px] rounded-full bg-white shadow transition-transform duration-150 ${
        checked ? 'translate-x-[16px]' : 'translate-x-[2px]'
      }`}
    />
  </button>
);

export const PageOptionsPopover: React.FC<PageOptionsPopoverProps> = ({
  page,
  onClose,
  onOpenHistory,
}) => {
  const { workspace, updatePage, duplicatePage, trashPage, setThemeMode, showToast } = useWorkspace();

  const plainText = page.kind !== 'database' ? extractPlainTextFromDoc(page.content) : '';
  const wordCount = countWordsInDoc(page.content);
  const charCount = plainText.length;
  const readMins = Math.max(1, Math.ceil(wordCount / 220));
  const editedTime = new Date(page.updatedAt).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const handleCopyMd = async () => {
    const md = exportPageToMarkdown(page);
    try {
      await navigator.clipboard.writeText(md);
      showToast('Copied page as Markdown');
    } catch {
      showToast('Could not access clipboard');
    }
    onClose();
  };

  const handleExportMd = async () => {
    const md = exportPageToMarkdown(page);
    const safeName = (page.title || 'Untitled').replace(/[<>:"/\\|?*]/g, '').trim() || 'Untitled';
    const ok = await triggerFileDownload(`${safeName}.md`, md, 'text/markdown;charset=utf-8');
    if (ok) showToast(`Exported "${safeName}.md"`);
    onClose();
  };

  const childPages = Object.values(workspace.pages).filter(
    (p) => p.parentId === page.id && p.trashedAt === null
  );
  const hasSubPages = childPages.length > 0;

  const handleExportHtml = async (includeSubPages: boolean) => {
    const html = exportPageToStandaloneHtml(page, {
      subPages: includeSubPages ? childPages : [],
      syncedBlocks: workspace.syncedBlocks,
      workspaceName: workspace.workspaceName,
    });
    const safeName = (page.title || 'Untitled').replace(/[<>:"/\\|?*]/g, '').trim() || 'Untitled';
    const suffix = includeSubPages ? '-site' : '';
    const ok = await triggerFileDownload(`${safeName}${suffix}.html`, html, 'text/html;charset=utf-8');
    if (ok) showToast(`Published "${safeName}${suffix}.html"`);
    onClose();
  };

  const handlePrint = () => {
    onClose();
    window.setTimeout(() => window.print(), 60);
  };

  return (
    <div
      role="dialog"
      aria-label="Page options"
      className="absolute right-3 top-11 z-50 w-[264px] rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] p-2.5 notion-popover text-[13px]"
    >
      {page.kind !== 'database' && (
        <>
          <div className="mb-1.5 px-1 text-[11px] font-medium text-[var(--muted-foreground)]">
            Style
          </div>
          <div className="mb-2.5 grid grid-cols-3 gap-1.5">
            {(
              [
                { id: 'default', label: 'Default', fontClass: 'font-sans-notion' },
                { id: 'serif', label: 'Serif', fontClass: 'font-serif-notion' },
                { id: 'mono', label: 'Mono', fontClass: 'font-mono-notion' },
              ] as Array<{ id: PageFontStyle; label: string; fontClass: string }>
            ).map((item) => {
              const active = page.fontStyle === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => updatePage(page.id, { fontStyle: item.id })}
                  className={`flex flex-col items-center rounded-md border py-2 transition-colors ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
                      : 'border-transparent hover:bg-[var(--surface-hover)] text-[var(--foreground)]'
                  }`}
                >
                  <span className={`text-[20px] leading-tight font-semibold ${item.fontClass}`}>Ag</span>
                  <span className="mt-0.5 text-[11px]">{item.label}</span>
                </button>
              );
            })}
          </div>
          <div className="my-2 border-t border-[var(--border)]" />
        </>
      )}

      {/* Page Switches */}
      <div className="space-y-1">
        {page.kind !== 'database' && (
          <>
            <div className="flex items-center justify-between rounded-md px-1.5 py-1.5 hover:bg-[var(--surface-hover)]/60">
              <span className="text-[var(--foreground)]">Small text</span>
              <ToggleSwitch
                label="Small text"
                checked={page.smallText}
                onChange={(val) => updatePage(page.id, { smallText: val })}
              />
            </div>
            <div className="flex items-center justify-between rounded-md px-1.5 py-1.5 hover:bg-[var(--surface-hover)]/60">
              <span className="text-[var(--foreground)]">Full width</span>
              <ToggleSwitch
                label="Full width"
                checked={page.fullWidth}
                onChange={(val) => updatePage(page.id, { fullWidth: val })}
              />
            </div>
          </>
        )}
        <div className="flex items-center justify-between rounded-md px-1.5 py-1.5 hover:bg-[var(--surface-hover)]/60">
          <div className="flex items-center gap-1.5 text-[var(--foreground)]">
            <Lock className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
            <span>Lock page</span>
          </div>
          <ToggleSwitch
            label="Lock page"
            checked={page.locked}
            onChange={(val) => {
              updatePage(page.id, { locked: val });
              showToast(val ? 'Page locked' : 'Page unlocked');
            }}
          />
        </div>
      </div>

      <div className="my-2 border-t border-[var(--border)]" />

      {/* Theme Appearance Switcher */}
      <div className="mb-1.5 px-1 text-[11px] font-medium text-[var(--muted-foreground)]">
        Appearance
      </div>
      <div className="mb-2 grid grid-cols-3 gap-1 rounded-lg bg-[var(--sidebar-bg)] p-1">
        {(
          [
            { id: 'auto', label: 'Auto', icon: <Monitor className="h-3.5 w-3.5" /> },
            { id: 'light', label: 'Light', icon: <Sun className="h-3.5 w-3.5" /> },
            { id: 'dark', label: 'Dark', icon: <Moon className="h-3.5 w-3.5" /> },
          ] as Array<{ id: ThemeMode; label: string; icon: React.ReactNode }>
        ).map((mode) => (
          <button
            key={mode.id}
            type="button"
            onClick={() => setThemeMode(mode.id)}
            className={`flex items-center justify-center gap-1 rounded-md py-1 text-xs font-medium transition-colors ${
              workspace.themeMode === mode.id
                ? 'bg-[var(--background)] text-[var(--foreground)] shadow-sm'
                : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }`}
          >
            {mode.icon}
            <span>{mode.label}</span>
          </button>
        ))}
      </div>

      <div className="my-2 border-t border-[var(--border)]" />

      {/* Page Actions */}
      <div className="space-y-0.5">
        {onOpenHistory && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenHistory();
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
          >
            <History className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
            <span>Version history</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            duplicatePage(page.id);
            onClose();
          }}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
        >
          <Copy className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
          <span>Duplicate</span>
        </button>
        {page.kind !== 'database' && (
          <>
            <button
              type="button"
              onClick={handleCopyMd}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <ClipboardCopy className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
              <span>Copy as Markdown</span>
            </button>
            <button
              type="button"
              onClick={handleExportMd}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <Download className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
              <span>Export Markdown</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportHtml(false)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <FileCode2 className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
              <span>Export self-contained HTML</span>
            </button>
            {hasSubPages && (
              <button
                type="button"
                onClick={() => void handleExportHtml(true)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
              >
                <FileCode2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Export HTML + sub-pages</span>
              </button>
            )}
          </>
        )}
        <button
          type="button"
          onClick={handlePrint}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
        >
          <Printer className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
          <span>Print / Save PDF</span>
        </button>
        <button
          type="button"
          onClick={() => {
            trashPage(page.id);
            onClose();
          }}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[#D44C47] hover:bg-[#FDEBEC] dark:hover:bg-[#3A2222]"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Move to Trash</span>
        </button>
      </div>

      {/* Quiet Footer Stats */}
      <div className="mt-2 border-t border-[var(--border)] px-1.5 pt-2 text-[11.5px] leading-relaxed text-[var(--muted-foreground)]">
        {page.kind !== 'database' && (
          <div className="tabular-nums">
            {wordCount.toLocaleString()} {wordCount === 1 ? 'word' : 'words'} ·{' '}
            {charCount.toLocaleString()} chars · {readMins} min read
          </div>
        )}
        <div className="tabular-nums">Last edited {editedTime}</div>
      </div>
    </div>
  );
};
