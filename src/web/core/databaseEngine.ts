import type {
  ColumnAggregation,
  DatabaseColumn,
  DatabaseFilter,
  DatabaseSchema,
  DatabaseSort,
  FilterOperator,
  NotionColor,
  PageRecord,
  PropertyOption,
  PropertyType,
  PropertyValue,
} from '../types';

import { evaluateFormulaColumn } from './formulaEngine';

function computeRollupValue(
  row: PageRecord,
  column: DatabaseColumn,
  allColumns?: DatabaseColumn[],
  allPages?: Record<string, PageRecord>,
  allDatabases?: Record<string, DatabaseSchema>
): PropertyValue {
  if (!column.rollupRelationColumnId || !allColumns || !allPages) return null;
  const relCol = allColumns.find((c) => c.id === column.rollupRelationColumnId);
  if (!relCol || relCol.type !== 'relation') return null;

  const rawLinked = row.dbValues[relCol.id];
  const linkedIds = Array.isArray(rawLinked)
    ? rawLinked.filter((id): id is string => typeof id === 'string')
    : typeof rawLinked === 'string' && rawLinked
    ? [rawLinked]
    : [];

  const linkedRows = linkedIds
    .map((id) => allPages[id])
    .filter((p): p is PageRecord => Boolean(p && p.trashedAt === null));

  const agg = column.rollupAggregation ?? 'count';
  if (agg === 'count') {
    return linkedRows.length;
  }

  const targetDb = relCol.relationDatabaseId ? allDatabases?.[relCol.relationDatabaseId] : undefined;
  const targetCol = targetDb?.columns.find((c) => c.id === column.rollupTargetColumnId);

  if (!targetCol) {
    if (agg === 'empty') return linkedRows.length === 0 ? 1 : 0;
    if (agg === 'notEmpty') return linkedRows.length;
    if (agg === 'none') return linkedRows.map((r) => r.title || 'Untitled').join(', ');
    return linkedRows.length;
  }

  const targetValues = linkedRows.map((lr) =>
    targetCol.type === 'rollup'
      ? null
      : getRowCellValue(lr, targetCol, targetDb?.columns, allPages, allDatabases)
  );

  if (agg === 'empty') {
    return targetValues.filter((v) => isEmptyValue(v)).length;
  }
  if (agg === 'notEmpty') {
    return targetValues.filter((v) => !isEmptyValue(v)).length;
  }
  if (agg === 'percentChecked') {
    if (linkedRows.length === 0) return 0;
    const checked = targetValues.filter((v) => v === true).length;
    return Math.round((checked / linkedRows.length) * 100);
  }
  if (agg === 'none') {
    const labels = Array.from(
      new Set(
        targetValues
          .map((v) => formatPropertyValue(v, targetCol, allPages))
          .filter((s) => s.trim().length > 0)
      )
    );
    return labels.join(', ');
  }

  const nums = targetValues
    .map((v) =>
      typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
    )
    .filter((n) => !Number.isNaN(n));

  if (nums.length === 0) return 0;
  if (agg === 'sum') return Math.round(nums.reduce((a, b) => a + b, 0) * 100) / 100;
  if (agg === 'avg') return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
  if (agg === 'min') return Math.min(...nums);
  if (agg === 'max') return Math.max(...nums);
  return linkedRows.length;
}

export function getRowCellValue(
  row: PageRecord,
  column: DatabaseColumn,
  allColumns?: DatabaseColumn[],
  allPages?: Record<string, PageRecord>,
  allDatabases?: Record<string, DatabaseSchema>
): PropertyValue {
  if (column.type === 'title') {
    return row.title;
  }
  if (column.type === 'createdTime') {
    return row.createdAt;
  }
  if (column.type === 'lastEditedTime') {
    return row.updatedAt;
  }
  if (column.type === 'formula') {
    return evaluateFormulaColumn(row, column, allColumns ?? [column]).value;
  }
  if (column.type === 'relation') {
    const val = row.dbValues[column.id];
    if (Array.isArray(val)) return val;
    if (typeof val === 'string' && val.trim()) return [val.trim()];
    return [];
  }
  if (column.type === 'rollup') {
    return computeRollupValue(row, column, allColumns, allPages, allDatabases);
  }
  const val = row.dbValues[column.id];
  return val === undefined ? null : val;
}

