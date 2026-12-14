import React, { useMemo, useRef, useState } from 'react';
import { FileText, Shuffle, Upload, X } from 'lucide-react';
import { CURATED_EMOJIS, EMOJI_CATALOG, type EmojiEntry } from '../../core/palette';
import { FOLIO_ASSET_PREFIX, saveAssetBlob } from '../../core/storage';
import { AssetImage } from './AssetImage';

export const PageIcon: React.FC<{
  icon: string;
  kind?: 'page' | 'database' | 'canvas';
  className?: string;
  fallbackIcon?: React.ReactNode;
}> = ({ icon, className = 'text-sm leading-none', fallbackIcon }) => {
  if (!icon) {
    return (
      <>
        {fallbackIcon ?? <FileText className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />}
      </>
    );
  }
  if (icon.startsWith(FOLIO_ASSET_PREFIX) || icon.startsWith('data:') || icon.startsWith('/')) {
    return (
      <AssetImage
        src={icon}
        alt=""
        className={`inline-block rounded object-cover ${
          className.includes('h-') ? className : 'h-4 w-4'
        }`}
      />
    );
  }
  return <span className={className}>{icon}</span>;
};

interface EmojiPickerProps {
  onSelect: (icon: string) => void;
  onRemove?: () => void;
  onClose?: () => void;
  allowCustomUpload?: boolean;
  title?: string;
}

const CATEGORIES: Array<'All' | EmojiEntry['category']> = [
  'All',
  'Work & Docs',
  'Objects & Tech',
  'Nature & Places',
  'Symbols',
];

export const EmojiPicker: React.FC<EmojiPickerProps> = ({
  onSelect,
  onRemove,
  onClose,
  allowCustomUpload = false,
  title = 'Icons',
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | EmojiEntry['category']>('All');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return EMOJI_CATALOG.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (!q) return true;
      return item.keywords.includes(q) || item.emoji === q;
    });
  }, [query, category]);

  const handleCustomFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const uri = await saveAssetBlob(file);
    onSelect(uri);
    onClose?.();
  };

  return (
    <div className="w-72 rounded-xl border border-[var(--border)] bg-[var(--popover-bg)] p-2.5 notion-popover text-xs">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        onChange={handleCustomFile}
        className="hidden"
      />

      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="font-semibold text-[var(--foreground)]">{title}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Random icon"
            onClick={() => {
              const random = CURATED_EMOJIS[Math.floor(Math.random() * CURATED_EMOJIS.length)];
              onSelect(random);
              onClose?.();
            }}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
          >
            <Shuffle className="h-3 w-3" />
            <span>Random</span>
          </button>
          {onRemove && (
            <button
              type="button"
              onClick={() => {
                onRemove();
                onClose?.();
              }}
              className="rounded px-1.5 py-0.5 text-[11px] text-[var(--muted-foreground)] hover:bg-[var(--surface-hover)] hover:text-[var(--foreground)]"
            >
              Remove
            </button>
          )}
        </div>
      </div>

      {/* Search */}
      <div className="relative mb-2">
        <input
          type="text"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter icons (e.g. code, doc, rocket)..."
          className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-1 pr-6 text-xs text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]/60 focus:border-[var(--accent)] focus:outline-none"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear icon search"
            onClick={() => setQuery('')}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>

      {/* Category Pills */}
      <div className="mb-2 flex items-center gap-1 overflow-x-auto pb-0.5">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors ${
              category === cat
                ? 'bg-[var(--surface-hover)] text-[var(--foreground)]'
                : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }`}
          >
            {cat === 'All' ? 'All' : cat.split(' ')[0]}
          </button>
        ))}
      </div>

      {/* Emoji Grid */}
      <div className="grid max-h-44 grid-cols-8 gap-0.5 overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="col-span-8 py-4 text-center text-[11px] text-[var(--muted-foreground)]">
            No matching icons
          </div>
        ) : (
          filtered.map((item) => (
            <button
              key={item.emoji}
              type="button"
              title={item.keywords}
              onClick={() => {
                onSelect(item.emoji);
                onClose?.();
              }}
              className="flex h-7 w-7 items-center justify-center rounded text-[17px] hover:bg-[var(--surface-hover)]"
            >
              {item.emoji}
            </button>
          ))
        )}
      </div>

      {allowCustomUpload && (
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-[var(--border)] py-1 text-[11.5px] font-medium text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
        >
          <Upload className="h-3 w-3" />
          <span>Upload custom icon</span>
        </button>
      )}
    </div>
  );
};
