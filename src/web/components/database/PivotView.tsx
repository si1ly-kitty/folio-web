import React, { useMemo, useState } from 'react';
import { Grid3X3 } from 'lucide-react';
import type {
  DatabaseSchema,
  DatabaseView,
  PageRecord,
  PivotAggregationType,
} from '../../types';
import { computePivotTable } from '../../core/pivotEngine';
import { useWorkspace } from '../../store/WorkspaceContext';

interface PivotViewProps {
  schema: DatabaseSchema;
  view: DatabaseView;
  rows: PageRecord[];
  onOpenRow: (rowId: string) => void;
}

const AGG_LABELS: Record<PivotAggregationType, string> = {
  count: 'Count',
  sum: 'Sum',
  avg: 'Average',
  min: 'Min',
  max: 'Max',
};

export const PivotView: React.FC<PivotViewProps> = ({
  schema,
  view,
  rows,
  onOpenRow,
}) => {
  const { workspace, updateDatabaseView } = useWorkspace();
  const [selectedCell, setSelectedCell] = useState<{
    rowLabel: string;
    colLabel: string;
    rowIds: string[];
  } | null>(null);

  const categoricalCols = useMemo(
    () =>
      schema.columns.filter(
        (c) =>
          c.type === 'status' ||
          c.type === 'select' ||
          c.type === 'multiSelect' ||
          c.type === 'checkbox' ||
          c.type === 'relation' ||
          c.type === 'text'
      ),
    [schema.columns]
  );

  const numericCols = useMemo(
    () =>
      schema.columns.filter(
        (c) => c.type === 'number' || c.type === 'formula' || c.type === 'rollup'
      ),
    [schema.columns]
  );

  const rowCol =
    schema.columns.find((c) => c.id === view.pivotRowColumnId) ?? categoricalCols[0];
  const colCol =
    schema.columns.find((c) => c.id === view.pivotColColumnId) ??
    categoricalCols[1] ??
    categoricalCols[0];
  const metricCol =
    schema.columns.find((c) => c.id === view.pivotMetricColumnId) ?? numericCols[0];
  const agg: PivotAggregationType = view.pivotAggregation ?? (metricCol ? 'sum' : 'count');

  const pivot = useMemo(
    () =>
      computePivotTable(
        rows,
        rowCol,
        colCol,
        agg === 'count' ? undefined : metricCol,
        agg,
        schema.columns,
        workspace.pages,
        workspace.databases
      ),
    [rows, rowCol, colCol, metricCol, agg, schema.columns, workspace.pages, workspace.databases]
  );

  const getHeatBg = (val: number, count: number): string => {
    if (count === 0) return 'transparent';
    const denom = Math.max(1, pivot.maxCellValue - pivot.minCellValue);
    const ratio =
      pivot.maxCellValue === pivot.minCellValue
        ? 0.55
        : Math.max(0.08, Math.min(1, (val - pivot.minCellValue) / denom));
    return `color-mix(in srgb, var(--accent) ${Math.round(ratio * 24)}%, transparent)`;
  };

  return (
    <div className="space-y-4">
      {/* Pivot Config Bar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--sidebar-bg)] px-3 py-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--foreground)]">
          <Grid3X3 className="h-3.5 w-3.5 text-[var(--accent)]" />
          Pivot Table
        </span>

        <label className="inline-flex items-center gap-1.5 text-[var(--muted-foreground)]">
          <span>Rows</span>
          <select
            aria-label="Pivot row property"
            value={rowCol?.id ?? ''}
            onChange={(e) =>
              updateDatabaseView(schema.id, view.id, { pivotRowColumnId: e.target.value })
            }
            className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] outline-none"
          >
            {categoricalCols.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="inline-flex items-center gap-1.5 text-[var(--muted-foreground)]">
          <span>Columns</span>
          <select
            aria-label="Pivot column property"
            value={colCol?.id ?? ''}
            onChange={(e) =>
              updateDatabaseView(schema.id, view.id, { pivotColColumnId: e.target.value })
            }
            className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] outline-none"
          >
            {categoricalCols.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="inline-flex items-center gap-1.5 text-[var(--muted-foreground)]">
          <span>Aggregation</span>
          <select
            aria-label="Pivot aggregation"
            value={agg}
            onChange={(e) =>
              updateDatabaseView(schema.id, view.id, {
                pivotAggregation: e.target.value as PivotAggregationType,
              })
            }
            className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] outline-none"
          >
            {(Object.keys(AGG_LABELS) as PivotAggregationType[]).map((k) => (
              <option key={k} value={k}>
                {AGG_LABELS[k]}
              </option>
            ))}
          </select>
        </label>

        {agg !== 'count' && numericCols.length > 0 && (
          <label className="inline-flex items-center gap-1.5 text-[var(--muted-foreground)]">
            <span>Metric</span>
            <select
              aria-label="Pivot metric property"
              value={metricCol?.id ?? ''}
              onChange={(e) =>
                updateDatabaseView(schema.id, view.id, { pivotMetricColumnId: e.target.value })
              }
              className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] outline-none"
            >
              {numericCols.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <span className="ml-auto tabular-nums text-[11px] text-[var(--muted-foreground)]">
          {rows.length} rows · Grand {AGG_LABELS[agg]}: <strong className="text-[var(--foreground)]">{pivot.grandTotal}</strong>
        </span>
      </div>

      {/* 2D Matrix */}
      {pivot.rowLabels.length === 0 || pivot.colLabels.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--border)] py-12 text-center text-xs text-[var(--muted-foreground)]">
          No matching rows to summarize in this Pivot Table.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--background)]">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--sidebar-bg)] text-left text-[11px] font-semibold text-[var(--muted-foreground)]">
                <th className="sticky left-0 z-10 border-r border-[var(--border)] bg-[var(--sidebar-bg)] px-3 py-2">
                  {rowCol?.name ?? 'Row'} \ {colCol?.name ?? 'Column'}
                </th>
                {pivot.colLabels.map((cLabel) => (
                  <th
                    key={cLabel}
                    className="border-r border-[var(--border)] px-3 py-2 text-right font-semibold text-[var(--foreground)]"
                  >
                    {cLabel}
                  </th>
                ))}
                <th className="px-3 py-2 text-right font-semibold text-[var(--foreground)]">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {pivot.rowLabels.map((rLabel, ri) => (
                <tr
                  key={rLabel}
                  className="border-b border-[var(--border)]/70 last:border-b-0"
                >
                  <th
                    scope="row"
                    className="sticky left-0 z-10 border-r border-[var(--border)] bg-[var(--background)] px-3 py-2 text-left font-medium text-[var(--foreground)]"
                  >
                    {rLabel}
                  </th>
                  {pivot.colLabels.map((cLabel, ci) => {
                    const cell = pivot.matrix[ri][ci];
                    const isSelected =
                      selectedCell?.rowLabel === rLabel && selectedCell?.colLabel === cLabel;
                    return (
                      <td
                        key={cLabel}
                        className={`border-r border-[var(--border)]/70 p-0 text-right tabular-nums ${
                          isSelected ? 'ring-2 ring-inset ring-[var(--accent)]' : ''
                        }`}
                        style={{ backgroundColor: getHeatBg(cell.value, cell.count) }}
                      >
                        <button
                          type="button"
                          disabled={cell.count === 0}
                          onClick={() =>
                            setSelectedCell(
                              isSelected
                                ? null
                                : { rowLabel: rLabel, colLabel: cLabel, rowIds: cell.rowIds }
                            )
                          }
                          className="flex h-full w-full items-center justify-end gap-1.5 px-3 py-2 text-right transition-opacity hover:opacity-80 disabled:cursor-default disabled:opacity-40"
                          title={
                            cell.count > 0
                              ? `${rLabel} × ${cLabel}: ${cell.value} (${cell.count} rows)`
                              : 'No items'
                          }
                        >
                          <span className="font-semibold text-[var(--foreground)]">
                            {cell.count === 0 ? '—' : cell.value}
                          </span>
                          {cell.count > 0 && agg !== 'count' && (
                            <span className="text-[10px] text-[var(--muted-foreground)]">
                              ({cell.count})
                            </span>
                          )}
                        </button>
                      </td>
                    );
                  })}
                  <td className="bg-[var(--sidebar-bg)]/60 px-3 py-2 text-right font-semibold tabular-nums text-[var(--foreground)]">
                    {pivot.rowTotals[ri]}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-[var(--border)] bg-[var(--sidebar-bg)] font-semibold">
                <td className="sticky left-0 z-10 border-r border-[var(--border)] bg-[var(--sidebar-bg)] px-3 py-2 text-[var(--foreground)]">
                  Total ({AGG_LABELS[agg]})
                </td>
                {pivot.colTotals.map((total, ci) => (
                  <td
                    key={pivot.colLabels[ci]}
                    className="border-r border-[var(--border)] px-3 py-2 text-right tabular-nums text-[var(--foreground)]"
                  >
                    {total}
                  </td>
                ))}
                <td className="px-3 py-2 text-right tabular-nums text-[var(--accent)]">
                  {pivot.grandTotal}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* Selected Cell Drill-Down Strip */}
      {selectedCell && selectedCell.rowIds.length > 0 && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--sidebar-bg)] p-3">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--foreground)]">
              {selectedCell.rowLabel} × {selectedCell.colLabel} ({selectedCell.rowIds.length}{' '}
              {selectedCell.rowIds.length === 1 ? 'item' : 'items'})
            </span>
            <button
              type="button"
              onClick={() => setSelectedCell(null)}
              className="text-[11px] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              Clear selection
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {selectedCell.rowIds.map((rid) => {
              const row = workspace.pages[rid];
              if (!row) return null;
              return (
                <button
                  key={rid}
                  type="button"
                  onClick={() => onOpenRow(rid)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 text-xs text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                >
                  <span>{row.icon || '📄'}</span>
                  <span className="max-w-[200px] truncate">{row.title || 'Untitled'}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
