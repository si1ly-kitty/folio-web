export type NotionColor =
  | 'default'
  | 'gray'
  | 'brown'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple'
  | 'pink'
  | 'red';

export type PageFontStyle = 'default' | 'serif' | 'mono';
export type ThemeMode = 'auto' | 'light' | 'dark';
export type ThemePreset = 'default' | 'sepia' | 'oled' | 'nord' | 'tokyo';

export type PropertyType =
  | 'title'
  | 'text'
  | 'number'
  | 'select'
  | 'multiSelect'
  | 'status'
  | 'checkbox'
  | 'date'
  | 'url'
  | 'email'
  | 'phone'
  | 'formula'
  | 'relation'
  | 'rollup'
  | 'createdTime'
  | 'lastEditedTime';

export type PropertyValue = string | number | boolean | string[] | null;

export interface PropertyOption {
  id: string;
  name: string;
  color: NotionColor;
}

export interface DatabaseColumn {
  id: string;
  name: string;
  type: PropertyType;
  width?: number;
  options?: PropertyOption[];
  format?: 'number' | 'percent' | 'currency';
  formula?: string;
  /** Target database ID when type === 'relation' */
  relationDatabaseId?: string;
  /** Relation column ID on this database when type === 'rollup' */
  rollupRelationColumnId?: string;
  /** Target column ID on the related database when type === 'rollup' */
  rollupTargetColumnId?: string;
  /** Aggregation applied to related values when type === 'rollup' */
  rollupAggregation?: ColumnAggregation;
}

export type FilterOperator =
  | 'is'
  | 'isNot'
  | 'contains'
  | 'notContains'
  | 'isEmpty'
  | 'isNotEmpty'
  | 'isChecked'
  | 'isUnchecked'
  | 'gt'
  | 'lt';

export interface DatabaseFilter {
  id: string;
  columnId: string;
  operator: FilterOperator;
  value: string;
}

export interface DatabaseQuickFilter {
  id: string;
  label: string;
  filter: Omit<DatabaseFilter, 'id'>;
}

export interface DatabaseSort {
  id: string;
  columnId: string;
  direction: 'asc' | 'desc';
}

export type ColumnAggregation =
  | 'none'
  | 'count'
  | 'empty'
  | 'notEmpty'
  | 'sum'
  | 'avg'
  | 'min'
  | 'max'
  | 'percentChecked';

export type DatabaseViewType =
  | 'table'
  | 'board'
  | 'gallery'
  | 'list'
  | 'calendar'
  | 'timeline'
  | 'chart'
  | 'pivot'
  | 'form';

export type DatabaseChartType = 'bar' | 'stacked' | 'donut' | 'line';
export type PivotAggregationType = 'count' | 'sum' | 'avg' | 'min' | 'max';

export interface DatabaseView {
  id: string;
  name: string;
  type: DatabaseViewType;
  filters: DatabaseFilter[];
  sorts: DatabaseSort[];
  groupByColumnId?: string;
  dateColumnId?: string;
  endDateColumnId?: string;
  chartType?: DatabaseChartType;
  chartGroupByColumnId?: string;
  chartSeriesColumnId?: string;
  chartMetricColumnId?: string;
  chartMetricAggregation?: 'count' | 'sum' | 'avg';
  pivotRowColumnId?: string;
  pivotColColumnId?: string;
  pivotMetricColumnId?: string;
  pivotAggregation?: PivotAggregationType;
  quickFilters?: DatabaseQuickFilter[];
  activeQuickFilterId?: string | null;
  visiblePropertyIds: string[];
  aggregations?: Record<string, ColumnAggregation>;
  cardCover?: 'cover' | 'content' | 'none';
  hideEmptyGroups?: boolean;
  wrapped?: boolean;
  showSubItems?: boolean;
}

export interface DatabaseRowTemplate {
  id: string;
  name: string;
  icon: string;
  values: Record<string, PropertyValue>;
  content: RichDocNode;
}

export type AutomationTriggerType = 'propertyEquals' | 'checkboxChecked' | 'rowCreated';
export type AutomationActionType = 'setProperty' | 'setTodayDate' | 'appendTag';

export interface DatabaseAutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  triggerType: AutomationTriggerType;
  triggerColumnId?: string;
  triggerValue?: string;
  actionType: AutomationActionType;
  actionColumnId: string;
  actionValue?: PropertyValue;
}

export type DatabaseMacroStepType = 'createRow' | 'updateMatchingRows' | 'appendDailyLog';

