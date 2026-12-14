import type {
  ColumnAggregation,
  DatabaseColumn,
  DatabaseFilter,
  DatabaseSchema,
  DatabaseSort,
  FilterOperator,
  PageRecord,
  PropertyOption,
  PropertyType,
  PropertyValue,
} from '../types';

import { evaluateFormulaColumn } from './formulaEngine';

export function getRowCellValue(
  row: PageRecord,
  column: DatabaseColumn,
  allColumns?: DatabaseColumn[]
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
    case 'formula':
      return ['contains', 'notContains', 'is', 'isNot', 'gt', 'lt', 'isEmpty', 'isNotEmpty'];
    default:
      return ['contains', 'notContains', 'is', 'isNot', 'isEmpty', 'isNotEmpty'];
  }
}

function normalizeString(val: PropertyValue): string {
  if (val === null || val === undefined) return '';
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
  allColumns?: DatabaseColumn[]
): boolean {
  if (!column) return true;
  const val = getRowCellValue(row, column, allColumns);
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
      if (column.type === 'number') {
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
      return normalizeString(val).toLowerCase() === needle;
    }
    case 'isNot': {
      if (!needle) return true;
      if (column.type === 'number') {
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
      return normalizeString(val).toLowerCase() !== needle;
    }
    case 'contains': {
      if (!needle) return true;
      return normalizeString(val).toLowerCase().includes(needle);
    }
    case 'notContains': {
      if (!needle) return true;
      return !normalizeString(val).toLowerCase().includes(needle);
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
  quickSearch?: string
): PageRecord[] {
  const colMap = new Map(columns.map((c) => [c.id, c]));
  const query = (quickSearch ?? '').trim().toLowerCase();

  return rows.filter((row) => {
    for (const f of filters) {
      if (!matchesFilter(row, colMap.get(f.columnId), f, columns)) {
        return false;
      }
    }
    if (query) {
      if (row.title.toLowerCase().includes(query)) return true;
      for (const col of columns) {
        if (normalizeString(getRowCellValue(row, col, columns)).toLowerCase().includes(query)) {
          return true;
        }
      }
      return false;
    }
    return true;
  });
}

function compareValues(a: PropertyValue, b: PropertyValue, col: DatabaseColumn): number {
  const aEmpty = isEmptyValue(a);
  const bEmpty = isEmptyValue(b);
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  if (
    col.type === 'number' ||
    col.type === 'createdTime' ||
    col.type === 'lastEditedTime' ||
    (col.type === 'formula' && typeof a === 'number' && typeof b === 'number')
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

  return normalizeString(a).localeCompare(normalizeString(b), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

export function applySorts(
  rows: PageRecord[],
  columns: DatabaseColumn[],
  sorts: DatabaseSort[]
): PageRecord[] {
  if (sorts.length === 0) return [...rows];
  const colMap = new Map(columns.map((c) => [c.id, c]));

  return rows.toSorted((rowA, rowB) => {
    for (const s of sorts) {
      const col = colMap.get(s.columnId);
      if (!col) continue;
      const cmp = compareValues(
        getRowCellValue(rowA, col, columns),
        getRowCellValue(rowB, col, columns),
        col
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

export function formatPropertyValue(val: PropertyValue, column: DatabaseColumn): string {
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
  allColumns?: DatabaseColumn[]
): string {
  if (aggregation === 'none') return '';
  if (aggregation === 'count') return `${rows.length}`;

  const values = rows.map((r) => getRowCellValue(r, column, allColumns));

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

function escapeCsvCell(raw: string): string {
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function exportDatabaseRowsToCsv(
  db: DatabaseSchema,
  rows: PageRecord[],
  columns?: DatabaseColumn[]
): string {
  const cols = columns && columns.length > 0 ? columns : db.columns;
  const header = cols.map((c) => escapeCsvCell(c.name)).join(',');
  const lines = [header];

  for (const row of rows) {
    const line = cols
      .map((col) => {
        const val = getRowCellValue(row, col, db.columns);
        if (val === null || val === undefined) return '';
        if (col.type === 'checkbox') return val === true ? 'true' : 'false';
        if (col.type === 'createdTime' || col.type === 'lastEditedTime') {
          const num = typeof val === 'number' ? val : Number(val);
          return Number.isNaN(num) ? '' : new Date(num).toISOString();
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