function toIsoDateOnly(val: PropertyValue): string {
  if (typeof val === 'number' && Number.isFinite(val)) {
    const d = new Date(val);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return trimmed.slice(0, 10);
    }
    return trimmed;
  }
  return '';
}

export function getAllowedOperatorsForType(type: PropertyType): FilterOperator[] {
  switch (type) {
    case 'checkbox':
      return ['isChecked', 'isUnchecked'];
    case 'number':
      return ['is', 'isNot', 'gt', 'lt', 'isEmpty', 'isNotEmpty'];
    case 'date':
    case 'createdTime':
    case 'lastEditedTime':
      return ['is', 'isNot', 'gt', 'lt', 'isEmpty', 'isNotEmpty'];
    case 'select':
    case 'status':
      return ['is', 'isNot', 'contains', 'notContains', 'isEmpty', 'isNotEmpty'];
    case 'multiSelect':
      return ['is', 'isNot', 'contains', 'notContains', 'isEmpty', 'isNotEmpty'];
    case 'relation':
      return ['contains', 'notContains', 'isEmpty', 'isNotEmpty'];
    case 'formula':
    case 'rollup':
      return ['contains', 'notContains', 'is', 'isNot', 'gt', 'lt', 'isEmpty', 'isNotEmpty'];
    default:
      return ['contains', 'notContains', 'is', 'isNot', 'isEmpty', 'isNotEmpty'];
  }
}

function normalizeString(
  val: PropertyValue,
  column?: DatabaseColumn,
  allPages?: Record<string, PageRecord>
): string {
  if (val === null || val === undefined) return '';
  if (column?.type === 'relation' && Array.isArray(val) && allPages) {
    return val
      .map((id) => allPages[id]?.title || id)
      .filter(Boolean)
      .join(', ');
  }
  if (Array.isArray(val)) return val.join(', ');
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  return String(val);
}

function isEmptyValue(val: PropertyValue): boolean {
  if (val === null || val === undefined) return true;
  if (typeof val === 'string') return val.trim().length === 0;
  if (Array.isArray(val)) return val.length === 0;
  return false;
}

