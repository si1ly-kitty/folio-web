import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  ArrowUpRight,
  BarChart3,
  Bookmark,
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ClipboardList,
  Copy,
  CornerDownRight,
  Download,
  FileText,
  Filter,
  GanttChart,
  GitFork,
  Grid3X3,
  GripVertical,
  Hash,
  Kanban,
  Layers,
  LayoutGrid,
  Link2,
  List,
  ListChecks,
  Mail,
  MoreHorizontal,
  Phone,
  Play,
  Plus,
  Search,
  Sigma,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Tag,
  Trash2,
  Type,
  Upload,
  WrapText,
  X,
  Zap,
} from 'lucide-react';
import type {
  AutomationActionType,
  AutomationTriggerType,
  ColumnAggregation,
  DatabaseColumn,
  DatabaseFilter,
  DatabaseMacroStepType,
  DatabaseQuickFilter,
  DatabaseSchema,
  DatabaseSort,
  DatabaseView,
  DatabaseViewType,
  FilterOperator,
  NotionColor,
  PageRecord,
  PropertyOption,
  PropertyType,
  PropertyValue,
} from '../../types';
import {
  applyFilters,
  applySorts,
  computeColumnAggregation,
  exportDatabaseRowsToCsv,
  formatPropertyValue,
  getAllowedOperatorsForType,
  getRowCellValue,
  groupRowsByColumn,
  parseCsvText,
} from '../../core/databaseEngine';
import { evaluateFormulaColumn } from '../../core/formulaEngine';
import { NOTION_COLOR_ORDER, NOTION_COLORS } from '../../core/palette';
import { triggerFileDownload } from '../../core/storage';
import { extractPlainTextFromDoc } from '../../core/markdownCodec';
import { useWorkspace } from '../../store/WorkspaceContext';
import { AssetImage } from '../common/AssetImage';
import { EmojiPicker, PageIcon } from '../common/EmojiPicker';
import { ChartView } from './ChartView';
import { FormView } from './FormView';
import { PivotView } from './PivotView';
import { PropertyCell } from './PropertyCell';
import { TimelineView } from './TimelineView';

interface DatabaseSurfaceProps {
  databaseId: string;
  inline?: boolean;
  readOnly?: boolean;
  searchTrigger?: number;
}

const PROPERTY_TYPE_OPTIONS: Array<{ type: PropertyType; label: string; icon: React.ReactNode }> = [
  { type: 'text', label: 'Text', icon: <Type className="h-3.5 w-3.5" /> },
  { type: 'number', label: 'Number', icon: <Hash className="h-3.5 w-3.5" /> },
  { type: 'select', label: 'Select', icon: <Tag className="h-3.5 w-3.5" /> },
  { type: 'multiSelect', label: 'Multi-select', icon: <ListChecks className="h-3.5 w-3.5" /> },
  { type: 'status', label: 'Status', icon: <Kanban className="h-3.5 w-3.5" /> },
  { type: 'date', label: 'Date', icon: <Calendar className="h-3.5 w-3.5" /> },
  { type: 'checkbox', label: 'Checkbox', icon: <CheckSquare className="h-3.5 w-3.5" /> },
  { type: 'url', label: 'URL', icon: <Link2 className="h-3.5 w-3.5" /> },
  { type: 'email', label: 'Email', icon: <Mail className="h-3.5 w-3.5" /> },
  { type: 'phone', label: 'Phone', icon: <Phone className="h-3.5 w-3.5" /> },
  { type: 'formula', label: 'Formula', icon: <Sigma className="h-3.5 w-3.5" /> },
  { type: 'relation', label: 'Relation', icon: <GitFork className="h-3.5 w-3.5" /> },
  { type: 'rollup', label: 'Rollup', icon: <Sparkles className="h-3.5 w-3.5" /> },
  { type: 'createdTime', label: 'Created time', icon: <Clock className="h-3.5 w-3.5" /> },
  { type: 'lastEditedTime', label: 'Last edited', icon: <Clock className="h-3.5 w-3.5" /> },
];

const OPERATOR_LABELS: Record<FilterOperator, string> = {
  contains: 'contains',
  notContains: 'does not contain',
  is: 'is',
  isNot: 'is not',
  isChecked: 'is checked',
  isUnchecked: 'is unchecked',
  isEmpty: 'is empty',
  isNotEmpty: 'is not empty',
  gt: '>',
  lt: '<',
};

const AGGREGATION_LABELS: Record<ColumnAggregation, string> = {
  none: 'None',
  count: 'Count all',
  empty: 'Empty',
  notEmpty: 'Not empty',
  sum: 'Sum',
  avg: 'Average',
  min: 'Min',
  max: 'Max',
  percentChecked: '% Checked',
};

function columnIcon(type: PropertyType): React.ReactNode {
  switch (type) {
    case 'title':
      return <Type className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />;
    case 'number':
      return <Hash className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />;
    case 'select':
    case 'multiSelect':
      return <Tag className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />;
    case 'status':
      return <Kanban className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />;
    case 'date':
      return <Calendar className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />;
    case 'checkbox':
      return <CheckSquare className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />;
    case 'url':
      return <Link2 className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />;
    case 'email':
      return <Mail className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />;
    case 'phone':
      return <Phone className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />;
    case 'formula':
      return <Sigma className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />;
    case 'relation':
      return <GitFork className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />;
    case 'rollup':
      return <Sparkles className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />;
    case 'createdTime':
    case 'lastEditedTime':
      return <Clock className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />;
    default:
      return <Type className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />;
  }
}

function viewIcon(type: DatabaseViewType): React.ReactNode {
  if (type === 'board') return <Kanban className="h-3.5 w-3.5" />;
  if (type === 'gallery') return <LayoutGrid className="h-3.5 w-3.5" />;
  if (type === 'list') return <List className="h-3.5 w-3.5" />;
  if (type === 'calendar') return <Calendar className="h-3.5 w-3.5" />;
  if (type === 'timeline') return <GanttChart className="h-3.5 w-3.5" />;
  if (type === 'chart') return <BarChart3 className="h-3.5 w-3.5" />;
  if (type === 'pivot') return <Grid3X3 className="h-3.5 w-3.5" />;
  if (type === 'form') return <ClipboardList className="h-3.5 w-3.5" />;
  return <Table2 className="h-3.5 w-3.5" />;
}

interface CalendarDayCell {
  isoDate: string;
  dayNumber: number;
  inMonth: boolean;
  isToday: boolean;
}

function buildCalendarGrid(year: number, month: number): CalendarDayCell[] {
  const firstOfMonth = new Date(year, month, 1);
  const startOffset = firstOfMonth.getDay();
  const gridStart = new Date(year, month, 1 - startOffset);
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    const isoDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    cells.push({
      isoDate,
      dayNumber: d.getDate(),
      inMonth: d.getMonth() === month && d.getFullYear() === year,
      isToday: isoDate === todayIso,
    });
  }
  return cells;
}

function renderPropertyPillValue(
  row: PageRecord,
  col: DatabaseColumn,
  allColumns: DatabaseColumn[],
  allPages?: Record<string, PageRecord>,
  allDatabases?: Record<string, DatabaseSchema>
): React.ReactNode {
  const val = getRowCellValue(row, col, allColumns, allPages, allDatabases);
  if (val === null || val === '' || (Array.isArray(val) && val.length === 0)) {
    return null;
  }
  if (col.type === 'select' || col.type === 'status') {
    const opt = col.options?.find((o) => o.name === val);
    const st = NOTION_COLORS[opt?.color ?? 'default'];
    return (
      <span
        key={col.id}
        className={`inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium ${st.pillClass}`}
      >
        {col.type === 'status' && <span className={`h-1.5 w-1.5 rounded-full ${st.dotClass}`} />}
        {String(val)}
      </span>
    );
  }
  if (col.type === 'multiSelect' && Array.isArray(val)) {
    return (
      <React.Fragment key={col.id}>
        {val.map((tag) => {
          const opt = col.options?.find((o) => o.name === tag);
          const st = NOTION_COLORS[opt?.color ?? 'default'];
          return (
            <span
              key={`${col.id}-${tag}`}
              className={`inline-flex items-center rounded-[4px] px-1.5 py-0.5 text-[11px] font-medium ${st.pillClass}`}
            >
              {tag}
            </span>
          );
        })}
      </React.Fragment>
    );
  }
  if (col.type === 'relation' && Array.isArray(val)) {
    return (
      <span
        key={col.id}
        className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--border)] bg-[var(--sidebar-bg)] px-1.5 py-0.5 text-[11px] text-[var(--foreground)]"
      >
        <GitFork className="h-2.5 w-2.5 text-[var(--muted-foreground)]" />
        <span className="truncate max-w-[140px]">
          {formatPropertyValue(val, col, allPages)}
        </span>
      </span>
    );
  }
  if (col.type === 'checkbox') {
    return (
      <span
        key={col.id}
        className="inline-flex items-center gap-1 rounded bg-[var(--sidebar-bg)] px-1.5 py-0.5 text-[11px] text-[var(--muted-foreground)]"
      >
        <span>{col.name}:</span>
        <span>{val === true ? '✓' : '—'}</span>
      </span>
    );
  }
  return (
    <span key={col.id} className="font-mono text-[11.5px] tabular-nums text-[var(--muted-foreground)]">
      {formatPropertyValue(val, col, allPages)}
    </span>
  );
}

function defaultOperatorForColumn(col: DatabaseColumn | undefined): FilterOperator {
  if (!col) return 'contains';
  if (col.type === 'checkbox') return 'isChecked';
  if (col.type === 'select' || col.type === 'status') return 'is';
  if (col.type === 'number') return 'gt';
  return 'contains';
}

function getAnchoredFixedRect(
  el: HTMLElement | null,
  width = 224,
  estimatedHeight = 240
): React.CSSProperties {
  if (!el || typeof window === 'undefined') {
    return { position: 'fixed', top: 0, left: 0, width };
  }
  const rect = el.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom;
  const spaceAbove = rect.top;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  if (spaceBelow < estimatedHeight && spaceAbove > spaceBelow) {
    return {
      position: 'fixed',
      bottom: window.innerHeight - rect.top + 4,
      left,
      width,
      maxHeight: Math.max(160, Math.floor(spaceAbove - 16)),
    };
  }
  return {
    position: 'fixed',
    top: rect.bottom + 4,
    left,
    width,
    maxHeight: Math.max(160, Math.floor(spaceBelow - 16)),
  };
}

const DebouncedRowTitleInput: React.FC<{
  rowId: string;
  value: string;
  disabled?: boolean;
  onCommit: (nextTitle: string) => void;
}> = ({ rowId, value, disabled = false, onCommit }) => {
  const [draft, setDraft] = useState(value);
  const focusedRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const latestDraftRef = useRef(value);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(value);
      latestDraftRef.current = value;
    }
  }, [rowId, value]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [rowId]);

  const flush = (val: string) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (val !== value) {
      onCommitRef.current(val);
    }
  };

  return (
    <input
      type="text"
      disabled={disabled}
      value={draft}
      onFocus={() => {
        focusedRef.current = true;
      }}
      onChange={(e) => {
        const next = e.target.value;
        setDraft(next);
        latestDraftRef.current = next;
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          onCommitRef.current(latestDraftRef.current);
        }, 140);
      }}
      onBlur={() => {
        focusedRef.current = false;
        flush(latestDraftRef.current);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          e.preventDefault();
          flush(latestDraftRef.current);
          e.currentTarget.blur();
        }
      }}
      placeholder="Untitled"
      className="min-w-0 flex-1 bg-transparent text-[13.5px] font-medium text-[var(--foreground)] focus:outline-none"
    />
  );
};