export interface DatabaseMacroStep {
  id: string;
  type: DatabaseMacroStepType;
  /** Used by createRow */
  rowTitle?: string;
  rowIcon?: string;
  /** Used by updateMatchingRows (optional match filter; if omitted updates all rows) */
  matchColumnId?: string;
  matchValue?: string;
  /** Property values applied by createRow or updateMatchingRows */
  setValues?: Record<string, PropertyValue>;
  /** Used by appendDailyLog */
  logText?: string;
}

export interface DatabaseButtonMacro {
  id: string;
  name: string;
  icon: string;
  color?: NotionColor;
  description?: string;
  steps: DatabaseMacroStep[];
}

export interface DatabaseSchema {
  id: string;
  title: string;
  columns: DatabaseColumn[];
  views: DatabaseView[];
  activeViewId: string;
  rowIds: string[];
  templates?: DatabaseRowTemplate[];
  automations?: DatabaseAutomationRule[];
  macros?: DatabaseButtonMacro[];
}

export interface PagePropertyDef {
  id: string;
  name: string;
  type: 'text' | 'select' | 'multiSelect' | 'checkbox' | 'date' | 'url';
  value: PropertyValue;
  color?: NotionColor;
}

export interface CoverConfig {
  type: 'gradient' | 'image';
  value: string;
  positionY?: number;
}

export interface RichTextMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface RichDocNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichDocNode[];
  marks?: RichTextMark[];
  text?: string;
}

export interface SyncedBlockRecord {
  id: string;
  title: string;
  markdown: string;
  updatedAt: number;
}

export interface PageSnapshot {
  id: string;
  pageId: string;
  title: string;
  icon: string;
  content: RichDocNode;
  pageProperties: PagePropertyDef[];
  createdAt: number;
  wordCount: number;
  label?: string;
}

export type CanvasNodeKind = 'sticky' | 'page' | 'shape';
export type CanvasShapeVariant = 'rect' | 'rounded' | 'diamond';

export interface CanvasNode {
  id: string;
  type: CanvasNodeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  color: string;
  pageId?: string;
  shape?: CanvasShapeVariant;
}

export interface CanvasEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  label?: string;
}

export interface CanvasStroke {
  id: string;
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

export interface CanvasState {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  strokes: CanvasStroke[];
}

export interface FlashcardReviewState {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  dueAt: number;
  lastReviewedAt: number;
}

export interface PageRecord {
  id: string;
  parentId: string | null;
  databaseId: string | null;
  kind: 'page' | 'database' | 'canvas';
  title: string;
  icon: string;
  cover: CoverConfig | null;
  favorite: boolean;
  locked: boolean;
  fontStyle: PageFontStyle;
  smallText: boolean;
  fullWidth: boolean;
  pageProperties: PagePropertyDef[];
  dbValues: Record<string, PropertyValue>;
  /** Optional parent row ID for nested database Sub-Items */
  parentRowId?: string | null;
  /** Optional row IDs this row depends on (rendered as Timeline dependency arrows) */
  blockedByRowIds?: string[];
  /** Spatial whiteboard data when kind === 'canvas' */
  canvas?: CanvasState;
  content: RichDocNode;
  trashedAt: number | null;
  createdAt: number;
  updatedAt: number;
  order: number;
}

export interface CustomCssSnippet {
  id: string;
  name: string;
  description?: string;
  enabled: boolean;
  css: string;
  updatedAt: number;
}

export interface CustomSlashCommand {
  id: string;
  command: string;
  title: string;
  description: string;
  icon: string;
  markdown: string;
  updatedAt: number;
}

export interface WorkspaceBackupEntry {
  id: string;
  createdAt: number;
  reason: 'auto' | 'manual' | 'pre-restore';
  pageCount: number;
  databaseCount: number;
  workspaceName: string;
  sizeBytes: number;
  payloadJson: string;
}

export interface WorkspaceData {
  version: number;
  workspaceName: string;
  pages: Record<string, PageRecord>;
  databases: Record<string, DatabaseSchema>;
  syncedBlocks?: Record<string, SyncedBlockRecord>;
  flashcardProgress?: Record<string, FlashcardReviewState>;
  dailyActivity?: Record<string, number>;
  cssSnippets?: CustomCssSnippet[];
  customCommands?: CustomSlashCommand[];
  scratchpadText?: string;
  autoBackupEnabled?: boolean;
  activePageId: string;
  themeMode: ThemeMode;
  themePreset?: ThemePreset;
  accentColor?: string;
  writingGoalWords?: number;
}

export interface BacklinkEntry {
  sourcePageId: string;
  sourceTitle: string;
  sourceIcon: string;
  snippet: string;
}

export interface SearchHit {
  pageId: string;
  title: string;
  icon: string;
  kind: 'page' | 'database' | 'canvas';
  breadcrumb: string;
  snippet: string;
  matchedHeading?: string;
  tags?: string[];
  updatedAt?: number;
  score: number;
}
