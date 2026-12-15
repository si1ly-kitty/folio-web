import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { ModalDialog } from '../common/ModalDialog';

interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

interface ShortcutGroup {
  title: string;
  items: Array<{ label: string; keys: string[] }>;
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Navigation & Workspace',
    items: [
      { label: 'Quick switcher & commands', keys: ['Ctrl/⌘', 'K'] },
      { label: 'Quick Capture & Scratchpad', keys: ['Alt', 'N'] },
      { label: 'CSS Snippets & Custom Commands', keys: ['Ctrl/⌘', 'Shift', 'E'] },
      { label: 'Commands only in switcher', keys: ['>'] },
      { label: "Today's Daily Note", keys: ['Ctrl/⌘', 'Shift', 'D'] },
      { label: 'Global Task Hub', keys: ['Ctrl/⌘', 'Shift', 'T'] },
      { label: 'Flashcards Study (SM-2)', keys: ['Ctrl/⌘', 'Shift', 'F'] },
      { label: 'Focus / Zen Writing Mode', keys: ['Ctrl/⌘', 'Shift', 'Z'] },
      { label: 'Local Knowledge Graph', keys: ['Ctrl/⌘', 'Shift', 'G'] },
      { label: 'Toggle sidebar', keys: ['Ctrl/⌘', '\\'] },
      { label: 'Navigate back / forward', keys: ['Alt', '← / →'] },
      { label: 'Toggle dark / light mode', keys: ['Ctrl/⌘', 'Shift', 'L'] },
      { label: 'Keyboard shortcuts', keys: ['Ctrl/⌘', '/'] },
      { label: 'Save workspace immediately', keys: ['Ctrl/⌘', 'S'] },
    ],
  },
  {
    title: 'Block Editor',
    items: [
      { label: 'Slash command menu', keys: ['/'] },
      { label: 'Create nested sub-page', keys: ['/page'] },
      { label: 'Live Section Transclusion', keys: ['/embed'] },
      { label: 'Local Audio Voice Note', keys: ['/voice'] },
      { label: 'Local PDF Viewer & Quote', keys: ['/pdf'] },
      { label: 'Math Equation (KaTeX)', keys: ['/math'] },
      { label: 'Mermaid Diagram', keys: ['/mermaid'] },
      { label: 'Synced Block', keys: ['/synced'] },
      { label: 'Live Database Dashboard', keys: ['/dashboard'] },
      { label: 'Action Macro Button', keys: ['/button'] },
      { label: 'Link or create page', keys: ['[['] },
      { label: 'Insert toggle block', keys: ['>>', 'Space'] },
      { label: 'Find in page / database', keys: ['Ctrl/⌘', 'F'] },
      { label: 'Find & replace in page', keys: ['Ctrl/⌘', 'H'] },
      { label: 'Undo / Redo', keys: ['Ctrl/⌘', 'Z'] },
    ],
  },
  {
    title: 'Markdown Shortcuts',
    items: [
      { label: 'Headings 1 – 3', keys: ['#', 'Space'] },
      { label: 'Bulleted / numbered list', keys: ['-', 'Space'] },
      { label: 'To-do checkbox', keys: ['[]', 'Space'] },
      { label: 'Blockquote', keys: ['>', 'Space'] },
      { label: 'Code block', keys: ['```'] },
      { label: 'Bold / Italic / Code', keys: ['Ctrl/⌘', 'B / I / E'] },
    ],
  },
  {
    title: 'Databases & Views',
    items: [
      { label: 'Filter database rows', keys: ['Ctrl/⌘', 'F'] },
      { label: 'Open row in Side-Peek', keys: ['Click row'] },
      { label: 'Close drawer or menu', keys: ['Esc'] },
      { label: 'Formula column expression', keys: ['prop("…")'] },
    ],
  },
];

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  open,
  onClose,
}) => {
  if (!open) return null;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Keyboard shortcuts"
      className="w-full max-w-[680px] overflow-hidden rounded-xl bg-[var(--popover-bg)] notion-popover"
    >
      <div className="flex max-h-[82vh] flex-col">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-[var(--muted-foreground)]" />
            <h2 className="text-[14.5px] font-semibold text-[var(--foreground)]">
              Keyboard shortcuts
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close shortcuts"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-5 overflow-y-auto p-5 sm:grid-cols-2">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2">
              <h3 className="text-[11.5px] font-semibold tracking-tight text-[var(--muted-foreground)]">
                {group.title}
              </h3>
              <div className="divide-y divide-[var(--border)]/60 rounded-lg border border-[var(--border)] bg-[var(--background)]">
                {group.items.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-[12.5px]"
                  >
                    <span className="text-[var(--foreground)]">{item.label}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {item.keys.map((k) => (
                        <kbd
                          key={k}
                          className="rounded border border-[var(--border-strong)] bg-[var(--sidebar-bg)] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[var(--foreground)]"
                        >
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--sidebar-bg)] px-5 py-2.5 text-[11px] text-[var(--muted-foreground)]">
          <span>100% local &amp; offline — zero cloud telemetry</span>
          <span>Press Esc to close</span>
        </div>
      </div>
    </ModalDialog>
  );
};