export const DatabaseSurface: React.FC<DatabaseSurfaceProps> = ({
  databaseId,
  inline = false,
  readOnly = false,
  searchTrigger = 0,
}) => {
  const {
    workspace,
    setSidePeekPageId,
    updateDatabaseSchema,
    addDatabaseRow,
    reorderDatabaseRow,
    updateDatabaseRowValue,
    updateDatabaseRowValues,
    addDatabaseColumn,
    updateDatabaseColumn,
    deleteDatabaseColumn,
    addDatabaseView,
    updateDatabaseView,
    deleteDatabaseView,
    setActiveDatabaseView,
    addDatabaseTemplate,
    deleteDatabaseTemplate,
    addDatabaseRowFromTemplate,
    addDatabaseAutomation,
    toggleDatabaseAutomation,
    deleteDatabaseAutomation,
    runDatabaseMacro,
    addDatabaseMacro,
    deleteDatabaseMacro,
    addDatabaseSubItem,
    updateRowDependencies,
    duplicatePage,
    updatePage,
    trashPage,
    trashPages,
    showToast,
  } = useWorkspace();

  const db = workspace.databases[databaseId];
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const [filterBarOpen, setFilterBarOpen] = useState(false);
  const [sortBarOpen, setSortBarOpen] = useState(false);
  const [addViewMenuOpen, setAddViewMenuOpen] = useState(false);
  const [automationsOpen, setAutomationsOpen] = useState(false);
  const [macrosOpen, setMacrosOpen] = useState(false);
  const [macroName, setMacroName] = useState('');
  const [macroIcon, setMacroIcon] = useState('⚡');
  const [macroStepType, setMacroStepType] = useState<DatabaseMacroStepType>('createRow');
  const [macroRowTitle, setMacroRowTitle] = useState('New Item');
  const [macroMatchCol, setMacroMatchCol] = useState('');
  const [macroMatchVal, setMacroMatchVal] = useState('');
  const [macroTargetCol, setMacroTargetCol] = useState('');
  const [macroTargetVal, setMacroTargetVal] = useState('');
  const [macroLogText, setMacroLogText] = useState('');
  const [tableScrollTop, setTableScrollTop] = useState(0);
  const [autoName, setAutoName] = useState('');
  const [autoTriggerType, setAutoTriggerType] = useState<AutomationTriggerType>('propertyEquals');
  const [autoTriggerCol, setAutoTriggerCol] = useState('');
  const [autoTriggerVal, setAutoTriggerVal] = useState('Done');
  const [autoActionType, setAutoActionType] = useState<AutomationActionType>('setProperty');
  const [autoActionCol, setAutoActionCol] = useState('');
  const [autoActionVal, setAutoActionVal] = useState('true');
  const [collapsedSubParents, setCollapsedSubParents] = useState<Record<string, boolean>>({});
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [creatingTemplate, setCreatingTemplate] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplIcon, setTplIcon] = useState('📄');
  const [viewMenuState, setViewMenuState] = useState<{
    viewId: string;
    anchor: HTMLElement;
  } | null>(null);
  const [propsMenuOpen, setPropsMenuOpen] = useState(false);
  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [dbMoreMenuOpen, setDbMoreMenuOpen] = useState(false);
  const [colMenuState, setColMenuState] = useState<{
    columnId: string;
    anchor: HTMLElement;
  } | null>(null);
  const [newOptionName, setNewOptionName] = useState('');
  const [editingOptionColorId, setEditingOptionColorId] = useState<string | null>(null);
  const [optionNameDrafts, setOptionNameDrafts] = useState<Record<string, string>>({});
  const [addColMenuOpen, setAddColMenuOpen] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColType, setNewColType] = useState<PropertyType>('select');
  const [draggedRowId, setDraggedRowId] = useState<string | null>(null);
  const [dragHandleRowId, setDragHandleRowId] = useState<string | null>(null);
  const [dragOverGroupKey, setDragOverGroupKey] = useState<string | null>(null);
  const [dragOverRowId, setDragOverRowId] = useState<string | null>(null);
  const [dragOverCalendarDate, setDragOverCalendarDate] = useState<string | null>(null);
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());
  const [showAllUndated, setShowAllUndated] = useState(false);
  const [resizingCol, setResizingCol] = useState<{ id: string; width: number } | null>(null);
  const [rowIconPicker, setRowIconPicker] = useState<{ rowId: string; anchor: HTMLElement } | null>(null);
  const [addingBoardGroup, setAddingBoardGroup] = useState(false);
  const [newBoardGroupName, setNewBoardGroupName] = useState('');
  const [calendarCursor, setCalendarCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const addColTriggerRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!searchTrigger || searchTrigger <= 0) return;
    setSearchOpen(true);
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  }, [searchTrigger]);

  const anyDbPopoverOpen =
    automationsOpen ||
    macrosOpen ||
    addViewMenuOpen ||
    propsMenuOpen ||
    groupMenuOpen ||
    dbMoreMenuOpen ||
    newMenuOpen ||
    addColMenuOpen ||
    Boolean(viewMenuState) ||
    Boolean(colMenuState) ||
    Boolean(rowIconPicker);

  useEffect(() => {
    if (!anyDbPopoverOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setAutomationsOpen(false);
        setMacrosOpen(false);
        setAddViewMenuOpen(false);
        setPropsMenuOpen(false);
        setGroupMenuOpen(false);
        setDbMoreMenuOpen(false);
        setNewMenuOpen(false);
        setAddColMenuOpen(false);
        setViewMenuState(null);
        setColMenuState(null);
        setRowIconPicker(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [anyDbPopoverOpen]);

  const activeView = useMemo(() => {
    if (!db) return null;
    return db.views.find((v) => v.id === db.activeViewId) ?? db.views[0] ?? null;
  }, [db]);

  const rawRows = useMemo<PageRecord[]>(() => {
    if (!db) return [];
    return db.rowIds
      .map((id) => workspace.pages[id])
      .filter((p): p is PageRecord => Boolean(p && p.trashedAt === null));
  }, [db, workspace.pages]);

  const processedRows = useMemo(() => {
    if (!db || !activeView) return rawRows;
    const activeQuick = activeView.activeQuickFilterId
      ? (activeView.quickFilters ?? []).find((qf) => qf.id === activeView.activeQuickFilterId)
      : undefined;
    const effectiveFilters: DatabaseFilter[] = activeQuick
      ? [
          ...activeView.filters,
          {
            id: `qf-${activeQuick.id}`,
            columnId: activeQuick.filter.columnId,
            operator: activeQuick.filter.operator,
            value: activeQuick.filter.value,
          },
        ]
      : activeView.filters;
    const filtered = applyFilters(
      rawRows,
      db.columns,
      effectiveFilters,
      quickSearch,
      workspace.pages,
      workspace.databases
    );
    return applySorts(
      filtered,
      db.columns,
      activeView.sorts,
      workspace.pages,
      workspace.databases
    );
  }, [db, activeView, rawRows, quickSearch, workspace.pages, workspace.databases]);

  const groupableColumns = useMemo(
    () =>
      db
        ? db.columns.filter(
            (c) => c.type === 'status' || c.type === 'select' || c.type === 'checkbox'
          )
        : [],
    [db]
  );

  const activeGroupColumn = useMemo(() => {
    if (!db || !activeView) return undefined;
    return db.columns.find((c) => c.id === activeView.groupByColumnId) ?? groupableColumns[0];
  }, [db, activeView, groupableColumns]);

  const explicitGroupColumn = useMemo(() => {
    if (!db || !activeView || !activeView.groupByColumnId) return undefined;
    return groupableColumns.find((c) => c.id === activeView.groupByColumnId);
  }, [db, activeView, groupableColumns]);

  const dateColumns = useMemo(
    () =>
      db
        ? db.columns.filter(
            (c) => c.type === 'date' || c.type === 'createdTime' || c.type === 'lastEditedTime'
          )
        : [],
    [db]
  );

  const activeDateColumn = useMemo(() => {
    if (!db || !activeView) return undefined;
    return db.columns.find((c) => c.id === activeView.dateColumnId) ?? dateColumns[0];
  }, [db, activeView, dateColumns]);

  // Hooks MUST run unconditionally before any early return
  const boardGroups = useMemo(
    () =>
      activeView?.type === 'board'
        ? groupRowsByColumn(processedRows, activeGroupColumn, {
            hideEmptyGroups: Boolean(activeView.hideEmptyGroups),
          })
        : [],
    [activeView?.type, activeView?.hideEmptyGroups, processedRows, activeGroupColumn]
  );

  const tableOrListGroups = useMemo(
    () =>
      (activeView?.type === 'table' || activeView?.type === 'list') && explicitGroupColumn
        ? groupRowsByColumn(processedRows, explicitGroupColumn, {
            hideEmptyGroups: Boolean(activeView.hideEmptyGroups),
          })
        : [],
    [activeView?.type, activeView?.hideEmptyGroups, processedRows, explicitGroupColumn]
  );

  const calendarCells = useMemo(
    () =>
      activeView?.type === 'calendar'
        ? buildCalendarGrid(calendarCursor.year, calendarCursor.month)
        : [],
    [activeView?.type, calendarCursor.year, calendarCursor.month]
  );

  const visibleTableColumns = useMemo(() => {
    if (!db || !activeView) return [];
    const vis = new Set(activeView.visiblePropertyIds);
    const cols = db.columns.filter((c) => c.type === 'title' || vis.has(c.id));
    return cols.length > 0 ? cols : db.columns;
  }, [db, activeView]);

  const visibleSelectedRowIds = useMemo(() => {
    const valid = new Set(processedRows.map((r) => r.id));
    return Array.from(selectedRowIds).filter((id) => valid.has(id));
  }, [processedRows, selectedRowIds]);

  useEffect(() => {
    setSelectedRowIds(new Set());
  }, [databaseId, activeView?.id]);

  useEffect(() => {
    const el = selectAllCheckboxRef.current;
    if (!el) return;
    el.indeterminate =
      visibleSelectedRowIds.length > 0 && visibleSelectedRowIds.length < processedRows.length;
  }, [visibleSelectedRowIds.length, processedRows.length]);

  useEffect(() => {
    const anyMenu =
      addViewMenuOpen ||
      viewMenuState ||
      propsMenuOpen ||
      dbMoreMenuOpen ||
      colMenuState ||
      addColMenuOpen ||
      rowIconPicker;
    if (!anyMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setAddViewMenuOpen(false);
        setViewMenuState(null);
        setPropsMenuOpen(false);
        setDbMoreMenuOpen(false);
        setColMenuState(null);
        setAddColMenuOpen(false);
        setRowIconPicker(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [addViewMenuOpen, viewMenuState, propsMenuOpen, dbMoreMenuOpen, colMenuState, addColMenuOpen, rowIconPicker]);

  if (!db || !activeView) {
    return (
      <div className="rounded-md border border-[var(--border)] p-4 text-sm text-[var(--muted-foreground)]">
        Database not found.
      </div>
    );
  }

  const handleAddOptionToColumn = (col: DatabaseColumn, option: PropertyOption) => {
    const trimmedName = option.name.trim();
    if (!trimmedName) return;
    const exists = (col.options ?? []).some(
      (o) => o.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (exists) {
      showToast(`Option "${trimmedName}" already exists`);
      return;
    }
    updateDatabaseColumn(db.id, col.id, {
      options: [...(col.options ?? []), { ...option, name: trimmedName }],
    });
  };

  const handleRenameColumnOption = (
    col: DatabaseColumn,
    option: PropertyOption,
    rawNextName: string
  ) => {
    const trimmed = rawNextName.trim();
    if (!trimmed || trimmed === option.name) {
      setOptionNameDrafts((prev) => {
        const next = { ...prev };
        delete next[option.id];
        return next;
      });
      return;
    }
    const duplicate = (col.options ?? []).some(
      (o) => o.id !== option.id && o.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      showToast(`Option "${trimmed}" already exists`);
      setOptionNameDrafts((prev) => {
        const next = { ...prev };
        delete next[option.id];
        return next;
      });
      return;
    }

    updateDatabaseColumn(db.id, col.id, {
      options: (col.options ?? []).map((o) => (o.id === option.id ? { ...o, name: trimmed } : o)),
    });

    // Update all rows (including trashed rows so restores keep the renamed option)
    const batchUpdates: Array<{ rowId: string; columnId: string; value: PropertyValue }> = [];
    for (const rowId of db.rowIds) {
      const row = workspace.pages[rowId];
      if (!row) continue;
      const val = getRowCellValue(row, col);
      if ((col.type === 'select' || col.type === 'status') && val === option.name) {
        batchUpdates.push({ rowId: row.id, columnId: col.id, value: trimmed });
      } else if (col.type === 'multiSelect' && Array.isArray(val) && val.includes(option.name)) {
        batchUpdates.push({
          rowId: row.id,
          columnId: col.id,
          value: val.map((tag) => (tag === option.name ? trimmed : tag)),
        });
      }
    }
    if (batchUpdates.length > 0) {
      updateDatabaseRowValues(batchUpdates);
    }

    // Keep view filters targeting this option synchronized
    for (const view of db.views) {
      const hasMatchingFilter = view.filters.some(
        (f) => f.columnId === col.id && f.value === option.name
      );
      if (hasMatchingFilter) {
        updateDatabaseView(db.id, view.id, {
          filters: view.filters.map((f) =>
            f.columnId === col.id && f.value === option.name ? { ...f, value: trimmed } : f
          ),
        });
      }
    }

    setOptionNameDrafts((prev) => {
      const next = { ...prev };
      delete next[option.id];
      return next;
    });
  };

  const handleRecolorColumnOption = (
    col: DatabaseColumn,
    optionId: string,
    color: NotionColor
  ) => {
    updateDatabaseColumn(db.id, col.id, {
      options: (col.options ?? []).map((o) => (o.id === optionId ? { ...o, color } : o)),
    });
    setEditingOptionColorId(null);
  };

  const handleDeleteColumnOption = (col: DatabaseColumn, optionId: string) => {
    updateDatabaseColumn(db.id, col.id, {
      options: (col.options ?? []).filter((o) => o.id !== optionId),
    });
  };

  const handleDuplicateView = (view: DatabaseView) => {
    const newId = addDatabaseView(db.id, view.type, `${view.name} Copy`);
    updateDatabaseView(db.id, newId, {
      visiblePropertyIds: [...view.visiblePropertyIds],
      filters: view.filters.map((f) => ({ ...f })),
      sorts: view.sorts.map((s) => ({ ...s })),
      groupByColumnId: view.groupByColumnId,
      dateColumnId: view.dateColumnId,
      cardCover: view.cardCover,
      hideEmptyGroups: view.hideEmptyGroups,
      wrapped: view.wrapped,
      aggregations: view.aggregations ? { ...view.aggregations } : undefined,
    });
    setViewMenuState(null);
  };

  const startColumnResize = (col: DatabaseColumn, e: React.PointerEvent<HTMLDivElement>) => {
    if (readOnly) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = col.width ?? 160;
    let latestWidth = startWidth;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      latestWidth = Math.max(96, Math.min(520, Math.round(startWidth + (ev.clientX - startX))));
      setResizingCol({ id: col.id, width: latestWidth });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      setResizingCol(null);
      updateDatabaseColumn(db.id, col.id, { width: latestWidth });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleExportCsv = async () => {
    const csv = exportDatabaseRowsToCsv(
      db,
      processedRows,
      visibleTableColumns,
      workspace.pages,
      workspace.databases
    );
    const safeName =
      (db.title || 'database').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
      'database';
    const saved = await triggerFileDownload(`${safeName}.csv`, csv, 'text/csv;charset=utf-8');
    setDbMoreMenuOpen(false);
    if (saved) showToast('Exported view to CSV');
  };

  const handleCsvFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || readOnly) return;
    try {
      const text = await file.text();
      const parsed = parseCsvText(text);
      if (parsed.length < 2) {
        showToast('CSV must contain a header row and at least one data row');
        return;
      }
      const headers = parsed[0];
      const titleCol = db.columns.find((c) => c.type === 'title') ?? db.columns[0];
      const colByHeaderIdx = headers.map((rawHeader, idx) => {
        const clean = rawHeader.trim();
        if (!clean) return null;
        const found = db.columns.find(
          (c) => c.name.trim().toLowerCase() === clean.toLowerCase()
        );
        if (found) return found;
        if (idx === 0 && !headers.some((h) => h.trim().toLowerCase() === titleCol.name.toLowerCase())) {
          return titleCol;
        }
        const newId = addDatabaseColumn(db.id, clean, 'text');
        return { id: newId, name: clean, type: 'text' as const };
      });

      let importedCount = 0;
      for (let r = 1; r < parsed.length; r += 1) {
        const rowCells = parsed[r];
        let rowTitle = 'Untitled';
        const initialValues: Record<string, PropertyValue> = {};

        rowCells.forEach((rawCell, idx) => {
          const col = colByHeaderIdx[idx];
          if (!col) return;
          const cell = rawCell.trim();
          if (col.type === 'title') {
            if (cell) rowTitle = cell;
            return;
          }
          if (
            col.type === 'createdTime' ||
            col.type === 'lastEditedTime' ||
            col.type === 'formula'
          ) {
            return;
          }
          if (col.type === 'checkbox') {
            initialValues[col.id] = /^(true|yes|1|✓|x)$/i.test(cell);
          } else if (col.type === 'number') {
            const stripped = cell.replace(/[$,%\s]/g, '').replace(/,/g, '');
            const num = Number(stripped);
            if (stripped && !Number.isNaN(num)) initialValues[col.id] = num;
          } else if (col.type === 'multiSelect') {
            initialValues[col.id] = cell
              ? cell.split(',').map((s) => s.trim()).filter(Boolean)
              : [];
          } else {
            initialValues[col.id] = cell || null;
          }
        });

        addDatabaseRow(db.id, initialValues, rowTitle);
        importedCount += 1;
      }
      showToast(`Imported ${importedCount} row${importedCount === 1 ? '' : 's'} from CSV`);
    } catch {
      showToast('Failed to parse CSV file');
    } finally {
      setDbMoreMenuOpen(false);
    }
  };

  const handleAddFilter = () => {
    const firstCol = db.columns.find((c) => c.type !== 'title') ?? db.columns[0];
    const nextFilter: DatabaseFilter = {
      id: `flt-${Date.now().toString(36)}`,
      columnId: firstCol.id,
      operator: defaultOperatorForColumn(firstCol),
      value: '',
    };
    updateDatabaseView(db.id, activeView.id, {
      filters: [...activeView.filters, nextFilter],
    });
    setFilterBarOpen(true);
  };

  const handleUpdateFilter = (filterId: string, patch: Partial<DatabaseFilter>) => {
    updateDatabaseView(db.id, activeView.id, {
      filters: activeView.filters.map((f) => (f.id === filterId ? { ...f, ...patch } : f)),
    });
  };

  const handleRemoveFilter = (filterId: string) => {
    updateDatabaseView(db.id, activeView.id, {
      filters: activeView.filters.filter((f) => f.id !== filterId),
    });
  };

  const handleAddSort = () => {
    const col = db.columns[0];
    const nextSort: DatabaseSort = {
      id: `srt-${Date.now().toString(36)}`,
      columnId: col.id,
      direction: 'asc',
    };
    updateDatabaseView(db.id, activeView.id, {
      sorts: [...activeView.sorts, nextSort],
    });
    setSortBarOpen(true);
  };

  const handleUpdateSort = (sortId: string, patch: Partial<DatabaseSort>) => {
    updateDatabaseView(db.id, activeView.id, {
      sorts: activeView.sorts.map((s) => (s.id === sortId ? { ...s, ...patch } : s)),
    });
  };

  const handleRemoveSort = (sortId: string) => {
    updateDatabaseView(db.id, activeView.id, {
      sorts: activeView.sorts.filter((s) => s.id !== sortId),
    });
  };

  const handleCreateColumn = () => {
    if (!newColName.trim()) return;
    addDatabaseColumn(db.id, newColName.trim(), newColType);
    setNewColName('');
    setAddColMenuOpen(false);
  };

  const toggleVisibleProperty = (colId: string) => {
    const cur = activeView.visiblePropertyIds;
    const next = cur.includes(colId) ? cur.filter((id) => id !== colId) : [...cur, colId];
    updateDatabaseView(db.id, activeView.id, { visiblePropertyIds: next });
  };

  const colBeingEdited = colMenuState
    ? db.columns.find((c) => c.id === colMenuState.columnId) ?? null
    : null;

  return (
    <div className={inline ? 'my-3' : ''}>
      <input
        ref={csvInputRef}
        type="file"
        accept=".csv,text/csv"
        onChange={handleCsvFileSelected}
        className="hidden"
      />
      {/* Inline title (editable) */}
      {inline && (
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[15px] font-semibold tracking-[-0.01em] text-[var(--foreground)]">
            <Table2 className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
            <input
              type="text"
              aria-label="Inline database title"
              disabled={readOnly}
              value={db.title}
              onChange={(e) => updateDatabaseSchema(db.id, { title: e.target.value })}
              placeholder="Untitled Database"
              className="min-w-0 flex-1 bg-transparent font-semibold text-[var(--foreground)] focus:outline-none"
            />
          </div>
          <span className="shrink-0 text-[12px] text-[var(--muted-foreground)] tabular-nums">
            {processedRows.length} {processedRows.length === 1 ? 'item' : 'items'}
          </span>
        </div>
      )}

      {/* Notion Database View Tabs + Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
        {/* Left: View Switcher Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto">
          {db.views.map((view) => {
            const isActive = view.id === activeView.id;
            const isViewMenuOpen = viewMenuState?.viewId === view.id;
            return (
              <div key={view.id} className="relative shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    if (isActive && !readOnly) {
                      const anchor = e.currentTarget;
                      setViewMenuState((cur) =>
                        cur?.viewId === view.id ? null : { viewId: view.id, anchor }
                      );
                    } else {
                      setActiveDatabaseView(db.id, view.id);
                      setViewMenuState(null);
                    }
                  }}
                  className={`relative inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'bg-[var(--surface-hover)] font-medium text-[var(--foreground)]'
                      : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]/60 hover:text-[var(--foreground)]'
                  }`}
                >
                  {viewIcon(view.type)}
                  <span>{view.name}</span>
                  {isActive && !readOnly && (
                    <ChevronDown className="h-3 w-3 text-[var(--muted-foreground)]" />
                  )}
                </button>

                {isViewMenuOpen && viewMenuState && !readOnly && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setViewMenuState(null)} />
                    <div
                      style={getAnchoredFixedRect(viewMenuState.anchor, 224)}
                      className="z-40 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-2 text-xs notion-popover"
                    >
                      <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                        View name
                        <input
                          type="text"
                          value={view.name}
                          onChange={(e) =>
                            updateDatabaseView(db.id, view.id, { name: e.target.value })
                          }
                          className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </label>
                      {view.type === 'table' && (
                        <button
                          type="button"
                          onClick={() =>
                            updateDatabaseView(db.id, view.id, { wrapped: !view.wrapped })
                          }
                          className="mt-2 flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <WrapText className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                            <span>Wrap cells</span>
                          </span>
                          {view.wrapped && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                        </button>
                      )}
                      {view.type === 'board' && (
                        <button
                          type="button"
                          onClick={() =>
                            updateDatabaseView(db.id, view.id, {
                              hideEmptyGroups: !view.hideEmptyGroups,
                            })
                          }
                          className="mt-2 flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                        >
                          <span>Hide empty groups</span>
                          {view.hideEmptyGroups && (
                            <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDuplicateView(view)}
                        className="mt-1.5 flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                      >
                        <Copy className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                        <span>Duplicate view</span>
                      </button>
                      {db.views.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            deleteDatabaseView(db.id, view.id);
                            setViewMenuState(null);
                          }}
                          className="mt-0.5 flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[#D44C47] hover:bg-[#FDEBEC] dark:hover:bg-[#3A2222]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete view</span>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}

          {!readOnly && (
            <div className="relative">
              <button
                type="button"
                aria-label="Add database view"
                onClick={() => setAddViewMenuOpen((v) => !v)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              {addViewMenuOpen && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setAddViewMenuOpen(false)} />
                  <div className="absolute left-0 top-8 z-30 w-44 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-1 notion-popover text-xs">
                    {(
                      [
                        ['table', 'Table view', <Table2 key="t" className="h-3.5 w-3.5" />],
                        ['board', 'Kanban Board', <Kanban key="b" className="h-3.5 w-3.5" />],
                        ['gallery', 'Gallery view', <LayoutGrid key="g" className="h-3.5 w-3.5" />],
                        ['list', 'List view', <List key="l" className="h-3.5 w-3.5" />],
                        ['calendar', 'Calendar view', <Calendar key="c" className="h-3.5 w-3.5" />],
                        ['timeline', 'Timeline (Gantt)', <GanttChart key="tl" className="h-3.5 w-3.5" />],
                        ['chart', 'Chart view', <BarChart3 key="ch" className="h-3.5 w-3.5" />],
                        ['pivot', 'Pivot Table', <Grid3X3 key="pv" className="h-3.5 w-3.5" />],
                        ['form', 'Intake Form', <ClipboardList key="fm" className="h-3.5 w-3.5" />],
                      ] as const
                    ).map(([type, label, icon]) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => {
                          addDatabaseView(db.id, type);
                          setAddViewMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                      >
                        <span className="text-[var(--muted-foreground)]">{icon}</span>
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Right: Filter, Sort, Properties, Search, Group-By, + New */}
        <div className="flex flex-wrap items-center gap-1.5">
          {activeView.type === 'board' && groupableColumns.length > 1 && (
            <label className="inline-flex items-center gap-1 text-xs text-[var(--muted-foreground)]">
              <span className="hidden sm:inline">Group:</span>
              <select
                aria-label="Group board by column"
                disabled={readOnly}
                value={activeGroupColumn?.id ?? ''}
                onChange={(e) =>
                  updateDatabaseView(db.id, activeView.id, { groupByColumnId: e.target.value })
                }
                className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-1 text-xs text-[var(--foreground)] focus:outline-none disabled:opacity-60"
              >
                {groupableColumns.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {(activeView.type === 'table' || activeView.type === 'list') &&
            groupableColumns.length > 0 &&
            (!readOnly || Boolean(explicitGroupColumn)) && (
              <div className="relative">
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => setGroupMenuOpen((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] whitespace-nowrap shrink-0 transition-colors ${
                    explicitGroupColumn
                      ? 'bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                      : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
                  } disabled:opacity-70`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>
                    {explicitGroupColumn ? `Group: ${explicitGroupColumn.name}` : 'Group'}
                  </span>
                </button>

                {groupMenuOpen && !readOnly && (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      onClick={() => setGroupMenuOpen(false)}
                    />
                    <div className="absolute right-0 top-8 z-40 w-52 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-1.5 text-xs notion-popover">
                      <div className="mb-1 px-2 py-0.5 text-[11px] font-medium text-[var(--muted-foreground)]">
                        Group by
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          updateDatabaseView(db.id, activeView.id, { groupByColumnId: undefined });
                          setGroupMenuOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                      >
                        <span>None</span>
                        {!explicitGroupColumn && (
                          <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                        )}
                      </button>
                      {groupableColumns.map((col) => {
                        const active = explicitGroupColumn?.id === col.id;
                        return (
                          <button
                            key={col.id}
                            type="button"
                            onClick={() => {
                              updateDatabaseView(db.id, activeView.id, {
                                groupByColumnId: col.id,
                              });
                              setCollapsedGroups({});
                              setGroupMenuOpen(false);
                            }}
                            className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                          >
                            <span className="flex items-center gap-1.5 truncate">
                              {columnIcon(col.type)}
                              <span className="truncate">{col.name}</span>
                            </span>
                            {active && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                          </button>
                        );
                      })}
                      {explicitGroupColumn && (
                        <div className="mt-1 border-t border-[var(--border)] pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              updateDatabaseView(db.id, activeView.id, {
                                hideEmptyGroups: !activeView.hideEmptyGroups,
                              })
                            }
                            className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                          >
                            <span>Hide empty groups</span>
                            {activeView.hideEmptyGroups && (
                              <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

          {(activeView.type === 'calendar' || activeView.type === 'timeline') && dateColumns.length > 1 && (
            <label className="inline-flex items-center gap-1 text-xs text-[var(--muted-foreground)]">
              <span className="hidden sm:inline">By:</span>
              <select
                aria-label="Date column"
                disabled={readOnly}
                value={activeDateColumn?.id ?? ''}
                onChange={(e) =>
                  updateDatabaseView(db.id, activeView.id, { dateColumnId: e.target.value })
                }
                className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-1 text-xs text-[var(--foreground)] focus:outline-none disabled:opacity-60"
              >
                {dateColumns.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Properties Visibility + View Display Options */}
          {!readOnly && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setPropsMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] whitespace-nowrap shrink-0 transition-colors"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Properties</span>
              </button>

              {propsMenuOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setPropsMenuOpen(false)} />
                  <div className="absolute right-0 top-8 z-40 w-60 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-2 text-xs notion-popover">
                    <div className="mb-1.5 px-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                      Shown in {activeView.name}
                    </div>
                    <div className="max-h-48 space-y-0.5 overflow-y-auto">
                      {db.columns.map((col) => {
                        const isTitle = col.type === 'title';
                        const shown = isTitle || activeView.visiblePropertyIds.includes(col.id);
                        return (
                          <button
                            key={col.id}
                            type="button"
                            disabled={isTitle}
                            onClick={() => toggleVisibleProperty(col.id)}
                            className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-[var(--surface-hover)] disabled:opacity-60"
                          >
                            <span className="flex items-center gap-1.5 truncate text-[var(--foreground)]">
                              {columnIcon(col.type)}
                              <span className="truncate">{col.name}</span>
                            </span>
                            {shown && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                          </button>
                        );
                      })}
                    </div>
                    {activeView.type === 'table' && (
                      <div className="mt-2 border-t border-[var(--border)] pt-2 space-y-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateDatabaseView(db.id, activeView.id, {
                              wrapped: !activeView.wrapped,
                            })
                          }
                          className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <WrapText className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                            <span>Wrap cells</span>
                          </span>
                          {activeView.wrapped && (
                            <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateDatabaseView(db.id, activeView.id, {
                              showSubItems: !activeView.showSubItems,
                            })
                          }
                          className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <CornerDownRight className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                            <span>Nested Sub-items</span>
                          </span>
                          {activeView.showSubItems && (
                            <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                          )}
                        </button>
                      </div>
                    )}
                    {activeView.type === 'board' && (
                      <div className="mt-2 border-t border-[var(--border)] pt-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateDatabaseView(db.id, activeView.id, {
                              hideEmptyGroups: !activeView.hideEmptyGroups,
                            })
                          }
                          className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                        >
                          <span>Hide empty groups</span>
                          {activeView.hideEmptyGroups && (
                            <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                          )}
                        </button>
                      </div>
                    )}
                    {activeView.type === 'gallery' && (
                      <div className="mt-2 border-t border-[var(--border)] pt-2 space-y-1">
                        <div className="px-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                          Card preview
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              ['cover', 'Cover'],
                              ['content', 'Content'],
                              ['none', 'None'],
                            ] as const
                          ).map(([mode, label]) => {
                            const active = (activeView.cardCover ?? 'cover') === mode;
                            return (
                              <button
                                key={mode}
                                type="button"
                                onClick={() =>
                                  updateDatabaseView(db.id, activeView.id, { cardCover: mode })
                                }
                                className={`rounded px-1.5 py-1 text-[11px] ${
                                  active
                                    ? 'bg-[var(--accent)]/15 font-medium text-[var(--accent)]'
                                    : 'text-[var(--foreground)] hover:bg-[var(--surface-hover)]'
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {(!readOnly || activeView.filters.length > 0) && (
            <button
              type="button"
              onClick={() => {
                if (readOnly) {
                  setFilterBarOpen((v) => !v);
                  return;
                }
                if (activeView.filters.length === 0) handleAddFilter();
                else setFilterBarOpen((v) => !v);
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] whitespace-nowrap shrink-0 transition-colors ${
                activeView.filters.length > 0
                  ? 'text-[var(--accent)] bg-[var(--accent)]/10 font-medium'
                  : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              <span>Filter{activeView.filters.length > 0 ? ` (${activeView.filters.length})` : ''}</span>
            </button>
          )}

          {(!readOnly || activeView.sorts.length > 0) && (
            <button
              type="button"
              onClick={() => {
                if (readOnly) {
                  setSortBarOpen((v) => !v);
                  return;
                }
                if (activeView.sorts.length === 0) handleAddSort();
                else setSortBarOpen((v) => !v);
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] whitespace-nowrap shrink-0 transition-colors ${
                activeView.sorts.length > 0
                  ? 'text-[var(--accent)] bg-[var(--accent)]/10 font-medium'
                  : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
              }`}
            >
              <ArrowDownUp className="h-3.5 w-3.5" />
              <span>Sort{activeView.sorts.length > 0 ? ` (${activeView.sorts.length})` : ''}</span>
            </button>
          )}

          {/* Quick Sub-items toggle on Table view */}
          {activeView.type === 'table' && !readOnly && (
            <button
              type="button"
              onClick={() =>
                updateDatabaseView(db.id, activeView.id, {
                  showSubItems: !activeView.showSubItems,
                })
              }
              title="Toggle nested sub-item hierarchy"
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] whitespace-nowrap shrink-0 transition-colors ${
                activeView.showSubItems
                  ? 'bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                  : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
              }`}
            >
              <CornerDownRight className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Sub-items</span>
            </button>
          )}

          {/* Schema ER Visualizer trigger */}
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('folio:open-schema-visualizer'))}
            title="Visualize database relations & rollups ER schema"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] whitespace-nowrap shrink-0 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
          >
            <GitFork className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Schema</span>
          </button>

          {/* Database Macro Buttons Builder Popover */}
          {!readOnly && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const defaultCol =
                    db.columns.find((c) => c.type === 'status' || c.type === 'select') ??
                    db.columns.find((c) => c.type !== 'title');
                  if (!macroMatchCol && defaultCol) setMacroMatchCol(defaultCol.id);
                  if (!macroTargetCol && defaultCol) setMacroTargetCol(defaultCol.id);
                  setMacrosOpen((v) => !v);
                }}
                title="Create & manage one-click multi-step macro buttons"
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] whitespace-nowrap shrink-0 transition-colors ${
                  (db.macros?.length ?? 0) > 0
                    ? 'bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                    : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
                }`}
              >
                <Play className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  Macros{(db.macros?.length ?? 0) > 0 ? ` (${db.macros?.length})` : ''}
                </span>
              </button>

              {macrosOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setMacrosOpen(false)} />
                  <div className="absolute right-0 top-8 z-40 w-80 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-3 text-xs notion-popover">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--foreground)]">
                        <Play className="h-3.5 w-3.5 text-[var(--accent)]" />
                        Database Macro Buttons
                      </span>
                      <button
                        type="button"
                        aria-label="Close macros popover"
                        onClick={() => setMacrosOpen(false)}
                        className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="mb-3 max-h-36 space-y-1.5 overflow-y-auto">
                      {(db.macros ?? []).length === 0 ? (
                        <div className="rounded bg-[var(--sidebar-bg)] px-2.5 py-2 text-[11px] text-[var(--muted-foreground)]">
                          No macro buttons yet. Define a declarative button below.
                        </div>
                      ) : (
                        (db.macros ?? []).map((macro) => (
                          <div
                            key={macro.id}
                            className="flex items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1.5"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                runDatabaseMacro(db.id, macro.id);
                                setMacrosOpen(false);
                              }}
                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:text-[var(--accent)]"
                            >
                              <span>{macro.icon}</span>
                              <span className="truncate font-medium text-[var(--foreground)]">
                                {macro.name}
                              </span>
                              <span className="text-[10px] text-[var(--muted-foreground)]">
                                ({macro.steps.length} step{macro.steps.length === 1 ? '' : 's'})
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete macro ${macro.name}`}
                              onClick={() => deleteDatabaseMacro(db.id, macro.id)}
                              className="rounded p-1 text-[var(--muted-foreground)] hover:bg-red-500/10 hover:text-red-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!macroName.trim()) return;
                        const col = db.columns.find((c) => c.id === macroTargetCol);
                        const parsedVal: PropertyValue =
                          col?.type === 'checkbox'
                            ? /^(true|1|yes)$/i.test(macroTargetVal)
                            : col?.type === 'number'
                            ? Number(macroTargetVal) || 0
                            : macroTargetVal;
                        addDatabaseMacro(db.id, {
                          name: macroName.trim(),
                          icon: macroIcon.trim() || '⚡',
                          color: 'blue',
                          steps: [
                            macroStepType === 'createRow'
                              ? {
                                  id: `st-${Date.now().toString(36)}`,
                                  type: 'createRow',
                                  rowTitle: macroRowTitle.trim() || 'New Item',
                                  rowIcon: macroIcon.trim() || '⚡',
                                  setValues: macroTargetCol ? { [macroTargetCol]: parsedVal } : {},
                                }
                              : macroStepType === 'updateMatchingRows'
                              ? {
                                  id: `st-${Date.now().toString(36)}`,
                                  type: 'updateMatchingRows',
                                  matchColumnId: macroMatchCol || undefined,
                                  matchValue: macroMatchVal || undefined,
                                  setValues: macroTargetCol ? { [macroTargetCol]: parsedVal } : {},
                                }
                              : {
                                  id: `st-${Date.now().toString(36)}`,
                                  type: 'appendDailyLog',
                                  logText: macroLogText.trim() || `Ran ${macroName.trim()} on ${db.title}`,
                                },
                          ],
                        });
                        setMacroName('');
                        setMacroLogText('');
                      }}
                      className="space-y-2 border-t border-[var(--border)] pt-2.5"
                    >
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          aria-label="Macro icon"
                          value={macroIcon}
                          onChange={(e) => setMacroIcon(e.target.value)}
                          className="w-10 rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-1 text-center"
                        />
                        <input
                          type="text"
                          aria-label="Macro button name"
                          value={macroName}
                          onChange={(e) => setMacroName(e.target.value)}
                          placeholder="Button name (e.g. Start Sprint)…"
                          className="min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1"
                        />
                      </div>

                      <select
                        aria-label="Macro action type"
                        value={macroStepType}
                        onChange={(e) => setMacroStepType(e.target.value as DatabaseMacroStepType)}
                        className="w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1"
                      >
                        <option value="createRow">Action: Create new row</option>
                        <option value="updateMatchingRows">Action: Update matching rows</option>
                        <option value="appendDailyLog">Action: Append note to Daily Note</option>
                      </select>

                      {macroStepType === 'createRow' && (
                        <input
                          type="text"
                          aria-label="New row title"
                          value={macroRowTitle}
                          onChange={(e) => setMacroRowTitle(e.target.value)}
                          placeholder="Row title…"
                          className="w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1"
                        />
                      )}

                      {macroStepType === 'updateMatchingRows' && (
                        <div className="grid grid-cols-2 gap-1.5">
                          <select
                            aria-label="Match property"
                            value={macroMatchCol}
                            onChange={(e) => setMacroMatchCol(e.target.value)}
                            className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-1"
                          >
                            {db.columns.map((c) => (
                              <option key={c.id} value={c.id}>
                                If {c.name}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            aria-label="Match value"
                            value={macroMatchVal}
                            onChange={(e) => setMacroMatchVal(e.target.value)}
                            placeholder="equals…"
                            className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1"
                          />
                        </div>
                      )}

                      {macroStepType !== 'appendDailyLog' ? (
                        <div className="grid grid-cols-2 gap-1.5">
                          <select
                            aria-label="Set property"
                            value={macroTargetCol}
                            onChange={(e) => setMacroTargetCol(e.target.value)}
                            className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-1"
                          >
                            {db.columns
                              .filter(
                                (c) =>
                                  c.type !== 'title' &&
                                  c.type !== 'formula' &&
                                  c.type !== 'rollup' &&
                                  c.type !== 'createdTime' &&
                                  c.type !== 'lastEditedTime'
                              )
                              .map((c) => (
                                <option key={c.id} value={c.id}>
                                  Set {c.name}
                                </option>
                              ))}
                          </select>
                          <input
                            type="text"
                            aria-label="Set property value"
                            value={macroTargetVal}
                            onChange={(e) => setMacroTargetVal(e.target.value)}
                            placeholder="value…"
                            className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1"
                          />
                        </div>
                      ) : (
                        <input
                          type="text"
                          aria-label="Daily log text"
                          value={macroLogText}
                          onChange={(e) => setMacroLogText(e.target.value)}
                          placeholder="Daily Note entry text…"
                          className="w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1"
                        />
                      )}

                      <button
                        type="submit"
                        disabled={!macroName.trim()}
                        className="w-full rounded-md bg-[var(--accent)] px-2.5 py-1.5 font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
                      >
                        Add Macro Button
                      </button>
                    </form>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Offline Database Automations Popover */}
          {!readOnly && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const firstTriggerCol =
                    db.columns.find((c) => c.type === 'status' || c.type === 'select') ??
                    db.columns.find((c) => c.type !== 'title');
                  const firstActionCol =
                    db.columns.find((c) => c.type === 'checkbox') ??
                    db.columns.find((c) => c.type !== 'title' && c.id !== firstTriggerCol?.id) ??
                    firstTriggerCol;
                  if (!autoTriggerCol && firstTriggerCol) setAutoTriggerCol(firstTriggerCol.id);
                  if (!autoActionCol && firstActionCol) setAutoActionCol(firstActionCol.id);
                  setAutomationsOpen((v) => !v);
                }}
                title="Offline trigger-action automations"
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] whitespace-nowrap shrink-0 transition-colors ${
                  (db.automations?.filter((r) => r.enabled).length ?? 0) > 0
                    ? 'bg-amber-500/12 font-medium text-amber-700 dark:text-amber-300'
                    : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
                }`}
              >
                <Zap className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  Automations
                  {(db.automations?.filter((r) => r.enabled).length ?? 0) > 0
                    ? ` (${db.automations?.filter((r) => r.enabled).length})`
                    : ''}
                </span>
              </button>

              {automationsOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setAutomationsOpen(false)} />
                  <div className="absolute right-0 top-8 z-40 w-80 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-3 text-xs notion-popover">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--foreground)]">
                        <Zap className="h-3.5 w-3.5 text-amber-500" />
                        Offline Automations
                      </span>
                      <button
                        type="button"
                        onClick={() => setAutomationsOpen(false)}
                        className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="mb-3 max-h-40 space-y-1.5 overflow-y-auto">
                      {(db.automations ?? []).length === 0 ? (
                        <div className="rounded bg-[var(--sidebar-bg)] px-2.5 py-2 text-[11px] text-[var(--muted-foreground)]">
                          No automations yet. Add a declarative rule below.
                        </div>
                      ) : (
                        (db.automations ?? []).map((rule) => (
                          <div
                            key={rule.id}
                            className="flex items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1.5"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-medium text-[var(--foreground)]">
                                {rule.name}
                              </div>
                              <div className="truncate text-[10.5px] text-[var(--muted-foreground)]">
                                {rule.triggerType === 'rowCreated'
                                  ? 'When item created'
                                  : rule.triggerType === 'checkboxChecked'
                                  ? `When ${rule.triggerColumnId} checked`
                                  : `When ${rule.triggerColumnId} = ${String(rule.triggerValue ?? '')}`}{' '}
                                →{' '}
                                {rule.actionType === 'setTodayDate'
                                  ? `Stamp today on ${rule.actionColumnId}`
                                  : rule.actionType === 'appendTag'
                                  ? `Add tag "${String(rule.actionValue ?? '')}"`
                                  : `Set ${rule.actionColumnId} = ${String(rule.actionValue ?? '')}`}
                              </div>
                            </div>
                            <input
                              type="checkbox"
                              checked={rule.enabled}
                              aria-label={`Toggle automation ${rule.name}`}
                              onChange={() => toggleDatabaseAutomation(db.id, rule.id)}
                              className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
                            />
                            <button
                              type="button"
                              aria-label={`Delete automation ${rule.name}`}
                              onClick={() => deleteDatabaseAutomation(db.id, rule.id)}
                              className="rounded p-0.5 text-[var(--muted-foreground)] hover:text-red-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="space-y-2 border-t border-[var(--border)] pt-2.5">
                      <div className="text-[11px] font-medium text-[var(--muted-foreground)]">
                        New Automation Rule
                      </div>
                      <input
                        type="text"
                        value={autoName}
                        onChange={(e) => setAutoName(e.target.value)}
                        placeholder="Rule name (e.g. Stamp date on Done)"
                        className="w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none"
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <select
                          value={autoTriggerType}
                          onChange={(e) =>
                            setAutoTriggerType(e.target.value as AutomationTriggerType)
                          }
                          className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-1 text-[11px]"
                        >
                          <option value="propertyEquals">When property =</option>
                          <option value="checkboxChecked">When checkbox ✓</option>
                          <option value="rowCreated">When item created</option>
                        </select>
                        {autoTriggerType !== 'rowCreated' && (
                          <select
                            value={autoTriggerCol}
                            onChange={(e) => setAutoTriggerCol(e.target.value)}
                            className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-1 text-[11px]"
                          >
                            {db.columns
                              .filter((c) => c.type !== 'title')
                              .map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                          </select>
                        )}
                      </div>
                      {autoTriggerType === 'propertyEquals' && (
                        <input
                          type="text"
                          value={autoTriggerVal}
                          onChange={(e) => setAutoTriggerVal(e.target.value)}
                          placeholder="Trigger value (e.g. Done)"
                          className="w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs"
                        />
                      )}
                      <div className="grid grid-cols-2 gap-1.5">
                        <select
                          value={autoActionType}
                          onChange={(e) =>
                            setAutoActionType(e.target.value as AutomationActionType)
                          }
                          className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-1 text-[11px]"
                        >
                          <option value="setProperty">Set property</option>
                          <option value="setTodayDate">Stamp today date</option>
                          <option value="appendTag">Append tag</option>
                        </select>
                        <select
                          value={autoActionCol}
                          onChange={(e) => setAutoActionCol(e.target.value)}
                          className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-1 text-[11px]"
                        >
                          {db.columns
                            .filter(
                              (c) =>
                                c.type !== 'title' &&
                                c.type !== 'formula' &&
                                c.type !== 'rollup' &&
                                c.type !== 'createdTime' &&
                                c.type !== 'lastEditedTime'
                            )
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                        </select>
                      </div>
                      {autoActionType !== 'setTodayDate' && (
                        <input
                          type="text"
                          value={autoActionVal}
                          onChange={(e) => setAutoActionVal(e.target.value)}
                          placeholder="Action value (true/false or text)"
                          className="w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (!autoActionCol) return;
                          const targetCol = db.columns.find((c) => c.id === autoActionCol);
                          const parsedVal: PropertyValue =
                            targetCol?.type === 'checkbox'
                              ? autoActionVal.toLowerCase() === 'true'
                              : targetCol?.type === 'number'
                              ? Number(autoActionVal) || 0
                              : autoActionVal;
                          addDatabaseAutomation(db.id, {
                            name: autoName.trim() || 'Custom Automation',
                            enabled: true,
                            triggerType: autoTriggerType,
                            triggerColumnId:
                              autoTriggerType === 'rowCreated' ? undefined : autoTriggerCol,
                            triggerValue:
                              autoTriggerType === 'propertyEquals' ? autoTriggerVal : undefined,
                            actionType: autoActionType,
                            actionColumnId: autoActionCol,
                            actionValue:
                              autoActionType === 'setTodayDate' ? undefined : parsedVal,
                          });
                          setAutoName('');
                        }}
                        className="w-full rounded bg-[var(--accent)] py-1.5 text-xs font-medium text-white hover:opacity-90"
                      >
                        Add Automation
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {searchOpen ? (
            <div className="flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-0.5">
              <Search className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
              <input
                ref={searchInputRef}
                type="text"
                autoFocus
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setQuickSearch('');
                    setSearchOpen(false);
                  }
                }}
                placeholder="Type to search..."
                className="w-28 sm:w-36 bg-transparent text-xs text-[var(--foreground)] focus:outline-none"
              />
              <button
                type="button"
                aria-label="Close database search"
                onClick={() => {
                  setQuickSearch('');
                  setSearchOpen(false);
                }}
                className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-label="Search database"
              onClick={() => setSearchOpen(true)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <Search className="h-3.5 w-3.5" />
            </button>
          )}

          {/* CSV Export / Import Menu */}
          <div className="relative">
            <button
              type="button"
              aria-label="Database actions"
              title="Database actions (CSV)"
              onClick={() => setDbMoreMenuOpen((v) => !v)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
            {dbMoreMenuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setDbMoreMenuOpen(false)} />
                <div className="absolute right-0 top-8 z-40 w-44 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-1 text-xs notion-popover">
                  <button
                    type="button"
                    onClick={() => {
                      void handleExportCsv();
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                  >
                    <Download className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                    <span>Export CSV</span>
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => csvInputRef.current?.click()}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                    >
                      <Upload className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                      <span>Import CSV</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          {!readOnly && (
            <div className="relative inline-flex items-center shrink-0">
              <button
                type="button"
                onClick={() => {
                  const statusCol = db.columns.find((c) => c.type === 'status' || c.type === 'select');
                  const defaultStatus = statusCol?.options?.[0]?.name;
                  const rowId = addDatabaseRow(
                    db.id,
                    statusCol && defaultStatus ? { [statusCol.id]: defaultStatus } : {}
                  );
                  setSidePeekPageId(rowId);
                }}
                className="inline-flex items-center gap-1 rounded-l-md bg-[var(--accent)] px-2.5 py-1 text-[12.5px] font-medium text-white hover:bg-[var(--accent-hover)] whitespace-nowrap transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New</span>
              </button>
              <button
                type="button"
                aria-label="New from template"
                title="Database templates"
                onClick={() => {
                  setNewMenuOpen((v) => !v);
                  setCreatingTemplate(false);
                }}
                className="inline-flex items-center justify-center rounded-r-md border-l border-white/25 bg-[var(--accent)] px-1.5 py-1 text-white hover:bg-[var(--accent-hover)] transition-colors"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>

              {newMenuOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setNewMenuOpen(false)} />
                  <div className="absolute right-0 top-8 z-40 w-64 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-1.5 text-xs notion-popover">
                    <div className="px-2 py-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                      Database templates
                    </div>
                    {(db.templates ?? []).length === 0 ? (
                      <div className="px-2 py-2 text-[11.5px] text-[var(--muted-foreground)]">
                        No templates yet. Create one to pre-fill properties &amp; body.
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        {(db.templates ?? []).map((tpl) => (
                          <div
                            key={tpl.id}
                            className="group/tpl flex items-center justify-between gap-1 rounded px-1.5 py-1 hover:bg-[var(--surface-hover)]"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                const rowId = addDatabaseRowFromTemplate(db.id, tpl.id);
                                setNewMenuOpen(false);
                                if (rowId) setSidePeekPageId(rowId);
                              }}
                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[var(--foreground)]"
                            >
                              <PageIcon icon={tpl.icon} className="h-3.5 w-3.5 text-xs" />
                              <span className="truncate font-medium">{tpl.name}</span>
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete template ${tpl.name}`}
                              onClick={() => deleteDatabaseTemplate(db.id, tpl.id)}
                              className="rounded p-0.5 text-[var(--muted-foreground)] opacity-0 group-hover/tpl:opacity-100 hover:text-[#D44C47]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="mt-1.5 border-t border-[var(--border)] pt-1.5">
                      {creatingTemplate ? (
                        <div className="space-y-1.5 p-1">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={tplIcon}
                              onChange={(e) => setTplIcon(e.target.value)}
                              aria-label="Template emoji"
                              className="w-9 rounded border border-[var(--border)] bg-[var(--background)] px-1 py-1 text-center text-xs"
                            />
                            <input
                              type="text"
                              autoFocus
                              value={tplName}
                              onChange={(e) => setTplName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && tplName.trim()) {
                                  const statusCol = db.columns.find((c) => c.type === 'status' || c.type === 'select');
                                  addDatabaseTemplate(db.id, {
                                    name: tplName.trim(),
                                    icon: tplIcon.trim() || '📄',
                                    values:
                                      statusCol && statusCol.options?.[0]
                                        ? { [statusCol.id]: statusCol.options[0].name }
                                        : {},
                                    content: {
                                      type: 'doc',
                                      content: [
                                        {
                                          type: 'heading',
                                          attrs: { level: 2 },
                                          content: [{ type: 'text', text: 'Overview' }],
                                        },
                                        { type: 'paragraph' },
                                      ],
                                    },
                                  });
                                  setTplName('');
                                  setCreatingTemplate(false);
                                }
                              }}
                              placeholder="Template name..."
                              className="min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                            />
                          </div>
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setCreatingTemplate(false)}
                              className="rounded px-2 py-0.5 text-[11px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (!tplName.trim()) return;
                                const statusCol = db.columns.find((c) => c.type === 'status' || c.type === 'select');
                                addDatabaseTemplate(db.id, {
                                  name: tplName.trim(),
                                  icon: tplIcon.trim() || '📄',
                                  values:
                                    statusCol && statusCol.options?.[0]
                                      ? { [statusCol.id]: statusCol.options[0].name }
                                      : {},
                                  content: {
                                    type: 'doc',
                                    content: [
                                      {
                                        type: 'heading',
                                        attrs: { level: 2 },
                                        content: [{ type: 'text', text: 'Overview' }],
                                      },
                                      { type: 'paragraph' },
                                    ],
                                  },
                                });
                                setTplName('');
                                setCreatingTemplate(false);
                              }}
                              className="rounded bg-[var(--accent)] px-2 py-0.5 text-[11px] font-medium text-white"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setCreatingTemplate(true)}
                          className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[var(--accent)] hover:bg-[var(--surface-hover)]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>New template</span>
                        </button>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Pinned Quick Filter Pills */}
      {((activeView.quickFilters?.length ?? 0) > 0 || activeView.filters.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)]/70 py-1.5 text-[11.5px]">
          <button
            type="button"
            onClick={() =>
              updateDatabaseView(db.id, activeView.id, { activeQuickFilterId: undefined })
            }
            className={`rounded-md px-2 py-0.5 transition-colors ${
              !activeView.activeQuickFilterId
                ? 'bg-[var(--foreground)] font-medium text-[var(--background)]'
                : 'bg-[var(--sidebar-bg)] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
            }`}
          >
            All
          </button>
          {(activeView.quickFilters ?? []).map((qf) => {
            const isActive = activeView.activeQuickFilterId === qf.id;
            return (
              <span
                key={qf.id}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 transition-colors ${
                  isActive
                    ? 'border-[var(--accent)] bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    updateDatabaseView(db.id, activeView.id, {
                      activeQuickFilterId: isActive ? undefined : qf.id,
                    })
                  }
                  className="inline-flex items-center gap-1"
                >
                  <Bookmark className="h-2.5 w-2.5 opacity-70" />
                  <span>{qf.label}</span>
                </button>
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={`Remove quick filter ${qf.label}`}
                    onClick={() =>
                      updateDatabaseView(db.id, activeView.id, {
                        quickFilters: (activeView.quickFilters ?? []).filter((x) => x.id !== qf.id),
                        activeQuickFilterId: isActive ? undefined : activeView.activeQuickFilterId,
                      })
                    }
                    className="ml-0.5 text-[var(--muted-foreground)] hover:text-[#D44C47]"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </span>
            );
          })}
          {!readOnly && activeView.filters.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const first = activeView.filters[0];
                const col = db.columns.find((c) => c.id === first.columnId);
                const label = `${col?.name ?? 'Filter'}: ${first.value || OPERATOR_LABELS[first.operator]}`;
                const nextQf: DatabaseQuickFilter = {
                  id: `qf-${Date.now().toString(36)}`,
                  label,
                  filter: {
                    columnId: first.columnId,
                    operator: first.operator,
                    value: first.value,
                  },
                };
                updateDatabaseView(db.id, activeView.id, {
                  quickFilters: [...(activeView.quickFilters ?? []), nextQf],
                  filters: activeView.filters.slice(1),
                  activeQuickFilterId: nextQf.id,
                });
                showToast(`Pinned quick filter "${label}"`);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-dashed border-[var(--border-strong)] px-2 py-0.5 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <Plus className="h-3 w-3" />
              <span>Pin current filter</span>
            </button>
          )}
        </div>
      )}

      {/* Filter Builder Bar */}
      {(filterBarOpen || activeView.filters.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] py-2 text-xs">
          {activeView.filters.map((flt) => {
            const col = db.columns.find((c) => c.id === flt.columnId) ?? db.columns[0];
            const allowedOps = getAllowedOperatorsForType(col.type);
            const activeOp = allowedOps.includes(flt.operator) ? flt.operator : allowedOps[0];
            const needsValue = !['isEmpty', 'isNotEmpty', 'isChecked', 'isUnchecked'].includes(
              activeOp
            );
            return (
              <div
                key={flt.id}
                className="flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] px-2 py-1"
              >
                <select
                  aria-label="Filter property"
                  disabled={readOnly}
                  value={flt.columnId}
                  onChange={(e) => {
                    const nextCol = db.columns.find((c) => c.id === e.target.value);
                    handleUpdateFilter(flt.id, {
                      columnId: e.target.value,
                      operator: defaultOperatorForColumn(nextCol),
                      value: '',
                    });
                  }}
                  className="bg-transparent font-medium text-[var(--foreground)] focus:outline-none disabled:opacity-70"
                >
                  {db.columns.map((c) => (
                    <option key={c.id} value={c.id} className="bg-[var(--popover-bg)]">
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter operator"
                  disabled={readOnly}
                  value={activeOp}
                  onChange={(e) =>
                    handleUpdateFilter(flt.id, { operator: e.target.value as FilterOperator })
                  }
                  className="bg-transparent text-[var(--muted-foreground)] focus:outline-none disabled:opacity-70"
                >
                  {allowedOps.map((op) => (
                    <option key={op} value={op} className="bg-[var(--popover-bg)]">
                      {OPERATOR_LABELS[op]}
                    </option>
                  ))}
                </select>
                {needsValue && (
                  col.options && col.options.length > 0 && (activeOp === 'is' || activeOp === 'isNot') ? (
                    <select
                      aria-label="Filter value"
                      disabled={readOnly}
                      value={flt.value}
                      onChange={(e) => handleUpdateFilter(flt.id, { value: e.target.value })}
                      className="rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 text-[var(--foreground)] focus:outline-none disabled:opacity-70"
                    >
                      <option value="">Any</option>
                      {col.options.map((o) => (
                        <option key={o.id} value={o.name}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={
                        col.type === 'number'
                          ? 'number'
                          : col.type === 'date' ||
                            col.type === 'createdTime' ||
                            col.type === 'lastEditedTime'
                          ? 'date'
                          : 'text'
                      }
                      aria-label="Filter value"
                      disabled={readOnly}
                      value={flt.value}
                      onChange={(e) => handleUpdateFilter(flt.id, { value: e.target.value })}
                      placeholder="Value..."
                      className="w-28 rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 text-[var(--foreground)] focus:outline-none disabled:opacity-70"
                    />
                  )
                )}
                {!readOnly && (
                  <button
                    type="button"
                    aria-label="Remove filter"
                    onClick={() => handleRemoveFilter(flt.id)}
                    className="ml-0.5 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
          {!readOnly && (
            <>
              <button
                type="button"
                onClick={handleAddFilter}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
              >
                <Plus className="h-3 w-3" />
                <span>Add filter</span>
              </button>
              {activeView.filters.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    updateDatabaseView(db.id, activeView.id, { filters: [] });
                    setFilterBarOpen(false);
                  }}
                  className="rounded px-2 py-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                >
                  Clear
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* Sort Builder Bar */}
      {(sortBarOpen || activeView.sorts.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] py-2 text-xs">
          {activeView.sorts.map((srt) => (
            <div
              key={srt.id}
              className="flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] px-2 py-1"
            >
              <select
                aria-label="Sort column"
                disabled={readOnly}
                value={srt.columnId}
                onChange={(e) => handleUpdateSort(srt.id, { columnId: e.target.value })}
                className="bg-transparent font-medium text-[var(--foreground)] focus:outline-none disabled:opacity-70"
              >
                {db.columns.map((c) => (
                  <option key={c.id} value={c.id} className="bg-[var(--popover-bg)]">
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Sort direction"
                disabled={readOnly}
                value={srt.direction}
                onChange={(e) =>
                  handleUpdateSort(srt.id, { direction: e.target.value as 'asc' | 'desc' })
                }
                className="bg-transparent text-[var(--muted-foreground)] focus:outline-none disabled:opacity-70"
              >
                <option value="asc" className="bg-[var(--popover-bg)]">Ascending</option>
                <option value="desc" className="bg-[var(--popover-bg)]">Descending</option>
              </select>
              {!readOnly && (
                <button
                  type="button"
                  aria-label="Remove sort"
                  onClick={() => handleRemoveSort(srt.id)}
                  className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
          {!readOnly && (
            <button
              type="button"
              onClick={handleAddSort}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <Plus className="h-3 w-3" />
              <span>Add sort</span>
            </button>
          )}
        </div>
      )}

      {/* Quick One-Click Database Macro Buttons Bar */}
      {!readOnly && (db.macros?.length ?? 0) > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {(db.macros ?? []).map((macro) => (
            <button
              key={macro.id}
              type="button"
              title={macro.description || `Run macro "${macro.name}"`}
              onClick={() => runDatabaseMacro(db.id, macro.id)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] px-2.5 py-1 text-xs font-medium text-[var(--foreground)] transition-colors hover:border-[var(--accent)]/60 hover:bg-[var(--surface-hover)]"
            >
              <span>{macro.icon}</span>
              <span>{macro.name}</span>
            </button>
          ))}
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 1: TABLE VIEW (Auto-virtualizes beyond 80 rows for 60fps scale)  */}
      {/* ===================================================================== */}
      {activeView.type === 'table' && (() => {
        const shouldVirtualize =
          !explicitGroupColumn && !activeView.showSubItems && processedRows.length > 80;
        return (
        <div
          onScroll={
            shouldVirtualize ? (e) => setTableScrollTop(e.currentTarget.scrollTop) : undefined
          }
          className={`mt-1 overflow-x-auto ${shouldVirtualize ? 'max-h-[68vh] overflow-y-auto' : ''}`}
        >
          {!readOnly && visibleSelectedRowIds.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-1.5 text-xs">
              <span className="font-medium text-[var(--foreground)]">
                {visibleSelectedRowIds.length} selected
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    for (const rowId of visibleSelectedRowIds) {
                      duplicatePage(rowId);
                    }
                    setSelectedRowIds(new Set());
                  }}
                  className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-[11.5px] font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                >
                  <Copy className="h-3 w-3" />
                  <span>Duplicate</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    trashPages(visibleSelectedRowIds);
                    setSelectedRowIds(new Set());
                  }}
                  className="inline-flex items-center gap-1 rounded border border-[#D44C47]/30 bg-[var(--background)] px-2 py-1 text-[11.5px] font-medium text-[#D44C47] hover:bg-[#FDEBEC] dark:hover:bg-[#3A2222]"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Delete</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRowIds(new Set())}
                  className="rounded px-2 py-1 text-[11.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-20 bg-[var(--background)]">
              <tr className="border-b border-[var(--border)] text-[12px] font-medium text-[var(--muted-foreground)]">
                {!readOnly && (
                  <th className="sticky left-0 z-30 w-8 min-w-[32px] bg-[var(--background)] px-1.5 py-2 text-center font-normal">
                    <input
                      ref={selectAllCheckboxRef}
                      type="checkbox"
                      aria-label="Select all rows"
                      checked={
                        processedRows.length > 0 &&
                        visibleSelectedRowIds.length === processedRows.length
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedRowIds(new Set(processedRows.map((r) => r.id)));
                        } else {
                          setSelectedRowIds(new Set());
                        }
                      }}
                      className="h-3.5 w-3.5 rounded border-[var(--border-strong)] accent-[var(--accent)] cursor-pointer"
                    />
                  </th>
                )}
                {visibleTableColumns.map((col) => {
                  const effWidth = resizingCol?.id === col.id ? resizingCol.width : (col.width ?? 160);
                  const isTitleCol = col.type === 'title';
                  return (
                    <th
                      key={col.id}
                      style={{ width: effWidth, minWidth: effWidth }}
                      className={`group/th relative border-r border-[var(--border)]/70 px-2.5 py-2 text-left font-normal last:border-r-0 ${
                        isTitleCol
                          ? `sticky ${readOnly ? 'left-0' : 'left-8'} z-30 bg-[var(--background)] shadow-[1px_0_0_0_var(--border)]`
                          : ''
                      }`}
                    >
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={(e) => {
                          if (readOnly) return;
                          const anchor = e.currentTarget;
                          setEditingOptionColorId(null);
                          setNewOptionName('');
                          setColMenuState((cur) =>
                            cur?.columnId === col.id ? null : { columnId: col.id, anchor }
                          );
                        }}
                        className="inline-flex w-full items-center gap-1.5 rounded px-1 py-0.5 hover:bg-[var(--surface-hover)] disabled:hover:bg-transparent"
                      >
                        {columnIcon(col.type)}
                        <span className="truncate">{col.name}</span>
                      </button>
                      {!readOnly && (
                        <div
                          role="separator"
                          aria-orientation="vertical"
                          aria-label={`Resize ${col.name} column`}
                          onPointerDown={(e) => startColumnResize(col, e)}
                          className="absolute right-0 top-1 bottom-1 z-10 w-2 translate-x-1/2 cursor-col-resize select-none opacity-0 transition-opacity group-hover/th:opacity-100"
                        >
                          <div className="mx-auto h-full w-[2px] rounded-full bg-[#2383E2]/70" />
                        </div>
                      )}
                    </th>
                  );
                })}
                {!readOnly && (
                  <th className="w-14 px-2 py-2 text-center font-normal">
                    <button
                      ref={addColTriggerRef}
                      type="button"
                      aria-label="Add property column"
                      onClick={() => setAddColMenuOpen((v) => !v)}
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {(() => {
                const childRowsByParent = new Map<string, PageRecord[]>();
                if (activeView.showSubItems) {
                  for (const r of processedRows) {
                    if (r.parentRowId) {
                      const list = childRowsByParent.get(r.parentRowId) ?? [];
                      list.push(r);
                      childRowsByParent.set(r.parentRowId, list);
                    }
                  }
                }

                const renderTableRow = (row: PageRecord, depth = 0) => {
                  const canReorderTable =
                    !readOnly && activeView.sorts.length === 0 && !explicitGroupColumn && depth === 0;
                  const isRowDropOver = dragOverRowId === row.id;
                  const isSelected = selectedRowIds.has(row.id);
                  const subChildren = activeView.showSubItems
                    ? childRowsByParent.get(row.id) ?? []
                    : [];
                  const isSubCollapsed = Boolean(collapsedSubParents[row.id]);
                  return (
                    <tr
                      key={row.id}
                      draggable={canReorderTable && dragHandleRowId === row.id}
                      onDragStart={(e) => {
                        if (!canReorderTable || dragHandleRowId !== row.id) {
                          e.preventDefault();
                          return;
                        }
                        setDraggedRowId(row.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', row.id);
                      }}
                      onDragEnd={() => {
                        setDraggedRowId(null);
                        setDragHandleRowId(null);
                        setDragOverRowId(null);
                      }}
                      onDragOver={(e) => {
                        if (!canReorderTable || !draggedRowId || draggedRowId === row.id) return;
                        e.preventDefault();
                        setDragOverRowId(row.id);
                      }}
                      onDragLeave={(e) => {
                        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                        if (dragOverRowId === row.id) setDragOverRowId(null);
                      }}
                      onDrop={(e) => {
                        if (!canReorderTable || !draggedRowId || draggedRowId === row.id) return;
                        e.preventDefault();
                        reorderDatabaseRow(db.id, draggedRowId, row.id, 'before');
                        setDraggedRowId(null);
                        setDragHandleRowId(null);
                        setDragOverRowId(null);
                      }}
                      className={`group/row min-h-[34px] border-b border-[var(--border)] hover:bg-[var(--surface-hover)]/60 transition-colors ${
                        isSelected ? 'bg-[var(--accent)]/5' : ''
                      } ${isRowDropOver ? 'border-t-2 border-t-[#2383E2]' : ''}`}
                    >
                      {!readOnly && (
                        <td className="sticky left-0 z-10 w-8 min-w-[32px] bg-[var(--background)] px-1.5 py-1 text-center align-middle group-hover/row:bg-[var(--surface-hover)]/60">
                          <input
                            type="checkbox"
                            aria-label={`Select ${row.title || 'row'}`}
                            checked={isSelected}
                            onChange={(e) => {
                              setSelectedRowIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(row.id);
                                else next.delete(row.id);
                                return next;
                              });
                            }}
                            className={`h-3.5 w-3.5 rounded border-[var(--border-strong)] accent-[var(--accent)] cursor-pointer transition-opacity ${
                              isSelected ? 'opacity-100' : 'opacity-0 group-hover/row:opacity-100 focus:opacity-100'
                            }`}
                          />
                        </td>
                      )}
                      {visibleTableColumns.map((col) => {
                        const isTitleCol = col.type === 'title';
                        return (
                          <td
                            key={col.id}
                            className={`min-h-[34px] border-r border-[var(--border)] px-2 py-1 align-middle last:border-r-0 focus-within:ring-1 focus-within:ring-inset focus-within:ring-[#2383E2] ${
                              isTitleCol
                                ? `sticky ${readOnly ? 'left-0' : 'left-8'} z-10 bg-[var(--background)] group-hover/row:bg-[var(--background)] shadow-[1px_0_0_0_var(--border)]`
                                : ''
                            }`}
                          >
                            {isTitleCol ? (
                              <div
                                className="relative flex items-center gap-1.5 pr-1"
                                style={depth > 0 ? { paddingLeft: depth * 22 } : undefined}
                              >
                                {activeView.showSubItems && depth === 0 && (
                                  <button
                                    type="button"
                                    disabled={subChildren.length === 0}
                                    aria-label={isSubCollapsed ? 'Expand sub-items' : 'Collapse sub-items'}
                                    onClick={() =>
                                      setCollapsedSubParents((prev) => ({
                                        ...prev,
                                        [row.id]: !prev[row.id],
                                      }))
                                    }
                                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--muted-foreground)] ${
                                      subChildren.length > 0
                                        ? 'hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]'
                                        : 'opacity-0 pointer-events-none'
                                    }`}
                                  >
                                    {isSubCollapsed ? (
                                      <ChevronRight className="h-3 w-3" />
                                    ) : (
                                      <ChevronDown className="h-3 w-3" />
                                    )}
                                  </button>
                                )}
                                {depth > 0 && (
                                  <CornerDownRight className="h-3 w-3 shrink-0 text-[var(--muted-foreground)]/70" />
                                )}
                                {canReorderTable && (
                                  <span
                                    role="button"
                                    tabIndex={-1}
                                    aria-label="Drag to reorder row"
                                    onPointerDown={() => setDragHandleRowId(row.id)}
                                    onPointerUp={() => setDragHandleRowId(null)}
                                    className="inline-flex shrink-0 cursor-grab items-center rounded p-0.5 text-[var(--muted-foreground)]/40 opacity-0 group-hover/row:opacity-100 hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] active:cursor-grabbing"
                                  >
                                    <GripVertical className="h-3 w-3" />
                                  </span>
                                )}
                                <button
                                  type="button"
                                  disabled={readOnly}
                                  aria-label="Change row icon"
                                  onClick={(e) => {
                                    if (readOnly) return;
                                    e.stopPropagation();
                                    const anchor = e.currentTarget;
                                    setRowIconPicker((cur) =>
                                      cur?.rowId === row.id ? null : { rowId: row.id, anchor }
                                    );
                                  }}
                                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-[var(--surface-hover)] disabled:hover:bg-transparent"
                                >
                                  <PageIcon icon={row.icon} className="h-4 w-4 text-sm" />
                                </button>
                                <DebouncedRowTitleInput
                                  rowId={row.id}
                                  value={row.title}
                                  disabled={readOnly}
                                  onCommit={(nextTitle) =>
                                    updateDatabaseRowValue(row.id, 'title', nextTitle)
                                  }
                                />
                                {activeView.showSubItems && subChildren.length > 0 && (
                                  <span className="rounded bg-[var(--sidebar-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted-foreground)]">
                                    {subChildren.length}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setSidePeekPageId(row.id)}
                                  className="absolute right-0 top-1/2 -translate-y-1/2 inline-flex items-center gap-0.5 rounded border border-[var(--border-strong)] bg-[var(--background)] px-1.5 py-0.5 text-[10.5px] font-medium tracking-wide text-[var(--muted-foreground)] shadow-sm opacity-0 group-hover/row:opacity-100 focus:opacity-100 hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-opacity shrink-0"
                                >
                                  <span>OPEN</span>
                                  <ArrowUpRight className="h-3 w-3" />
                                </button>
                              </div>
                            ) : (
                              (() => {
                                const formulaEval =
                                  col.type === 'formula'
                                    ? evaluateFormulaColumn(row, col, db.columns)
                                    : null;
                                return (
                                  <PropertyCell
                                    column={col}
                                    value={
                                      formulaEval
                                        ? formulaEval.value
                                        : getRowCellValue(
                                            row,
                                            col,
                                            db.columns,
                                            workspace.pages,
                                            workspace.databases
                                          )
                                    }
                                    formulaError={formulaEval?.error}
                                    readOnly={readOnly}
                                    wrapText={Boolean(activeView.wrapped)}
                                    allPages={workspace.pages}
                                    allDatabases={workspace.databases}
                                    onOpenLinkedPage={setSidePeekPageId}
                                    onChange={(next) => updateDatabaseRowValue(row.id, col.id, next)}
                                    onAddOption={(opt) => handleAddOptionToColumn(col, opt)}
                                  />
                                );
                              })()
                            )}
                          </td>
                        );
                      })}
                      {!readOnly && (
                        <td className="px-1.5 py-1 text-center align-middle">
                          <div className="inline-flex items-center gap-0.5 opacity-0 group-hover/row:opacity-100 focus-within:opacity-100 transition-opacity">
                            {depth === 0 && (
                              <button
                                type="button"
                                aria-label={`Add sub-item under ${row.title || 'row'}`}
                                title="Add sub-item"
                                onClick={() => {
                                  if (!activeView.showSubItems) {
                                    updateDatabaseView(db.id, activeView.id, { showSubItems: true });
                                  }
                                  setCollapsedSubParents((prev) => ({ ...prev, [row.id]: false }));
                                  const subId = addDatabaseSubItem(db.id, row.id, 'New sub-item');
                                  setSidePeekPageId(subId);
                                }}
                                className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                              >
                                <CornerDownRight className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`Duplicate ${row.title || 'row'}`}
                              title="Duplicate row"
                              onClick={() => duplicatePage(row.id)}
                              className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Move ${row.title || 'row'} to trash`}
                              title="Delete row"
                              onClick={() => trashPage(row.id)}
                              className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[#D44C47]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                };

                if (processedRows.length === 0) {
                  return (
                    <tr>
                      <td
                        colSpan={visibleTableColumns.length + (readOnly ? 0 : 2)}
                        className="py-8 text-center text-sm text-[var(--muted-foreground)]"
                      >
                        No rows match your current filter.
                      </td>
                    </tr>
                  );
                }

                if (explicitGroupColumn) {
                  return tableOrListGroups.map((group) => {
                    const isCollapsed = Boolean(collapsedGroups[group.key]);
                    const colorStyle = NOTION_COLORS[group.option?.color ?? 'default'];
                    const newRowInitialValues: Record<string, PropertyValue> =
                      explicitGroupColumn.type === 'checkbox'
                        ? { [explicitGroupColumn.id]: group.key === 'true' }
                        : group.key === '__empty__'
                        ? {}
                        : { [explicitGroupColumn.id]: group.key };
                    return (
                      <React.Fragment key={`tgrp-${group.key}`}>
                        <tr className="border-b border-[var(--border)] bg-[var(--sidebar-bg)]/55">
                          <td
                            colSpan={visibleTableColumns.length + (readOnly ? 0 : 2)}
                            className="px-2 py-1.5"
                          >
                            <div className="sticky left-2 inline-flex items-center gap-2">
                              <button
                                type="button"
                                aria-expanded={!isCollapsed}
                                onClick={() =>
                                  setCollapsedGroups((prev) => ({
                                    ...prev,
                                    [group.key]: !prev[group.key],
                                  }))
                                }
                                className="flex h-5 w-5 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                              >
                                {isCollapsed ? (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-[4px] px-2 py-0.5 text-[12px] font-medium ${colorStyle.pillClass}`}
                              >
                                {explicitGroupColumn.type === 'status' && group.option && (
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full ${colorStyle.dotClass}`}
                                  />
                                )}
                                <span>{group.label}</span>
                              </span>
                              <span className="font-mono text-[11.5px] tabular-nums text-[var(--muted-foreground)]">
                                {group.rows.length}
                              </span>
                              {!readOnly && (
                                <button
                                  type="button"
                                  aria-label={`Add item to ${group.label}`}
                                  title={`New item in ${group.label}`}
                                  onClick={() =>
                                    addDatabaseRow(db.id, newRowInitialValues, 'New item')
                                  }
                                  className="ml-0.5 flex h-5 w-5 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {!isCollapsed && group.rows.map((r) => renderTableRow(r, 0))}
                      </React.Fragment>
                    );
                  });
                }

                if (activeView.showSubItems) {
                  const rowIdSet = new Set(processedRows.map((r) => r.id));
                  const topRows = processedRows.filter(
                    (r) => !r.parentRowId || !rowIdSet.has(r.parentRowId)
                  );
                  return topRows.map((parent) => {
                    const kids = childRowsByParent.get(parent.id) ?? [];
                    const isSubCollapsed = Boolean(collapsedSubParents[parent.id]);
                    return (
                      <React.Fragment key={`subgrp-${parent.id}`}>
                        {renderTableRow(parent, 0)}
                        {!isSubCollapsed && kids.map((child) => renderTableRow(child, 1))}
                      </React.Fragment>
                    );
                  });
                }

                if (shouldVirtualize) {
                  const ROW_H = 38;
                  const OVERSCAN = 15;
                  const VIEWPORT_ROWS = 22;
                  const startIdx = Math.max(0, Math.floor(tableScrollTop / ROW_H) - OVERSCAN);
                  const endIdx = Math.min(
                    processedRows.length,
                    startIdx + VIEWPORT_ROWS + OVERSCAN * 2
                  );
                  const topSpacerH = startIdx * ROW_H;
                  const bottomSpacerH = Math.max(0, (processedRows.length - endIdx) * ROW_H);
                  const colSpanAll = visibleTableColumns.length + (readOnly ? 0 : 2);
                  return (
                    <>
                      {topSpacerH > 0 && (
                        <tr aria-hidden="true">
                          <td colSpan={colSpanAll} style={{ height: `${topSpacerH}px`, padding: 0 }} />
                        </tr>
                      )}
                      {processedRows.slice(startIdx, endIdx).map((r) => renderTableRow(r, 0))}
                      {bottomSpacerH > 0 && (
                        <tr aria-hidden="true">
                          <td colSpan={colSpanAll} style={{ height: `${bottomSpacerH}px`, padding: 0 }} />
                        </tr>
                      )}
                    </>
                  );
                }

                return processedRows.map((r) => renderTableRow(r, 0));
              })()}
            </tbody>
            <tfoot className="group/tfoot">
              {/* Add Row Line */}
              {!readOnly && (
                <tr className="border-b border-[var(--border)]/60">
                  <td colSpan={visibleTableColumns.length + (readOnly ? 0 : 2)} className="px-2.5 py-1.5">
                    <button
                      type="button"
                      onClick={() => addDatabaseRow(db.id, {}, 'New item')}
                      className="inline-flex items-center gap-1.5 text-[13px] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>New page</span>
                    </button>
                  </td>
                </tr>
              )}
              {/* Column Aggregation Math Row */}
              <tr className="text-[11.5px] text-[var(--muted-foreground)]">
                {!readOnly && <td className="sticky left-0 bg-[var(--background)]" />}
                {visibleTableColumns.map((col) => {
                  const agg: ColumnAggregation = activeView.aggregations?.[col.id] ?? 'none';
                  const computed = computeColumnAggregation(
                    processedRows,
                    col,
                    agg,
                    db.columns,
                    workspace.pages,
                    workspace.databases
                  );
                  const allowedAggs: ColumnAggregation[] =
                    col.type === 'number' || col.type === 'formula' || col.type === 'rollup'
                      ? ['none', 'count', 'sum', 'avg', 'min', 'max']
                      : col.type === 'checkbox'
                      ? ['none', 'count', 'percentChecked']
                      : ['none', 'count', 'notEmpty', 'empty'];
                  const isNumericCol =
                    col.type === 'number' || col.type === 'formula' || col.type === 'rollup';
                  const isTitleCol = col.type === 'title';
                  return (
                    <td
                      key={`agg-${col.id}`}
                      className={`px-2.5 py-2 ${isNumericCol ? 'text-right' : 'text-left'} ${
                        isTitleCol
                          ? `sticky ${readOnly ? 'left-0' : 'left-8'} z-10 bg-[var(--background)]`
                          : ''
                      }`}
                    >
                      <div
                        className={`inline-flex items-center gap-1.5 transition-opacity ${
                          agg === 'none'
                            ? 'opacity-0 group-hover/tfoot:opacity-100 focus-within:opacity-100'
                            : 'opacity-100'
                        }`}
                      >
                        <select
                          aria-label={`Calculation for ${col.name}`}
                          disabled={readOnly}
                          value={agg}
                          onChange={(e) =>
                            updateDatabaseView(db.id, activeView.id, {
                              aggregations: {
                                ...(activeView.aggregations ?? {}),
                                [col.id]: e.target.value as ColumnAggregation,
                              },
                            })
                          }
                          className="cursor-pointer bg-transparent text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]/80 hover:text-[var(--foreground)] focus:outline-none disabled:cursor-default disabled:opacity-70"
                        >
                          {allowedAggs.map((a) => (
                            <option key={a} value={a} className="bg-[var(--popover-bg)]">
                              {a === 'none' ? 'Calculate' : AGGREGATION_LABELS[a]}
                            </option>
                          ))}
                        </select>
                        {agg !== 'none' && (
                          <span className="font-mono font-medium tabular-nums text-[var(--foreground)]">
                            {computed}
                          </span>
                        )}
                      </div>
                    </td>
                  );
                })}
                {!readOnly && <td />}
              </tr>
            </tfoot>
          </table>

          {/* Viewport-anchored Add Property Popover */}
          {addColMenuOpen && !readOnly && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setAddColMenuOpen(false)} />
              <div
                style={getAnchoredFixedRect(addColTriggerRef.current, 224)}
                className="z-50 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-2.5 text-left notion-popover"
              >
                <div className="mb-1.5 text-[11px] font-medium text-[var(--muted-foreground)]">
                  New property
                </div>
                <input
                  type="text"
                  autoFocus
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      e.preventDefault();
                      handleCreateColumn();
                    }
                  }}
                  placeholder="Property name..."
                  className="mb-2 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                />
                <div className="mb-2 grid grid-cols-2 gap-1">
                  {PROPERTY_TYPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.type}
                      type="button"
                      onClick={() => setNewColType(opt.type)}
                      className={`flex items-center gap-1.5 rounded px-2 py-1 text-[11.5px] ${
                        newColType === opt.type
                          ? 'bg-[var(--accent)]/15 text-[var(--accent)] font-medium'
                          : 'text-[var(--foreground)] hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      {opt.icon}
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleCreateColumn}
                  className="w-full rounded bg-[var(--accent)] py-1 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  Add property
                </button>
              </div>
            </>
          )}

          {/* Viewport-anchored Row Icon EmojiPicker Popover */}
          {rowIconPicker && !readOnly && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setRowIconPicker(null)} />
              <div style={getAnchoredFixedRect(rowIconPicker.anchor, 260)} className="z-50">
                <EmojiPicker
                  allowCustomUpload
                  title="Row icon"
                  onSelect={(em) => {
                    updatePage(rowIconPicker.rowId, { icon: em });
                    setRowIconPicker(null);
                  }}
                  onRemove={() => {
                    updatePage(rowIconPicker.rowId, { icon: '📄' });
                    setRowIconPicker(null);
                  }}
                  onClose={() => setRowIconPicker(null)}
                />
              </div>
            </>
          )}

          {/* Viewport-anchored Column Options Popover */}
          {colMenuState && colBeingEdited && !readOnly && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setColMenuState(null)} />
              <div
                style={getAnchoredFixedRect(
                  colMenuState.anchor,
                  colBeingEdited.type === 'formula' ? 276 : 240,
                  colBeingEdited.type === 'formula' ? 420 : 280
                )}
                className="z-50 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-2 text-xs notion-popover"
              >
                <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                  Property name
                  <input
                    type="text"
                    value={colBeingEdited.name}
                    onChange={(e) =>
                      updateDatabaseColumn(db.id, colBeingEdited.id, { name: e.target.value })
                    }
                    className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>

                <div className="mt-2 space-y-0.5 border-t border-[var(--border)] pt-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      updateDatabaseView(db.id, activeView.id, {
                        sorts: [
                          {
                            id: `srt-${Date.now().toString(36)}`,
                            columnId: colBeingEdited.id,
                            direction: 'asc',
                          },
                        ],
                      });
                      setColMenuState(null);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                  >
                    <ArrowUp className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                    <span>Sort ascending</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateDatabaseView(db.id, activeView.id, {
                        sorts: [
                          {
                            id: `srt-${Date.now().toString(36)}`,
                            columnId: colBeingEdited.id,
                            direction: 'desc',
                          },
                        ],
                      });
                      setColMenuState(null);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                  >
                    <ArrowDown className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                    <span>Sort descending</span>
                  </button>
                </div>

                {(colBeingEdited.type === 'number' || colBeingEdited.type === 'formula') && (
                  <div className="mt-2 border-t border-[var(--border)] pt-1.5">
                    <div className="mb-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                      Number format
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['number', 'currency', 'percent'] as const).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => {
                            updateDatabaseColumn(db.id, colBeingEdited.id, { format: fmt });
                          }}
                          className={`rounded px-1.5 py-1 text-[11px] capitalize ${
                            (colBeingEdited.format ?? 'number') === fmt
                              ? 'bg-[var(--accent)]/15 text-[var(--accent)] font-medium'
                              : 'hover:bg-[var(--surface-hover)] text-[var(--foreground)]'
                          }`}
                        >
                          {fmt === 'currency' ? '$ USD' : fmt === 'percent' ? '%' : 'Num'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {colBeingEdited.type === 'relation' && (
                  <div className="mt-2 border-t border-[var(--border)] pt-1.5 space-y-1">
                    <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                      Related database
                      <select
                        value={colBeingEdited.relationDatabaseId ?? ''}
                        onChange={(e) =>
                          updateDatabaseColumn(db.id, colBeingEdited.id, {
                            relationDatabaseId: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none"
                      >
                        <option value="">Select database...</option>
                        {Object.values(workspace.databases).map((targetDb) => (
                          <option key={targetDb.id} value={targetDb.id}>
                            {targetDb.title || 'Untitled Database'}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}

                {colBeingEdited.type === 'rollup' && (() => {
                  const relationCols = db.columns.filter((c) => c.type === 'relation');
                  const activeRelCol =
                    relationCols.find((c) => c.id === colBeingEdited.rollupRelationColumnId) ??
                    relationCols[0];
                  const targetDb = activeRelCol?.relationDatabaseId
                    ? workspace.databases[activeRelCol.relationDatabaseId]
                    : undefined;
                  return (
                    <div className="mt-2 border-t border-[var(--border)] pt-1.5 space-y-1.5">
                      <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                        Relation property
                        <select
                          value={colBeingEdited.rollupRelationColumnId ?? ''}
                          onChange={(e) =>
                            updateDatabaseColumn(db.id, colBeingEdited.id, {
                              rollupRelationColumnId: e.target.value,
                            })
                          }
                          className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none"
                        >
                          <option value="">Select relation...</option>
                          {relationCols.map((rc) => (
                            <option key={rc.id} value={rc.id}>
                              {rc.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      {targetDb && (
                        <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                          Target property
                          <select
                            value={colBeingEdited.rollupTargetColumnId ?? 'title'}
                            onChange={(e) =>
                              updateDatabaseColumn(db.id, colBeingEdited.id, {
                                rollupTargetColumnId: e.target.value,
                              })
                            }
                            className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none"
                          >
                            {targetDb.columns.map((tc) => (
                              <option key={tc.id} value={tc.id}>
                                {tc.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label className="block text-[11px] font-medium text-[var(--muted-foreground)]">
                        Calculate
                        <select
                          value={colBeingEdited.rollupAggregation ?? 'count'}
                          onChange={(e) =>
                            updateDatabaseColumn(db.id, colBeingEdited.id, {
                              rollupAggregation: e.target.value as ColumnAggregation,
                            })
                          }
                          className="mt-1 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none"
                        >
                          {(
                            [
                              'count',
                              'notEmpty',
                              'sum',
                              'avg',
                              'min',
                              'max',
                              'percentChecked',
                              'none',
                            ] as ColumnAggregation[]
                          ).map((a) => (
                            <option key={a} value={a}>
                              {a === 'none' ? 'Show values' : AGGREGATION_LABELS[a]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  );
                })()}

                {colBeingEdited.type === 'formula' && (() => {
                  const sampleRow = processedRows[0] ?? rawRows[0];
                  const sampleEval = sampleRow
                    ? evaluateFormulaColumn(sampleRow, colBeingEdited, db.columns)
                    : null;
                  const refCols = db.columns.filter((c) => c.id !== colBeingEdited.id);
                  return (
                    <div className="mt-2 border-t border-[var(--border)] pt-1.5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-[var(--muted-foreground)]">
                          Formula expression
                        </span>
                        <span className="font-mono text-[10px] text-[var(--muted-foreground)]">
                          if, round, concat...
                        </span>
                      </div>
                      <textarea
                        rows={3}
                        value={colBeingEdited.formula ?? ''}
                        onChange={(e) =>
                          updateDatabaseColumn(db.id, colBeingEdited.id, {
                            formula: e.target.value,
                          })
                        }
                        placeholder='e.g. prop("Effort") * 2'
                        className="w-full resize-none rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 font-mono text-[11.5px] leading-snug text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1">
                        {refCols.slice(0, 6).map((rc) => (
                          <button
                            key={rc.id}
                            type="button"
                            onClick={() =>
                              updateDatabaseColumn(db.id, colBeingEdited.id, {
                                formula: `${colBeingEdited.formula ?? ''}${
                                  colBeingEdited.formula && !/[\s(+,*/-]$/.test(colBeingEdited.formula)
                                    ? ' '
                                    : ''
                                }prop("${rc.name}")`,
                              })
                            }
                            className="rounded border border-[var(--border)] bg-[var(--sidebar-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                          >
                            {rc.name}
                          </button>
                        ))}
                      </div>
                      {sampleEval && (
                        <div className="rounded bg-[var(--sidebar-bg)] px-2 py-1 text-[11px]">
                          {sampleEval.error ? (
                            <span className="text-[#D44C47]">Error: {sampleEval.error}</span>
                          ) : (
                            <span className="text-[var(--muted-foreground)]">
                              Preview:{' '}
                              <strong className="font-mono font-medium text-[var(--foreground)]">
                                {formatPropertyValue(sampleEval.value, colBeingEdited) || '—'}
                              </strong>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {(colBeingEdited.type === 'select' ||
                  colBeingEdited.type === 'multiSelect' ||
                  colBeingEdited.type === 'status') && (
                  <div className="mt-2 border-t border-[var(--border)] pt-1.5">
                    <div className="mb-1 text-[11px] font-medium text-[var(--muted-foreground)]">
                      Options
                    </div>
                    <div className="max-h-40 space-y-1 overflow-y-auto">
                      {(colBeingEdited.options ?? []).map((opt) => {
                        const st = NOTION_COLORS[opt.color] ?? NOTION_COLORS.default;
                        const draftVal = optionNameDrafts[opt.id] ?? opt.name;
                        const isColorOpen = editingOptionColorId === opt.id;
                        return (
                          <div key={opt.id} className="space-y-1">
                            <div className="flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-[var(--surface-hover)]/60">
                              <button
                                type="button"
                                aria-label={`Color for ${opt.name}`}
                                onClick={() =>
                                  setEditingOptionColorId((cur) => (cur === opt.id ? null : opt.id))
                                }
                                className={`h-3.5 w-3.5 shrink-0 rounded-full border border-black/15 dark:border-white/20 ${st.dotClass}`}
                              />
                              <input
                                type="text"
                                value={draftVal}
                                onChange={(e) =>
                                  setOptionNameDrafts((prev) => ({
                                    ...prev,
                                    [opt.id]: e.target.value,
                                  }))
                                }
                                onBlur={() => handleRenameColumnOption(colBeingEdited, opt, draftVal)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                    e.preventDefault();
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="min-w-0 flex-1 bg-transparent text-xs text-[var(--foreground)] focus:outline-none"
                              />
                              <button
                                type="button"
                                aria-label={`Delete option ${opt.name}`}
                                onClick={() => handleDeleteColumnOption(colBeingEdited, opt.id)}
                                className="rounded p-0.5 text-[var(--muted-foreground)] hover:text-[#D44C47]"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                            {isColorOpen && (
                              <div className="flex flex-wrap gap-1 px-1 pb-1">
                                {NOTION_COLOR_ORDER.map((c) => (
                                  <button
                                    key={c}
                                    type="button"
                                    title={NOTION_COLORS[c].label}
                                    onClick={() => handleRecolorColumnOption(colBeingEdited, opt.id, c)}
                                    className={`h-4 w-4 rounded-full border border-black/15 dark:border-white/20 ${
                                      NOTION_COLORS[c].dotClass
                                    } ${opt.color === c ? 'ring-2 ring-[var(--accent)]' : ''}`}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <div className="mt-1.5 flex items-center gap-1">
                      <input
                        type="text"
                        value={newOptionName}
                        onChange={(e) => setNewOptionName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                            e.preventDefault();
                            const trimmed = newOptionName.trim();
                            if (!trimmed) return;
                            const nextColor =
                              NOTION_COLOR_ORDER[
                                ((colBeingEdited.options?.length ?? 0) % (NOTION_COLOR_ORDER.length - 1)) + 1
                              ] ?? 'blue';
                            handleAddOptionToColumn(colBeingEdited, {
                              id: `opt-${Date.now().toString(36)}`,
                              name: trimmed,
                              color: nextColor,
                            });
                            setNewOptionName('');
                          }
                        }}
                        placeholder="+ Add option..."
                        className="min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 text-[11px] text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {colBeingEdited.id !== 'title' && (
                  <div className="mt-2 border-t border-[var(--border)] pt-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        deleteDatabaseColumn(db.id, colBeingEdited.id);
                        setColMenuState(null);
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[#D44C47] hover:bg-[#FDEBEC] dark:hover:bg-[#3A2222]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete property</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
        );
      })()}

      {/* ===================================================================== */}
      {/* VIEW 2: KANBAN BOARD VIEW (Drag & Drop + Side-Peek)                   */}
      {/* ===================================================================== */}
      {activeView.type === 'board' && (
        <div className="mt-4 flex items-stretch gap-3.5 overflow-x-auto pb-4">
          {boardGroups.map((group) => {
            const st = NOTION_COLORS[group.option?.color ?? 'default'];
            const isOver = dragOverGroupKey === group.key;
            return (
              <div
                key={group.key}
                onDragOver={(e) => {
                  if (readOnly || !draggedRowId) return;
                  e.preventDefault();
                  setDragOverGroupKey(group.key);
                }}
                onDragLeave={(e) => {
                  if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                  if (dragOverGroupKey === group.key) setDragOverGroupKey(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!readOnly && draggedRowId && activeGroupColumn) {
                    const nextVal = group.key === '__empty__' ? null : group.key;
                    updateDatabaseRowValue(draggedRowId, activeGroupColumn.id, nextVal);
                  }
                  setDraggedRowId(null);
                  setDragOverGroupKey(null);
                  setDragOverRowId(null);
                }}
                className={`flex w-[272px] shrink-0 flex-col rounded-lg p-2 transition-colors ${
                  isOver
                    ? 'bg-[var(--accent)]/10 ring-1 ring-[var(--accent)]'
                    : 'bg-[var(--sidebar-bg)]/70'
                }`}
              >
                {/* Column Header */}
                <div className="mb-2.5 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-[4px] px-2 py-0.5 text-[12px] font-medium ${st.pillClass}`}
                    >
                      {activeGroupColumn?.type === 'status' && (
                        <span className={`h-1.5 w-1.5 rounded-full ${st.dotClass}`} />
                      )}
                      {group.label}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-[var(--muted-foreground)]">
                      {group.rows.length}
                    </span>
                  </div>
                  {!readOnly && activeGroupColumn && (
                    <button
                      type="button"
                      aria-label={`Add card to ${group.label}`}
                      onClick={() => {
                        const val = group.key === '__empty__' ? null : group.key;
                        const rowId = addDatabaseRow(db.id, { [activeGroupColumn.id]: val });
                        setSidePeekPageId(rowId);
                      }}
                      className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Cards */}
                <div className="space-y-2">
                  {group.rows.map((row) => {
                    const isCardDropTarget =
                      activeView.sorts.length === 0 &&
                      dragOverRowId === row.id &&
                      draggedRowId !== row.id;
                    return (
                    <div
                      key={row.id}
                      draggable={!readOnly}
                      onDragStart={(e) => {
                        setDraggedRowId(row.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', row.id);
                      }}
                      onDragEnd={() => {
                        setDraggedRowId(null);
                        setDragOverGroupKey(null);
                        setDragOverRowId(null);
                      }}
                      onDragOver={(e) => {
                        if (readOnly || !draggedRowId || draggedRowId === row.id) return;
                        e.preventDefault();
                        if (activeView.sorts.length === 0) {
                          setDragOverRowId(row.id);
                        }
                      }}
                      onDragLeave={(e) => {
                        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                        if (dragOverRowId === row.id) setDragOverRowId(null);
                      }}
                      onDrop={(e) => {
                        if (readOnly || !draggedRowId || draggedRowId === row.id) return;
                        e.preventDefault();
                        e.stopPropagation();
                        if (activeGroupColumn) {
                          const targetGroupVal = group.key === '__empty__' ? null : group.key;
                          const rawCurrent = getRowCellValue(
                            workspace.pages[draggedRowId] ?? row,
                            activeGroupColumn
                          );
                          const normalizedCurrent =
                            typeof rawCurrent === 'string' && rawCurrent.trim()
                              ? rawCurrent.trim()
                              : null;
                          if (normalizedCurrent !== targetGroupVal) {
                            updateDatabaseRowValue(draggedRowId, activeGroupColumn.id, targetGroupVal);
                          }
                        }
                        if (activeView.sorts.length === 0) {
                          reorderDatabaseRow(db.id, draggedRowId, row.id, 'before');
                        }
                        setDraggedRowId(null);
                        setDragOverGroupKey(null);
                        setDragOverRowId(null);
                      }}
                      className={`group/card rounded-md border bg-[var(--background)] p-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:border-[var(--border-strong)] transition-colors ${
                        isCardDropTarget
                          ? 'border-t-2 border-t-[#2383E2] border-x-[var(--border)] border-b-[var(--border)]'
                          : 'border-[var(--border)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSidePeekPageId(row.id)}
                        className="mb-2 flex w-full items-start gap-1.5 text-left"
                      >
                        <span className="mt-0.5 shrink-0">
                          <PageIcon icon={row.icon} className="h-4 w-4 text-sm" />
                        </span>
                        <span className="text-[13.5px] font-medium leading-snug text-[var(--foreground)] group-hover/card:text-[var(--accent)] transition-colors">
                          {row.title || 'Untitled'}
                        </span>
                      </button>

                      {/* Card Preview Properties */}
                      <div className="space-y-1.5">
                        {activeView.visiblePropertyIds
                          .filter((id) => id !== 'title' && id !== activeGroupColumn?.id)
                          .map((propId) => {
                            const col = db.columns.find((c) => c.id === propId);
                            if (!col) return null;
                            const formulaEval =
                              col.type === 'formula'
                                ? evaluateFormulaColumn(row, col, db.columns)
                                : null;
                            const val = formulaEval
                              ? formulaEval.value
                              : getRowCellValue(
                                  row,
                                  col,
                                  db.columns,
                                  workspace.pages,
                                  workspace.databases
                                );
                            if (!formulaEval?.error && (val === null || val === '' || (Array.isArray(val) && val.length === 0))) {
                              return null;
                            }
                            return (
                              <div key={col.id} className="flex items-center justify-between gap-2 text-xs">
                                <span className="text-[11px] text-[var(--muted-foreground)]">
                                  {col.name}
                                </span>
                                <PropertyCell
                                  column={col}
                                  value={val}
                                  formulaError={formulaEval?.error}
                                  compact
                                  readOnly={readOnly}
                                  allPages={workspace.pages}
                                  allDatabases={workspace.databases}
                                  onOpenLinkedPage={setSidePeekPageId}
                                  onChange={(next) => updateDatabaseRowValue(row.id, col.id, next)}
                                  onAddOption={(opt) => handleAddOptionToColumn(col, opt)}
                                />
                              </div>
                            );
                          })}
                      </div>
                  </div>
                );
                  })}
                </div>

                {/* Expanded bottom drop target area */}
                <div className="min-h-[24px] flex-1" />

                {!readOnly && activeGroupColumn && (
                  <button
                    type="button"
                    onClick={() => {
                      const val = group.key === '__empty__' ? null : group.key;
                      const rowId = addDatabaseRow(db.id, { [activeGroupColumn.id]: val });
                      setSidePeekPageId(rowId);
                    }}
                    className="mt-2 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[12.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>New</span>
                  </button>
                )}
              </div>
            );
          })}

          {!readOnly && activeGroupColumn && (
            <div className="w-[240px] shrink-0">
              {addingBoardGroup ? (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-2.5 space-y-2">
                  <input
                    type="text"
                    autoFocus
                    value={newBoardGroupName}
                    onChange={(e) => setNewBoardGroupName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setAddingBoardGroup(false);
                        setNewBoardGroupName('');
                      } else if (e.key === 'Enter') {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        e.preventDefault();
                        const trimmed = newBoardGroupName.trim();
                        if (!trimmed) return;
                        const nextColor =
                          NOTION_COLOR_ORDER[
                            ((activeGroupColumn.options?.length ?? 0) % (NOTION_COLOR_ORDER.length - 1)) +
                              1
                          ] ?? 'blue';
                        handleAddOptionToColumn(activeGroupColumn, {
                          id: `opt-${Date.now().toString(36)}`,
                          name: trimmed,
                          color: nextColor,
                        });
                        setNewBoardGroupName('');
                        setAddingBoardGroup(false);
                      }
                    }}
                    placeholder="Group name..."
                    className="w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAddingBoardGroup(false);
                        setNewBoardGroupName('');
                      }}
                      className="rounded px-2 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const trimmed = newBoardGroupName.trim();
                        if (!trimmed) return;
                        const nextColor =
                          NOTION_COLOR_ORDER[
                            ((activeGroupColumn.options?.length ?? 0) % (NOTION_COLOR_ORDER.length - 1)) +
                              1
                          ] ?? 'blue';
                        handleAddOptionToColumn(activeGroupColumn, {
                          id: `opt-${Date.now().toString(36)}`,
                          name: trimmed,
                          color: nextColor,
                        });
                        setNewBoardGroupName('');
                        setAddingBoardGroup(false);
                      }}
                      className="rounded bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-white"
                    >
                      Add
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingBoardGroup(true)}
                  className="flex w-full items-center gap-1.5 rounded-lg border border-dashed border-[var(--border)] px-3 py-2 text-[12.5px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)] transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add a group</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 3: GALLERY VIEW (Cover Art Cards)                                */}
      {/* ===================================================================== */}
      {activeView.type === 'gallery' && (
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {processedRows.map((row) => {
            const coverMode = activeView.cardCover ?? 'cover';
            const contentSnippet =
              coverMode === 'content' ? extractPlainTextFromDoc(row.content).trim() : '';
            return (
              <div
                key={row.id}
                role="button"
                tabIndex={0}
                onClick={() => setSidePeekPageId(row.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSidePeekPageId(row.id);
                  }
                }}
                className="group/gal relative flex cursor-pointer flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--background)] text-left hover:border-[var(--border-strong)] transition-colors"
              >
                {!readOnly && (
                  <div className="absolute right-2 top-2 z-10 flex items-center gap-0.5 rounded-md border border-[var(--border)] bg-[var(--popover-bg)]/95 p-0.5 opacity-0 shadow-sm group-hover/gal:opacity-100 focus-within:opacity-100 transition-opacity">
                    <button
                      type="button"
                      aria-label={`Duplicate ${row.title || 'card'}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        duplicatePage(row.id);
                      }}
                      className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${row.title || 'card'}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        trashPage(row.id);
                      }}
                      className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[#D44C47]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}

                {/* Card Preview */}
                {coverMode !== 'none' && (
                  <div className="relative h-36 w-full overflow-hidden border-b border-[var(--border)]/60 bg-[var(--sidebar-bg)]">
                    {coverMode === 'content' && contentSnippet ? (
                      <div className="h-full w-full overflow-hidden p-3 text-xs leading-relaxed text-[var(--muted-foreground)]">
                        {contentSnippet.slice(0, 180)}
                      </div>
                    ) : row.cover?.type === 'image' ? (
                      <AssetImage
                        src={row.cover.value}
                        alt={row.title || 'Card cover'}
                        style={{ objectPosition: `50% ${row.cover.positionY ?? 50}%` }}
                        className="h-full w-full object-cover transition-transform duration-200 group-hover/gal:scale-[1.02]"
                      />
                    ) : row.cover?.type === 'gradient' ? (
                      <div className="h-full w-full" style={{ background: row.cover.value }} />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center p-4 text-[var(--muted-foreground)]/40">
                        <FileText className="h-8 w-8 stroke-[1.25]" />
                      </div>
                    )}
                  </div>
                )}

                {/* Card Title + Properties */}
                <div className="flex flex-1 flex-col gap-2 p-3">
                  <div className="flex items-center gap-1.5">
                    <span className="shrink-0">
                      <PageIcon icon={row.icon} className="h-4 w-4 text-sm" />
                    </span>
                    <span className="truncate text-[14px] font-medium text-[var(--foreground)] group-hover/gal:text-[var(--accent)] transition-colors">
                      {row.title || 'Untitled'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {activeView.visiblePropertyIds
                      .filter((id) => id !== 'title')
                      .map((propId) => {
                        const col = db.columns.find((c) => c.id === propId);
                        if (!col) return null;
                        return renderPropertyPillValue(
                          row,
                          col,
                          db.columns,
                          workspace.pages,
                          workspace.databases
                        );
                      })}
                  </div>
                </div>
              </div>
            );
          })}

          {!readOnly && (
            <button
              type="button"
              onClick={() => {
                const rowId = addDatabaseRow(db.id, {});
                setSidePeekPageId(rowId);
              }}
              className="flex min-h-[210px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--border-strong)] text-sm text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]/60 hover:text-[var(--foreground)] transition-colors"
            >
              <Plus className="h-5 w-5" />
              <span>New page</span>
            </button>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 4: LIST VIEW (Compact Notion Document Feed)                      */}
      {/* ===================================================================== */}
      {activeView.type === 'list' && (() => {
        const renderListRow = (row: PageRecord) => (
          <div
            key={row.id}
            className="group/list flex flex-wrap sm:flex-nowrap min-h-[38px] items-center justify-between gap-2 sm:gap-3 px-2 py-1.5 hover:bg-[var(--surface-hover)]/60 transition-colors"
          >
            <button
              type="button"
              onClick={() => setSidePeekPageId(row.id)}
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
            >
              <PageIcon icon={row.icon} className="h-4 w-4 shrink-0 text-sm" />
              <span className="truncate text-[13.5px] font-medium text-[var(--foreground)] group-hover/list:text-[var(--accent)] transition-colors">
                {row.title || 'Untitled'}
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)] opacity-0 group-hover/list:opacity-100 transition-opacity" />
            </button>

            <div className="flex shrink-0 items-center gap-2 max-w-full">
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {activeView.visiblePropertyIds
                  .filter((id) => id !== 'title')
                  .slice(0, 4)
                  .map((propId) => {
                    const col = db.columns.find((c) => c.id === propId);
                    if (!col) return null;
                    const formulaEval =
                      col.type === 'formula'
                        ? evaluateFormulaColumn(row, col, db.columns)
                        : null;
                    const val = formulaEval
                      ? formulaEval.value
                      : getRowCellValue(
                          row,
                          col,
                          db.columns,
                          workspace.pages,
                          workspace.databases
                        );
                    if (!formulaEval?.error && (val === null || val === '' || (Array.isArray(val) && val.length === 0))) {
                      return null;
                    }
                    return (
                      <PropertyCell
                        key={col.id}
                        column={col}
                        value={val}
                        formulaError={formulaEval?.error}
                        compact
                        readOnly={readOnly}
                        allPages={workspace.pages}
                        allDatabases={workspace.databases}
                        onOpenLinkedPage={setSidePeekPageId}
                        onChange={(next) => updateDatabaseRowValue(row.id, col.id, next)}
                        onAddOption={(opt) => handleAddOptionToColumn(col, opt)}
                      />
                    );
                  })}
              </div>
              {!readOnly && (
                <div className="inline-flex items-center gap-0.5 opacity-0 group-hover/list:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    type="button"
                    aria-label={`Duplicate ${row.title || 'item'}`}
                    onClick={() => duplicatePage(row.id)}
                    className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${row.title || 'item'} to trash`}
                    onClick={() => trashPage(row.id)}
                    className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[#D44C47]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        );

        return (
          <div className="mt-2">
            {processedRows.length === 0 ? (
              <div className="border-t border-b border-[var(--border)] py-8 text-center text-sm text-[var(--muted-foreground)]">
                No items match your current filter.
              </div>
            ) : explicitGroupColumn ? (
              <div className="space-y-3">
                {tableOrListGroups.map((group) => {
                  const isCollapsed = Boolean(collapsedGroups[group.key]);
                  const colorStyle = NOTION_COLORS[group.option?.color ?? 'default'];
                  const newRowInitialValues: Record<string, PropertyValue> =
                    explicitGroupColumn.type === 'checkbox'
                      ? { [explicitGroupColumn.id]: group.key === 'true' }
                      : group.key === '__empty__'
                      ? {}
                      : { [explicitGroupColumn.id]: group.key };
                  return (
                    <div key={`lgrp-${group.key}`}>
                      <div className="mb-1 flex items-center gap-2 px-1">
                        <button
                          type="button"
                          aria-expanded={!isCollapsed}
                          onClick={() =>
                            setCollapsedGroups((prev) => ({
                              ...prev,
                              [group.key]: !prev[group.key],
                            }))
                          }
                          className="flex h-5 w-5 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-[4px] px-2 py-0.5 text-[12px] font-medium ${colorStyle.pillClass}`}
                        >
                          {explicitGroupColumn.type === 'status' && group.option && (
                            <span className={`h-1.5 w-1.5 rounded-full ${colorStyle.dotClass}`} />
                          )}
                          <span>{group.label}</span>
                        </span>
                        <span className="font-mono text-[11.5px] tabular-nums text-[var(--muted-foreground)]">
                          {group.rows.length}
                        </span>
                        {!readOnly && (
                          <button
                            type="button"
                            aria-label={`Add item to ${group.label}`}
                            onClick={() => {
                              const rowId = addDatabaseRow(db.id, newRowInitialValues);
                              setSidePeekPageId(rowId);
                            }}
                            className="flex h-5 w-5 items-center justify-center rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      {!isCollapsed && (
                        <div className="divide-y divide-[var(--border)]/70 border-t border-b border-[var(--border)]">
                          {group.rows.map(renderListRow)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]/70 border-t border-b border-[var(--border)]">
                {processedRows.map(renderListRow)}
              </div>
            )}
            {!readOnly && (
              <button
                type="button"
                onClick={() => {
                  const rowId = addDatabaseRow(db.id, {});
                  setSidePeekPageId(rowId);
                }}
                className="mt-1.5 inline-flex items-center gap-1.5 rounded px-2 py-1.5 text-[13px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New page</span>
              </button>
            )}
          </div>
        );
      })()}

      {/* ===================================================================== */}
      {/* VIEW 5: CALENDAR VIEW (Monthly Grid by Date Property)                 */}
      {/* ===================================================================== */}
      {activeView.type === 'calendar' && (() => {
        const monthLabel = new Date(calendarCursor.year, calendarCursor.month, 1).toLocaleDateString(
          'en-US',
          { month: 'long', year: 'numeric' }
        );
        const canEditDate = activeDateColumn?.type === 'date';
        const rowsByDate: Record<string, PageRecord[]> = {};
        const undatedRows: PageRecord[] = [];
        for (const r of processedRows) {
          const rawVal = activeDateColumn ? getRowCellValue(r, activeDateColumn) : null;
          let iso = '';
          if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
            const d = new Date(rawVal);
            iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
              d.getDate()
            ).padStart(2, '0')}`;
          } else if (typeof rawVal === 'string' && rawVal.length >= 10) {
            iso = rawVal.slice(0, 10);
          }
          if (iso) {
            if (!rowsByDate[iso]) rowsByDate[iso] = [];
            rowsByDate[iso].push(r);
          } else {
            undatedRows.push(r);
          }
        }

        const shiftMonth = (delta: number) => {
          setCalendarCursor((prev) => {
            const next = new Date(prev.year, prev.month + delta, 1);
            return { year: next.getFullYear(), month: next.getMonth() };
          });
        };

        return (
          <div className="mt-3">
            {/* Month Controls */}
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-[15px] font-semibold text-[var(--foreground)]">{monthLabel}</h3>
                {activeDateColumn ? (
                  <span className="rounded bg-[var(--surface-hover)] px-1.5 py-0.5 text-[11px] text-[var(--muted-foreground)]">
                    {activeDateColumn.name}
                  </span>
                ) : (
                  !readOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        const newDateColId = addDatabaseColumn(db.id, 'Date', 'date');
                        updateDatabaseView(db.id, activeView.id, { dateColumnId: newDateColId });
                      }}
                      className="rounded border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--accent)] hover:bg-[var(--surface-hover)]"
                    >
                      + Add Date property
                    </button>
                  )
                )}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => shiftMonth(-1)}
                  className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    setCalendarCursor({ year: now.getFullYear(), month: now.getMonth() });
                  }}
                  className="rounded px-2 py-1 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                >
                  Today
                </button>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() => shiftMonth(1)}
                  className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 7-column Grid */}
            <div className="overflow-hidden rounded-lg border border-[var(--border)]">
              <div className="grid grid-cols-7 border-b border-[var(--border)] bg-[var(--sidebar-bg)] text-center text-[11px] font-medium text-[var(--muted-foreground)]">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                  <div key={d} className="border-r border-[var(--border)] py-1.5 last:border-r-0">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {calendarCells.map((cell) => {
                  const dayItems = rowsByDate[cell.isoDate] ?? [];
                  const isCalOver = dragOverCalendarDate === cell.isoDate;
                  return (
                    <div
                      key={cell.isoDate}
                      onDragOver={(e) => {
                        if (readOnly || !canEditDate || !draggedRowId) return;
                        e.preventDefault();
                        setDragOverCalendarDate(cell.isoDate);
                      }}
                      onDragLeave={(e) => {
                        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                        if (dragOverCalendarDate === cell.isoDate) setDragOverCalendarDate(null);
                      }}
                      onDrop={(e) => {
                        if (readOnly || !canEditDate || !draggedRowId || !activeDateColumn) return;
                        e.preventDefault();
                        updateDatabaseRowValue(draggedRowId, activeDateColumn.id, cell.isoDate);
                        setDraggedRowId(null);
                        setDragOverCalendarDate(null);
                      }}
                      className={`group/day min-h-[104px] border-b border-r border-[var(--border)] p-1.5 last:border-r-0 [&:nth-child(7n)]:border-r-0 [&:nth-last-child(-n+7)]:border-b-0 transition-colors ${
                        isCalOver
                          ? 'bg-[var(--accent)]/10 ring-1 ring-inset ring-[var(--accent)]'
                          : cell.inMonth
                          ? 'bg-[var(--background)]'
                          : 'bg-[var(--sidebar-bg)]/40'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between">
                        <span
                          className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[11px] tabular-nums ${
                            cell.isToday
                              ? 'bg-[#D44C47] font-semibold text-white'
                              : cell.inMonth
                              ? 'text-[var(--foreground)]'
                              : 'text-[var(--muted-foreground)]/50'
                          }`}
                        >
                          {cell.dayNumber}
                        </span>
                        {!readOnly && canEditDate && activeDateColumn && (
                          <button
                            type="button"
                            aria-label={`Add item on ${cell.isoDate}`}
                            onClick={() => {
                              const rowId = addDatabaseRow(db.id, {
                                [activeDateColumn.id]: cell.isoDate,
                              });
                              setSidePeekPageId(rowId);
                            }}
                            className="rounded p-0.5 text-[var(--muted-foreground)] opacity-0 group-hover/day:opacity-100 hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        )}
                      </div>

                      <div className="space-y-1">
                        {dayItems.map((item) => {
                          const previewPills = activeView.visiblePropertyIds
                            .filter((id) => id !== 'title' && id !== activeDateColumn?.id)
                            .slice(0, 2)
                            .map((propId) => {
                              const col = db.columns.find((c) => c.id === propId);
                              return col
                                ? renderPropertyPillValue(
                                    item,
                                    col,
                                    db.columns,
                                    workspace.pages,
                                    workspace.databases
                                  )
                                : null;
                            })
                            .filter(Boolean);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              draggable={!readOnly && canEditDate}
                              onDragStart={(e) => {
                                if (readOnly || !canEditDate) return;
                                setDraggedRowId(item.id);
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', item.id);
                              }}
                              onDragEnd={() => {
                                setDraggedRowId(null);
                                setDragOverCalendarDate(null);
                              }}
                              onClick={() => setSidePeekPageId(item.id)}
                              className="flex w-full flex-col gap-0.5 rounded border border-[var(--border)] bg-[var(--background)] px-1.5 py-0.5 text-left text-[11.5px] shadow-[0_1px_1px_rgba(0,0,0,0.03)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]/60"
                            >
                              <span className="flex w-full items-center gap-1">
                                <PageIcon icon={item.icon} className="h-3.5 w-3.5 shrink-0 text-xs" />
                                <span className="truncate font-medium text-[var(--foreground)]">
                                  {item.title || 'Untitled'}
                                </span>
                              </span>
                              {previewPills.length > 0 && (
                                <span className="flex flex-wrap gap-1 overflow-hidden">
                                  {previewPills}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {undatedRows.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
                <span className="text-[11px] font-medium">No date ({undatedRows.length}):</span>
                {(showAllUndated ? undatedRows : undatedRows.slice(0, 8)).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    draggable={!readOnly && canEditDate}
                    onDragStart={(e) => {
                      if (readOnly || !canEditDate) return;
                      setDraggedRowId(r.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', r.id);
                    }}
                    onDragEnd={() => {
                      setDraggedRowId(null);
                      setDragOverCalendarDate(null);
                    }}
                    onClick={() => setSidePeekPageId(r.id)}
                    className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 text-[11.5px] text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                  >
                    <PageIcon icon={r.icon} className="h-3 w-3 text-xs" />
                    <span className="max-w-[140px] truncate">{r.title || 'Untitled'}</span>
                  </button>
                ))}
                {undatedRows.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setShowAllUndated((v) => !v)}
                    className="rounded px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--surface-hover)]"
                  >
                    {showAllUndated ? 'Show less' : `Show all (${undatedRows.length})`}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* ===================================================================== */}
      {/* VIEW 6: TIMELINE (GANTT) VIEW                                         */}
      {/* ===================================================================== */}
      {activeView.type === 'timeline' && (
        <TimelineView
          db={db}
          view={activeView}
          rows={processedRows}
          dateColumn={activeDateColumn}
          endDateColumn={db.columns.find((c) => c.id === activeView.endDateColumnId)}
          readOnly={readOnly}
          onOpenRow={(rowId) => setSidePeekPageId(rowId)}
          onUpdateRowDate={(rowId, colId, nextIso) => updateDatabaseRowValue(rowId, colId, nextIso)}
          onUpdateDependencies={updateRowDependencies}
          onAddDateColumn={() => {
            const newDateColId = addDatabaseColumn(db.id, 'Date', 'date');
            updateDatabaseView(db.id, activeView.id, { dateColumnId: newDateColId });
          }}
        />
      )}

      {/* ===================================================================== */}
      {/* VIEW 7: CHART VIEW (Offline SVG Bar, Donut, Line)                     */}
      {/* ===================================================================== */}
      {activeView.type === 'chart' && (
        <ChartView
          db={db}
          view={activeView}
          rows={processedRows}
          allPages={workspace.pages}
          allDatabases={workspace.databases}
          readOnly={readOnly}
          onUpdateView={(patch) => updateDatabaseView(db.id, activeView.id, patch)}
        />
      )}

      {/* ===================================================================== */}
      {/* VIEW 8: PIVOT TABLE VIEW (2D Cross-Tabulation Matrix)                 */}
      {/* ===================================================================== */}
      {activeView.type === 'pivot' && (
        <div className="mt-3">
          <PivotView
            schema={db}
            view={activeView}
            rows={processedRows}
            onOpenRow={(rowId) => setSidePeekPageId(rowId)}
          />
        </div>
      )}

      {/* ===================================================================== */}
      {/* VIEW 9: INTAKE FORM VIEW                                              */}
      {/* ===================================================================== */}
      {activeView.type === 'form' && (
        <FormView
          database={db}
          visiblePropertyIds={activeView.visiblePropertyIds}
          onSubmitRow={(vals, rowTitle) => addDatabaseRow(db.id, vals, rowTitle)}
          onOpenRow={(rowId) => setSidePeekPageId(rowId)}
        />
      )}
    </div>
  );
};
