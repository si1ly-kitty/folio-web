import type {
  DatabaseColumn,
  DatabaseSchema,
  NotionColor,
  PageRecord,
  PivotAggregationType,
} from '../types';
import { getRowCellValue } from './databaseEngine';

export interface PivotCell {
  value: number;
  count: number;
  rowIds: string[];
}

export interface PivotTableResult {
  rowLabels: string[];
  colLabels: string[];
  /** matrix[rowIndex][colIndex] */
  matrix: PivotCell[][];
  rowTotals: number[];
  colTotals: number[];
  grandTotal: number;
  maxCellValue: number;
  minCellValue: number;
}

function normalizeBucketLabels(
  row: PageRecord,
  column: DatabaseColumn | undefined,
  allColumns: DatabaseColumn[],
  allPages?: Record<string, PageRecord>,
  allDatabases?: Record<string, DatabaseSchema>
): string[] {
  if (!column) return ['All'];
  const val = getRowCellValue(row, column, allColumns, allPages, allDatabases);
  if (column.type === 'checkbox') {
    return [val === true ? 'Checked' : 'Unchecked'];
  }
  if (Array.isArray(val)) {
    const cleaned = val
      .map((item) =>
        column.type === 'relation' ? allPages?.[String(item)]?.title || String(item) : String(item)
      )
      .map((s) => s.trim())
      .filter(Boolean);
    return cleaned.length > 0 ? cleaned : ['(Empty)'];
  }
  if (val === null || val === undefined || String(val).trim() === '') {
    return ['(Empty)'];
  }
  return [String(val).trim()];
}