export function matchesFilter(
  row: PageRecord,
  column: DatabaseColumn | undefined,
  filter: DatabaseFilter,
  allColumns?: DatabaseColumn[],
  allPages?: Record<string, PageRecord>,
  allDatabases?: Record<string, DatabaseSchema>
): boolean {
  if (!column) return true;
  const val = getRowCellValue(row, column, allColumns, allPages, allDatabases);
  const needle = filter.value.trim().toLowerCase();

  switch (filter.operator) {
    case 'isEmpty':
      return isEmptyValue(val);
    case 'isNotEmpty':
      return !isEmptyValue(val);
    case 'isChecked':
      return val === true;
    case 'isUnchecked':
      return val !== true;
    case 'is': {
      if (!needle) return true;
      if (column.type === 'number' || (column.type === 'rollup' && typeof val === 'number')) {
        const target = Number(filter.value);
        const num = typeof val === 'number' ? val : val === null || val === '' ? NaN : Number(val);
        if (Number.isNaN(target) || Number.isNaN(num)) return false;
        return num === target;
      }
      if (column.type === 'date' || column.type === 'createdTime' || column.type === 'lastEditedTime') {
        return toIsoDateOnly(val) === filter.value.trim().slice(0, 10);
      }
      if (Array.isArray(val)) {
        return val.some((item) => item.toLowerCase() === needle);
      }
      return normalizeString(val, column, allPages).toLowerCase() === needle;
    }
    case 'isNot': {
      if (!needle) return true;
      if (column.type === 'number' || (column.type === 'rollup' && typeof val === 'number')) {
        const target = Number(filter.value);
        const num = typeof val === 'number' ? val : val === null || val === '' ? NaN : Number(val);
        if (Number.isNaN(target) || Number.isNaN(num)) return true;
        return num !== target;
      }
      if (column.type === 'date' || column.type === 'createdTime' || column.type === 'lastEditedTime') {
        return toIsoDateOnly(val) !== filter.value.trim().slice(0, 10);
      }
      if (Array.isArray(val)) {
        return !val.some((item) => item.toLowerCase() === needle);
      }
      return normalizeString(val, column, allPages).toLowerCase() !== needle;
    }
    case 'contains': {
      if (!needle) return true;
      return normalizeString(val, column, allPages).toLowerCase().includes(needle);
    }
    case 'notContains': {
      if (!needle) return true;
      return !normalizeString(val, column, allPages).toLowerCase().includes(needle);
    }
    case 'gt': {
      if (column.type === 'date' || column.type === 'createdTime' || column.type === 'lastEditedTime') {
        const s = toIsoDateOnly(val);
        const target = filter.value.trim().slice(0, 10);
        if (!s || !target) return false;
        return s > target;
      }
      const target = Number(filter.value);
      const num = typeof val === 'number' ? val : val === null || val === '' ? NaN : Number(val);
      if (filter.value.trim() === '' || Number.isNaN(target) || Number.isNaN(num)) return false;
      return num > target;
    }
    case 'lt': {
      if (column.type === 'date' || column.type === 'createdTime' || column.type === 'lastEditedTime') {
        const s = toIsoDateOnly(val);
        const target = filter.value.trim().slice(0, 10);
        if (!s || !target) return false;
        return s < target;
      }
      const target = Number(filter.value);
      const num = typeof val === 'number' ? val : val === null || val === '' ? NaN : Number(val);
      if (filter.value.trim() === '' || Number.isNaN(target) || Number.isNaN(num)) return false;
      return num < target;
    }
    default:
      return true;
  }
}

export function applyFilters(
  rows: PageRecord[],
  columns: DatabaseColumn[],
  filters: DatabaseFilter[],
  quickSearch?: string,
  allPages?: Record<string, PageRecord>,
  allDatabases?: Record<string, DatabaseSchema>
): PageRecord[] {
  const colMap = new Map(columns.map((c) => [c.id, c]));
  const query = (quickSearch ?? '').trim().toLowerCase();

  return rows.filter((row) => {
    for (const f of filters) {
      if (!matchesFilter(row, colMap.get(f.columnId), f, columns, allPages, allDatabases)) {
        return false;
      }
    }
    if (query) {
      if (row.title.toLowerCase().includes(query)) return true;
      for (const col of columns) {
        const cell = getRowCellValue(row, col, columns, allPages, allDatabases);
        if (normalizeString(cell, col, allPages).toLowerCase().includes(query)) {
          return true;
        }
      }
      return false;
    }
    return true;
  });
}

