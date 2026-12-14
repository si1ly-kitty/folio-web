import type { FlashcardReviewState, PageRecord, RichDocNode } from '../types';
import { extractPlainTextFromDoc } from './markdownCodec';

export interface FlashcardItem {
  id: string;
  pageId: string;
  pageTitle: string;
  pageIcon: string;
  front: string;
  back: string;
  explicitlyTagged: boolean;
}

export type SM2Quality = 0 | 3 | 4 | 5; // Again | Hard | Good | Easy

const DAY_MS = 24 * 60 * 60 * 1000;

function stableCardId(pageId: string, front: string, index: number): string {
  const norm = front.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 36) || `card-${index}`;
  return `${pageId}::fc::${norm}`;
}

function pageHasStudyTag(page: PageRecord): boolean {
  for (const prop of page.pageProperties) {
    if (Array.isArray(prop.value)) {
      if (prop.value.some((v) => /flashcard|study|quiz|anki|review/i.test(String(v)))) return true;
    } else if (typeof prop.value === 'string') {
      if (/flashcard|study|quiz|anki|review/i.test(prop.value)) return true;
    }
  }
  return /flashcard|study|quiz/i.test(page.title);
}

/**
 * Extracts study flashcards automatically from Toggle blocks across the workspace.
 * - Any toggle whose summary contains `#flashcard`, `#card`, or ends with `?` is tagged as a flashcard.
 * - When `includeAllToggles` is true, every non-empty toggle block becomes reviewable.
 */
export function extractFlashcardsFromWorkspace(
  pages: Record<string, PageRecord>,
  includeAllToggles = false
): FlashcardItem[] {
  const cards: FlashcardItem[] = [];
  const seenIds = new Set<string>();

  const activePages = Object.values(pages)
    .filter((p) => p.trashedAt === null && p.kind === 'page')
    .sort((a, b) => a.order - b.order);

  for (const page of activePages) {
    const isStudyPage = pageHasStudyTag(page);
    let idx = 0;

    const walk = (node: RichDocNode): void => {
      if (node.type === 'toggle') {
        const rawSummary = String(node.attrs?.summary ?? '').trim();
        const backText = extractPlainTextFromDoc({ type: 'doc', content: node.content ?? [] }).trim();
        const explicitlyTagged =
          isStudyPage ||
          /#(flashcard|card|qa)\b/i.test(rawSummary) ||
          rawSummary.endsWith('?');

        if (rawSummary && backText && (explicitlyTagged || includeAllToggles)) {
          const cleanFront = rawSummary.replace(/#(flashcard|card|qa)\b/gi, '').trim();
          let id = stableCardId(page.id, cleanFront, idx);
          while (seenIds.has(id)) {
            idx += 1;
            id = `${stableCardId(page.id, cleanFront, idx)}-${idx}`;
          }
          seenIds.add(id);
          cards.push({
            id,
            pageId: page.id,
            pageTitle: page.title || 'Untitled',
            pageIcon: page.icon || '📄',
            front: cleanFront || rawSummary,
            back: backText,
            explicitlyTagged,
          });
          idx += 1;
        }
      }
      if (node.content) {
        for (const child of node.content) walk(child);
      }
    };
    walk(page.content);
  }

  return cards;
}

/**
 * Pure SM-2 Spaced Repetition scheduler.
 * Quality: 0 = Again, 3 = Hard, 4 = Good, 5 = Easy.
 */
export function reviewFlashcardSM2(
  prev: FlashcardReviewState | undefined,
  quality: SM2Quality,
  nowMs = Date.now()
): FlashcardReviewState {
  let easeFactor = prev?.easeFactor ?? 2.5;
  let repetitions = prev?.repetitions ?? 0;
  let intervalDays = prev?.intervalDays ?? 0;

  if (quality < 3) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    if (repetitions === 0) {
      intervalDays = quality === 5 ? 4 : quality === 4 ? 1 : 1;
    } else if (repetitions === 1) {
      intervalDays = quality === 5 ? 8 : quality === 4 ? 6 : 3;
    } else {
      const mult = quality === 3 ? 1.2 : quality === 5 ? easeFactor * 1.3 : easeFactor;
      intervalDays = Math.max(1, Math.round(intervalDays * mult));
    }
    repetitions += 1;
  }

  // Standard SM-2 ease factor update clamped at >= 1.3
  const qDiff = 5 - quality;
  easeFactor = Math.max(
    1.3,
    Math.round((easeFactor + (0.1 - qDiff * (0.08 + qDiff * 0.02))) * 100) / 100
  );

  // "Again" makes the card due in 10 minutes so the learner sees it again this session
  const nextDueAt = quality < 3 ? nowMs + 10 * 60 * 1000 : nowMs + intervalDays * DAY_MS;

  return {
    easeFactor,
    intervalDays,
    repetitions,
    dueAt: nextDueAt,
    lastReviewedAt: nowMs,
  };
}

export function isFlashcardDue(
  progress: FlashcardReviewState | undefined,
  nowMs = Date.now()
): boolean {
  if (!progress) return true;
  return progress.dueAt <= nowMs;
}

export function formatIntervalPreview(
  prev: FlashcardReviewState | undefined,
  quality: SM2Quality
): string {
  if (quality < 3) return '10m';
  const next = reviewFlashcardSM2(prev, quality, 0);
  if (next.intervalDays === 1) return '1d';
  if (next.intervalDays < 30) return `${next.intervalDays}d`;
  const months = Math.round((next.intervalDays / 30) * 10) / 10;
  return `${months}mo`;
}
