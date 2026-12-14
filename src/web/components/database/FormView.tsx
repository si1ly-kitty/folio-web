import React, { useMemo, useState } from 'react';
import { CheckCircle2, ClipboardList, ExternalLink, Plus } from 'lucide-react';
import type { DatabaseColumn, DatabaseSchema, PropertyValue } from '../../types';

interface FormViewProps {
  database: DatabaseSchema;
  visiblePropertyIds?: string[];
  onSubmitRow: (values: Record<string, PropertyValue>, title: string) => string;
  onOpenRow: (rowId: string) => void;
}

const EDITABLE_TYPES = new Set<DatabaseColumn['type']>([
  'text',
  'number',
  'select',
  'status',
  'multiSelect',
  'checkbox',
  'date',
  'url',
  'email',
  'phone',
]);

export const FormView: React.FC<FormViewProps> = ({
  database,
  visiblePropertyIds,
  onSubmitRow,
  onOpenRow,
}) => {
  const [title, setTitle] = useState('');
  const [values, setValues] = useState<Record<string, PropertyValue>>({});
  const [lastCreatedRowId, setLastCreatedRowId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const formColumns = useMemo(() => {
    const allowedSet = visiblePropertyIds && visiblePropertyIds.length > 0
      ? new Set(visiblePropertyIds)
      : null;
    return database.columns.filter(
      (c) => c.type !== 'title' && EDITABLE_TYPES.has(c.type) && (!allowedSet || allowedSet.has(c.id))
    );
  }, [database.columns, visiblePropertyIds]);

  const titleCol = database.columns.find((c) => c.type === 'title');

  const handleFieldChange = (colId: string, val: PropertyValue) => {
    setValues((prev) => ({ ...prev, [colId]: val }));
  };

  const toggleMultiOption = (colId: string, optName: string) => {
    setValues((prev) => {
      const existing = Array.isArray(prev[colId]) ? (prev[colId] as string[]) : [];
      const next = existing.includes(optName)
        ? existing.filter((x) => x !== optName)
        : [...existing, optName];
      return { ...prev, [colId]: next };
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedTitle = title.trim();
    if (!cleanedTitle) {
      setErrorMsg(`Please enter a value for ${titleCol?.name ?? 'Name'}.`);
      return;
    }
    setErrorMsg(null);
    const createdId = onSubmitRow(values, cleanedTitle);
    setLastCreatedRowId(createdId);
    setTitle('');
    setValues({});
  };

  return (
    <div className="mx-auto max-w-xl py-4">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] p-6 shadow-sm">
        <div className="mb-5 flex items-start gap-3 border-b border-[var(--border)] pb-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)]/12 text-[var(--accent)]">
            <ClipboardList className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-[var(--foreground)]">
              {database.title || 'Database'} — Intake Form
            </h3>
            <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
              Submit new records directly into this offline database. Active database automations run automatically.
            </p>
          </div>
        </div>

        {lastCreatedRowId && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            <span className="flex items-center gap-1.5 font-medium">
              <CheckCircle2 className="h-4 w-4" />
              Entry saved offline to {database.title}
            </span>
            <button
              type="button"
              onClick={() => onOpenRow(lastCreatedRowId)}
              className="inline-flex items-center gap-1 rounded bg-emerald-600/15 px-2 py-0.5 font-semibold hover:bg-emerald-600/25"
            >
              Open item
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--foreground)]">
              {titleCol?.name ?? 'Name'} <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Enter title..."
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
            />
            {errorMsg && <p className="mt-1 text-xs text-red-500">{errorMsg}</p>}
          </div>

          {formColumns.map((col) => {
            const val = values[col.id];
            return (
              <div key={col.id}>
                <label className="mb-1.5 block text-xs font-medium text-[var(--muted-foreground)]">
                  {col.name}
                </label>

                {(col.type === 'select' || col.type === 'status') && (
                  <select
                    value={typeof val === 'string' ? val : ''}
                    onChange={(e) => handleFieldChange(col.id, e.target.value || null)}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="">Select {col.name.toLowerCase()}...</option>
                    {(col.options ?? []).map((opt) => (
                      <option key={opt.id} value={opt.name}>
                        {opt.name}
                      </option>
                    ))}
                  </select>
                )}

                {col.type === 'multiSelect' && (
                  <div className="flex flex-wrap gap-1.5">
                    {(col.options ?? []).map((opt) => {
                      const active = Array.isArray(val) && val.includes(opt.name);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => toggleMultiOption(col.id, opt.name)}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                              : 'border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]'
                          }`}
                        >
                          {opt.name}
                        </button>
                      );
                    })}
                    {(col.options ?? []).length === 0 && (
                      <span className="text-xs text-[var(--muted-foreground)]">No tag options configured</span>
                    )}
                  </div>
                )}

                {col.type === 'checkbox' && (
                  <label className="inline-flex items-center gap-2 text-sm text-[var(--foreground)]">
                    <input
                      type="checkbox"
                      checked={Boolean(val)}
                      onChange={(e) => handleFieldChange(col.id, e.target.checked)}
                      className="h-4 w-4 rounded accent-[var(--accent)]"
                    />
                    <span>Enabled</span>
                  </label>
                )}

                {col.type === 'number' && (
                  <input
                    type="number"
                    value={typeof val === 'number' ? val : ''}
                    onChange={(e) =>
                      handleFieldChange(
                        col.id,
                        e.target.value === '' ? null : Number(e.target.value)
                      )
                    }
                    placeholder="0"
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                  />
                )}

                {col.type === 'date' && (
                  <input
                    type="date"
                    value={typeof val === 'string' ? val : ''}
                    onChange={(e) => handleFieldChange(col.id, e.target.value || null)}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                  />
                )}

                {(col.type === 'text' || col.type === 'url' || col.type === 'email' || col.type === 'phone') && (
                  <input
                    type={
                      col.type === 'email'
                        ? 'email'
                        : col.type === 'url'
                        ? 'url'
                        : col.type === 'phone'
                        ? 'tel'
                        : 'text'
                    }
                    value={typeof val === 'string' ? val : ''}
                    onChange={(e) => handleFieldChange(col.id, e.target.value)}
                    placeholder={`Enter ${col.name.toLowerCase()}...`}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] focus:border-[var(--accent)] focus:outline-none"
                  />
                )}
              </div>
            );
          })}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setTitle('');
                setValues({});
                setErrorMsg(null);
              }}
              className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)]"
            >
              Clear
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              Submit Entry
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
