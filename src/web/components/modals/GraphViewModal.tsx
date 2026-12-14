import React, { useMemo, useRef, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  Network,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { buildKnowledgeGraph } from '../../core/workspaceGraph';
import { useWorkspace } from '../../store/WorkspaceContext';
import { ModalDialog } from '../common/ModalDialog';

interface GraphViewModalProps {
  open: boolean;
  onClose: () => void;
}

interface NodePos {
  x: number;
  y: number;
}

const CANVAS_W = 860;
const CANVAS_H = 540;

function runForceLayout(
  nodeIds: string[],
  edges: Array<{ source: string; target: string }>,
  width: number,
  height: number
): Record<string, NodePos> {
  const count = nodeIds.length;
  const pos: Record<string, { x: number; y: number; vx: number; vy: number }> = {};
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * 0.42;

  nodeIds.forEach((id, idx) => {
    const angle = (idx / Math.max(1, count)) * Math.PI * 2;
    const ring = radius * (0.72 + (idx % 3) * 0.16);
    pos[id] = {
      x: cx + Math.cos(angle) * ring,
      y: cy + Math.sin(angle) * ring,
      vx: 0,
      vy: 0,
    };
  });

  const iterations = Math.min(180, Math.max(100, count * 8));
  const repulsion = 14000;
  const springLen = 168;
  const springK = 0.038;
  const gravity = 0.008;
  const damping = 0.82;

  for (let iter = 0; iter < iterations; iter += 1) {
    // Repulsion between all pairs
    for (let i = 0; i < count; i += 1) {
      const a = pos[nodeIds[i]];
      for (let j = i + 1; j < count; j += 1) {
        const b = pos[nodeIds[j]];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy + 25;
        const dist = Math.sqrt(distSq);
        const force = repulsion / distSq;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        a.vx -= fx;
        a.vy -= fy;
        b.vx += fx;
        b.vy += fy;
      }
    }

    // Spring attraction along edges
    for (const edge of edges) {
      const a = pos[edge.source];
      const b = pos[edge.target];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
      const force = (dist - springLen) * springK;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }

    // Center gravity & integrate
    for (const id of nodeIds) {
      const p = pos[id];
      p.vx = (p.vx + (cx - p.x) * gravity) * damping;
      p.vy = (p.vy + (cy - p.y) * gravity) * damping;
      p.x = Math.max(54, Math.min(width - 54, p.x + p.vx));
      p.y = Math.max(44, Math.min(height - 44, p.y + p.vy));
    }
  }

  const out: Record<string, NodePos> = {};
  for (const id of nodeIds) {
    out[id] = { x: pos[id].x, y: pos[id].y };
  }
  return out;
}

export const GraphViewModal: React.FC<GraphViewModalProps> = ({ open, onClose }) => {
  const { workspace, selectPage } = useWorkspace();
  const [search, setSearch] = useState('');
  const [showDbRows, setShowDbRows] = useState(true);
  const [orphansOnly, setOrphansOnly] = useState(false);
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragOverrides, setDragOverrides] = useState<Record<string, NodePos>>({});
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef<
    | { mode: 'node'; id: string; moved: boolean }
    | { mode: 'pan'; startX: number; startY: number; origX: number; origY: number }
    | null
  >(null);

  const rawGraph = useMemo(
    () => buildKnowledgeGraph(workspace.pages, workspace.databases),
    [workspace.pages, workspace.databases]
  );

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of rawGraph.nodes) {
      for (const tag of node.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([tag]) => tag);
  }, [rawGraph.nodes]);

  const filteredGraph = useMemo(() => {
    const visibleNodes = rawGraph.nodes.filter((n) => {
      if (!showDbRows && n.isDatabaseRow) return false;
      if (orphansOnly && !n.isOrphan) return false;
      if (selectedTag && !n.tags.includes(selectedTag)) return false;
      return true;
    });
    const visibleIds = new Set(visibleNodes.map((n) => n.id));
    const visibleEdges = rawGraph.edges.filter(
      (e) => visibleIds.has(e.source) && visibleIds.has(e.target)
    );
    return { nodes: visibleNodes, edges: visibleEdges };
  }, [rawGraph, showDbRows, orphansOnly, selectedTag]);

  const basePositions = useMemo(
    () =>
      runForceLayout(
        filteredGraph.nodes.map((n) => n.id),
        filteredGraph.edges,
        CANVAS_W,
        CANVAS_H
      ),
    [filteredGraph]
  );

  const positions = useMemo(() => {
    const merged: Record<string, NodePos> = { ...basePositions };
    for (const [id, override] of Object.entries(dragOverrides)) {
      if (merged[id]) merged[id] = override;
    }
    return merged;
  }, [basePositions, dragOverrides]);

  const neighborSet = useMemo(() => {
    if (!hoveredId) return null;
    const set = new Set<string>([hoveredId]);
    for (const e of filteredGraph.edges) {
      if (e.source === hoveredId) set.add(e.target);
      if (e.target === hoveredId) set.add(e.source);
    }
    return set;
  }, [hoveredId, filteredGraph.edges]);

  if (!open) return null;

  const orphanCount = rawGraph.nodes.filter((n) => n.isOrphan).length;
  const needle = search.trim().toLowerCase();

  const clientToSvgCoords = (clientX: number, clientY: number): NodePos => {
    const svg = svgRef.current;
    if (!svg) return { x: CANVAS_W / 2, y: CANVAS_H / 2 };
    const rect = svg.getBoundingClientRect();
    const normX = ((clientX - rect.left) / Math.max(1, rect.width)) * CANVAS_W;
    const normY = ((clientY - rect.top) / Math.max(1, rect.height)) * CANVAS_H;
    return {
      x: (normX - CANVAS_W / 2 - pan.x) / zoom + CANVAS_W / 2,
      y: (normY - CANVAS_H / 2 - pan.y) / zoom + CANVAS_H / 2,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const active = draggingRef.current;
    if (!active) return;
    if (active.mode === 'node') {
      active.moved = true;
      const pt = clientToSvgCoords(e.clientX, e.clientY);
      setDragOverrides((prev) => ({ ...prev, [active.id]: pt }));
    } else {
      setPan({
        x: active.origX + (e.clientX - active.startX),
        y: active.origY + (e.clientY - active.startY),
      });
    }
  };

  const handlePointerUp = () => {
    draggingRef.current = null;
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Local knowledge graph"
      className="w-full max-w-[960px] overflow-hidden rounded-xl bg-[var(--popover-bg)] notion-popover"
    >
      <div className="flex max-h-[90vh] flex-col">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-[14.5px] font-semibold text-[var(--foreground)]">
              Knowledge Graph
            </h2>
            <span className="rounded bg-[var(--sidebar-bg)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[var(--muted-foreground)]">
              {filteredGraph.nodes.length} nodes · {filteredGraph.edges.length} links
            </span>
            {orphanCount > 0 && (
              <span className="rounded bg-[#FBF3DB] px-2 py-0.5 text-[11px] font-medium text-[#CB912F] dark:bg-[#4A3E24] dark:text-[#E5B85C]">
                {orphanCount} orphan{orphanCount === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="Close knowledge graph"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Filter & Zoom Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--sidebar-bg)]/60 px-4 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1">
              <Search className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Highlight node..."
                className="w-36 bg-transparent text-xs text-[var(--foreground)] focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowDbRows((v) => !v)}
              className={`rounded-md border px-2 py-1 transition-colors ${
                showDbRows
                  ? 'border-[var(--accent)] bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)]'
              }`}
            >
              DB rows
            </button>

            <button
              type="button"
              onClick={() => setOrphansOnly((v) => !v)}
              className={`rounded-md border px-2 py-1 transition-colors ${
                orphansOnly
                  ? 'border-[#CB912F] bg-[#FBF3DB] font-medium text-[#CB912F] dark:bg-[#4A3E24] dark:text-[#E5B85C]'
                  : 'border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)]'
              }`}
            >
              Orphans only
            </button>

            {allTags.length > 0 && (
              <select
                aria-label="Filter graph by tag"
                value={selectedTag}
                onChange={(e) => setSelectedTag(e.target.value)}
                className="rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none"
              >
                <option value="">All tags</option>
                {allTags.map((t) => (
                  <option key={t} value={t}>
                    #{t}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
              className="rounded border border-[var(--border)] bg-[var(--background)] p-1 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              <Minimize2 className="h-3.5 w-3.5" />
            </button>
            <span className="w-10 text-center font-mono text-[11px] tabular-nums text-[var(--muted-foreground)]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
              className="rounded border border-[var(--border)] bg-[var(--background)] p-1 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Reset graph layout"
              title="Reset view"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
                setDragOverrides({});
              }}
              className="rounded border border-[var(--border)] bg-[var(--background)] p-1 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Interactive SVG Canvas */}
        <div className="relative flex-1 overflow-hidden bg-[var(--background)]">
          {filteredGraph.nodes.length === 0 ? (
            <div className="flex h-[420px] flex-col items-center justify-center gap-2 text-xs text-[var(--muted-foreground)]">
              <Sparkles className="h-6 w-6 opacity-40" />
              <span>No pages match the current graph filter.</span>
            </div>
          ) : (
            <svg
              ref={svgRef}
              viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
              onPointerDown={(e) => {
                if ((e.target as Element).closest('[data-graph-node]')) return;
                draggingRef.current = {
                  mode: 'pan',
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: pan.x,
                  origY: pan.y,
                };
              }}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="block h-[500px] w-full cursor-grab select-none active:cursor-grabbing"
            >
              <g
                transform={`translate(${CANVAS_W / 2 + pan.x}, ${CANVAS_H / 2 + pan.y}) scale(${zoom}) translate(${-CANVAS_W / 2}, ${-CANVAS_H / 2})`}
              >
                {/* Edges */}
                {filteredGraph.edges.map((edge, idx) => {
                  const a = positions[edge.source];
                  const b = positions[edge.target];
                  if (!a || !b) return null;
                  const highlighted =
                    !neighborSet ||
                    (neighborSet.has(edge.source) && neighborSet.has(edge.target));
                  const strokeColor =
                    edge.kind === 'wikilink'
                      ? '#2383E2'
                      : edge.kind === 'relation'
                      ? '#9065B0'
                      : 'var(--border-strong)';
                  return (
                    <line
                      key={`${edge.source}-${edge.target}-${edge.kind}-${idx}`}
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={strokeColor}
                      strokeWidth={edge.kind === 'wikilink' ? 1.8 : 1.25}
                      strokeDasharray={edge.kind === 'hierarchy' ? '4 3' : undefined}
                      opacity={highlighted ? (edge.kind === 'hierarchy' ? 0.55 : 0.85) : 0.14}
                    />
                  );
                })}

                {/* Nodes */}
                {filteredGraph.nodes.map((node) => {
                  const p = positions[node.id];
                  if (!p) return null;
                  const isActivePage = workspace.activePageId === node.id;
                  const matchesSearch = needle
                    ? node.title.toLowerCase().includes(needle) ||
                      node.tags.some((t) => t.toLowerCase().includes(needle))
                    : false;
                  const dimmed =
                    (neighborSet && !neighborSet.has(node.id)) ||
                    (needle.length > 0 && !matchesSearch);
                  const r = Math.min(18, 8 + node.degree * 1.4);
                  const fill =
                    node.kind === 'database'
                      ? '#9065B0'
                      : node.isOrphan
                      ? '#CB912F'
                      : isActivePage
                      ? '#2383E2'
                      : '#448361';

                  return (
                    <g
                      key={node.id}
                      data-graph-node="true"
                      transform={`translate(${p.x}, ${p.y})`}
                      onMouseEnter={() => setHoveredId(node.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        draggingRef.current = { mode: 'node', id: node.id, moved: false };
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        selectPage(node.id);
                        onClose();
                      }}
                      className="cursor-pointer"
                      opacity={dimmed ? 0.22 : 1}
                    >
                      {(isActivePage || matchesSearch) && (
                        <circle
                          r={r + 5}
                          fill="none"
                          stroke="#2383E2"
                          strokeWidth={1.5}
                          opacity={0.75}
                        />
                      )}
                      <circle
                        r={r}
                        fill={fill}
                        stroke="var(--background)"
                        strokeWidth={2}
                      />
                      <text
                        y={r + 14}
                        textAnchor="middle"
                        className="fill-[var(--foreground)] text-[11px] font-medium pointer-events-none"
                      >
                        {node.title.length > 24 ? `${node.title.slice(0, 22)}…` : node.title}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>
          )}
        </div>

        {/* Legend Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--sidebar-bg)] px-4 py-2 text-[11px] text-[var(--muted-foreground)]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#448361]" /> Page
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#9065B0]" /> Database
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#CB912F]" /> Orphan
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-[2px] w-4 bg-[#2383E2]" /> [[Wikilink]]
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-[2px] w-4 bg-[#9065B0]" /> Relation
            </span>
          </div>
          <span>Click any node to open · Drag nodes or canvas to explore</span>
        </div>
      </div>
    </ModalDialog>
  );
};
