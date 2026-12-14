import React, { useMemo } from 'react';
import { Activity, Flame, FileText, ListChecks, Trophy, X } from 'lucide-react';
import { countWordsInDoc } from '../../core/markdownCodec';
import { buildActivityHeatmap, collectWorkspaceTasks } from '../../core/taskHubEngine';
import { useWorkspace } from '../../store/WorkspaceContext';
import { ModalDialog } from '../common/ModalDialog';

interface ActivityHeatmapModalProps {
  open: boolean;
  onClose: () => void;
}

const LEVEL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-[var(--surface-hover)]',
  1: 'bg-emerald-200 dark:bg-emerald-900/70',
  2: 'bg-emerald-400 dark:bg-emerald-700',
  3: 'bg-emerald-500 dark:bg-emerald-500',
  4: 'bg-emerald-600 dark:bg-emerald-400',
};

export const ActivityHeatmapModal: React.FC<ActivityHeatmapModalProps> = ({ open, onClose }) => {
  const { workspace } = useWorkspace();

  const stats = useMemo(() => {
    if (!open) return null;
    const heatmap = buildActivityHeatmap(workspace.pages, workspace.dailyActivity ?? {}, 112);
    const activePages = Object.values(workspace.pages).filter((p) => p.trashedAt === null);
    let totalWords = 0;
    for (const p of activePages) {
      totalWords += countWordsInDoc(p.content);
    }
    const tasks = collectWorkspaceTasks(workspace.pages);
    const completedTasks = tasks.filter((t) => t.checked).length;

    // Group into 16 columns of 7 days for GitHub-style calendar matrix
    const weeks: Array<typeof heatmap.days> = [];
    for (let i = 0; i < heatmap.days.length; i += 7) {
      weeks.push(heatmap.days.slice(i, i + 7));
    }

    return {
      heatmap,
      weeks,
      pageCount: activePages.length,
      totalWords,
      completedTasks,
      totalTasks: tasks.length,
    };
  }, [open, workspace.dailyActivity, workspace.pages]);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Local Activity Heatmap"
      className="w-[min(660px,94vw)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] p-0 text-[var(--foreground)] shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-emerald-500" />
          <h2 className="text-sm font-semibold">Local Writing Activity &amp; Streaks</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Activity Heatmap"
          className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {stats && (
        <div className="space-y-5 p-5">
          {/* KPI Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted-foreground)]">
                <Flame className="h-3.5 w-3.5 text-orange-500" />
                Current Streak
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums">
                {stats.heatmap.currentStreak}
                <span className="ml-1 text-xs font-normal text-[var(--muted-foreground)]">days</span>
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted-foreground)]">
                <Trophy className="h-3.5 w-3.5 text-amber-500" />
                Longest Streak
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums">
                {stats.heatmap.longestStreak}
                <span className="ml-1 text-xs font-normal text-[var(--muted-foreground)]">days</span>
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted-foreground)]">
                <FileText className="h-3.5 w-3.5 text-[var(--accent)]" />
                Total Words
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums">
                {stats.totalWords.toLocaleString()}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted-foreground)]">
                <ListChecks className="h-3.5 w-3.5 text-emerald-500" />
                Tasks Done
              </div>
              <div className="mt-1 text-xl font-bold tabular-nums">
                {stats.completedTasks}
                <span className="text-xs font-normal text-[var(--muted-foreground)]">
                  /{stats.totalTasks}
                </span>
              </div>
            </div>
          </div>

          {/* 16-Week Contribution Heatmap */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-4">
            <div className="mb-3 flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--foreground)]">
                Last 16 Weeks ({stats.heatmap.totalEvents} local edits across {stats.heatmap.activeDays} active days)
              </span>
              <span className="text-[11px] text-[var(--muted-foreground)]">
                {stats.pageCount} active items
              </span>
            </div>

            <div className="overflow-x-auto pb-1">
              <div className="inline-flex gap-1.5">
                {stats.weeks.map((week, wIdx) => (
                  <div key={`wk-${wIdx}`} className="flex flex-col gap-1.5">
                    {week.map((day) => (
                      <div
                        key={day.date}
                        title={`${day.date}: ${day.count} ${day.count === 1 ? 'edit' : 'edits'}`}
                        className={`h-3.5 w-3.5 rounded-[3px] transition-transform hover:scale-125 ${LEVEL_CLASSES[day.level]}`}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-3 flex items-center justify-end gap-1.5 text-[10.5px] text-[var(--muted-foreground)]">
              <span>Less</span>
              {([0, 1, 2, 3, 4] as const).map((lvl) => (
                <span
                  key={lvl}
                  className={`inline-block h-2.5 w-2.5 rounded-[2px] ${LEVEL_CLASSES[lvl]}`}
                />
              ))}
              <span>More</span>
            </div>
          </div>
        </div>
      )}
    </ModalDialog>
  );
};
