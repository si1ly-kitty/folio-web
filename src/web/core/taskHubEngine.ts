import type { PageRecord, RichDocNode } from '../types';
import { extractPlainTextFromDoc } from './markdownCodec';

export type TaskRecurrence = 'daily' | 'weekly' | 'monthly';

export interface WorkspaceTaskItem {
  id: string;
  pageId: string;
  pageTitle: string;
  pageIcon: string;
  taskIndex: number;
  text: string;
  checked: boolean;
  dueDate: string | null;
  recurrence: TaskRecurrence | null;
  tags: string[];
  updatedAt: number;
}

const DATE_TOKEN_RE = /@(\d{4}-\d{2}-\d{2})\b/;
const RECUR_TOKEN_RE = /@(daily|weekly|monthly)\b/i;
const HASH_TAG_RE = /(?:^|\s)#([A-Za-z0-9_-]{2,24})\b/g;

export function parseTaskMetadata(text: string): {
  dueDate: string | null;
  recurrence: TaskRecurrence | null;
  tags: string[];
} {
  const dm = DATE_TOKEN_RE.exec(text);
  const rm = RECUR_TOKEN_RE.exec(text);
  const tags: string[] = [];
  HASH_TAG_RE.lastIndex = 0;
  let tm: RegExpExecArray | null;
  while ((tm = HASH_TAG_RE.exec(text)) !== null) {
    if (!tags.includes(tm[1])) tags.push(tm[1]);
  }
  return {
    dueDate: dm ? dm[1] : null,
    recurrence: rm ? (rm[1].toLowerCase() as TaskRecurrence) : null,
    tags,
  };
}

/**
 * Advances an ISO date (or today) by one recurrence interval in UTC.
 */
