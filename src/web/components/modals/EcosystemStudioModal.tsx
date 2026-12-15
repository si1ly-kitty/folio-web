import React, { useState } from 'react';
import {
  Code2,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { ModalDialog } from '../common/ModalDialog';
import { useWorkspace } from '../../store/WorkspaceContext';
import { normalizeCommandSlug, sanitizeCustomCss } from '../../core/snippetSandbox';

interface EcosystemStudioModalProps {
  open: boolean;
  initialTab?: 'css' | 'commands';
  onClose: () => void;
}

export const EcosystemStudioModal: React.FC<EcosystemStudioModalProps> = ({
  open,
  initialTab = 'css',
  onClose,
}) => {
  const {
    workspace,
    addCssSnippet,
    updateCssSnippet,
    deleteCssSnippet,
    resetStarterCssSnippets,
    addCustomCommand,
    deleteCustomCommand,
  } = useWorkspace();

  const [tab, setTab] = useState<'css' | 'commands'>(initialTab);

  // New CSS snippet form
  const [newSnippetName, setNewSnippetName] = useState('');
  const [newSnippetCss, setNewSnippetCss] = useState('');
  const [selectedSnippetId, setSelectedSnippetId] = useState<string | null>(null);

  // New custom slash command form
  const [cmdSlug, setCmdSlug] = useState('');
  const [cmdTitle, setCmdTitle] = useState('');
  const [cmdIcon, setCmdIcon] = useState('⚡');
  const [cmdDescription, setCmdDescription] = useState('');
  const [cmdMarkdown, setCmdMarkdown] = useState('## Section\n- [ ] First action item');

  const snippets = workspace.cssSnippets ?? [];
  const commands = workspace.customCommands ?? [];

  const activeSnippet =
    snippets.find((s) => s.id === selectedSnippetId) ?? snippets[0] ?? null;

  const handleAddSnippet = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSnippetName.trim()) return;
    const id = addCssSnippet({
      name: newSnippetName.trim(),
      description: 'Custom local CSS snippet',
      enabled: true,
      css:
        newSnippetCss.trim() ||
        '/* Target editor or table elements safely */\n.ProseMirror {\n  font-size: 15px;\n}',
    });
    setSelectedSnippetId(id);
    setNewSnippetName('');
    setNewSnippetCss('');
  };

  const handleAddCommand = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmdTitle.trim() || !cmdMarkdown.trim()) return;
    addCustomCommand({
      command: normalizeCommandSlug(cmdSlug || cmdTitle),
      title: cmdTitle.trim(),
      description: cmdDescription.trim() || `Insert /${normalizeCommandSlug(cmdSlug || cmdTitle)} template`,
      icon: cmdIcon.trim() || '⚡',
      markdown: cmdMarkdown,
    });
    setCmdSlug('');
    setCmdTitle('');
    setCmdDescription('');
    setCmdMarkdown('## Section\n- [ ] First action item');
  };

  const sanitizedPreview = activeSnippet ? sanitizeCustomCss(activeSnippet.css) : '';
  const hasBlockedRules =
    activeSnippet !== null &&
    activeSnippet.css.trim() !== '' &&
    sanitizedPreview !== activeSnippet.css.trim();

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Snippets and Custom Slash Commands"
      className="w-full max-w-[780px]"
    >
      <div className="flex max-h-[88vh] flex-col overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] notion-popover">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-[14.5px] font-semibold text-[var(--foreground)]">
              Snippets &amp; Custom Slash Commands
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close Snippets Studio"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Extensibility Studio"
          className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-5 py-2.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'css'}
            onClick={() => setTab('css')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'css'
                ? 'bg-[var(--surface-hover)] text-[var(--foreground)]'
                : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }`}
          >
            <Code2 className="h-3.5 w-3.5 text-[var(--accent)]" />
            CSS Snippets Sandbox ({snippets.filter((s) => s.enabled).length}/{snippets.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'commands'}
            onClick={() => setTab('commands')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'commands'
                ? 'bg-[var(--surface-hover)] text-[var(--foreground)]'
                : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }`}
          >
            <Terminal className="h-3.5 w-3.5 text-emerald-500" />
            Custom Slash Commands ({commands.length})
          </button>
          <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-[var(--muted-foreground)]">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            Sanitized · 100% Local
          </span>
        </div>

        {tab === 'css' ? (
          <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-12">
            {/* Snippet list + add form */}
            <div className="space-y-3 md:col-span-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--foreground)]">
                  Saved Snippets
                </span>
                <button
                  type="button"
                  onClick={resetStarterCssSnippets}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                >
                  <RotateCcw className="h-3 w-3" />
                  Restore Starters
                </button>
              </div>

              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {snippets.map((snippet) => {
                  const selected = activeSnippet?.id === snippet.id;
                  return (
                    <div
                      key={snippet.id}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--surface-hover)]'
                          : 'border-[var(--border)] hover:bg-[var(--surface-hover)]/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedSnippetId(snippet.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-xs font-medium text-[var(--foreground)]">
                          {snippet.name}
                        </div>
                        {snippet.description && (
                          <div className="truncate text-[10px] text-[var(--muted-foreground)]">
                            {snippet.description}
                          </div>
                        )}
                      </button>
                      <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px]">
                        <input
                          type="checkbox"
                          aria-label={`Enable CSS snippet ${snippet.name}`}
                          checked={snippet.enabled}
                          onChange={(e) =>
                            updateCssSnippet(snippet.id, { enabled: e.target.checked })
                          }
                          className="h-3.5 w-3.5 accent-[var(--accent)]"
                        />
                      </label>
                      <button
                        type="button"
                        aria-label={`Delete CSS snippet ${snippet.name}`}
                        onClick={() => deleteCssSnippet(snippet.id)}
                        className="rounded p-1 text-[var(--muted-foreground)] hover:bg-red-500/10 hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={handleAddSnippet}
                className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--sidebar-bg)] p-3"
              >
                <div className="text-[11px] font-semibold text-[var(--foreground)]">
                  New CSS Snippet
                </div>
                <input
                  type="text"
                  aria-label="New snippet name"
                  value={newSnippetName}
                  onChange={(e) => setNewSnippetName(e.target.value)}
                  placeholder="e.g. Wide Code Blocks"
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-1.5 text-xs text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  disabled={!newSnippetName.trim()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create Snippet
                </button>
              </form>
            </div>

            {/* Active CSS snippet editor */}
            <div className="space-y-2.5 md:col-span-7">
              {activeSnippet ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      aria-label="Snippet title"
                      value={activeSnippet.name}
                      onChange={(e) =>
                        updateCssSnippet(activeSnippet.id, { name: e.target.value })
                      }
                      className="flex-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-xs font-semibold text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateCssSnippet(activeSnippet.id, { enabled: !activeSnippet.enabled })
                      }
                      className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                        activeSnippet.enabled
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'border border-[var(--border)] text-[var(--muted-foreground)]'
                      }`}
                    >
                      {activeSnippet.enabled ? 'Active' : 'Disabled'}
                    </button>
                  </div>

                  <label htmlFor="folio-css-snippet-editor" className="sr-only">
                    CSS snippet rules
                  </label>
                  <textarea
                    id="folio-css-snippet-editor"
                    rows={11}
                    value={activeSnippet.css}
                    onChange={(e) =>
                      updateCssSnippet(activeSnippet.id, { css: e.target.value })
                    }
                    spellCheck={false}
                    className="w-full resize-none rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 font-mono text-xs leading-relaxed text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
                  />

                  <div className="rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] px-3 py-2 text-[11px] text-[var(--muted-foreground)]">
                    {hasBlockedRules ? (
                      <span className="text-amber-600 dark:text-amber-400">
                        Sandbox notice: external <code className="font-mono">@import</code>,{' '}
                        <code className="font-mono">url(...)</code>, and script-capable directives
                        are automatically stripped before applying.
                      </span>
                    ) : (
                      <span>
                        CSS is strictly sanitized (blocks external <code className="font-mono">@import</code> and{' '}
                        <code className="font-mono">url()</code>) and applied locally via a safe{' '}
                        <code className="font-mono">&lt;style&gt;</code> text node.
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-[var(--border)] text-xs text-[var(--muted-foreground)]">
                  Create a snippet on the left to customize Folio&apos;s styling locally.
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-12">
            {/* Existing Custom Commands */}
            <div className="space-y-2.5 md:col-span-6">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--foreground)]">
                  Active Slash Commands
                </span>
                <span className="text-[11px] text-[var(--muted-foreground)]">
                  Type <code className="font-mono">/</code> in any page
                </span>
              </div>

              <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                {commands.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[var(--border)] p-6 text-center text-xs text-[var(--muted-foreground)]">
                    No custom slash commands yet. Create one on the right.
                  </div>
                ) : (
                  commands.map((cmd) => (
                    <div
                      key={cmd.id}
                      className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm">{cmd.icon}</span>
                            <span className="text-xs font-semibold text-[var(--foreground)]">
                              {cmd.title}
                            </span>
                            <code className="rounded bg-[var(--surface-hover)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent)]">
                              /{cmd.command}
                            </code>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                            {cmd.description}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label={`Delete command /${cmd.command}`}
                          onClick={() => deleteCustomCommand(cmd.id)}
                          className="rounded p-1 text-[var(--muted-foreground)] hover:bg-red-500/10 hover:text-red-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <pre className="mt-2 max-h-20 overflow-hidden rounded bg-[var(--sidebar-bg)] p-2 font-mono text-[10px] text-[var(--muted-foreground)]">
                        {cmd.markdown}
                      </pre>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* New Custom Command Form */}
            <form
              onSubmit={handleAddCommand}
              className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--sidebar-bg)] p-4 md:col-span-6"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--foreground)]">
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                Create Custom Slash Command
              </div>

              <div className="grid grid-cols-4 gap-2">
                <div className="col-span-1">
                  <label className="mb-1 block text-[11px] text-[var(--muted-foreground)]">
                    Icon
                  </label>
                  <input
                    type="text"
                    aria-label="Command icon"
                    value={cmdIcon}
                    onChange={(e) => setCmdIcon(e.target.value)}
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-center text-xs text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div className="col-span-3">
                  <label className="mb-1 block text-[11px] text-[var(--muted-foreground)]">
                    Title
                  </label>
                  <input
                    type="text"
                    aria-label="Command title"
                    value={cmdTitle}
                    onChange={(e) => setCmdTitle(e.target.value)}
                    placeholder="e.g. Daily Standup"
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-1.5 text-xs text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--muted-foreground)]">
                    Trigger Keyword
                  </label>
                  <div className="flex items-center rounded-md border border-[var(--border)] bg-[var(--background)] px-2">
                    <span className="font-mono text-xs text-[var(--muted-foreground)]">/</span>
                    <input
                      type="text"
                      aria-label="Command trigger keyword"
                      value={cmdSlug}
                      onChange={(e) => setCmdSlug(e.target.value)}
                      placeholder="standup"
                      className="w-full bg-transparent px-1 py-1.5 font-mono text-xs text-[var(--foreground)] outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--muted-foreground)]">
                    Description
                  </label>
                  <input
                    type="text"
                    aria-label="Command description"
                    value={cmdDescription}
                    onChange={(e) => setCmdDescription(e.target.value)}
                    placeholder="Insert standup blocks"
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-1.5 text-xs text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[var(--muted-foreground)]">
                  Markdown Block Template
                </label>
                <textarea
                  rows={6}
                  aria-label="Command Markdown template"
                  value={cmdMarkdown}
                  onChange={(e) => setCmdMarkdown(e.target.value)}
                  className="w-full resize-none rounded-md border border-[var(--border)] bg-[var(--background)] p-2.5 font-mono text-xs leading-relaxed text-[var(--foreground)] outline-none focus:border-[var(--accent)]"
                />
              </div>

              <button
                type="submit"
                disabled={!cmdTitle.trim() || !cmdMarkdown.trim()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
              >
                <Plus className="h-3.5 w-3.5" />
                Save Slash Command
              </button>
            </form>
          </div>
        )}
      </div>
    </ModalDialog>
  );
};
