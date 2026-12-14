import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  ExternalLink,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  extractFlashcardsFromWorkspace,
  formatIntervalPreview,
  isFlashcardDue,
  type SM2Quality,
} from '../../core/flashcardEngine';
import { useWorkspace } from '../../store/WorkspaceContext';
import { ModalDialog } from '../common/ModalDialog';

interface FlashcardsModalProps {
  open: boolean;
  onClose: () => void;
}

export const FlashcardsModal: React.FC<FlashcardsModalProps> = ({ open, onClose }) => {
  const { workspace, selectPage, reviewFlashcard, resetFlashcardProgress } = useWorkspace();
  const [includeAllToggles, setIncludeAllToggles] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [reviewedInSession, setReviewedInSession] = useState(0);

  const allCards = useMemo(
    () => (open ? extractFlashcardsFromWorkspace(workspace.pages, includeAllToggles) : []),
    [open, workspace.pages, includeAllToggles]
  );

  const progressMap = workspace.flashcardProgress ?? {};

  const dueCards = useMemo(() => {
    const now = Date.now();
    return allCards.filter((card) => isFlashcardDue(progressMap[card.id], now));
  }, [allCards, progressMap]);

  const activeCard = dueCards[0] ?? null;

  useEffect(() => {
    setRevealed(false);
  }, [activeCard?.id, open]);

  useEffect(() => {
    if (!open || !activeCard) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space' && !revealed) {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed) {
        if (e.key === '1') handleRate(0);
        else if (e.key === '2') handleRate(3);
        else if (e.key === '3') handleRate(4);
        else if (e.key === '4') handleRate(5);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleRate = (quality: SM2Quality) => {
    if (!activeCard) return;
    reviewFlashcard(activeCard.id, quality);
    setRevealed(false);
    setReviewedInSession((c) => c + 1);
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Spaced Repetition Flashcards"
      className="w-[min(640px,94vw)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] p-0 text-[var(--foreground)] shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-center gap-2">
          <Brain className="h-4 w-4 text-[var(--accent)]" />
          <h2 className="text-sm font-semibold">Spaced Repetition Flashcards (SM-2)</h2>
          <span className="rounded bg-[var(--sidebar-bg)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--muted-foreground)]">
            {dueCards.length} due / {allCards.length} total
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Flashcards"
          className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--sidebar-bg)]/40 px-4 py-2 text-xs">
        <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--muted-foreground)]">
          <input
            type="checkbox"
            checked={includeAllToggles}
            onChange={(e) => setIncludeAllToggles(e.target.checked)}
            className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
          />
          <span>Include all Toggle blocks (not just #flashcard or ? questions)</span>
        </label>
        {Object.keys(progressMap).length > 0 && (
          <button
            type="button"
            onClick={() => {
              resetFlashcardProgress();
              setReviewedInSession(0);
            }}
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
          >
            <RotateCcw className="h-3 w-3" />
            Reset schedule
          </button>
        )}
      </div>

      <div className="p-5">
        {allCards.length === 0 ? (
          <div className="py-10 text-center">
            <Sparkles className="mx-auto mb-2 h-8 w-8 text-[var(--muted-foreground)]/50" />
            <p className="text-sm font-medium">No flashcards found yet</p>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              Create a Toggle block (<code className="rounded bg-[var(--sidebar-bg)] px-1">/toggle</code>) ending with{' '}
              <code className="rounded bg-[var(--sidebar-bg)] px-1">?</code> or tagged{' '}
              <code className="rounded bg-[var(--sidebar-bg)] px-1">#flashcard</code> on any page to study it here.
            </p>
          </div>
        ) : !activeCard ? (
          <div className="py-10 text-center">
            <CheckCircle2 className="mx-auto mb-2 h-10 w-10 text-emerald-500" />
            <p className="text-base font-semibold">All caught up for today!</p>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              You reviewed {reviewedInSession} card{reviewedInSession === 1 ? '' : 's'} this session. SM-2 scheduled your next reviews locally.
            </p>
            <button
              type="button"
              onClick={resetFlashcardProgress}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--surface-hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Practice all {allCards.length} cards again
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)]">
              <button
                type="button"
                onClick={() => {
                  selectPage(activeCard.pageId);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded bg-[var(--sidebar-bg)] px-2 py-0.5 hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
              >
                <span>{activeCard.pageIcon}</span>
                <span>{activeCard.pageTitle}</span>
                <ExternalLink className="h-3 w-3 opacity-60" />
              </button>
              <span className="font-mono text-[11px]">
                Remaining: {dueCards.length} · Session: {reviewedInSession}
              </span>
            </div>

            <div
              onClick={() => {
                if (!revealed) setRevealed(true);
              }}
              className={`min-h-[210px] rounded-xl border border-[var(--border)] bg-[var(--background)] p-6 transition-all ${
                !revealed ? 'cursor-pointer hover:border-[var(--accent)]/60' : ''
              }`}
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                Question
              </div>
              <div className="mt-2 text-lg font-semibold leading-snug text-[var(--foreground)]">
                {activeCard.front}
              </div>

              {revealed ? (
                <div className="mt-5 border-t border-[var(--border)] pt-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Answer
                  </div>
                  <div className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[var(--foreground)]/90">
                    {activeCard.back}
                  </div>
                </div>
              ) : (
                <div className="mt-10 text-center">
                  <button
                    type="button"
                    onClick={() => setRevealed(true)}
                    className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
                  >
                    Show Answer (Space)
                  </button>
                </div>
              )}
            </div>

            {revealed && (
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    [0, 'Again', 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/30 hover:bg-red-500/20', '1'],
                    [3, 'Hard', 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30 hover:bg-amber-500/20', '2'],
                    [4, 'Good', 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20', '3'],
                    [5, 'Easy', 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/30 hover:bg-blue-500/20', '4'],
                  ] as Array<[SM2Quality, string, string, string]>
                ).map(([q, label, cls, keyHint]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => handleRate(q)}
                    className={`flex flex-col items-center rounded-lg border px-2 py-2 text-xs font-semibold transition-colors ${cls}`}
                  >
                    <span>{label}</span>
                    <span className="mt-0.5 font-mono text-[10px] opacity-80">
                      {formatIntervalPreview(progressMap[activeCard.id], q)} · [{keyHint}]
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--sidebar-bg)]/30 px-4 py-2 text-[11px] text-[var(--muted-foreground)]">
        <span>100% offline SM-2 algorithm stored in local IndexedDB</span>
        <span className="font-mono">Ctrl+Shift+F</span>
      </div>
    </ModalDialog>
  );
};