export function computeNextRecurringDate(
  currentIsoDate: string | null,
  recurrence: TaskRecurrence,
  nowMs = Date.now()
): string {
  let base: Date;
  if (currentIsoDate && /^\d{4}-\d{2}-\d{2}$/.test(currentIsoDate)) {
    const [y, m, d] = currentIsoDate.split('-').map(Number);
    base = new Date(Date.UTC(y, m - 1, d));
  } else {
    const now = new Date(nowMs);
    base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }
  if (recurrence === 'daily') {
    base.setUTCDate(base.getUTCDate() + 1);
  } else if (recurrence === 'weekly') {
    base.setUTCDate(base.getUTCDate() + 7);
  } else {
    base.setUTCMonth(base.getUTCMonth() + 1);
  }
  const yyyy = base.getUTCFullYear();
  const mm = String(base.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(base.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Extracts every checklist taskItem across all non-trashed pages in deterministic order.
 */
export function collectWorkspaceTasks(pages: Record<string, PageRecord>): WorkspaceTaskItem[] {
  const tasks: WorkspaceTaskItem[] = [];
  const activePages = Object.values(pages)
    .filter((p) => p.trashedAt === null && p.kind === 'page')
    .sort((a, b) => b.updatedAt - a.updatedAt);

  for (const page of activePages) {
    let idx = 0;
    const walk = (node: RichDocNode): void => {
      if (node.type === 'taskItem') {
        const myIndex = idx;
        idx += 1;
        // Extract only direct paragraph/text content of this taskItem (excluding nested sub-taskLists)
        const ownContent: RichDocNode = {
          type: 'doc',
          content: (node.content ?? []).filter((c) => c.type !== 'taskList'),
        };
        const text = extractPlainTextFromDoc(ownContent).replace(/\s+/g, ' ').trim();
        if (text) {
          const meta = parseTaskMetadata(text);
          tasks.push({
            id: `${page.id}::task::${myIndex}`,
            pageId: page.id,
            pageTitle: page.title || 'Untitled',
            pageIcon: page.icon || '📄',
            taskIndex: myIndex,
            text,
            checked: Boolean(node.attrs?.checked),
            dueDate: meta.dueDate,
            recurrence: meta.recurrence,
            tags: meta.tags,
            updatedAt: page.updatedAt,
          });
        }
      }
      if (node.content) {
        for (const child of node.content) {
          walk(child);
        }
      }
    };
    walk(page.content);
  }

  return tasks;
}

function replaceDateTokenInNode(node: RichDocNode, nextDate: string): { node: RichDocNode; replaced: boolean } {
  if (node.type === 'text' && typeof node.text === 'string') {
    if (DATE_TOKEN_RE.test(node.text)) {
      return {
        node: { ...node, text: node.text.replace(DATE_TOKEN_RE, `@${nextDate}`) },
        replaced: true,
      };
    }
    return { node, replaced: false };
  }
  if (!node.content) return { node, replaced: false };
  let replaced = false;
  const nextChildren = node.content.map((child) => {
    if (replaced || child.type === 'taskList') return child;
    const res = replaceDateTokenInNode(child, nextDate);
    if (res.replaced) replaced = true;
    return res.node;
  });
  return { node: { ...node, content: nextChildren }, replaced };
}

function appendDateTokenToTaskItem(taskItem: RichDocNode, nextDate: string): RichDocNode {
  const children = taskItem.content ?? [];
  const firstParaIdx = children.findIndex((c) => c.type === 'paragraph');
  if (firstParaIdx === -1) return taskItem;
  const para = children[firstParaIdx];
  const updatedPara: RichDocNode = {
    ...para,
    content: [...(para.content ?? []), { type: 'text', text: ` @${nextDate}` }],
  };
  const nextChildren = children.slice();
  nextChildren[firstParaIdx] = updatedPara;
  return { ...taskItem, content: nextChildren };
}

/**
 * Pure immutable toggle of the N-th taskItem in a page's RichDocNode.
 * When `rescheduleRecurring` is true and the task has @daily/@weekly/@monthly,
 * advances its @YYYY-MM-DD token and leaves it unchecked for the next cycle.
 */
export function toggleTaskInDoc(
  doc: RichDocNode,
  targetIndex: number,
  nextChecked: boolean,
  options?: { rescheduleRecurring?: boolean; nowMs?: number }
): RichDocNode {
  let cursor = 0;

  const transform = (node: RichDocNode): RichDocNode => {
    if (node.type === 'taskItem') {
      const currentIdx = cursor;
      cursor += 1;
      let nextNode: RichDocNode = node;
      if (currentIdx === targetIndex) {
        const ownContent: RichDocNode = {
          type: 'doc',
          content: (node.content ?? []).filter((c) => c.type !== 'taskList'),
        };
        const text = extractPlainTextFromDoc(ownContent);
        const meta = parseTaskMetadata(text);

        if (nextChecked && options?.rescheduleRecurring && meta.recurrence) {
          const nextDue = computeNextRecurringDate(meta.dueDate, meta.recurrence, options.nowMs);
          const replacedRes = replaceDateTokenInNode(node, nextDue);
          nextNode = replacedRes.replaced
            ? replacedRes.node
            : appendDateTokenToTaskItem(node, nextDue);
          nextNode = {
            ...nextNode,
            attrs: { ...(nextNode.attrs ?? {}), checked: false },
          };
        } else {
          nextNode = {
            ...node,
            attrs: { ...(node.attrs ?? {}), checked: nextChecked },
          };
        }
      }
      if (nextNode.content) {
        return { ...nextNode, content: nextNode.content.map(transform) };
      }
      return nextNode;
    }

    if (node.content) {
      return { ...node, content: node.content.map(transform) };
    }
    return node;
  };

  return transform(doc);
}

export interface ActivityHeatmapDay {
  date: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface ActivityHeatmapSummary {
  days: ActivityHeatmapDay[];
  currentStreak: number;
  longestStreak: number;
  totalEvents: number;
  activeDays: number;
}

export function formatLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Builds a GitHub-style local activity heatmap over the last `dayCount` days
 * combining explicit dailyActivity counters with page creation/update timestamps.
 */
export function buildActivityHeatmap(
  pages: Record<string, PageRecord>,
  dailyActivity: Record<string, number> = {},
  dayCount = 112,
  nowMs = Date.now()
): ActivityHeatmapSummary {
  const counts = new Map<string, number>();

  for (const [iso, c] of Object.entries(dailyActivity)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso) && typeof c === 'number' && c > 0) {
      counts.set(iso, (counts.get(iso) ?? 0) + Math.floor(c));
    }
  }

  for (const page of Object.values(pages)) {
    if (page.trashedAt !== null) continue;
    const updIso = formatLocalIsoDate(new Date(page.updatedAt));
    counts.set(updIso, (counts.get(updIso) ?? 0) + 1);
    const crtIso = formatLocalIsoDate(new Date(page.createdAt));
    if (crtIso !== updIso) {
      counts.set(crtIso, (counts.get(crtIso) ?? 0) + 1);
    }
  }

  const today = new Date(nowMs);
  today.setHours(0, 0, 0, 0);

  const safeDayCount = Math.min(3650, Math.max(1, Math.floor(Number(dayCount) || 112)));
  const days: ActivityHeatmapDay[] = [];
  let maxCount = 0;
  let totalEvents = 0;
  let activeDays = 0;

  for (let offset = safeDayCount - 1; offset >= 0; offset -= 1) {
    const d = new Date(today);
    d.setDate(today.getDate() - offset);
    const iso = formatLocalIsoDate(d);
    const count = counts.get(iso) ?? 0;
    if (count > maxCount) maxCount = count;
    if (count > 0) activeDays += 1;
    totalEvents += count;
    days.push({ date: iso, count, level: 0 });
  }

  for (const day of days) {
    if (day.count === 0) {
      day.level = 0;
    } else if (maxCount <= 1) {
      day.level = 2;
    } else {
      const ratio = day.count / maxCount;
      day.level = ratio <= 0.25 ? 1 : ratio <= 0.5 ? 2 : ratio <= 0.75 ? 3 : 4;
    }
  }

  // Compute longest streak and current streak
  let longestStreak = 0;
  let running = 0;
  for (const day of days) {
    if (day.count > 0) {
      running += 1;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 0;
    }
  }

  let currentStreak = 0;
  for (let i = days.length - 1; i >= 0; i -= 1) {
    if (days[i].count > 0) {
      currentStreak += 1;
    } else if (i === days.length - 1) {
      // Allow today to still be 0 if yesterday was active
      continue;
    } else {
      break;
    }
  }

  return { days, currentStreak, longestStreak, totalEvents, activeDays };
}