function getNumericMetric(
  row: PageRecord,
  metricCol: DatabaseColumn | undefined,
  allColumns: DatabaseColumn[],
  allPages?: Record<string, PageRecord>,
  allDatabases?: Record<string, DatabaseSchema>
): number | null {
  if (!metricCol) return 1;
  const val = getRowCellValue(row, metricCol, allColumns, allPages, allDatabases);
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'string' && val.trim() !== '') {
    const num = Number(val);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function aggregateNums(nums: number[], count: number, agg: PivotAggregationType): number {
  if (agg === 'count') return count;
  if (nums.length === 0) return 0;
  if (agg === 'sum') return Math.round(nums.reduce((a, b) => a + b, 0) * 100) / 100;
  if (agg === 'avg') return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
  if (agg === 'min') return Math.min(...nums);
  if (agg === 'max') return Math.max(...nums);
  return count;
}

function orderedLabels(seen: Set<string>, col: DatabaseColumn | undefined): string[] {
  const result: string[] = [];
  if (col?.options) {
    for (const opt of col.options) {
      if (seen.has(opt.name)) {
        result.push(opt.name);
        seen.delete(opt.name);
      }
    }
  }
  const rest = Array.from(seen).sort((a, b) => {
    if (a === '(Empty)') return 1;
    if (b === '(Empty)') return -1;
    return a.localeCompare(b);
  });
  return [...result, ...rest];
}

export function computePivotTable(
  rows: PageRecord[],
  rowColumn: DatabaseColumn | undefined,
  colColumn: DatabaseColumn | undefined,
  metricColumn: DatabaseColumn | undefined,
  aggregation: PivotAggregationType,
  allColumns: DatabaseColumn[],
  allPages?: Record<string, PageRecord>,
  allDatabases?: Record<string, DatabaseSchema>
): PivotTableResult {
  const rowBucketSeen = new Set<string>();
  const colBucketSeen = new Set<string>();

  const cellNums = new Map<string, number[]>();
  const cellRowIds = new Map<string, string[]>();

  for (const row of rows) {
    const rLabels = normalizeBucketLabels(row, rowColumn, allColumns, allPages, allDatabases);
    const cLabels = normalizeBucketLabels(row, colColumn, allColumns, allPages, allDatabases);
    const metricVal = getNumericMetric(row, metricColumn, allColumns, allPages, allDatabases);

    for (const rl of rLabels) {
      rowBucketSeen.add(rl);
      for (const cl of cLabels) {
        colBucketSeen.add(cl);
        const key = `${rl}\u0000${cl}`;
        const ids = cellRowIds.get(key) ?? [];
        ids.push(row.id);
        cellRowIds.set(key, ids);

        if (metricVal !== null) {
          const arr = cellNums.get(key) ?? [];
          arr.push(metricVal);
          cellNums.set(key, arr);
        }
      }
    }
  }

  const rowLabels = orderedLabels(rowBucketSeen, rowColumn);
  const colLabels = orderedLabels(colBucketSeen, colColumn);

  const matrix: PivotCell[][] = [];
  let maxCellValue = 0;
  let minCellValue = Infinity;

  for (let ri = 0; ri < rowLabels.length; ri++) {
    const rLabel = rowLabels[ri];
    const rowCells: PivotCell[] = [];
    for (let ci = 0; ci < colLabels.length; ci++) {
      const cLabel = colLabels[ci];
      const key = `${rLabel}\u0000${cLabel}`;
      const ids = cellRowIds.get(key) ?? [];
      const nums = cellNums.get(key) ?? [];
      const value = ids.length === 0 ? 0 : aggregateNums(nums, ids.length, aggregation);
      if (ids.length > 0) {
        if (value > maxCellValue) maxCellValue = value;
        if (value < minCellValue) minCellValue = value;
      }
      rowCells.push({ value, count: ids.length, rowIds: ids });
    }
    matrix.push(rowCells);
  }

  if (minCellValue === Infinity) minCellValue = 0;

  const rowTotals = rowLabels.map((_, ri) => {
    const allIds = new Set<string>();
    const nums: number[] = [];
    for (let ci = 0; ci < colLabels.length; ci++) {
      const key = `${rowLabels[ri]}\u0000${colLabels[ci]}`;
      for (const id of cellRowIds.get(key) ?? []) allIds.add(id);
      nums.push(...(cellNums.get(key) ?? []));
    }
    if (aggregation === 'count') {
      return matrix[ri].reduce((acc, c) => acc + c.count, 0);
    }
    return aggregateNums(nums, allIds.size, aggregation);
  });

  const colTotals = colLabels.map((_, ci) => {
    const allIds = new Set<string>();
    const nums: number[] = [];
    for (let ri = 0; ri < rowLabels.length; ri++) {
      const key = `${rowLabels[ri]}\u0000${colLabels[ci]}`;
      for (const id of cellRowIds.get(key) ?? []) allIds.add(id);
      nums.push(...(cellNums.get(key) ?? []));
    }
    if (aggregation === 'count') {
      return matrix.reduce((acc, r) => acc + (r[ci]?.count ?? 0), 0);
    }
    return aggregateNums(nums, allIds.size, aggregation);
  });

  const allMetricNums: number[] = [];
  for (const row of rows) {
    const num = getNumericMetric(row, metricColumn, allColumns, allPages, allDatabases);
    if (num !== null) allMetricNums.push(num);
  }
  const grandTotal =
    aggregation === 'count'
      ? rows.length
      : aggregateNums(allMetricNums, rows.length, aggregation);

  return {
    rowLabels,
    colLabels,
    matrix,
    rowTotals,
    colTotals,
    grandTotal,
    maxCellValue,
    minCellValue,
  };
}

const SERIES_PALETTE: NotionColor[] = [
  'blue',
  'purple',
  'green',
  'orange',
  'pink',
  'yellow',
  'red',
  'brown',
  'gray',
];

export interface MultiSeriesDefinition {
  key: string;
  label: string;
  color: NotionColor;
}

export interface MultiSeriesBucket {
  groupLabel: string;
  total: number;
  values: Record<string, number>;
}

export interface MultiSeriesChartResult {
  series: MultiSeriesDefinition[];
  buckets: MultiSeriesBucket[];
  maxTotal: number;
  maxSingleSeriesValue: number;
}

export function computeMultiSeriesChart(
  rows: PageRecord[],
  groupColumn: DatabaseColumn | undefined,
  seriesColumn: DatabaseColumn | undefined,
  metricColumn: DatabaseColumn | undefined,
  metricAgg: 'count' | 'sum' | 'avg',
  allColumns: DatabaseColumn[],
  allPages?: Record<string, PageRecord>,
  allDatabases?: Record<string, DatabaseSchema>
): MultiSeriesChartResult {
  const pivot = computePivotTable(
    rows,
    groupColumn,
    seriesColumn,
    metricColumn,
    metricAgg,
    allColumns,
    allPages,
    allDatabases
  );

  const series: MultiSeriesDefinition[] = pivot.colLabels.map((label, idx) => {
    const matchedOpt = seriesColumn?.options?.find((o) => o.name === label);
    return {
      key: label,
      label,
      color: matchedOpt?.color ?? SERIES_PALETTE[idx % SERIES_PALETTE.length],
    };
  });

  let maxTotal = 0;
  let maxSingleSeriesValue = 0;

  const buckets: MultiSeriesBucket[] = pivot.rowLabels.map((groupLabel, ri) => {
    const values: Record<string, number> = {};
    let total = 0;
    for (let ci = 0; ci < series.length; ci++) {
      const val = pivot.matrix[ri][ci]?.value ?? 0;
      values[series[ci].key] = val;
      total += val;
      if (val > maxSingleSeriesValue) maxSingleSeriesValue = val;
    }
    total = Math.round(total * 100) / 100;
    if (total > maxTotal) maxTotal = total;
    return { groupLabel, total, values };
  });

  return {
    series,
    buckets,
    maxTotal: Math.max(1, maxTotal),
    maxSingleSeriesValue: Math.max(1, maxSingleSeriesValue),
  };
}

export interface SchemaGraphNode {
  databaseId: string;
  title: string;
  hostPageId: string | null;
  icon: string;
  rowCount: number;
  columns: Array<{
    id: string;
    name: string;
    type: DatabaseColumn['type'];
    relationDatabaseId?: string;
    rollupRelationColumnId?: string;
    rollupAggregation?: string;
  }>;
  x: number;
  y: number;
}

export interface SchemaGraphEdge {
  id: string;
  fromDatabaseId: string;
  toDatabaseId: string;
  fromColumnName: string;
  kind: 'relation' | 'rollup';
  label: string;
}

export interface DatabaseSchemaGraph {
  nodes: SchemaGraphNode[];
  edges: SchemaGraphEdge[];
}

export function buildDatabaseSchemaGraph(
  databases: Record<string, DatabaseSchema>,
  pages: Record<string, PageRecord>
): DatabaseSchemaGraph {
  const dbList = Object.values(databases);
  const hostByDbId = new Map<string, PageRecord>();

  for (const page of Object.values(pages)) {
    if (page.trashedAt !== null) continue;
    if (page.kind === 'database' && typeof page.dbValues._linkedDatabaseId === 'string') {
      hostByDbId.set(page.dbValues._linkedDatabaseId, page);
    }
  }

  const colsPerRow = Math.max(1, Math.min(3, Math.ceil(Math.sqrt(dbList.length))));
  const nodes: SchemaGraphNode[] = dbList.map((db, idx) => {
    const host = hostByDbId.get(db.id);
    const liveRowCount = db.rowIds.filter(
      (id) => pages[id] && pages[id].trashedAt === null
    ).length;
    const col = idx % colsPerRow;
    const row = Math.floor(idx / colsPerRow);

    return {
      databaseId: db.id,
      title: db.title || 'Untitled Database',
      hostPageId: host?.id ?? null,
      icon: host?.icon || '🗂️',
      rowCount: liveRowCount,
      columns: db.columns.map((c) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        relationDatabaseId: c.relationDatabaseId,
        rollupRelationColumnId: c.rollupRelationColumnId,
        rollupAggregation: c.rollupAggregation,
      })),
      x: 44 + col * 460,
      y: 44 + row * 310,
    };
  });

  const edges: SchemaGraphEdge[] = [];
  for (const db of dbList) {
    for (const col of db.columns) {
      if (col.type === 'relation' && col.relationDatabaseId && databases[col.relationDatabaseId]) {
        edges.push({
          id: `rel-${db.id}-${col.id}`,
          fromDatabaseId: db.id,
          toDatabaseId: col.relationDatabaseId,
          fromColumnName: col.name,
          kind: 'relation',
          label: `${col.name} → ${databases[col.relationDatabaseId].title}`,
        });
      }
      if (col.type === 'rollup' && col.rollupRelationColumnId) {
        const relCol = db.columns.find((c) => c.id === col.rollupRelationColumnId);
        if (relCol?.relationDatabaseId && databases[relCol.relationDatabaseId]) {
          edges.push({
            id: `rollup-${db.id}-${col.id}`,
            fromDatabaseId: db.id,
            toDatabaseId: relCol.relationDatabaseId,
            fromColumnName: col.name,
            kind: 'rollup',
            label: `${col.name} (${col.rollupAggregation ?? 'count'})`,
          });
        }
      }
    }
  }

  return { nodes, edges };
}
