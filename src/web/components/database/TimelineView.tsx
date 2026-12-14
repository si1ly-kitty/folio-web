import React, { useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, GitBranch, Plus, X } from 'lucide-react';
import type { DatabaseColumn, DatabaseSchema, DatabaseView, PageRecord } from '../../types';
import {
  computeTimelineItems,
  formatUtcMsToIso,
  getRowCellValue,
} from '../../core/databaseEngine';
import { NOTION_COLORS } from '../../core/palette';
import { PageIcon } from '../common/EmojiPicker';

interface TimelineViewProps {
  db: DatabaseSchema;
  view: DatabaseView;
  rows: PageRecord[];
  dateColumn: DatabaseColumn | undefined;
  endDateColumn: DatabaseColumn | undefined;
  readOnly?: boolean;
  onOpenRow: (rowId: string) => void;
  onUpdateRowDate: (rowId: string, columnId: string, nextIso: string) => void;
  onUpdateDependencies?: (rowId: string, blockedByRowIds: string[]) => void;
  onAddDateColumn: () => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_COL_WIDTH = 34;

export const TimelineView: React.FC<TimelineViewProps> = ({
  db,
  rows,
  dateColumn,
  endDateColumn,
  readOnly = false,
  onOpenRow,
  onUpdateRowDate,
  onUpdateDependencies,
  onAddDateColumn,
}) => {
  const [depPickerRowId, setDepPickerRowId] = useState<string | null>(null);
  const model = useMemo(
    () => computeTimelineItems(rows, dateColumn, endDateColumn, db.columns),
    [rows, dateColumn, endDateColumn, db.columns]
  );

  const barGeometry = useMemo(() => {
    const map = new Map<string, { left: number; right: number; centerY: number }>();
    model.items.forEach((item, idx) => {
      const startOffset = (item.startMs - model.minMs) / DAY_MS;
      const barLeft = startOffset * DAY_COL_WIDTH + 3;
      const barWidth = Math.max(DAY_COL_WIDTH * 1.4, item.durationDays * DAY_COL_WIDTH - 6);
      map.set(item.row.id, {
        left: barLeft,
        right: barLeft + barWidth,
        centerY: idx * 40 + 20,
      });
    });
    return map;
  }, [model]);

  const dependencyPaths = useMemo(() => {
    const paths: Array<{ id: string; d: string }> = [];
    for (const item of model.items) {
      const targetGeo = barGeometry.get(item.row.id);
      if (!targetGeo || !item.row.blockedByRowIds?.length) continue;
      for (const predId of item.row.blockedByRowIds) {
        const srcGeo = barGeometry.get(predId);
        if (!srcGeo) continue;
        const x1 = srcGeo.right;
        const y1 = srcGeo.centerY;
        const x2 = targetGeo.left;
        const y2 = targetGeo.centerY;
        const dx = Math.max(24, Math.abs(x2 - x1) * 0.45);
        const d =
          x2 >= x1 + 8
            ? `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2 - 2} ${y2}`
            : `M ${x1} ${y1} C ${x1 + 26} ${y1}, ${x1 + 26} ${(y1 + y2) / 2}, ${(x1 + x2) / 2} ${
                (y1 + y2) / 2
              } S ${x2 - 26} ${y2}, ${x2 - 2} ${y2}`;
        paths.push({ id: `${predId}->${item.row.id}`, d });
      }
    }
    return paths;
  }, [barGeometry, model.items]);

  const statusCol = useMemo(
    () => db.columns.find((c) => c.type === 'status' || c.type === 'select'),
    [db.columns]
  );

  const days = useMemo(() => {
    const arr: Array<{
      ms: number;
      iso: string;
      dayNum: number;
      monthLabel: string;
      isMonthStart: boolean;
      isWeekend: boolean;
      isToday: boolean;
    }> = [];
    for (let i = 0; i < model.totalDays; i += 1) {
      const ms = model.minMs + i * DAY_MS;
      const d = new Date(ms);
      const dayOfWeek = d.getUTCDay();
      arr.push({
        ms,
        iso: formatUtcMsToIso(ms),
        dayNum: d.getUTCDate(),
        monthLabel: d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
        isMonthStart: i === 0 || d.getUTCDate() === 1,
        isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
        isToday: ms === model.todayMs,
      });
    }
    return arr;
  }, [model]);

  const canEditDate = Boolean(!readOnly && dateColumn && dateColumn.type === 'date');
  const todayOffsetDays = (model.todayMs - model.minMs) / DAY_MS;
  const showTodayLine = todayOffsetDays >= 0 && todayOffsetDays <= model.totalDays;
  const gridWidth = model.totalDays * DAY_COL_WIDTH;

  if (!dateColumn) {
    return (
      <div className="mt-4 flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border)] py-12 text-center">
        <Calendar className="mb-2 h-7 w-7 text-[var(--muted-foreground)]/60" />
        <p className="text-sm font-medium text-[var(--foreground)]">No Date property yet</p>
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">
          Add a Date property to plot items on the offline Timeline.
        </p>
        {!readOnly && (
          <button
            type="button"
            onClick={onAddDateColumn}
            className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Date property</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-3">
      <div className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--background)]">
        <div className="flex min-w-max">
          {/* Sticky Left Item Labels Column */}
          <div className="sticky left-0 z-20 w-[220px] shrink-0 border-r border-[var(--border)] bg-[var(--background)]">
            <div className="flex h-11 items-center justify-between border-b border-[var(--border)] bg-[var(--sidebar-bg)] px-3 text-[11.5px] font-medium text-[var(--muted-foreground)]">
              <span>Item</span>
              <span className="font-mono text-[10.5px] tabular-nums">{model.items.length}</span>
            </div>
            {model.items.length === 0 ? (
              <div className="px-3 py-6 text-xs text-[var(--muted-foreground)]">
                No scheduled items
              </div>
            ) : (
              model.items.map((item) => {
                const deps = item.row.blockedByRowIds ?? [];
                const isDepOpen = depPickerRowId === item.row.id;
                return (
                  <div
                    key={`tl-label-${item.row.id}`}
                    className="group/tlrow relative flex h-10 w-full items-center gap-1.5 border-b border-[var(--border)]/60 px-2.5 text-left text-[12.5px] text-[var(--foreground)] last:border-b-0 hover:bg-[var(--surface-hover)]/60"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenRow(item.row.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <PageIcon icon={item.row.icon} className="h-3.5 w-3.5 shrink-0 text-sm" />
                      <span className="min-w-0 flex-1 truncate font-medium">
                        {item.row.title || 'Untitled'}
                      </span>
                    </button>
                    {!readOnly && onUpdateDependencies && (
                      <button
                        type="button"
                        title={
                          deps.length > 0
                            ? `Blocked by ${deps.length} item${deps.length === 1 ? '' : 's'}`
                            : 'Link dependency'
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          setDepPickerRowId((cur) => (cur === item.row.id ? null : item.row.id));
                        }}
                        className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[10px] transition-opacity ${
                          deps.length > 0
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 opacity-100'
                            : 'text-[var(--muted-foreground)] opacity-0 group-hover/tlrow:opacity-100 hover:bg-[var(--surface-hover)]'
                        }`}
                      >
                        <GitBranch className="h-3 w-3" />
                        {deps.length > 0 && <span>{deps.length}</span>}
                      </button>
                    )}
                    {isDepOpen && onUpdateDependencies && (
                      <div className="absolute left-2 top-9 z-40 w-56 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-2 text-xs shadow-lg">
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
                            Blocked by (Dependencies)
                          </span>
                          <button
                            type="button"
                            onClick={() => setDepPickerRowId(null)}
                            className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                        <div className="max-h-40 space-y-0.5 overflow-y-auto">
                          {model.items
                            .filter((cand) => cand.row.id !== item.row.id)
                            .map((cand) => {
                              const checked = deps.includes(cand.row.id);
                              return (
                                <label
                                  key={cand.row.id}
                                  className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 hover:bg-[var(--surface-hover)]"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      const next = checked
                                        ? deps.filter((id) => id !== cand.row.id)
                                        : [...deps, cand.row.id];
                                      onUpdateDependencies(item.row.id, next);
                                    }}
                                    className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
                                  />
                                  <span className="truncate text-[var(--foreground)]">
                                    {cand.row.title || 'Untitled'}
                                  </span>
                                </label>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Scrollable Timeline Grid */}
          <div className="relative" style={{ width: gridWidth }}>
            {/* Day Header */}
            <div className="flex h-11 border-b border-[var(--border)] bg-[var(--sidebar-bg)]">
              {days.map((d) => (
                <div
                  key={d.iso}
                  style={{ width: DAY_COL_WIDTH }}
                  className={`flex shrink-0 flex-col items-center justify-center border-r border-[var(--border)]/45 text-[10.5px] tabular-nums ${
                    d.isToday
                      ? 'bg-[var(--accent)]/12 font-semibold text-[var(--accent)]'
                      : d.isWeekend
                      ? 'bg-[var(--surface-hover)]/50 text-[var(--muted-foreground)]/70'
                      : 'text-[var(--muted-foreground)]'
                  }`}
                >
                  <span className="text-[9px] uppercase tracking-wider leading-none opacity-80">
                    {d.isMonthStart ? d.monthLabel : '\u00A0'}
                  </span>
                  <span className="mt-0.5 leading-none">{d.dayNum}</span>
                </div>
              ))}
            </div>

            {/* Rows & Bars */}
            <div className="relative">
              {/* Vertical day stripes */}
              <div className="pointer-events-none absolute inset-0 flex">
                {days.map((d) => (
                  <div
                    key={`stripe-${d.iso}`}
                    style={{ width: DAY_COL_WIDTH }}
                    className={`h-full shrink-0 border-r border-[var(--border)]/35 ${
                      d.isWeekend ? 'bg-[var(--sidebar-bg)]/35' : ''
                    }`}
                  />
                ))}
              </div>

              {/* Today vertical indicator */}
              {showTodayLine && (
                <div
                  aria-hidden="true"
                  style={{ left: todayOffsetDays * DAY_COL_WIDTH + DAY_COL_WIDTH / 2 }}
                  className="pointer-events-none absolute bottom-0 top-0 z-10 w-[1.5px] bg-[#E03E3E]/80"
                />
              )}

              {/* Dependency Arrow SVG Overlay */}
              {dependencyPaths.length > 0 && (
                <svg
                  aria-hidden="true"
                  width={gridWidth}
                  height={Math.max(40, model.items.length * 40)}
                  className="pointer-events-none absolute inset-0 z-10 overflow-visible"
                >
                  <defs>
                    <marker
                      id="folio-timeline-dep-arrow"
                      markerWidth="8"
                      markerHeight="6"
                      refX="7"
                      refY="3"
                      orient="auto"
                    >
                      <polygon points="0 0, 8 3, 0 6" fill="#D9730D" />
                    </marker>
                  </defs>
                  {dependencyPaths.map((p) => (
                    <path
                      key={p.id}
                      d={p.d}
                      fill="none"
                      stroke="#D9730D"
                      strokeWidth="1.75"
                      strokeOpacity="0.82"
                      strokeDasharray="4 2"
                      markerEnd="url(#folio-timeline-dep-arrow)"
                    />
                  ))}
                </svg>
              )}

              {model.items.length === 0 ? (
                <div className="flex h-16 items-center px-4 text-xs text-[var(--muted-foreground)]">
                  Set a {dateColumn.name} on any row to display it on the timeline.
                </div>
              ) : (
                model.items.map((item) => {
                  const startOffset = (item.startMs - model.minMs) / DAY_MS;
                  const barLeft = startOffset * DAY_COL_WIDTH + 3;
                  const barWidth = Math.max(DAY_COL_WIDTH * 1.4, item.durationDays * DAY_COL_WIDTH - 6);
                  const statusVal = statusCol ? getRowCellValue(item.row, statusCol, db.columns) : null;
                  const matchedOpt = statusCol?.options?.find((o) => o.name === statusVal);
                  const colorStyle = NOTION_COLORS[matchedOpt?.color ?? 'blue'];

                  return (
                    <div
                      key={`tl-bar-${item.row.id}`}
                      className="relative flex h-10 items-center border-b border-[var(--border)]/60 last:border-b-0"
                    >
                      <div
                        style={{ left: barLeft, width: barWidth }}
                        className={`group/bar absolute flex h-7 items-center gap-1 rounded-md border border-black/10 px-2 text-[11.5px] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)] transition-shadow hover:shadow-md dark:border-white/15 ${colorStyle.pillClass}`}
                      >
                        {canEditDate && (
                          <button
                            type="button"
                            aria-label={`Shift ${item.row.title} 1 day earlier`}
                            title="Shift -1 day"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateRowDate(
                                item.row.id,
                                dateColumn.id,
                                formatUtcMsToIso(item.startMs - DAY_MS)
                              );
                            }}
                            className="hidden h-4 w-4 shrink-0 items-center justify-center rounded bg-black/10 hover:bg-black/20 group-hover/bar:inline-flex dark:bg-white/15"
                          >
                            <ChevronLeft className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenRow(item.row.id)}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          <span className="truncate">{item.row.title || 'Untitled'}</span>
                          <span className="ml-auto shrink-0 font-mono text-[10px] opacity-75">
                            {item.durationDays}d
                          </span>
                        </button>
                        {canEditDate && (
                          <button
                            type="button"
                            aria-label={`Shift ${item.row.title} 1 day later`}
                            title="Shift +1 day"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateRowDate(
                                item.row.id,
                                dateColumn.id,
                                formatUtcMsToIso(item.startMs + DAY_MS)
                              );
                            }}
                            className="hidden h-4 w-4 shrink-0 items-center justify-center rounded bg-black/10 hover:bg-black/20 group-hover/bar:inline-flex dark:bg-white/15"
                          >
                            <ChevronRight className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Unscheduled Items Tray */}
      {model.unscheduled.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--sidebar-bg)]/50 px-3 py-2 text-xs">
          <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
            Unscheduled ({model.unscheduled.length}):
          </span>
          {model.unscheduled.map((row) => (
            <div
              key={`unsched-${row.id}`}
              className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 text-[11.5px]"
            >
              <button
                type="button"
                onClick={() => onOpenRow(row.id)}
                className="inline-flex items-center gap-1 text-[var(--foreground)] hover:underline"
              >
                <PageIcon icon={row.icon} className="h-3 w-3 text-xs" />
                <span className="max-w-[140px] truncate">{row.title || 'Untitled'}</span>
              </button>
              {canEditDate && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateRowDate(row.id, dateColumn.id, formatUtcMsToIso(model.todayMs))
                  }
                  className="ml-1 rounded bg-[var(--accent)]/12 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/20"
                >
                  Today
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
