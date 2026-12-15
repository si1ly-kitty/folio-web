import type {
  DatabaseButtonMacro,
  DatabaseColumn,
  DatabaseSchema,
  PageRecord,
  PropertyValue,
  WorkspaceData,
} from '../types';
import { applyDatabaseAutomations } from './automationEngine';
import { getRowCellValue } from './databaseEngine';

export const MAX_MACRO_STEPS = 20;

const READ_ONLY_COLUMN_TYPES = new Set([
  'formula',
  'rollup',
  'createdTime',
  'lastEditedTime',
]);

export interface MacroExecutionResult {
  pages: Record<string, PageRecord>;
  databases: Record<string, DatabaseSchema>;
  createdRowIds: string[];
  updatedRowIds: string[];
  dailyLogLines: string[];
  summary: string;
}

function getColumnMap(schema: DatabaseSchema): Map<string, DatabaseColumn> {
  return new Map(schema.columns.map((c) => [c.id, c]));
}

function sanitizeValuesForSchema(
  rawValues: Record<string, PropertyValue> | undefined,
  colMap: Map<string, DatabaseColumn>
): { titleOverride?: string; dbValues: Record<string, PropertyValue> } {
  const dbValues: Record<string, PropertyValue> = {};
  let titleOverride: string | undefined;
  if (!rawValues) return { dbValues };

  for (const [colId, val] of Object.entries(rawValues)) {
    const col = colMap.get(colId);
    if (!col) continue;
    if (READ_ONLY_COLUMN_TYPES.has(col.type)) continue;
    if (col.type === 'title') {
      if (typeof val === 'string') titleOverride = val;
      continue;
    }
    dbValues[colId] = val;
  }
  return { titleOverride, dbValues };
}

function matchesCellFilter(
  row: PageRecord,
  column: DatabaseColumn,
  expectedRaw: string,
  allColumns: DatabaseColumn[],
  allPages: Record<string, PageRecord>,
  allDatabases: Record<string, DatabaseSchema>
): boolean {
  const actual = getRowCellValue(row, column, allColumns, allPages, allDatabases);
  const expected = expectedRaw.trim().toLowerCase();
  if (!expected) return true;
  if (typeof actual === 'boolean') {
    return (actual ? 'true' : 'false') === expected || (actual ? 'yes' : 'no') === expected;
  }
  if (Array.isArray(actual)) {
    return actual.some((item) => String(item).trim().toLowerCase() === expected);
  }
  if (actual === null || actual === undefined) return false;
  return String(actual).trim().toLowerCase() === expected;
}

/**
 * Pure, declarative multi-step database macro runner.
 * Enforces a hard MAX_MACRO_STEPS cap and prevents mutating read-only computed columns
 * (`formula`, `rollup`, `createdTime`, `lastEditedTime`). Zero `eval`.
 */
