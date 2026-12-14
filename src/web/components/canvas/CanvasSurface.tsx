import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  FileText,
  Hand,
  Maximize2,
  MousePointer2,
  PanelRight,
  PenTool,
  Plus,
  Square,
  StickyNote,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CanvasEdge, CanvasNode, CanvasState, CanvasStroke, PageRecord } from '../../types';
import { extractPlainTextFromDoc } from '../../core/markdownCodec';
import { useWorkspace } from '../../store/WorkspaceContext';

interface CanvasSurfaceProps {
  page: PageRecord;
}

type ToolMode = 'select' | 'pan' | 'connect' | 'draw';

const CARD_COLOR_STYLES: Record<string, { bg: string; border: string; dot: string }> = {
  yellow: {
    bg: 'bg-[#FFF9DB] dark:bg-[#3A341B]',
    border: 'border-[#E9D57B] dark:border-[#6A5D28]',
    dot: '#E6B800',
  },
  blue: {
    bg: 'bg-[#EDF5FF] dark:bg-[#1B2C3E]',
    border: 'border-[#A7CCF8] dark:border-[#2F4F73]',
    dot: '#2383E2',
  },
  green: {
    bg: 'bg-[#EDF8F1] dark:bg-[#1A3327]',
    border: 'border-[#A4DEC0] dark:border-[#2C5C44]',
    dot: '#448361',
  },
  pink: {
    bg: 'bg-[#FDF0F6] dark:bg-[#381E2C]',
    border: 'border-[#F2B5D4] dark:border-[#69324F]',
    dot: '#C14C8A',
  },
  purple: {
    bg: 'bg-[#F5F0FC] dark:bg-[#2C213C]',
    border: 'border-[#D1B9F3] dark:border-[#523A75]',
    dot: '#9065B0',
  },
};

const PEN_COLORS = ['#2383E2', '#D44C47', '#448361', '#D9730D', '#9065B0', '#37352F'];

function makeCanvasId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function getAnchorPoint(node: CanvasNode, target: CanvasNode): { x: number; y: number } {
  const cx = node.x + node.width / 2;
  const cy = node.y + node.height / 2;
  const tx = target.x + target.width / 2;
  const ty = target.y + target.height / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return { x: dx >= 0 ? node.x + node.width : node.x, y: cy };
  }
  return { x: cx, y: dy >= 0 ? node.y + node.height : node.y };
}

