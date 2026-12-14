import React, { memo, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, ExternalLink, Mail, Phone, Plus, X } from 'lucide-react';
import type { DatabaseColumn, NotionColor, PropertyOption, PropertyValue } from '../../types';
import { formatNumberForColumn, formatTimestamp } from '../../core/databaseEngine';
import { NOTION_COLOR_ORDER, NOTION_COLORS } from '../../core/palette';

interface PropertyCellProps {
  column: DatabaseColumn;
  value: PropertyValue;
  formulaError?: string;
  readOnly?: boolean;
  compact?: boolean;
  align?: 'left' | 'right';
  wrapText?: boolean;
  onChange: (nextVal: PropertyValue) => void;
  onAddOption?: (option: PropertyOption) => void;
}

function getFixedMenuStyle(anchor: HTMLElement | null, width = 208): React.CSSProperties {
  if (!anchor || typeof window === 'undefined') {
    return { position: 'fixed', top: 0, left: 0, width };
  }
  const rect = anchor.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom;
  const flipUp = spaceBelow < 220 && rect.top > 220;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  if (flipUp) {
    return {
      position: 'fixed',
      bottom: window.innerHeight - rect.top + 4,
      left,
      width,
    };
  }
  return {
    position: 'fixed',
    top: rect.bottom + 4,
    left,
    width,
  };
}

