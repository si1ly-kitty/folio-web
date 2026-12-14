import React from 'react';
import { Check, Palette, RotateCcw, Target, X } from 'lucide-react';
import type { ThemeMode, ThemePreset } from '../../types';
import { useWorkspace } from '../../store/WorkspaceContext';
import { ModalDialog } from '../common/ModalDialog';

interface ThemeStudioModalProps {
  open: boolean;
  onClose: () => void;
}

const PRESET_CARDS: Array<{
  id: ThemePreset;
  name: string;
  desc: string;
  bg: string;
  sidebar: string;
  fg: string;
  accent: string;
}> = [
  {
    id: 'default',
    name: 'Default Notion',
    desc: 'Crisp adaptive Light / Dark',
    bg: '#FFFFFF',
    sidebar: '#F7F7F5',
    fg: '#37352F',
    accent: '#2383E2',
  },
  {
    id: 'sepia',
    name: 'Warm Sepia',
    desc: 'Paper-soft reading tone',
    bg: '#FBF7F0',
    sidebar: '#F3ECE0',
    fg: '#3B3228',
    accent: '#B66E2E',
  },
  {
    id: 'oled',
    name: 'OLED True Black',
    desc: 'Zero-glare pure black canvas',
    bg: '#000000',
    sidebar: '#0A0A0A',
    fg: '#EAEAEA',
    accent: '#3B82F6',
  },
  {
    id: 'nord',
    name: 'Nord Polar',
    desc: 'Arctic slate & frost blue',
    bg: '#2E3440',
    sidebar: '#272C36',
    fg: '#ECEFF4',
    accent: '#88C0D0',
  },
  {
    id: 'tokyo',
    name: 'Tokyo Night',
    desc: 'Deep indigo developer night',
    bg: '#1A1B26',
    sidebar: '#16161E',
    fg: '#C0CAF5',
    accent: '#7AA2F7',
  },
];

const ACCENT_SWATCHES: Array<{ label: string; hex: string }> = [
  { label: 'Default Blue', hex: '#2383E2' },
  { label: 'Forest Green', hex: '#448361' },
  { label: 'Royal Purple', hex: '#9065B0' },
  { label: 'Warm Amber', hex: '#D9730D' },
  { label: 'Rose Magenta', hex: '#C14C8A' },
  { label: 'Crimson Red', hex: '#D44C47' },
  { label: 'Deep Teal', hex: '#0F766E' },
];

export const ThemeStudioModal: React.FC<ThemeStudioModalProps> = ({ open, onClose }) => {
  const {
    workspace,
    setThemeMode,
    setThemePreset,
    setAccentColor,
    setWritingGoalWords,
  } = useWorkspace();

  const currentPreset = workspace.themePreset ?? 'default';
  const currentAccent = workspace.accentColor ?? '';
  const writingGoal = workspace.writingGoalWords ?? 500;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      ariaLabel="Theme Studio & Appearance"
      className="w-[min(560px,94vw)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] p-0 text-[var(--foreground)] shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-center gap-2">
          <Palette className="h-4 w-4 text-[var(--accent)]" />
          <h2 className="text-sm font-semibold">Theme Studio &amp; Writing Preferences</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Theme Studio"
          className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-5 p-5">
        {/* Theme Presets */}
        <div>
          <div className="mb-2 text-xs font-semibold text-[var(--foreground)]">Theme Palette</div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {PRESET_CARDS.map((card) => {
              const active = currentPreset === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setThemePreset(card.id)}
                  className={`flex flex-col rounded-xl border p-2.5 text-left transition-all ${
                    active
                      ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                      : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div
                    className="mb-2 flex h-11 w-full overflow-hidden rounded-lg border border-black/10"
                    style={{ backgroundColor: card.bg }}
                  >
                    <div className="h-full w-1/3" style={{ backgroundColor: card.sidebar }} />
                    <div className="flex flex-1 flex-col justify-center gap-1 p-1.5">
                      <div
                        className="h-1.5 w-3/4 rounded-full opacity-80"
                        style={{ backgroundColor: card.fg }}
                      />
                      <div
                        className="h-1.5 w-1/2 rounded-full"
                        style={{ backgroundColor: card.accent }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--foreground)]">
                      {card.name}
                    </span>
                    {active && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                  </div>
                  <span className="mt-0.5 text-[10.5px] text-[var(--muted-foreground)]">
                    {card.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Base Mode for Default Preset */}
        {currentPreset === 'default' && (
          <div>
            <div className="mb-2 text-xs font-semibold text-[var(--foreground)]">
              Appearance Mode
            </div>
            <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--sidebar-bg)] p-0.5">
              {(['auto', 'light', 'dark'] as ThemeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setThemeMode(mode)}
                  className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition-colors ${
                    workspace.themeMode === mode
                      ? 'bg-[var(--background)] text-[var(--foreground)] shadow-sm'
                      : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Accent Swatches */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--foreground)]">Accent Color</span>
            {currentAccent && (
              <button
                type="button"
                onClick={() => setAccentColor('')}
                className="inline-flex items-center gap-1 text-[11px] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              >
                <RotateCcw className="h-3 w-3" />
                Reset accent
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {ACCENT_SWATCHES.map((sw) => {
              const active = currentAccent.toLowerCase() === sw.hex.toLowerCase();
              return (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.label}
                  aria-label={`Set accent color to ${sw.label}`}
                  onClick={() => setAccentColor(sw.hex)}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border transition-transform ${
                    active ? 'scale-110 ring-2 ring-offset-2 ring-[var(--foreground)]' : 'border-black/15 hover:scale-105'
                  }`}
                  style={{ backgroundColor: sw.hex }}
                >
                  {active && <Check className="h-3.5 w-3.5 text-white" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Zen Writing Word Goal */}
        <div className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--background)] px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-[var(--accent)]" />
            <div>
              <div className="text-xs font-semibold text-[var(--foreground)]">
                Zen Mode Word Goal
              </div>
              <div className="text-[11px] text-[var(--muted-foreground)]">
                Target word count displayed in Focus / Zen Mode
              </div>
            </div>
          </div>
          <input
            type="number"
            min={50}
            max={50000}
            step={50}
            value={writingGoal}
            onChange={(e) => setWritingGoalWords(Number(e.target.value))}
            aria-label="Zen mode word count goal"
            className="w-24 rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] px-2.5 py-1 text-right font-mono text-xs font-semibold text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>
      </div>
    </ModalDialog>
  );
};
