import type { CustomCssSnippet, CustomSlashCommand } from '../types';

export const MAX_CUSTOM_CSS_LENGTH = 32_768;

/**
 * Strictly sanitizes user-authored CSS snippets before injecting into a managed
 * `<style id="folio-custom-css">` element via `.textContent`.
 *
 * Blocks:
 * - `@import`, `@charset`, `@namespace` (prevents external stylesheet exfiltration/loading)
 * - `url(...)` (prevents external network beacons or data exfiltration via CSS)
 * - Legacy script-capable CSS primitives (`expression(`, `behavior:`, `-moz-binding`, `javascript:`, `vbscript:`)
 * - Closing `</style>` or `<` HTML tag sequences
 */
export function sanitizeCustomCss(rawCss: string): string {
  if (typeof rawCss !== 'string' || !rawCss.trim()) return '';
  let css = rawCss.slice(0, MAX_CUSTOM_CSS_LENGTH);

  // Strip HTML-like tags and style-breaking tokens
  css = css.replace(/<\/?style\b[^>]*>/gi, '');
  css = css.replace(/[<>]/g, '');

  // Strip @import, @charset, @namespace rules completely
  css = css.replace(/@(?:import|charset|namespace)\b[^;\n]*(?:;|$)/gi, '/* blocked rule */');

  // Strip any url(...) or image-set(...) network/data reference
  css = css.replace(/\b(?:url|image-set)\s*\([^)]*\)/gi, 'none');

  // Strip legacy script execution CSS hacks
  css = css.replace(/\bexpression\s*\([^)]*\)/gi, 'none');
  css = css.replace(/\b(?:behavior|-moz-binding)\s*:[^;\n}]+;?/gi, '/* blocked property */');
  css = css.replace(/\b(?:javascript|vbscript)\s*:/gi, '');

  return css.trim();
}

export function compileEnabledCssSnippets(snippets: CustomCssSnippet[] | undefined): string {
  if (!Array.isArray(snippets) || snippets.length === 0) return '';
  const blocks: string[] = [];
  for (const snippet of snippets) {
    if (!snippet || !snippet.enabled) continue;
    const clean = sanitizeCustomCss(snippet.css);
    if (!clean) continue;
    const safeName = snippet.name.replace(/\*\//g, '').slice(0, 80);
    blocks.push(`/* Folio Snippet: ${safeName} */\n${clean}`);
  }
  return blocks.join('\n\n').slice(0, MAX_CUSTOM_CSS_LENGTH);
}

export function normalizeCommandSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^\/+/, '')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return cleaned || 'template';
}

export function normalizeCustomSlashCommand(
  input: Partial<CustomSlashCommand> & { title: string; markdown: string }
): CustomSlashCommand {
  const slug = normalizeCommandSlug(input.command || input.title);
  return {
    id:
      typeof input.id === 'string' && input.id.trim()
        ? input.id.trim()
        : `cmd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    command: slug,
    title: input.title.trim().slice(0, 64) || 'Custom Template',
    description: (input.description || `Insert /${slug} template`).trim().slice(0, 120),
    icon: (input.icon || '⚡').trim().slice(0, 8),
    markdown: String(input.markdown || '').slice(0, 16_000),
    updatedAt: typeof input.updatedAt === 'number' ? input.updatedAt : Date.now(),
  };
}

export const STARTER_CSS_SNIPPETS: CustomCssSnippet[] = [
  {
    id: 'snippet-compact-tables',
    name: 'Compact Dense Tables',
    description: 'Tightens database table cell padding and font size for high-density spreadsheets.',
    enabled: false,
    css: `table th, table td {\n  padding-top: 4px !important;\n  padding-bottom: 4px !important;\n  font-size: 12.5px;\n}`,
    updatedAt: 1700000000000,
  },
  {
    id: 'snippet-editorial-reading',
    name: 'Editorial Book Typography',
    description: 'Increases body line-height and softens heading contrast for long-form writing.',
    enabled: false,
    css: `.ProseMirror p {\n  line-height: 1.8;\n  letter-spacing: 0.005em;\n}\n.ProseMirror h1, .ProseMirror h2 {\n  letter-spacing: -0.025em;\n}`,
    updatedAt: 1700000000000,
  },
  {
    id: 'snippet-subtle-zebra',
    name: 'Subtle Zebra Database Rows',
    description: 'Alternates faint row shading on database tables to aid horizontal scanning.',
    enabled: false,
    css: `tbody tr:nth-child(even) {\n  background-color: rgba(127, 127, 127, 0.035);\n}`,
    updatedAt: 1700000000000,
  },
];

export const STARTER_CUSTOM_COMMANDS: CustomSlashCommand[] = [
  {
    id: 'cmd-meeting-brief',
    command: 'meeting-brief',
    title: 'Meeting Brief',
    description: 'Insert structured agenda, notes, and follow-up checklist',
    icon: '🗓️',
    markdown: [
      '## Meeting Brief',
      '- **Date:** Today',
      '- **Attendees:** ',
      '',
      '### Key Discussion Points',
      '- ',
      '',
      '### Action Items',
      '- [ ] Follow up on open questions',
      '- [ ] Share summary notes',
    ].join('\n'),
    updatedAt: 1700000000000,
  },
  {
    id: 'cmd-decision-log',
    command: 'decision-log',
    title: 'Architecture Decision Record',
    description: 'Insert Context, Decision, and Consequences ADR template',
    icon: '⚖️',
    markdown: [
      '## Decision Record',
      '> **Status:** Proposed',
      '',
      '### Context',
      'What problem or constraint prompted this decision?',
      '',
      '### Decision',
      'Describe the chosen approach clearly.',
      '',
      '### Trade-offs & Consequences',
      '- Pros: ',
      '- Cons: ',
    ].join('\n'),
    updatedAt: 1700000000000,
  },
];
