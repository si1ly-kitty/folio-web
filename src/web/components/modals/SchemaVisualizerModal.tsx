import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Database,
  ExternalLink,
  GitFork,
  Link2,
  Minus,
  Plus,
  RotateCcw,
  Sigma,
  X,
} from 'lucide-react';
import { ModalDialog } from '../common/ModalDialog';
import { buildDatabaseSchemaGraph } from '../../core/pivotEngine';
import { useWorkspace } from '../../store/WorkspaceContext';

interface SchemaVisualizerModalProps {
  open: boolean;
  onClose: () => void;
}

const CARD_WIDTH = 264;
const CARD_HEADER_HEIGHT = 44;
const COL_ROW_HEIGHT = 24;

export const SchemaVisualizerModal: React.FC<SchemaVisualizerModalProps> = ({
  open,
  onClose,
}) => {
  const { workspace, selectPage } = useWorkspace();
  const [zoom, setZoom] = useState(1);
  const [selectedDbId, setSelectedDbId] = useState<string | null>(null);

  const graph = useMemo(
    () => buildDatabaseSchemaGraph(workspace.databases, workspace.pages),
    [workspace.databases, workspace.pages]
  );

  const nodePositions = useMemo(() => {
    const map = new Map<string, { x: number; y: number; h: number }>();
    for (const node of graph.nodes) {
      const h = CARD_HEADER_HEIGHT + Math.max(1, node.columns.length) * COL_ROW_HEIGHT + 14;
      map.set(node.databaseId, { x: node.x, y: node.y, h });
    }
    return map;
  }, [graph.nodes]);

  const canvasBounds = useMemo(() => {
    let maxX = 760;
    let maxY = 440;
    for (const node of graph.nodes) {
      const pos = nodePositions.get(node.databaseId);
      if (!pos) continue;
      maxX = Math.max(maxX, pos.x + CARD_WIDTH + 80);
      maxY = Math.max(maxY, pos.y + pos.h + 80);
    }
    return { width: maxX, height: maxY };
  }, [graph.nodes, nodePositions]);

  if (!open) return null;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Database Schema ER Diagram Visualizer"
      className="w-full max-w-[940px]"
    >
      <div className="flex max-h-[88vh] flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] notion-popover">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3">
          <div className="flex items-center gap-2">
            <GitFork className="h-4 w-4 text-[var(--accent)]" />
            <div>
              <h2 className="text-[14.5px] font-semibold text-[var(--foreground)]">
                Database Schema &amp; Relations Visualizer
              </h2>
              <p className="text-[11px] text-[var(--muted-foreground)]">
                {graph.nodes.length} databases · {graph.edges.filter((e) => e.kind === 'relation').length}{' '}
                relations · {graph.edges.filter((e) => e.kind === 'rollup').length} rollups
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--background)]">
              <button
                type="button"
                aria-label="Zoom out schema"
                onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))}
                className="p-1.5 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="px-2 text-[11px] tabular-nums text-[var(--foreground)]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="Zoom in schema"
                onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.15) * 100) / 100))}
                className="p-1.5 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Reset zoom"
                onClick={() => setZoom(1)}
                className="border-l border-[var(--border)] p-1.5 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
            <button
              type="button"
              aria-label="Close Schema Visualizer"
              onClick={onClose}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-4 border-b border-[var(--border)] bg-[var(--sidebar-bg)] px-5 py-2 text-[11px] text-[var(--muted-foreground)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-5 bg-[var(--accent)]" />
            Relation (FK Link)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-5 border-t-2 border-dashed border-emerald-500" />
            Rollup Aggregation
          </span>
          <span className="ml-auto">Click any database card to highlight relations or open it</span>
        </div>

        {/* Diagram Viewport */}
        <div className="relative flex-1 overflow-auto bg-[var(--background)] p-4">
          {graph.nodes.length === 0 ? (
            <div className="flex h-72 flex-col items-center justify-center gap-2 text-xs text-[var(--muted-foreground)]">
              <Database className="h-6 w-6 opacity-50" />
              <span>No databases in this workspace yet.</span>
            </div>
          ) : (
            <div
              className="relative origin-top-left transition-transform"
              style={{
                width: `${canvasBounds.width}px`,
                height: `${canvasBounds.height}px`,
                transform: `scale(${zoom})`,
              }}
            >
              {/* Curved SVG Relationship Edges */}
              <svg
                width={canvasBounds.width}
                height={canvasBounds.height}
                className="pointer-events-none absolute inset-0"
                aria-hidden="true"
              >
                <defs>
                  <marker
                    id="schema-arrow-rel"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,1 L7,4 L0,7 Z" fill="var(--accent)" />
                  </marker>
                  <marker
                    id="schema-arrow-rollup"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,1 L7,4 L0,7 Z" fill="#10b981" />
                  </marker>
                </defs>
                {graph.edges.map((edge, idx) => {
                  const from = nodePositions.get(edge.fromDatabaseId);
                  const to = nodePositions.get(edge.toDatabaseId);
                  if (!from || !to) return null;
                  const laneOffset = edge.kind === 'rollup' ? 54 : 0;
                  const startX = from.x + CARD_WIDTH;
                  const startY = from.y + 70 + (idx % 3) * 14 + laneOffset;
                  const endX = to.x;
                  const endY = to.y + 64 + laneOffset;
                  const dx = Math.max(64, Math.abs(endX - startX) * 0.42);
                  const pathD = `M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`;
                  const midX = (startX + endX) / 2;
                  const midY = (startY + endY) / 2;
                  const labelText = edge.fromColumnName.slice(0, 18);
                  const pillWidth = Math.max(76, labelText.length * 6.4 + 18);
                  const isHighlighted =
                    !selectedDbId ||
                    selectedDbId === edge.fromDatabaseId ||
                    selectedDbId === edge.toDatabaseId;

                  return (
                    <g key={edge.id} opacity={isHighlighted ? 1 : 0.25}>
                      <path
                        d={pathD}
                        fill="none"
                        stroke={edge.kind === 'relation' ? 'var(--accent)' : '#10b981'}
                        strokeWidth={edge.kind === 'relation' ? 2 : 1.75}
                        strokeDasharray={edge.kind === 'rollup' ? '5 4' : undefined}
                        markerEnd={
                          edge.kind === 'relation'
                            ? 'url(#schema-arrow-rel)'
                            : 'url(#schema-arrow-rollup)'
                        }
                      />
                      <rect
                        x={midX - pillWidth / 2}
                        y={midY - 10}
                        width={pillWidth}
                        height={20}
                        rx={5}
                        fill="var(--popover-bg)"
                        stroke={edge.kind === 'relation' ? 'var(--accent)' : '#10b981'}
                        strokeOpacity={0.45}
                      />
                      <text
                        x={midX}
                        y={midY + 3.5}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="500"
                        fill="var(--foreground)"
                      >
                        {labelText}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {/* Database Entity Cards */}
              {graph.nodes.map((node) => {
                const isSelected = selectedDbId === node.databaseId;
                return (
                  <div
                    key={node.databaseId}
                    onClick={() =>
                      setSelectedDbId((cur) => (cur === node.databaseId ? null : node.databaseId))
                    }
                    style={{
                      left: `${node.x}px`,
                      top: `${node.y}px`,
                      width: `${CARD_WIDTH}px`,
                    }}
                    className={`absolute rounded-lg border bg-[var(--popover-bg)] shadow-sm transition-shadow ${
                      isSelected
                        ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                        : 'border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--sidebar-bg)] px-3 py-2 rounded-t-lg">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="text-sm">{node.icon}</span>
                        <span className="truncate text-xs font-semibold text-[var(--foreground)]">
                          {node.title}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="rounded bg-[var(--background)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--muted-foreground)]">
                          {node.rowCount} rows
                        </span>
                        {node.hostPageId && (
                          <button
                            type="button"
                            aria-label={`Open ${node.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              selectPage(node.hostPageId!);
                              onClose();
                            }}
                            className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--accent)]"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="divide-y divide-[var(--border)]/50 px-2.5 py-1.5">
                      {node.columns.map((col) => (
                        <div
                          key={col.id}
                          className="flex items-center justify-between gap-2 py-1 text-[11px]"
                        >
                          <span className="flex min-w-0 items-center gap-1.5 truncate text-[var(--foreground)]">
                            {col.type === 'relation' ? (
                              <Link2 className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                            ) : col.type === 'rollup' ? (
                              <Sigma className="h-3 w-3 shrink-0 text-emerald-500" />
                            ) : null}
                            <span className="truncate">{col.name}</span>
                          </span>
                          <span className="shrink-0 rounded bg-[var(--sidebar-bg)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--muted-foreground)]">
                            {col.type}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Relationship Summary Strip */}
        {graph.edges.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] bg-[var(--sidebar-bg)] px-5 py-2.5 text-[11px]">
            <span className="font-medium text-[var(--foreground)]">Active Links:</span>
            {graph.edges.map((edge) => (
              <span
                key={edge.id}
                className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--background)] px-2 py-0.5 text-[var(--muted-foreground)]"
              >
                <span className="font-medium text-[var(--foreground)]">
                  {workspace.databases[edge.fromDatabaseId]?.title}
                </span>
                <ArrowRight className="h-3 w-3" />
                <span>{edge.label}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </ModalDialog>
  );
};