function compareValues(
  a: PropertyValue,
  b: PropertyValue,
  col: DatabaseColumn,
  allPages?: Record<string, PageRecord>
): number {
  const aEmpty = isEmptyValue(a);
  const bEmpty = isEmptyValue(b);
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  if (
    col.type === 'number' ||
    col.type === 'createdTime' ||
    col.type === 'lastEditedTime' ||
    ((col.type === 'formula' || col.type === 'rollup') && typeof a === 'number' && typeof b === 'number')
  ) {
    const na = typeof a === 'number' ? a : Number(a);
    const nb = typeof b === 'number' ? b : Number(b);
    if (Number.isNaN(na) && Number.isNaN(nb)) return 0;
    if (Number.isNaN(na)) return 1;
    if (Number.isNaN(nb)) return -1;
    return na - nb;
  }

  if (col.type === 'checkbox') {
    return (a === true ? 1 : 0) - (b === true ? 1 : 0);
  }

  if ((col.type === 'select' || col.type === 'status') && col.options && col.options.length > 0) {
    const idxA = col.options.findIndex((o) => o.name === a || o.id === a);
    const idxB = col.options.findIndex((o) => o.name === b || o.id === b);
    if (idxA !== -1 && idxB !== -1 && idxA !== idxB) {
      return idxA - idxB;
    }
  }

  return normalizeString(a, col, allPages).localeCompare(normalizeString(b, col, allPages), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

export function applySorts(
  rows: PageRecord[],
  columns: DatabaseColumn[],
  sorts: DatabaseSort[],
  allPages?: Record<string, PageRecord>,
  allDatabases?: Record<string, DatabaseSchema>
): PageRecord[] {
  if (sorts.length === 0) return [...rows];
  const colMap = new Map(columns.map((c) => [c.id, c]));

  return rows.toSorted((rowA, rowB) => {
    for (const s of sorts) {
      const col = colMap.get(s.columnId);
      if (!col) continue;
      const cmp = compareValues(
        getRowCellValue(rowA, col, columns, allPages, allDatabases),
        getRowCellValue(rowB, col, columns, allPages, allDatabases),
        col,
        allPages
      );
      if (cmp !== 0) {
        return s.direction === 'asc' ? cmp : -cmp;
      }
    }
    return rowA.order - rowB.order;
  });
}

export function formatNumberForColumn(n: number, column: DatabaseColumn): string {
  const rounded = Math.round(n * 100) / 100;
  if (column.format === 'currency') {
    return `$${rounded.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  }
  if (column.format === 'percent') {
    return `${rounded}%`;
  }
  return rounded.toLocaleString();
}

export function formatTimestamp(ts: number): string {
  if (!Number.isFinite(ts)) return '';
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatPropertyValue(
  val: PropertyValue,
  column: DatabaseColumn,
  allPages?: Record<string, PageRecord>
): string {
  if (val === null || val === undefined || val === '') return '';
  if (column.type === 'checkbox') return val === true ? '✓' : '—';
  if (column.type === 'createdTime' || column.type === 'lastEditedTime') {
    const num = typeof val === 'number' ? val : Number(val);
    return Number.isNaN(num) ? '' : formatTimestamp(num);
  }
  if (column.type === 'number') {
    const num = typeof val === 'number' ? val : Number(val);
    return Number.isNaN(num) ? '' : formatNumberForColumn(num, column);
  }
  if (column.type === 'relation') {
    if (!Array.isArray(val)) return '';
    return val
      .map((id) => allPages?.[id]?.title || id)
      .filter(Boolean)
      .join(', ');
  }
  if (column.type === 'rollup') {
    if (typeof val === 'number') {
      if (column.rollupAggregation === 'percentChecked') return `${val}%`;
      return formatNumberForColumn(val, column);
    }
    if (Array.isArray(val)) return val.join(', ');
    return String(val);
  }
  if (column.type === 'formula') {
    if (typeof val === 'boolean') return val ? '✓' : '—';
    if (typeof val === 'number') return formatNumberForColumn(val, column);
    if (Array.isArray(val)) return val.join(', ');
    return String(val);
  }
  if (Array.isArray(val)) return val.join(', ');
  return String(val);
}

export interface BoardGroup {
  key: string;
  label: string;
  option: PropertyOption | null;
  rows: PageRecord[];
}

export function groupRowsByColumn(
  rows: PageRecord[],
  column: DatabaseColumn | undefined,
  options?: { hideEmptyGroups?: boolean }
): BoardGroup[] {
  if (!column) {
    return [{ key: '__all__', label: 'All Items', option: null, rows }];
  }

  if (column.type === 'checkbox') {
    const checkedGroup: BoardGroup = {
      key: 'true',
      label: 'Checked',
      option: { id: 'checked', name: 'Checked', color: 'green' },
      rows: [],
    };
    const uncheckedGroup: BoardGroup = {
      key: 'false',
      label: 'Unchecked',
      option: { id: 'unchecked', name: 'Unchecked', color: 'gray' },
      rows: [],
    };
    for (const row of rows) {
      if (getRowCellValue(row, column) === true) checkedGroup.rows.push(row);
      else uncheckedGroup.rows.push(row);
    }
    const groups = [checkedGroup, uncheckedGroup];
    if (options?.hideEmptyGroups) {
      const nonEmpty = groups.filter((g) => g.rows.length > 0);
      return nonEmpty.length > 0 ? nonEmpty : groups;
    }
    return groups;
  }

  const groups: BoardGroup[] = [];
  const byKey = new Map<string, BoardGroup>();

  for (const opt of column.options ?? []) {
    const cleanName = opt.name.trim() || opt.name;
    const grp: BoardGroup = {
      key: cleanName,
      label: opt.name,
      option: opt,
      rows: [],
    };
    groups.push(grp);
    byKey.set(cleanName, grp);
  }

  const unassigned: BoardGroup = {
    key: '__empty__',
    label: `No ${column.name}`,
    option: null,
    rows: [],
  };

  for (const row of rows) {
    const raw = getRowCellValue(row, column);
    const key = typeof raw === 'string' && raw.trim() ? raw.trim() : '__empty__';
    if (key === '__empty__') {
      unassigned.rows.push(row);
    } else if (byKey.has(key)) {
      byKey.get(key)!.rows.push(row);
    } else {
      const dynamicGroup: BoardGroup = {
        key,
        label: key,
        option: { id: key, name: key, color: 'gray' },
        rows: [row],
      };
      groups.push(dynamicGroup);
      byKey.set(key, dynamicGroup);
    }
  }

  if (unassigned.rows.length > 0 || groups.length === 0) {
    groups.push(unassigned);
  }

  if (options?.hideEmptyGroups) {
    const nonEmpty = groups.filter((g) => g.rows.length > 0);
    return nonEmpty.length > 0 ? nonEmpty : groups;
  }

  return groups;
}

export function computeColumnAggregation(
  rows: PageRecord[],
  column: DatabaseColumn,
  aggregation: ColumnAggregation,
  allColumns?: DatabaseColumn[],
  allPages?: Record<string, PageRecord>,
  allDatabases?: Record<string, DatabaseSchema>
): string {
  if (aggregation === 'none') return '';
  if (aggregation === 'count') return `${rows.length}`;

  const values = rows.map((r) =>
    getRowCellValue(r, column, allColumns, allPages, allDatabases)
  );

  if (aggregation === 'empty') {
    return `${values.filter((v) => isEmptyValue(v)).length}`;
  }
  if (aggregation === 'notEmpty') {
    return `${values.filter((v) => !isEmptyValue(v)).length}`;
  }
  if (aggregation === 'percentChecked') {
    if (rows.length === 0) return '0%';
    const checked = values.filter((v) => v === true).length;
    return `${Math.round((checked / rows.length) * 100)}%`;
  }

  const nums = values
    .map((v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN))
    .filter((n) => !Number.isNaN(n));

  if (nums.length === 0) return '0';

  const formatNum = (n: number): string => formatNumberForColumn(n, column);

  if (aggregation === 'sum') {
    return formatNum(nums.reduce((acc, n) => acc + n, 0));
  }
  if (aggregation === 'avg') {
    return formatNum(nums.reduce((acc, n) => acc + n, 0) / nums.length);
  }
  if (aggregation === 'min') {
    return formatNum(Math.min(...nums));
  }
  if (aggregation === 'max') {
    return formatNum(Math.max(...nums));
  }

  return '';
}

export interface ChartSeriesDatum {
  key: string;
  label: string;
  color: NotionColor;
  value: number;
  count: number;
}

const CHART_FALLBACK_COLORS: NotionColor[] = [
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

export function computeChartSeries(
  rows: PageRecord[],
  groupColumn: DatabaseColumn | undefined,
  metricColumn: DatabaseColumn | undefined,
  metricAgg: 'count' | 'sum' | 'avg',
  allColumns: DatabaseColumn[],
  allPages?: Record<string, PageRecord>,
  allDatabases?: Record<string, DatabaseSchema>
): ChartSeriesDatum[] {
  const buckets = new Map<
    string,
    { label: string; color: NotionColor; nums: number[]; count: number }
  >();

  if (groupColumn?.options) {
    for (const opt of groupColumn.options) {
      buckets.set(opt.name, { label: opt.name, color: opt.color, nums: [], count: 0 });
    }
  } else if (groupColumn?.type === 'checkbox') {
    buckets.set('Checked', { label: 'Checked', color: 'green', nums: [], count: 0 });
    buckets.set('Unchecked', { label: 'Unchecked', color: 'gray', nums: [], count: 0 });
  }

  const getMetricNum = (row: PageRecord): number | null => {
    if (!metricColumn || metricAgg === 'count') return null;
    const raw = getRowCellValue(row, metricColumn, allColumns, allPages, allDatabases);
    const num = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
    return Number.isNaN(num) ? null : num;
  };

  const addToBucket = (key: string, label: string, color: NotionColor, num: number | null) => {
    let entry = buckets.get(key);
    if (!entry) {
      entry = { label, color, nums: [], count: 0 };
      buckets.set(key, entry);
    }
    entry.count += 1;
    if (num !== null) entry.nums.push(num);
  };

  let dynamicColorIdx = 0;

  for (const row of rows) {
    const metricVal = getMetricNum(row);
    if (!groupColumn) {
      addToBucket('__all__', 'All Items', 'blue', metricVal);
      continue;
    }

    const raw = getRowCellValue(row, groupColumn, allColumns, allPages, allDatabases);

    if (groupColumn.type === 'checkbox') {
      const k = raw === true ? 'Checked' : 'Unchecked';
      addToBucket(k, k, k === 'Checked' ? 'green' : 'gray', metricVal);
    } else if (groupColumn.type === 'multiSelect' && Array.isArray(raw) && raw.length > 0) {
      for (const item of raw) {
        const opt = groupColumn.options?.find((o) => o.name === item);
        const col = opt?.color ?? CHART_FALLBACK_COLORS[dynamicColorIdx++ % CHART_FALLBACK_COLORS.length];
        addToBucket(item, item, col, metricVal);
      }
    } else if (groupColumn.type === 'relation' && Array.isArray(raw) && raw.length > 0) {
      for (const id of raw) {
        const title = allPages?.[id]?.title || id;
        addToBucket(
          title,
          title,
          CHART_FALLBACK_COLORS[dynamicColorIdx++ % CHART_FALLBACK_COLORS.length],
          metricVal
        );
      }
    } else {
      const str = formatPropertyValue(raw, groupColumn, allPages).trim();
      const label = str || `No ${groupColumn.name}`;
      const opt = groupColumn.options?.find((o) => o.name === label);
      const col =
        opt?.color ??
        (str ? CHART_FALLBACK_COLORS[dynamicColorIdx++ % CHART_FALLBACK_COLORS.length] : 'gray');
      addToBucket(label, label, col, metricVal);
    }
  }

  const series: ChartSeriesDatum[] = [];
  for (const [key, entry] of buckets.entries()) {
    if (entry.count === 0 && (!groupColumn?.options || !groupColumn.options.some((o) => o.name === key))) {
      continue;
    }
    let value = entry.count;
    if (metricAgg === 'sum' && metricColumn) {
      value = Math.round(entry.nums.reduce((a, b) => a + b, 0) * 100) / 100;
    } else if (metricAgg === 'avg' && metricColumn) {
      value =
        entry.nums.length > 0
          ? Math.round((entry.nums.reduce((a, b) => a + b, 0) / entry.nums.length) * 100) / 100
          : 0;
    }
    series.push({
      key,
      label: entry.label,
      color: entry.color,
      value,
      count: entry.count,
    });
  }

  return series;
}

export interface TimelineItem {
  row: PageRecord;
  startMs: number;
  endMs: number;
  startIso: string;
  endIso: string;
  durationDays: number;
}

export interface TimelineModel {
  minMs: number;
  maxMs: number;
  todayMs: number;
  totalDays: number;
  items: TimelineItem[];
  unscheduled: PageRecord[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function parseIsoDayUtc(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(ms) ? ms : null;
}

export function formatUtcMsToIso(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
}

export function computeTimelineItems(
  rows: PageRecord[],
  startCol: DatabaseColumn | undefined,
  endCol: DatabaseColumn | undefined,
  allColumns: DatabaseColumn[]
): TimelineModel {
  const now = new Date();
  const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const items: TimelineItem[] = [];
  const unscheduled: PageRecord[] = [];

  for (const row of rows) {
    if (!startCol) {
      unscheduled.push(row);
      continue;
    }
    const rawStart = getRowCellValue(row, startCol, allColumns);
    const startIso = toIsoDateOnly(rawStart);
    const startMs = parseIsoDayUtc(startIso);
    if (startMs === null) {
      unscheduled.push(row);
      continue;
    }

    let endMs: number | null = null;
    if (endCol && endCol.id !== startCol.id) {
      const rawEnd = getRowCellValue(row, endCol, allColumns);
      const endIsoParsed = toIsoDateOnly(rawEnd);
      endMs = parseIsoDayUtc(endIsoParsed);
    }

    if (endMs === null || endMs < startMs) {
      const effortCol = allColumns.find((c) => c.type === 'number');
      const rawEffort = effortCol ? getRowCellValue(row, effortCol, allColumns) : null;
      const effortDays =
        typeof rawEffort === 'number' && rawEffort >= 1 && rawEffort <= 21
          ? Math.round(rawEffort)
          : 3;
      endMs = startMs + Math.max(1, effortDays - 1) * DAY_MS;
    }

    const durationDays = Math.max(1, Math.round((endMs - startMs) / DAY_MS) + 1);
    items.push({
      row,
      startMs,
      endMs,
      startIso: formatUtcMsToIso(startMs),
      endIso: formatUtcMsToIso(endMs),
      durationDays,
    });
  }

  let minMs = todayMs - 5 * DAY_MS;
  let maxMs = todayMs + 20 * DAY_MS;
  if (items.length > 0) {
    const earliest = Math.min(...items.map((it) => it.startMs));
    const latest = Math.max(...items.map((it) => it.endMs));
    minMs = Math.min(earliest - 3 * DAY_MS, todayMs - 3 * DAY_MS);
    maxMs = Math.max(latest + 5 * DAY_MS, minMs + 21 * DAY_MS);
  }

  const totalDays = Math.max(21, Math.round((maxMs - minMs) / DAY_MS) + 1);
  return {
    minMs,
    maxMs: minMs + (totalDays - 1) * DAY_MS,
    todayMs,
    totalDays,
    items: items.sort((a, b) => a.startMs - b.startMs),
    unscheduled,
  };
}

function escapeCsvCell(raw: string): string {
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function exportDatabaseRowsToCsv(
  db: DatabaseSchema,
  rows: PageRecord[],
  columns?: DatabaseColumn[],
  allPages?: Record<string, PageRecord>,
  allDatabases?: Record<string, DatabaseSchema>
): string {
  const cols = columns && columns.length > 0 ? columns : db.columns;
  const header = cols.map((c) => escapeCsvCell(c.name)).join(',');
  const lines = [header];

  for (const row of rows) {
    const line = cols
      .map((col) => {
        const val = getRowCellValue(row, col, db.columns, allPages, allDatabases);
        if (val === null || val === undefined) return '';
        if (col.type === 'checkbox') return val === true ? 'true' : 'false';
        if (col.type === 'createdTime' || col.type === 'lastEditedTime') {
          const num = typeof val === 'number' ? val : Number(val);
          return Number.isNaN(num) ? '' : new Date(num).toISOString();
        }
        if (col.type === 'relation') {
          return escapeCsvCell(formatPropertyValue(val, col, allPages));
        }
        if (Array.isArray(val)) return escapeCsvCell(val.join(', '));
        return escapeCsvCell(String(val));
      })
      .join(',');
    lines.push(line);
  }

  return lines.join('\r\n');
}

export function parseCsvText(csvText: string): string[][] {
  const input = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((v) => v.trim().length > 0));
}
