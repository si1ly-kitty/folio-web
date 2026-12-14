/**
 * 100% Offline, Zero-XSS Mermaid Diagram Parser & Layout Engine.
 * Supports:
 *   - flowchart / graph (TD, TB, LR)
 *   - sequenceDiagram
 *   - mindmap
 * Produces pure geometric AST data rendered safely as React SVG elements (never innerHTML).
 */

export type DiagramKind = 'flowchart' | 'sequence' | 'mindmap' | 'error';

export interface FlowNode {
  id: string;
  label: string;
  shape: 'rect' | 'round' | 'diamond' | 'stadium';
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FlowEdge {
  from: string;
  to: string;
  label?: string;
  dashed?: boolean;
}

export interface SequenceParticipant {
  id: string;
  label: string;
  x: number;
}

export interface SequenceMessage {
  from: string;
  to: string;
  label: string;
  dashed: boolean;
  y: number;
}

export interface MindmapNode {
  id: string;
  label: string;
  depth: number;
  parentId: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ParsedDiagram =
  | {
      kind: 'flowchart';
      direction: 'TD' | 'LR';
      width: number;
      height: number;
      nodes: FlowNode[];
      edges: FlowEdge[];
    }
  | {
      kind: 'sequence';
      width: number;
      height: number;
      participants: SequenceParticipant[];
      messages: SequenceMessage[];
    }
  | {
      kind: 'mindmap';
      width: number;
      height: number;
      nodes: MindmapNode[];
    }
  | {
      kind: 'error';
      message: string;
    };

function parseFlowNodeToken(raw: string): {
  id: string;
  label?: string;
  shape?: FlowNode['shape'];
} {
  const s = raw.trim();
  // Circle: id((Label))
  let m = /^([A-Za-z0-9_-]+)\s*\(\(([^)]+)\)\)$/.exec(s);
  if (m) return { id: m[1], label: m[2].trim(), shape: 'stadium' };
  // Stadium: id([Label])
  m = /^([A-Za-z0-9_-]+)\s*\(\[([^\]]+)\]\)$/.exec(s);
  if (m) return { id: m[1], label: m[2].trim(), shape: 'stadium' };
  // Diamond: id{Label}
  m = /^([A-Za-z0-9_-]+)\s*\{([^}]+)\}$/.exec(s);
  if (m) return { id: m[1], label: m[2].trim(), shape: 'diamond' };
  // Rounded: id(Label)
  m = /^([A-Za-z0-9_-]+)\s*\(([^)]+)\)$/.exec(s);
  if (m) return { id: m[1], label: m[2].trim(), shape: 'round' };
  // Rectangle: id[Label]
  m = /^([A-Za-z0-9_-]+)\s*\[([^\]]+)\]$/.exec(s);
  if (m) return { id: m[1], label: m[2].trim(), shape: 'rect' };
  // Bare identifier
  m = /^([A-Za-z0-9_-]+)$/.exec(s);
  if (m) return { id: m[1] };
  const cleanId = s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 24) || 'node';
  return { id: cleanId, label: s, shape: 'rect' };
}