export function executeDatabaseMacro(
  macro: DatabaseButtonMacro,
  workspace: WorkspaceData,
  databaseId: string,
  options?: { now?: number; idPrefix?: string }
): MacroExecutionResult {
  const schema = workspace.databases[databaseId];
  if (!schema) {
    return {
      pages: workspace.pages,
      databases: workspace.databases,
      createdRowIds: [],
      updatedRowIds: [],
      dailyLogLines: [],
      summary: 'Database not found.',
    };
  }

  const now = options?.now ?? Date.now();
  const idPrefix = options?.idPrefix ?? `macro-${now.toString(36)}`;
  const colMap = getColumnMap(schema);

  const nextPages: Record<string, PageRecord> = { ...workspace.pages };
  let nextSchema: DatabaseSchema = {
    ...schema,
    rowIds: [...schema.rowIds],
  };
  const nextDatabases: Record<string, DatabaseSchema> = {
    ...workspace.databases,
    [databaseId]: nextSchema,
  };

  // Find parent page representing this database (if full-page DB)
  const hostPage = Object.values(workspace.pages).find(
    (p) => p.kind === 'database' && p.dbValues._linkedDatabaseId === databaseId && p.trashedAt === null
  );
  const parentId = hostPage?.id ?? null;

  const createdRowIds: string[] = [];
  const updatedRowIds = new Set<string>();
  const dailyLogLines: string[] = [];

  const boundedSteps = (macro.steps ?? []).slice(0, MAX_MACRO_STEPS);

  boundedSteps.forEach((step, idx) => {
    if (step.type === 'createRow') {
      const { titleOverride, dbValues } = sanitizeValuesForSchema(step.setValues, colMap);
      const newRowId = `${idPrefix}-row-${idx}-${Math.random().toString(36).slice(2, 6)}`;
      const autoRes = applyDatabaseAutomations(nextSchema, dbValues, null, true);
      const rowPage: PageRecord = {
        id: newRowId,
        parentId,
        databaseId,
        kind: 'page',
        title: (step.rowTitle || titleOverride || 'New Item').trim() || 'New Item',
        icon: (step.rowIcon || macro.icon || '📄').trim().slice(0, 8),
        cover: null,
        favorite: false,
        locked: false,
        fontStyle: 'default',
        smallText: false,
        fullWidth: false,
        pageProperties: [],
        dbValues: { ...autoRes.nextValues },
        content: { type: 'doc', content: [{ type: 'paragraph' }] },
        trashedAt: null,
        createdAt: now + idx,
        updatedAt: now + idx,
        order: nextSchema.rowIds.length,
      };

      nextPages[newRowId] = rowPage;
      nextSchema = {
        ...nextSchema,
        rowIds: [...nextSchema.rowIds, newRowId],
      };
      nextDatabases[databaseId] = nextSchema;
      createdRowIds.push(newRowId);
    } else if (step.type === 'updateMatchingRows') {
      const { titleOverride, dbValues } = sanitizeValuesForSchema(step.setValues, colMap);
      if (Object.keys(dbValues).length === 0 && !titleOverride) return;

      const matchCol = step.matchColumnId ? colMap.get(step.matchColumnId) : undefined;
      for (const rowId of nextSchema.rowIds) {
        const row = nextPages[rowId];
        if (!row || row.trashedAt !== null) continue;
        if (
          matchCol &&
          typeof step.matchValue === 'string' &&
          step.matchValue.trim().length > 0 &&
          !matchesCellFilter(row, matchCol, step.matchValue, nextSchema.columns, nextPages, nextDatabases)
        ) {
          continue;
        }

        let nextRowValues: Record<string, PropertyValue> = { ...row.dbValues, ...dbValues };
        for (const changedColId of Object.keys(dbValues)) {
          const autoRes = applyDatabaseAutomations(nextSchema, nextRowValues, changedColId, false);
          nextRowValues = autoRes.nextValues;
        }

        nextPages[rowId] = {
          ...row,
          title: titleOverride ?? row.title,
          dbValues: nextRowValues,
          updatedAt: now + idx,
        };
        updatedRowIds.add(rowId);
      }
    } else if (step.type === 'appendDailyLog') {
      const text = (step.logText || '').trim();
      if (text) {
        dailyLogLines.push(text.slice(0, 500));
      }
    }
  });

  const parts: string[] = [];
  if (createdRowIds.length > 0) {
    parts.push(`created ${createdRowIds.length} ${createdRowIds.length === 1 ? 'row' : 'rows'}`);
  }
  if (updatedRowIds.size > 0) {
    parts.push(`updated ${updatedRowIds.size} ${updatedRowIds.size === 1 ? 'row' : 'rows'}`);
  }
  if (dailyLogLines.length > 0) {
    parts.push(`logged ${dailyLogLines.length} ${dailyLogLines.length === 1 ? 'entry' : 'entries'} to Daily Note`);
  }

  return {
    pages: nextPages,
    databases: nextDatabases,
    createdRowIds,
    updatedRowIds: Array.from(updatedRowIds),
    dailyLogLines,
    summary: parts.length > 0 ? `${macro.name}: ${parts.join(', ')}` : `${macro.name}: no matching rows`,
  };
}
