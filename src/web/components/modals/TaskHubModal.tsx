import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Circle,
  ExternalLink,
  ListChecks,
  Repeat,
  Search,
  X,
} from 'lucide-react';
import { collectWorkspaceTasks, formatLocalIsoDate } from '../../core/taskHubEngine';
import { useWorkspace } from '../../store/WorkspaceContext';
import { ModalDialog } from '../common/ModalDialog';

interface TaskHubModalProps {
  open: boolean;
  onClose: () => void;
}

type TaskFilterTab = 'open' | 'due' | 'recurring' | 'completed' | 'all';

export const TaskHubModal: React.FC<TaskHubModalProps> = ({ open, onClose }) => {
  const { workspace, selectPage, toggleWorkspaceTask } = useWorkspace();
  const [tab, setTab] = useState<TaskFilterTab>('open');
  const [query, setQuery] = useState('');

  const allTasks = useMemo(
    () => (open ? collectWorkspaceTasks(workspace.pages) : []),
    [open, workspace.pages]
  );

  const todayIso = useMemo(() => formatLocalIsoDate(new Date()), []);

  const counts = useMemo(() => {
    let openCount = 0;
    let dueCount = 0;
    let recurringCount = 0;
    let completedCount = 0;
    for (const t of allTasks) {
      if (t.checked) completedCount += 1;
      else openCount += 1;
      if (!t.checked && t.dueDate) dueCount += 1;
      if (t.recurrence) recurringCount += 1;
    }
    return { openCount, dueCount, recurringCount, completedCount, total: allTasks.length };
  }, [allTasks]);

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allTasks
      .filter((t) => {
        if (tab === 'open' && t.checked) return false;
        if (tab === 'due' && (t.checked || !t.dueDate)) return false;
        if (tab === 'recurring' && !t.recurrence) return false;
        if (tab === 'completed' && !t.checked) return false;
        if (!q) return true;
        return (
          t.text.toLowerCase().includes(q) ||
          t.pageTitle.toLowerCase().includes(q) ||
          t.tags.some((tag) => tag.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (a.checked !== b.checked) return a.checked ? 1 : -1;
        if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (a.dueDate) return -1;
        if (b.dueDate) return 1;
        return b.updatedAt - a.updatedAt;
      });
  }, [allTasks, query, tab]);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Global Task Hub"
      alignTop
      className="w-[min(700px,94vw)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] p-0 text-[var(--foreground)] shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-center gap-2">
          <ListChecks className="h-4 w-4 text-[var(--accent)]" />
          <h2 className="text-sm font-semibold">Global Task Hub</h2>
          <span className="rounded bg-[var(--sidebar-bg)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--muted-foreground)]">
            {counts.openCount} open · {counts.completedCount} done
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Global Task Hub"
          className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--sidebar-bg)]/40 px-4 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ['open', `Open (${counts.openCount})`],
              ['due', `Scheduled (${counts.dueCount})`],
              ['recurring', `Recurring (${counts.recurringCount})`],
              ['completed', `Completed (${counts.completedCount})`],
              ['all', `All (${counts.total})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                tab === id
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1">
          <Search className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter tasks or #tags..."
            className="w-40 bg-transparent text-xs text-[var(--foreground)] focus:outline-none"
          />
        </div>
      </div>

      {/* Task List */}
      <div className="max-h-[58vh] divide-y divide-[var(--border)]/60 overflow-y-auto px-4 py-1">
        {filteredTasks.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium text-[var(--foreground)]">No tasks in this view</p>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              Add to-do checkboxes on any page. Use <code className="rounded bg-[var(--sidebar-bg)] px-1">@2026-12-21</code> for due dates and{' '}
              <code className="rounded bg-[var(--sidebar-bg)] px-1">@daily</code> / <code className="rounded bg-[var(--sidebar-bg)] px-1">@weekly</code> /{' '}
              <code className="rounded bg-[var(--sidebar-bg)] px-1">@monthly</code> for recurring tasks.
            </p>
          </div>
        ) : (
          filteredTasks.map((task) => {
            const isOverdue = !task.checked && task.dueDate !== null && task.dueDate < todayIso;
            return (
              <div
                key={task.id}
                className="group flex items-start justify-between gap-3 py-2.5"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <button
                    type="button"
                    aria-label={task.checked ? `Mark "${task.text}" incomplete` : `Complete "${task.text}"`}
                    onClick={() => toggleWorkspaceTask(task.pageId, task.taskIndex, !task.checked, false)}
                    className="mt-0.5 shrink-0 text-[var(--muted-foreground)] hover:text-[var(--accent)]"
                  >
                    {task.checked ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Circle className="h-4 w-4" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-[13px] leading-snug ${
                        task.checked
                          ? 'line-through text-[var(--muted-foreground)]'
                          : 'text-[var(--foreground)]'
                      }`}
                    >
                      {task.text}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          selectPage(task.pageId);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 rounded bg-[var(--sidebar-bg)] px-1.5 py-0.5 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                      >
                        <span>{task.pageIcon}</span>
                        <span className="max-w-[160px] truncate">{task.pageTitle}</span>
                        <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                      </button>
                      {task.dueDate && (
                        <span
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10.5px] ${
                            isOverdue
                              ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                              : 'bg-blue-500/12 text-blue-700 dark:text-blue-300'
                          }`}
                        >
                          <Calendar className="h-2.5 w-2.5" />
                          {task.dueDate}
                        </span>
                      )}
                      {task.recurrence && (
                        <span className="inline-flex items-center gap-1 rounded bg-purple-500/12 px-1.5 py-0.5 text-[10.5px] font-medium text-purple-700 dark:text-purple-300">
                          <Repeat className="h-2.5 w-2.5" />
                          {task.recurrence}
                        </span>
                      )}
                      {task.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded bg-[var(--surface-hover)] px-1.5 py-0.5 text-[10.5px] text-[var(--muted-foreground)]"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {!task.checked && task.recurrence && (
                  <button
                    type="button"
                    onClick={() => toggleWorkspaceTask(task.pageId, task.taskIndex, true, true)}
                    className="shrink-0 inline-flex items-center gap-1 rounded-md border border-purple-500/30 bg-purple-500/10 px-2 py-1 text-[11px] font-medium text-purple-700 hover:bg-purple-500/20 dark:text-purple-300"
                    title="Complete this occurrence and advance due date to next cycle"
                  >
                    <Repeat className="h-3 w-3" />
                    Done &amp; Next
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--sidebar-bg)]/30 px-4 py-2 text-[11px] text-[var(--muted-foreground)]">
        <span>Synced live with every page checklist in your offline workspace</span>
        <span className="font-mono">Ctrl+Shift+T</span>
      </div>
    </ModalDialog>
  );
};