export const CanvasSurface: React.FC<CanvasSurfaceProps> = ({ page }) => {
  const { workspace, updatePage, selectPage, setSidePeekPageId, showToast } = useWorkspace();
  const canvas: CanvasState = useMemo(
    () => page.canvas ?? { nodes: [], edges: [], strokes: [] },
    [page.canvas]
  );

  const [tool, setTool] = useState<ToolMode>('select');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 32, y: 24 });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [connectSourceId, setConnectSourceId] = useState<string | null>(null);
  const [activeColor, setActiveColor] = useState<string>('yellow');
  const [penColor, setPenColor] = useState<string>('#2383E2');
  const [pagePickerOpen, setPagePickerOpen] = useState(false);
  const [pageQuery, setPageQuery] = useState('');
  const [liveStroke, setLiveStroke] = useState<CanvasStroke | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    kind: 'pan' | 'node' | 'resize';
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    nodeId?: string;
    originW?: number;
    originH?: number;
  } | null>(null);

  const commitCanvas = useCallback(
    (updater: (prev: CanvasState) => CanvasState) => {
      const next = updater(canvas);
      updatePage(page.id, { canvas: next });
    },
    [canvas, page.id, updatePage]
  );

  const toCanvasCoords = useCallback(
    (clientX: number, clientY: number) => {
      const rect = viewportRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - pan.x) / zoom,
        y: (clientY - rect.top - pan.y) / zoom,
      };
    },
    [pan.x, pan.y, zoom]
  );

  const addNode = useCallback(
    (type: CanvasNode['type'], extra?: Partial<CanvasNode>) => {
      const rect = viewportRef.current?.getBoundingClientRect();
      const centerX = rect ? (rect.width / 2 - pan.x) / zoom - 115 : 200;
      const centerY = rect ? (rect.height / 2 - pan.y) / zoom - 75 : 140;
      const jitter = (canvas.nodes.length % 6) * 20;
      const newNode: CanvasNode = {
        id: makeCanvasId('cn'),
        type,
        x: Math.round(centerX + jitter),
        y: Math.round(centerY + jitter),
        width: type === 'page' ? 240 : 220,
        height: type === 'page' ? 132 : 140,
        text: type === 'sticky' ? 'New note...' : type === 'shape' ? 'Component' : '',
        color: activeColor,
        shape: type === 'shape' ? 'rounded' : undefined,
        ...extra,
      };
      commitCanvas((prev) => ({ ...prev, nodes: [...prev.nodes, newNode] }));
      setSelectedNodeId(newNode.id);
      setTool('select');
    },
    [activeColor, canvas.nodes.length, commitCanvas, pan.x, pan.y, zoom]
  );

  const deleteNode = useCallback(
    (nodeId: string) => {
      commitCanvas((prev) => ({
        ...prev,
        nodes: prev.nodes.filter((n) => n.id !== nodeId),
        edges: prev.edges.filter((e) => e.fromNodeId !== nodeId && e.toNodeId !== nodeId),
      }));
      if (selectedNodeId === nodeId) setSelectedNodeId(null);
      if (connectSourceId === nodeId) setConnectSourceId(null);
    },
    [commitCanvas, connectSourceId, selectedNodeId]
  );

  const deleteEdge = useCallback(
    (edgeId: string) => {
      commitCanvas((prev) => ({
        ...prev,
        edges: prev.edges.filter((e) => e.id !== edgeId),
      }));
    },
    [commitCanvas]
  );

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (page.locked) return;
    const target = e.target as HTMLElement;
    const isCanvasBg = target.dataset.canvasBg === 'true';

    if (tool === 'draw') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = toCanvasCoords(e.clientX, e.clientY);
      setLiveStroke({
        id: makeCanvasId('st'),
        color: penColor,
        width: 2.5,
        points: [pt],
      });
      return;
    }

    if (tool === 'pan' || (isCanvasBg && e.button === 0)) {
      if (isCanvasBg) {
        setSelectedNodeId(null);
        setConnectSourceId(null);
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStateRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        originX: pan.x,
        originY: pan.y,
      };
    }
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (liveStroke) {
      const pt = toCanvasCoords(e.clientX, e.clientY);
      setLiveStroke((prev) => (prev ? { ...prev, points: [...prev.points, pt] } : null));
      return;
    }

    const drag = dragStateRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;

    if (drag.kind === 'pan') {
      setPan({ x: drag.originX + dx, y: drag.originY + dy });
      return;
    }

    if (drag.kind === 'node' && drag.nodeId) {
      const nx = Math.round(drag.originX + dx / zoom);
      const ny = Math.round(drag.originY + dy / zoom);
      commitCanvas((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === drag.nodeId ? { ...n, x: nx, y: ny } : n)),
      }));
      return;
    }

    if (drag.kind === 'resize' && drag.nodeId) {
      const nw = Math.max(150, Math.round((drag.originW ?? 220) + dx / zoom));
      const nh = Math.max(90, Math.round((drag.originH ?? 130) + dy / zoom));
      commitCanvas((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === drag.nodeId ? { ...n, width: nw, height: nh } : n)),
      }));
    }
  };

  const handleViewportPointerUp = () => {
    if (liveStroke) {
      if (liveStroke.points.length >= 2) {
        commitCanvas((prev) => ({
          ...prev,
          strokes: [...prev.strokes, liveStroke],
        }));
      }
      setLiveStroke(null);
      return;
    }
    dragStateRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      setZoom((z) => Math.max(0.35, Math.min(2, Math.round((z + delta) * 100) / 100)));
    } else {
      setPan((p) => ({ x: p.x - e.deltaX, y: p.y - e.deltaY }));
    }
  };

  const handleNodeHeaderPointerDown = (e: React.PointerEvent, node: CanvasNode) => {
    e.stopPropagation();
    if (page.locked) return;
    if (tool === 'connect') {
      if (!connectSourceId) {
        setConnectSourceId(node.id);
        showToast('Now click the target card to connect');
      } else if (connectSourceId === node.id) {
        setConnectSourceId(null);
      } else {
        const exists = canvas.edges.some(
          (ed) => ed.fromNodeId === connectSourceId && ed.toNodeId === node.id
        );
        if (!exists) {
          const edge: CanvasEdge = {
            id: makeCanvasId('ce'),
            fromNodeId: connectSourceId,
            toNodeId: node.id,
          };
          commitCanvas((prev) => ({ ...prev, edges: [...prev.edges, edge] }));
        }
        setConnectSourceId(null);
        setTool('select');
      }
      return;
    }

    setSelectedNodeId(node.id);
    dragStateRef.current = {
      kind: 'node',
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: node.x,
      originY: node.y,
    };
  };

  const handleFitView = () => {
    if (canvas.nodes.length === 0) {
      setZoom(1);
      setPan({ x: 32, y: 24 });
      return;
    }
    const minX = Math.min(...canvas.nodes.map((n) => n.x));
    const minY = Math.min(...canvas.nodes.map((n) => n.y));
    setZoom(1);
    setPan({ x: Math.round(48 - minX), y: Math.round(48 - minY) });
  };

  const embeddablePages = useMemo(() => {
    const q = pageQuery.trim().toLowerCase();
    return Object.values(workspace.pages)
      .filter((p) => p.trashedAt === null && p.id !== page.id)
      .filter((p) => !q || p.title.toLowerCase().includes(q))
      .slice(0, 12);
  }, [page.id, pageQuery, workspace.pages]);

  const nodeMap = useMemo(() => {
    const m = new Map<string, CanvasNode>();
    for (const n of canvas.nodes) m.set(n.id, n);
    return m;
  }, [canvas.nodes]);

  const allStrokes = liveStroke ? [...canvas.strokes, liveStroke] : canvas.strokes;

  return (
    <div className="flex h-full min-h-[calc(100vh-88px)] flex-col bg-[var(--background)]">
      {/* Canvas Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--background)] px-4 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-lg">{page.icon || '🎨'}</span>
          <input
            type="text"
            value={page.title}
            disabled={page.locked}
            onChange={(e) => updatePage(page.id, { title: e.target.value })}
            aria-label="Canvas title"
            placeholder="Untitled Canvas"
            className="min-w-[140px] max-w-[260px] truncate rounded px-1.5 py-0.5 text-sm font-semibold text-[var(--foreground)] bg-transparent focus:bg-[var(--surface-hover)] focus:outline-none"
          />
          <span className="rounded bg-[var(--surface-hover)] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
            Spatial Canvas
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setTool('select');
              setConnectSourceId(null);
            }}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
              tool === 'select'
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]'
            }`}
            title="Select & Move"
          >
            <MousePointer2 className="h-3.5 w-3.5" />
            Select
          </button>
          <button
            type="button"
            onClick={() => {
              setTool('pan');
              setConnectSourceId(null);
            }}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
              tool === 'pan'
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]'
            }`}
            title="Pan canvas"
          >
            <Hand className="h-3.5 w-3.5" />
            Pan
          </button>
          <button
            type="button"
            onClick={() => {
              setTool(tool === 'connect' ? 'select' : 'connect');
              setConnectSourceId(null);
            }}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
              tool === 'connect'
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]'
            }`}
            title="Connect two cards with an arrow"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            Connect
          </button>
          <button
            type="button"
            onClick={() => {
              setTool(tool === 'draw' ? 'select' : 'draw');
              setConnectSourceId(null);
            }}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
              tool === 'draw'
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]'
            }`}
            title="Freehand pen draw"
          >
            <PenTool className="h-3.5 w-3.5" />
            Draw
          </button>

          <div className="mx-1 h-4 w-px bg-[var(--border)]" />

          <button
            type="button"
            disabled={page.locked}
            onClick={() => addNode('sticky')}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)] disabled:opacity-40"
            title="Add sticky note"
          >
            <StickyNote className="h-3.5 w-3.5 text-amber-500" />
            Sticky
          </button>
          <button
            type="button"
            disabled={page.locked}
            onClick={() => addNode('shape', { color: 'purple' })}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)] disabled:opacity-40"
            title="Add shape card"
          >
            <Square className="h-3.5 w-3.5 text-purple-500" />
            Shape
          </button>

          <div className="relative">
            <button
              type="button"
              disabled={page.locked}
              onClick={() => setPagePickerOpen((v) => !v)}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)] disabled:opacity-40"
              title="Embed an existing Folio page"
            >
              <FileText className="h-3.5 w-3.5 text-[var(--accent)]" />
              Embed Page
            </button>
            {pagePickerOpen && (
              <div className="absolute right-0 top-full z-30 mt-1 w-64 rounded-lg border border-[var(--border-strong)] bg-[var(--popover-bg)] p-2 shadow-xl">
                <input
                  type="text"
                  value={pageQuery}
                  onChange={(e) => setPageQuery(e.target.value)}
                  placeholder="Search pages to embed..."
                  autoFocus
                  className="mb-1.5 w-full rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none"
                />
                <div className="max-h-52 overflow-y-auto space-y-0.5">
                  {embeddablePages.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        addNode('page', { pageId: p.id, color: 'blue', text: '' });
                        setPagePickerOpen(false);
                        setPageQuery('');
                      }}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
                    >
                      <span>{p.icon || '📄'}</span>
                      <span className="truncate">{p.title || 'Untitled'}</span>
                    </button>
                  ))}
                  {embeddablePages.length === 0 && (
                    <div className="px-2 py-2 text-xs text-[var(--muted-foreground)]">No matching pages</div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="mx-1 h-4 w-px bg-[var(--border)]" />

          {/* Color palette */}
          <div className="flex items-center gap-1 px-1">
            {tool === 'draw'
              ? PEN_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setPenColor(hex)}
                    aria-label={`Pen color ${hex}`}
                    className={`h-4 w-4 rounded-full border ${
                      penColor === hex ? 'scale-125 border-[var(--foreground)]' : 'border-black/15'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))
              : Object.entries(CARD_COLOR_STYLES).map(([key, style]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setActiveColor(key);
                      if (selectedNodeId) {
                        commitCanvas((prev) => ({
                          ...prev,
                          nodes: prev.nodes.map((n) =>
                            n.id === selectedNodeId ? { ...n, color: key } : n
                          ),
                        }));
                      }
                    }}
                    aria-label={`Card color ${key}`}
                    className={`h-4 w-4 rounded-full border ${
                      activeColor === key
                        ? 'scale-125 border-[var(--foreground)]'
                        : 'border-black/15'
                    }`}
                    style={{ backgroundColor: style.dot }}
                  />
                ))}
          </div>

          {canvas.strokes.length > 0 && (
            <button
              type="button"
              onClick={() =>
                commitCanvas((prev) => ({ ...prev, strokes: prev.strokes.slice(0, -1) }))
              }
              className="flex items-center gap-1 rounded px-1.5 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
              title="Undo last stroke"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
          )}

          <div className="mx-1 h-4 w-px bg-[var(--border)]" />

          {/* Zoom controls */}
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.35, Math.round((z - 0.15) * 100) / 100))}
            className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
            title="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[40px] text-center text-[11px] font-mono text-[var(--muted-foreground)]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2, Math.round((z + 0.15) * 100) / 100))}
            className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
            title="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitView}
            className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
            title="Reset / Fit view"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {tool === 'connect' && (
        <div className="border-b border-[var(--border)] bg-[var(--accent)]/10 px-4 py-1 text-xs text-[var(--accent)]">
          {connectSourceId
            ? 'Click a target card to create an arrow connector (click background to cancel).'
            : 'Click a source card to start connecting.'}
        </div>
      )}

      {/* Infinite Viewport */}
      <div
        ref={viewportRef}
        data-canvas-bg="true"
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={handleViewportPointerUp}
        onWheel={handleWheel}
        className={`relative flex-1 overflow-hidden select-none ${
          tool === 'pan'
            ? 'cursor-grab active:cursor-grabbing'
            : tool === 'draw'
            ? 'cursor-crosshair'
            : 'cursor-default'
        }`}
        style={{
          backgroundImage:
            'radial-gradient(circle, color-mix(in srgb, var(--muted-foreground) 28%, transparent) 1px, transparent 1px)',
          backgroundSize: `${Math.round(24 * zoom)}px ${Math.round(24 * zoom)}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
      >
        <div
          data-canvas-bg="true"
          className="absolute inset-0 origin-top-left"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
          {/* SVG Layer for Arrows & Freehand Strokes */}
          <svg
            className="pointer-events-none absolute -left-[2000px] -top-[2000px] h-[6000px] w-[6000px] overflow-visible"
            viewBox="-2000 -2000 6000 6000"
          >
            <defs>
              <marker
                id="folio-canvas-arrow"
                markerWidth="10"
                markerHeight="7"
                refX="9"
                refY="3.5"
                orient="auto"
              >
                <polygon points="0 0, 10 3.5, 0 7" fill="var(--muted-foreground)" />
              </marker>
            </defs>

            {canvas.edges.map((edge) => {
              const from = nodeMap.get(edge.fromNodeId);
              const to = nodeMap.get(edge.toNodeId);
              if (!from || !to) return null;
              const p1 = getAnchorPoint(from, to);
              const p2 = getAnchorPoint(to, from);
              const midX = (p1.x + p2.x) / 2;
              const midY = (p1.y + p2.y) / 2;
              const curveOffset = Math.min(80, Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.25);
              const d = `M ${p1.x} ${p1.y} C ${p1.x + curveOffset} ${p1.y}, ${p2.x - curveOffset} ${p2.y}, ${p2.x} ${p2.y}`;
              return (
                <g key={edge.id} className="pointer-events-auto group">
                  <path
                    d={d}
                    fill="none"
                    stroke="var(--muted-foreground)"
                    strokeWidth="2"
                    strokeOpacity="0.65"
                    markerEnd="url(#folio-canvas-arrow)"
                  />
                  {edge.label && (
                    <g transform={`translate(${midX}, ${midY - 8})`}>
                      <rect
                        x={-edge.label.length * 3.6 - 6}
                        y={-10}
                        width={edge.label.length * 7.2 + 12}
                        height={18}
                        rx={6}
                        fill="var(--popover-bg)"
                        stroke="var(--border)"
                      />
                      <text
                        textAnchor="middle"
                        y={3}
                        fontSize="10"
                        fill="var(--muted-foreground)"
                        className="font-medium"
                      >
                        {edge.label}
                      </text>
                    </g>
                  )}
                  <circle
                    cx={midX}
                    cy={midY}
                    r={9}
                    fill="var(--popover-bg)"
                    stroke="var(--border-strong)"
                    className="cursor-pointer opacity-0 transition-opacity group-hover:opacity-100"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteEdge(edge.id);
                    }}
                  />
                  <text
                    x={midX}
                    y={midY + 3.5}
                    textAnchor="middle"
                    fontSize="11"
                    fill="#D44C47"
                    className="pointer-events-none opacity-0 group-hover:opacity-100"
                  >
                    ×
                  </text>
                </g>
              );
            })}

            {allStrokes.map((stroke) => {
              if (stroke.points.length < 2) return null;
              const pointsStr = stroke.points.map((pt) => `${pt.x},${pt.y}`).join(' ');
              return (
                <polyline
                  key={stroke.id}
                  points={pointsStr}
                  fill="none"
                  stroke={stroke.color}
                  strokeWidth={stroke.width}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })}
          </svg>

          {/* Nodes Layer */}
          {canvas.nodes.map((node) => {
            const theme = CARD_COLOR_STYLES[node.color] ?? CARD_COLOR_STYLES.yellow;
            const isSelected = selectedNodeId === node.id;
            const isConnectSource = connectSourceId === node.id;
            const linkedPage =
              node.type === 'page' && node.pageId ? workspace.pages[node.pageId] : undefined;

            return (
              <div
                key={node.id}
                style={{
                  left: node.x,
                  top: node.y,
                  width: node.width,
                  height: node.height,
                }}
                onPointerDown={(e) => handleNodeHeaderPointerDown(e, node)}
                className={`absolute flex flex-col rounded-xl border shadow-sm transition-shadow ${
                  theme.bg
                } ${theme.border} ${
                  isConnectSource
                    ? 'ring-2 ring-amber-500 shadow-md'
                    : isSelected
                    ? 'ring-2 ring-[var(--accent)] shadow-md'
                    : 'hover:shadow-md'
                }`}
              >
                {/* Drag Header */}
                <div className="flex items-center justify-between gap-1 border-b border-black/5 px-2.5 py-1.5 cursor-move dark:border-white/10">
                  <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                    {node.type === 'page'
                      ? 'Embedded Page'
                      : node.type === 'shape'
                      ? 'Shape'
                      : 'Sticky Note'}
                  </span>
                  <div className="flex items-center gap-0.5">
                    {node.type === 'page' && linkedPage && (
                      <>
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSidePeekPageId(linkedPage.id);
                          }}
                          className="rounded p-0.5 text-[var(--muted-foreground)] hover:bg-black/5 hover:text-[var(--foreground)] dark:hover:bg-white/10"
                          title="Open in Side-Peek"
                        >
                          <PanelRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            selectPage(linkedPage.id);
                          }}
                          className="rounded p-0.5 text-[var(--muted-foreground)] hover:bg-black/5 hover:text-[var(--foreground)] dark:hover:bg-white/10"
                          title="Open page"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      </>
                    )}
                    {!page.locked && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteNode(node.id);
                        }}
                        className="rounded p-0.5 text-[var(--muted-foreground)] hover:bg-red-500/15 hover:text-red-500"
                        title="Delete card"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Card Body */}
                {node.type === 'page' ? (
                  <div className="flex flex-1 flex-col justify-between p-2.5 overflow-hidden">
                    {linkedPage && linkedPage.trashedAt === null ? (
                      <>
                        <div className="flex items-center gap-1.5">
                          <span className="text-base">{linkedPage.icon || '📄'}</span>
                          <span className="truncate text-sm font-semibold text-[var(--foreground)]">
                            {linkedPage.title || 'Untitled'}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-3 text-xs text-[var(--muted-foreground)] leading-relaxed">
                          {extractPlainTextFromDoc(linkedPage.content).slice(0, 140) ||
                            'Empty page — click to open and write.'}
                        </p>
                      </>
                    ) : (
                      <div className="text-xs text-[var(--muted-foreground)]">Linked page was removed.</div>
                    )}
                  </div>
                ) : (
                  <textarea
                    value={node.text}
                    disabled={page.locked}
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      commitCanvas((prev) => ({
                        ...prev,
                        nodes: prev.nodes.map((n) =>
                          n.id === node.id ? { ...n, text: e.target.value } : n
                        ),
                      }))
                    }
                    placeholder="Write note..."
                    className={`flex-1 resize-none bg-transparent p-2.5 text-xs leading-relaxed text-[var(--foreground)] focus:outline-none ${
                      node.type === 'shape' ? 'text-center font-medium' : ''
                    }`}
                  />
                )}

                {/* Bottom-Right Resize Handle */}
                {!page.locked && (
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedNodeId(node.id);
                      dragStateRef.current = {
                        kind: 'resize',
                        nodeId: node.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        originX: node.x,
                        originY: node.y,
                        originW: node.width,
                        originH: node.height,
                      };
                    }}
                    className="absolute bottom-1 right-1 h-3 w-3 cursor-nwse-resize rounded-sm opacity-40 hover:opacity-100"
                    title="Resize card"
                  >
                    <svg viewBox="0 0 12 12" className="h-3 w-3 text-[var(--muted-foreground)]">
                      <path d="M3 11L11 3M7 11L11 7" stroke="currentColor" strokeWidth="1.5" />
                    </svg>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Empty Canvas Floating Helper */}
        {canvas.nodes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="pointer-events-auto rounded-xl border border-[var(--border)] bg-[var(--popover-bg)]/90 px-5 py-4 text-center shadow-sm backdrop-blur-sm">
              <p className="text-sm font-medium text-[var(--foreground)]">Blank Spatial Canvas</p>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                Drop sticky notes, embed Folio pages, draw freehand, and connect ideas with arrows.
              </p>
              <button
                type="button"
                onClick={() => addNode('sticky')}
                className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Sticky Note
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