export const PropertyCell: React.FC<PropertyCellProps> = memo(({
  column,
  value,
  formulaError,
  readOnly = false,
  compact = false,
  align,
  wrapText = false,
  onChange,
  onAddOption,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [newOptionName, setNewOptionName] = useState('');
  const [editingNumber, setEditingNumber] = useState(false);
  const [numberDraft, setNumberDraft] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [menuOpen]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el || !wrapText) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value, wrapText]);

  if (column.type === 'formula') {
    if (formulaError) {
      return (
        <span
          title={formulaError}
          className="inline-flex max-w-full items-center gap-1 truncate rounded bg-[#FDEBEC] px-1.5 py-0.5 text-[11px] font-medium text-[#D44C47] dark:bg-[#3A2222]"
        >
          <AlertCircle className="h-3 w-3 shrink-0" />
          <span className="truncate">Error</span>
        </span>
      );
    }
    if (value === null || value === undefined || value === '') {
      return (
        <span className="block truncate font-mono text-[12px] text-[var(--muted-foreground)]/50">
          —
        </span>
      );
    }
    if (typeof value === 'boolean') {
      return (
        <span
          className={`inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11.5px] font-medium ${
            value
              ? 'bg-[#EDF3EC] text-[#448361] dark:bg-[#24372B] dark:text-[#529E72]'
              : 'bg-[var(--surface-hover)] text-[var(--muted-foreground)]'
          }`}
        >
          {value ? '✓ True' : 'False'}
        </span>
      );
    }
    if (typeof value === 'number') {
      return (
        <span
          className={`block truncate font-mono text-[13px] tabular-nums text-[var(--foreground)] ${
            align === 'left' || compact ? 'text-left' : 'text-right'
          }`}
        >
          {formatNumberForColumn(value, column)}
        </span>
      );
    }
    return (
      <span className="block truncate text-[13px] text-[var(--foreground)]">
        {Array.isArray(value) ? value.join(', ') : String(value)}
      </span>
    );
  }

  if (column.type === 'createdTime' || column.type === 'lastEditedTime') {
    const num = typeof value === 'number' ? value : Number(value);
    return (
      <span className="block truncate font-mono text-[12px] tabular-nums text-[var(--muted-foreground)]">
        {value !== null && value !== undefined && !Number.isNaN(num) ? formatTimestamp(num) : '—'}
      </span>
    );
  }

  if (column.type === 'checkbox') {
    const checked = value === true;
    return (
      <div className="flex items-center">
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          aria-label={`Toggle ${column.name}`}
          disabled={readOnly}
          onClick={(e) => {
            e.stopPropagation();
            onChange(!checked);
          }}
          className={`flex h-4 w-4 items-center justify-center rounded-[3px] border transition-colors ${
            checked
              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
              : 'border-[var(--border-strong)] bg-transparent hover:border-[var(--foreground)]'
          }`}
        >
          {checked && <Check className="h-3 w-3 stroke-[3]" />}
        </button>
      </div>
    );
  }

  if (column.type === 'select' || column.type === 'status') {
    const strVal = typeof value === 'string' ? value : '';
    const options = column.options ?? [];
    const matched = options.find((o) => o.name === strVal || o.id === strVal);
    const displayLabel = matched?.name ?? strVal;
    const colorStyle = NOTION_COLORS[matched?.color ?? 'default'];

    const createOption = () => {
      const clean = newOptionName.trim();
      if (!clean || !onAddOption) return;
      const existing = options.find((o) => o.name.toLowerCase() === clean.toLowerCase());
      if (existing) {
        onChange(existing.name);
        setNewOptionName('');
        setMenuOpen(false);
        return;
      }
      const color: NotionColor =
        NOTION_COLOR_ORDER[((options.length + 2) % (NOTION_COLOR_ORDER.length - 1)) + 1] ?? 'blue';
      const created: PropertyOption = {
        id: `opt-${Date.now().toString(36)}`,
        name: clean,
        color,
      };
      onAddOption(created);
      onChange(created.name);
      setNewOptionName('');
      setMenuOpen(false);
    };

    return (
      <div className="relative" onClick={(e) => e.stopPropagation()}>
        <button
          ref={triggerRef}
          type="button"
          disabled={readOnly}
          onClick={() => setMenuOpen((v) => !v)}
          className={`inline-flex max-w-full items-center gap-1.5 rounded-[4px] px-2 py-0.5 text-left text-[12px] font-medium transition-opacity hover:opacity-90 ${
            displayLabel
              ? colorStyle.pillClass
              : 'text-[var(--muted-foreground)]/60 hover:bg-[var(--surface-hover)] px-1.5'
          }`}
        >
          {column.type === 'status' && displayLabel && (
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${colorStyle.dotClass}`} />
          )}
          <span className="truncate">{displayLabel || (compact ? '—' : 'Empty')}</span>
        </button>

        {menuOpen && !readOnly && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
            <div
              style={getFixedMenuStyle(triggerRef.current, 196)}
              className="z-50 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-1.5 notion-popover"
            >
              <div className="max-h-48 overflow-y-auto space-y-0.5">
                {options.map((opt) => {
                  const st = NOTION_COLORS[opt.color] ?? NOTION_COLORS.default;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onChange(opt.name);
                        setMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-[var(--surface-hover)]"
                    >
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-[4px] px-2 py-0.5 text-[12px] font-medium ${st.pillClass}`}
                      >
                        {column.type === 'status' && (
                          <span className={`h-1.5 w-1.5 rounded-full ${st.dotClass}`} />
                        )}
                        {opt.name}
                      </span>
                      {opt.name === displayLabel && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                    </button>
                  );
                })}
                {displayLabel && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange(null);
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-[12px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
                  >
                    <X className="h-3 w-3" />
                    <span>Clear</span>
                  </button>
                )}
              </div>

              {onAddOption && (
                <div className="mt-1.5 flex items-center gap-1 border-t border-[var(--border)] pt-1.5">
                  <input
                    type="text"
                    autoFocus
                    value={newOptionName}
                    onChange={(e) => setNewOptionName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newOptionName.trim()) {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        e.preventDefault();
                        createOption();
                      }
                    }}
                    placeholder="Add option..."
                    className="w-full rounded bg-transparent px-1.5 py-0.5 text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/60 focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Create option"
                    onClick={createOption}
                    className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  if (column.type === 'multiSelect') {
    const selected = Array.isArray(value) ? value : [];
    const options = column.options ?? [];

    const createMultiOption = () => {
      const clean = newOptionName.trim();
      if (!clean || !onAddOption) return;
      const existing = options.find((o) => o.name.toLowerCase() === clean.toLowerCase());
      if (existing) {
        if (!selected.includes(existing.name)) {
          onChange([...selected, existing.name]);
        }
        setNewOptionName('');
        return;
      }
      const color: NotionColor =
        NOTION_COLOR_ORDER[((options.length + 3) % (NOTION_COLOR_ORDER.length - 1)) + 1] ?? 'green';
      const created: PropertyOption = {
        id: `opt-${Date.now().toString(36)}`,
        name: clean,
        color,
      };
      onAddOption(created);
      if (!selected.includes(created.name)) {
        onChange([...selected, created.name]);
      }
      setNewOptionName('');
    };

    return (
      <div className="relative" onClick={(e) => e.stopPropagation()}>
        <button
          ref={triggerRef}
          type="button"
          disabled={readOnly}
          onClick={() => setMenuOpen((v) => !v)}
          className="flex min-h-[24px] w-full flex-wrap items-center gap-1 rounded px-0.5 py-0.5 text-left hover:bg-[var(--surface-hover)]/60"
        >
          {selected.length === 0 ? (
            <span className="text-[12px] text-[var(--muted-foreground)]/55">
              {compact ? '—' : 'Empty'}
            </span>
          ) : (
            selected.map((name) => {
              const opt = options.find((o) => o.name === name);
              const st = NOTION_COLORS[opt?.color ?? 'default'];
              return (
                <span
                  key={name}
                  className={`inline-flex items-center rounded-[4px] px-1.5 py-0.5 text-[11.5px] font-medium ${st.pillClass}`}
                >
                  {name}
                </span>
              );
            })
          )}
        </button>

        {menuOpen && !readOnly && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
            <div
              style={getFixedMenuStyle(triggerRef.current, 212)}
              className="z-50 rounded-lg border border-[var(--border)] bg-[var(--popover-bg)] p-1.5 notion-popover"
            >
              <div className="max-h-48 overflow-y-auto space-y-0.5">
                {options.map((opt) => {
                  const isSelected = selected.includes(opt.name);
                  const st = NOTION_COLORS[opt.color] ?? NOTION_COLORS.default;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        const next = isSelected
                          ? selected.filter((s) => s !== opt.name)
                          : [...selected, opt.name];
                        onChange(next);
                      }}
                      className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-[var(--surface-hover)]"
                    >
                      <span className={`rounded-[4px] px-2 py-0.5 text-[12px] font-medium ${st.pillClass}`}>
                        {opt.name}
                      </span>
                      {isSelected && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                    </button>
                  );
                })}
              </div>
              {onAddOption && (
                <div className="mt-1.5 flex items-center gap-1 border-t border-[var(--border)] pt-1.5">
                  <input
                    type="text"
                    autoFocus
                    value={newOptionName}
                    onChange={(e) => setNewOptionName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newOptionName.trim()) {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        e.preventDefault();
                        createMultiOption();
                      }
                    }}
                    placeholder="New tag..."
                    className="w-full rounded bg-transparent px-1.5 py-0.5 text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/60 focus:outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Create tag"
                    onClick={createMultiOption}
                    className="rounded p-1 text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  if (column.type === 'number') {
    const hasNum = value !== null && value !== undefined && value !== '' && !Number.isNaN(Number(value));
    if (!editingNumber) {
      return (
        <button
          type="button"
          disabled={readOnly}
          onClick={(e) => {
            e.stopPropagation();
            if (!readOnly) {
              setNumberDraft(value === null || value === undefined ? '' : String(value));
              setEditingNumber(true);
            }
          }}
          className={`w-full font-mono text-[13px] tabular-nums text-[var(--foreground)] hover:bg-[var(--surface-hover)]/50 rounded ${
            align === 'left' || compact ? 'text-left px-0' : 'text-right px-1'
          }`}
        >
          {hasNum ? (
            formatNumberForColumn(Number(value), column)
          ) : (
            <span className="text-[var(--muted-foreground)]/50">—</span>
          )}
        </button>
      );
    }

    const commitNumber = () => {
      const raw = numberDraft.trim();
      if (raw === '') {
        onChange(null);
      } else {
        const parsed = Number(raw);
        if (!Number.isNaN(parsed)) onChange(parsed);
      }
      setEditingNumber(false);
    };

    return (
      <input
        type="number"
        step="any"
        autoFocus
        disabled={readOnly}
        value={numberDraft}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          const raw = e.target.value;
          setNumberDraft(raw);
          if (raw === '') {
            onChange(null);
          } else {
            const parsed = Number(raw);
            if (!Number.isNaN(parsed)) onChange(parsed);
          }
        }}
        onBlur={commitNumber}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setEditingNumber(false);
          }
        }}
        placeholder="—"
        className={`w-full bg-transparent font-mono text-[13px] tabular-nums text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/50 focus:outline-none ${
          align === 'left' || compact ? 'text-left' : 'text-right'
        }`}
      />
    );
  }

  if (column.type === 'date') {
    return (
      <input
        type="date"
        disabled={readOnly}
        value={typeof value === 'string' ? value : ''}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => onChange(e.target.value || null)}
        className="w-full bg-transparent font-mono text-[12px] tabular-nums text-[var(--foreground)] focus:outline-none"
      />
    );
  }

  if (column.type === 'url') {
    const str = typeof value === 'string' ? value : '';
    const trimmed = str.trim();
    const safeHref =
      trimmed &&
      !/^(javascript|data|vbscript):/i.test(trimmed) &&
      !trimmed.startsWith('//')
        ? /^https?:\/\//i.test(trimmed)
          ? trimmed
          : `https://${trimmed}`
        : null;
    return (
      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
        <input
          type="url"
          disabled={readOnly}
          value={str}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://..."
          className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--foreground)] underline decoration-[var(--border-strong)] underline-offset-2 placeholder:no-underline placeholder:text-[var(--muted-foreground)]/50 focus:outline-none"
        />
        {safeHref && (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open URL"
            className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          >
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
    );
  }

  if (column.type === 'email') {
    const str = typeof value === 'string' ? value : '';
    const trimmed = str.trim();
    const safeMail = trimmed && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? `mailto:${trimmed}` : null;
    return (
      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
        <input
          type="email"
          disabled={readOnly}
          value={str}
          onChange={(e) => onChange(e.target.value)}
          placeholder="name@example.com"
          className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/50 focus:outline-none"
        />
        {safeMail && (
          <a
            href={safeMail}
            aria-label={`Email ${trimmed}`}
            className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          >
            <Mail className="h-3 w-3" />
          </a>
        )}
      </div>
    );
  }

  if (column.type === 'phone') {
    const str = typeof value === 'string' ? value : '';
    const cleaned = str.replace(/[^+\d().\-\s]/g, '').trim();
    const safeTel = cleaned && /\d/.test(cleaned) ? `tel:${cleaned.replace(/[^\d+]/g, '')}` : null;
    return (
      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
        <input
          type="tel"
          disabled={readOnly}
          value={str}
          onChange={(e) => onChange(e.target.value)}
          placeholder="+1 (555)..."
          className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/50 focus:outline-none"
        />
        {safeTel && (
          <a
            href={safeTel}
            aria-label={`Call ${cleaned}`}
            className="text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          >
            <Phone className="h-3 w-3" />
          </a>
        )}
      </div>
    );
  }

  const textVal =
    typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);

  if (wrapText && !compact) {
    return (
      <textarea
        ref={textareaRef}
        rows={1}
        disabled={readOnly}
        value={textVal}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Empty"
        className="w-full resize-none overflow-hidden bg-transparent text-[13px] leading-snug text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/50 focus:outline-none"
      />
    );
  }

  return (
    <input
      type="text"
      disabled={readOnly}
      value={textVal}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.value)}
      placeholder={compact ? '—' : 'Empty'}
      className="w-full bg-transparent text-[13px] text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/50 focus:outline-none"
    />
  );
});

PropertyCell.displayName = 'PropertyCell';