function parseFlowchart(lines: string[], header: string): ParsedDiagram {
  const dirMatch = /\b(LR|RL|TD|TB)\b/i.exec(header);
  const direction: 'TD' | 'LR' =
    dirMatch && dirMatch[1].toUpperCase() === 'LR' ? 'LR' : 'TD';

  const nodeMap = new Map<string, { id: string; label: string; shape: FlowNode['shape'] }>();
  const edges: FlowEdge[] = [];

  const ensureNode = (raw: string): string => {
    const parsed = parseFlowNodeToken(raw);
    const existing = nodeMap.get(parsed.id);
    if (!existing) {
      nodeMap.set(parsed.id, {
        id: parsed.id,
        label: parsed.label ?? parsed.id,
        shape: parsed.shape ?? 'rect',
      });
    } else if (parsed.label) {
      existing.label = parsed.label;
      if (parsed.shape) existing.shape = parsed.shape;
    }
    return parsed.id;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('%%') || line.startsWith('style ') || line.startsWith('classDef ')) {
      continue;
    }
    // Edge with optional label: A -->|Yes| B or A -.->|Async| B or A -- Yes --> B
    const edgeRegex =
      /^(.+?)\s*(-->|-.->|==>|--\s*([^->]+?)\s*-->)\s*(?:\|([^|]+)\|\s*)?(.+)$/;
    const em = edgeRegex.exec(line);
    if (em) {
      const fromId = ensureNode(em[1]);
      const arrow = em[2];
      const inlineLabel = (em[3] ?? em[4] ?? '').trim() || undefined;
      const toId = ensureNode(em[5]);
      edges.push({
        from: fromId,
        to: toId,
        label: inlineLabel,
        dashed: arrow.includes('-.->'),
      });
    } else if (/^[A-Za-z0-9_-]+(\[|\(|\{)/.test(line)) {
      ensureNode(line);
    }
  }

  if (nodeMap.size === 0) {
    return { kind: 'error', message: 'Add at least one node or edge (e.g. A[Start] --> B[End]).' };
  }

  // Assign topological layers using longest-path BFS (cycle-safe)
  const ids = Array.from(nodeMap.keys());
  const inDegree = new Map<string, number>(ids.map((id) => [id, 0]));
  const outAdj = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const e of edges) {
    if (e.from === e.to) continue;
    outAdj.get(e.from)?.push(e.to);
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }

  const rank = new Map<string, number>();
  const queue = ids.filter((id) => (inDegree.get(id) ?? 0) === 0);
  if (queue.length === 0) queue.push(ids[0]);
  for (const q of queue) rank.set(q, 0);

  let guard = 0;
  while (queue.length > 0 && guard < ids.length * 4) {
    guard += 1;
    const cur = queue.shift()!;
    const curRank = rank.get(cur) ?? 0;
    for (const nxt of outAdj.get(cur) ?? []) {
      const candidate = Math.min(curRank + 1, ids.length);
      if ((rank.get(nxt) ?? -1) < candidate) {
        rank.set(nxt, candidate);
        queue.push(nxt);
      }
    }
  }
  for (const id of ids) {
    if (!rank.has(id)) rank.set(id, 0);
  }

  const layers = new Map<number, string[]>();
  for (const id of ids) {
    const r = rank.get(id) ?? 0;
    const list = layers.get(r) ?? [];
    list.push(id);
    layers.set(r, list);
  }

  const sortedRanks = Array.from(layers.keys()).sort((a, b) => a - b);
  const nodeW = (label: string, shape: FlowNode['shape']) =>
    Math.max(shape === 'diamond' ? 120 : 104, Math.min(220, label.length * 7.6 + 34));
  const nodeH = (shape: FlowNode['shape']) => (shape === 'diamond' ? 54 : 40);

  const nodes: FlowNode[] = [];
  const padX = 28;
  const padY = 28;
  const gapX = direction === 'LR' ? 74 : 34;
  const gapY = direction === 'TD' ? 62 : 28;

  let maxRight = 0;
  let maxBottom = 0;

  if (direction === 'TD') {
    // Compute layer widths first to center rows horizontally
    const rowDims = sortedRanks.map((r) => {
      const rowIds = layers.get(r) ?? [];
      const items = rowIds.map((id) => {
        const meta = nodeMap.get(id)!;
        return { ...meta, w: nodeW(meta.label, meta.shape), h: nodeH(meta.shape) };
      });
      const totalW = items.reduce((acc, it) => acc + it.w, 0) + Math.max(0, items.length - 1) * gapX;
      const maxH = Math.max(...items.map((it) => it.h), 40);
      return { items, totalW, maxH };
    });
    const canvasW = Math.max(...rowDims.map((d) => d.totalW), 240) + padX * 2;
    let curY = padY;
    for (const row of rowDims) {
      let curX = (canvasW - row.totalW) / 2;
      for (const item of row.items) {
        const y = curY + (row.maxH - item.h) / 2;
        nodes.push({ ...item, x: curX, y });
        maxRight = Math.max(maxRight, curX + item.w);
        maxBottom = Math.max(maxBottom, y + item.h);
        curX += item.w + gapX;
      }
      curY += row.maxH + gapY;
    }
    return {
      kind: 'flowchart',
      direction,
      width: Math.max(canvasW, maxRight + padX),
      height: Math.max(120, maxBottom + padY),
      nodes,
      edges,
    };
  }

  // LR layout
  const colDims = sortedRanks.map((r) => {
    const colIds = layers.get(r) ?? [];
    const items = colIds.map((id) => {
      const meta = nodeMap.get(id)!;
      return { ...meta, w: nodeW(meta.label, meta.shape), h: nodeH(meta.shape) };
    });
    const maxW = Math.max(...items.map((it) => it.w), 110);
    const totalH = items.reduce((acc, it) => acc + it.h, 0) + Math.max(0, items.length - 1) * gapY;
    return { items, maxW, totalH };
  });
  const canvasH = Math.max(...colDims.map((d) => d.totalH), 120) + padY * 2;
  let curX = padX;
  for (const col of colDims) {
    let curY = (canvasH - col.totalH) / 2;
    for (const item of col.items) {
      const x = curX + (col.maxW - item.w) / 2;
      nodes.push({ ...item, x, y: curY });
      maxRight = Math.max(maxRight, x + item.w);
      maxBottom = Math.max(maxBottom, curY + item.h);
      curY += item.h + gapY;
    }
    curX += col.maxW + gapX;
  }

  return {
    kind: 'flowchart',
    direction,
    width: Math.max(260, maxRight + padX),
    height: Math.max(canvasH, maxBottom + padY),
    nodes,
    edges,
  };
}

function parseSequence(lines: string[]): ParsedDiagram {
  const partMap = new Map<string, string>();
  const rawMessages: Array<{ from: string; to: string; label: string; dashed: boolean }> = [];

  const ensurePart = (id: string, label?: string) => {
    const clean = id.trim();
    if (!clean) return;
    if (!partMap.has(clean)) partMap.set(clean, label?.trim() || clean);
    else if (label?.trim()) partMap.set(clean, label.trim());
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('%%')) continue;
    const pm = /^participant\s+([A-Za-z0-9_-]+)(?:\s+as\s+(.+))?$/i.exec(line);
    if (pm) {
      ensurePart(pm[1], pm[2]);
      continue;
    }
    const mm = /^([A-Za-z0-9_-]+?)\s*(-->>|->>|-->|->)\s*([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (mm) {
      ensurePart(mm[1]);
      ensurePart(mm[3]);
      rawMessages.push({
        from: mm[1],
        to: mm[3],
        dashed: mm[2].startsWith('--'),
        label: mm[4].trim(),
      });
    }
  }

  if (partMap.size === 0) {
    return {
      kind: 'error',
      message: 'Add participants or messages (e.g. Client->>Vault: Save note).',
    };
  }

  const colSpacing = 170;
  const padX = 95;
  const participants: SequenceParticipant[] = Array.from(partMap.entries()).map(([id, label], idx) => ({
    id,
    label,
    x: padX + idx * colSpacing,
  }));

  const messages: SequenceMessage[] = rawMessages.map((msg, idx) => ({
    ...msg,
    y: 86 + idx * 46,
  }));

  const width = Math.max(340, padX * 2 + Math.max(0, participants.length - 1) * colSpacing);
  const height = Math.max(150, 110 + messages.length * 46 + 24);
  return { kind: 'sequence', width, height, participants, messages };
}

function parseMindmap(lines: string[]): ParsedDiagram {
  interface RawItem {
    id: string;
    label: string;
    indent: number;
    depth: number;
    parentId: string | null;
    children: RawItem[];
  }
  const items: RawItem[] = [];
  const stack: RawItem[] = [];

  for (const rawLine of lines) {
    if (!rawLine.trim() || rawLine.trim().startsWith('%%')) continue;
    const indent = rawLine.search(/\S/);
    const cleanLabel = rawLine
      .trim()
      .replace(/^(\(\(|\(|\[|\{)+/, '')
      .replace(/(\)\)|\)|\]|\})+$/, '')
      .trim();
    if (!cleanLabel) continue;

    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1] ?? null;
    const item: RawItem = {
      id: `mm-${items.length}`,
      label: cleanLabel,
      indent,
      depth: parent ? parent.depth + 1 : 0,
      parentId: parent ? parent.id : null,
      children: [],
    };
    if (parent) parent.children.push(item);
    items.push(item);
    stack.push(item);
  }

  if (items.length === 0) {
    return { kind: 'error', message: 'Add indented items under mindmap.' };
  }

  const roots = items.filter((it) => it.parentId === null);
  const nodes: MindmapNode[] = [];
  let leafY = 26;
  const rowStep = 48;
  const colStep = 175;

  const layout = (item: RawItem): number => {
    const w = Math.max(96, Math.min(180, item.label.length * 7.4 + 28));
    const h = item.depth === 0 ? 40 : 34;
    let cy: number;
    if (item.children.length === 0) {
      cy = leafY + h / 2;
      leafY += rowStep;
    } else {
      const childYs = item.children.map(layout);
      cy = (childYs[0] + childYs[childYs.length - 1]) / 2;
    }
    const x = 24 + item.depth * colStep;
    nodes.push({
      id: item.id,
      label: item.label,
      depth: item.depth,
      parentId: item.parentId,
      x,
      y: cy - h / 2,
      w,
      h,
    });
    return cy;
  };

  for (const r of roots) layout(r);

  const width = Math.max(280, ...nodes.map((n) => n.x + n.w + 28));
  const height = Math.max(120, ...nodes.map((n) => n.y + n.h + 24));
  return { kind: 'mindmap', width, height, nodes };
}

export function parseMermaidDiagram(source: string): ParsedDiagram {
  const rawLines = source.replace(/\r\n/g, '\n').split('\n');
  const firstNonEmptyIdx = rawLines.findIndex((l) => l.trim().length > 0 && !l.trim().startsWith('%%'));
  if (firstNonEmptyIdx === -1) {
    return { kind: 'error', message: 'Enter Mermaid syntax (flowchart, sequenceDiagram, or mindmap).' };
  }
  const header = rawLines[firstNonEmptyIdx].trim();
  const body = rawLines.slice(firstNonEmptyIdx + 1);

  if (/^(flowchart|graph)\b/i.test(header)) {
    return parseFlowchart(body, header);
  }
  if (/^sequenceDiagram\b/i.test(header)) {
    return parseSequence(body);
  }
  if (/^mindmap\b/i.test(header)) {
    return parseMindmap(body);
  }
  // Fallback: treat lines with arrows as flowchart TD
  if (rawLines.some((l) => /-->|-.->/.test(l))) {
    return parseFlowchart(rawLines, 'flowchart TD');
  }
  return {
    kind: 'error',
    message: 'Start with "flowchart TD", "flowchart LR", "sequenceDiagram", or "mindmap".',
  };
}
