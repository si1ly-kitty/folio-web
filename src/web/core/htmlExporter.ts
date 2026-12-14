import type { PageRecord, RichDocNode, SyncedBlockRecord } from '../types';
import { parseMermaidDiagram } from './diagramEngine';

/**
 * Strict HTML escaping to ensure exported single-file HTML never allows XSS injection.
 */
export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validates href/src URLs for exported HTML. Only permits safe protocols.
 */
export function isSafeExportUrl(url: string, allowDataImage = false): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return true;
  if (/^(https?:|mailto:)/i.test(trimmed)) return true;
  if (allowDataImage && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
    return true;
  }
  return false;
}

function renderMermaidToSafeSvg(code: string): string {
  const parsed = parseMermaidDiagram(code);
  if (parsed.kind === 'error') {
    return `<pre class="code"><code>${escapeHtml(code)}</code></pre>`;
  }
  if (parsed.kind === 'flowchart') {
    const nodeMap = new Map(parsed.nodes.map((n) => [n.id, n]));
    const edgesSvg = parsed.edges
      .map((e) => {
        const a = nodeMap.get(e.from);
        const b = nodeMap.get(e.to);
        if (!a || !b) return '';
        const x1 = a.x + a.w / 2;
        const y1 = a.y + a.h / 2;
        const x2 = b.x + b.w / 2;
        const y2 = b.y + b.h / 2;
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const dash = e.dashed ? ' stroke-dasharray="5 4"' : '';
        const labelSvg = e.label
          ? `<text x="${mx}" y="${my - 4}" text-anchor="middle" font-size="11" fill="#6b6963">${escapeHtml(e.label)}</text>`
          : '';
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#8c8a84" stroke-width="1.5"${dash} />${labelSvg}`;
      })
      .join('');
    const nodesSvg = parsed.nodes
      .map((n) => {
        const rx = n.shape === 'stadium' ? 20 : n.shape === 'round' ? 10 : 6;
        const shapeSvg =
          n.shape === 'diamond'
            ? `<polygon points="${n.x + n.w / 2},${n.y} ${n.x + n.w},${n.y + n.h / 2} ${n.x + n.w / 2},${n.y + n.h} ${n.x},${n.y + n.h / 2}" fill="#eef5fc" stroke="#2383e2" stroke-width="1.5" />`
            : `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${rx}" fill="#f7f7f5" stroke="#c8c6c0" stroke-width="1.3" />`;
        return `${shapeSvg}<text x="${n.x + n.w / 2}" y="${n.y + n.h / 2 + 4}" text-anchor="middle" font-size="12" fill="#37352f">${escapeHtml(n.label)}</text>`;
      })
      .join('');
    return `<div class="diagram"><svg viewBox="0 0 ${parsed.width} ${parsed.height}" width="100%" style="max-width:${parsed.width}px;height:auto">${edgesSvg}${nodesSvg}</svg></div>`;
  }
  return `<pre class="code"><code>${escapeHtml(code)}</code></pre>`;
}

function renderInlineNodes(nodes: RichDocNode[] | undefined): string {
  if (!nodes || nodes.length === 0) return '';
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '<br />';
      if (node.type === 'wikilink') {
        const title = String(node.attrs?.title ?? 'Untitled');
        return `<span class="wikilink">${escapeHtml(title)}</span>`;
      }
      if (node.type !== 'text') return renderInlineNodes(node.content);

      let out = escapeHtml(node.text ?? '');
      for (const mark of node.marks ?? []) {
        if (mark.type === 'bold') out = `<strong>${out}</strong>`;
        else if (mark.type === 'italic') out = `<em>${out}</em>`;
        else if (mark.type === 'underline') out = `<u>${out}</u>`;
        else if (mark.type === 'strike') out = `<s>${out}</s>`;
        else if (mark.type === 'code') out = `<code class="inline-code">${out}</code>`;
        else if (mark.type === 'highlight') out = `<mark>${out}</mark>`;
        else if (mark.type === 'link') {
          const href = String(mark.attrs?.href ?? '');
          if (isSafeExportUrl(href, false)) {
            out = `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${out}</a>`;
          }
        }
      }
      return out;
    })
    .join('');
}

function renderBlockNodes(
  nodes: RichDocNode[] | undefined,
  syncedBlocks?: Record<string, SyncedBlockRecord>
): string {
  if (!nodes || nodes.length === 0) return '';
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'paragraph': {
          const inner = renderInlineNodes(node.content);
          return inner ? `<p>${inner}</p>` : '<p>&nbsp;</p>';
        }
        case 'heading': {
          const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
          return `<h${level}>${renderInlineNodes(node.content)}</h${level}>`;
        }
        case 'bulletList':
          return `<ul>${renderBlockNodes(node.content, syncedBlocks)}</ul>`;
        case 'orderedList':
          return `<ol>${renderBlockNodes(node.content, syncedBlocks)}</ol>`;
        case 'listItem':
          return `<li>${renderBlockNodes(node.content, syncedBlocks)}</li>`;
        case 'taskList':
          return `<ul class="task-list">${renderBlockNodes(node.content, syncedBlocks)}</ul>`;
        case 'taskItem': {
          const checked = Boolean(node.attrs?.checked);
          return `<li class="task-item${checked ? ' done' : ''}"><span class="box">${checked ? '✓' : ''}</span><div>${renderBlockNodes(node.content, syncedBlocks)}</div></li>`;
        }
        case 'blockquote':
          return `<blockquote>${renderBlockNodes(node.content, syncedBlocks)}</blockquote>`;
        case 'callout': {
          const icon = escapeHtml(String(node.attrs?.icon ?? '💡'));
          return `<div class="callout"><span class="callout-icon">${icon}</span><div class="callout-body">${renderBlockNodes(node.content, syncedBlocks)}</div></div>`;
        }
        case 'toggle': {
          const summary = escapeHtml(String(node.attrs?.summary ?? 'Toggle'));
          return `<details open><summary>${summary}</summary><div class="toggle-body">${renderBlockNodes(node.content, syncedBlocks)}</div></details>`;
        }
        case 'codeBlock': {
          const lang = escapeHtml(String(node.attrs?.language ?? 'text'));
          const code = (node.content ?? []).map((c) => c.text ?? '').join('');
          return `<pre class="code" data-lang="${lang}"><code>${escapeHtml(code)}</code></pre>`;
        }
        case 'mathBlock': {
          const latex = String(node.attrs?.latex ?? '');
          return `<div class="math-block"><code>${escapeHtml(latex)}</code></div>`;
        }
        case 'mermaidBlock': {
          const code = String(node.attrs?.code ?? '');
          return renderMermaidToSafeSvg(code);
        }
        case 'syncedBlock': {
          const syncId = String(node.attrs?.syncId ?? '');
          const rec = syncedBlocks?.[syncId];
          const title = escapeHtml(rec?.title || String(node.attrs?.title ?? 'Synced Block'));
          const body = escapeHtml(rec?.markdown ?? '');
          return `<div class="synced"><div class="synced-label">${title}</div><p>${body.replace(/\n/g, '<br />')}</p></div>`;
        }
        case 'simpleTable': {
          const rows = Array.isArray(node.attrs?.rows) ? (node.attrs.rows as string[][]) : [];
          const hasHeader = Boolean(node.attrs?.hasHeader);
          if (rows.length === 0) return '';
          const bodyHtml = rows
            .map((r, rIdx) => {
              const tag = hasHeader && rIdx === 0 ? 'th' : 'td';
              return `<tr>${r.map((cell) => `<${tag}>${escapeHtml(String(cell ?? ''))}</${tag}>`).join('')}</tr>`;
            })
            .join('');
          return `<table>${bodyHtml}</table>`;
        }
        case 'columnList':
          return `<div class="columns">${renderBlockNodes(node.content, syncedBlocks)}</div>`;
        case 'column':
          return `<div class="column">${renderBlockNodes(node.content, syncedBlocks)}</div>`;
        case 'image': {
          const src = String(node.attrs?.src ?? '');
          const alt = escapeHtml(String(node.attrs?.alt ?? ''));
          if (!isSafeExportUrl(src, true)) return '';
          return `<figure><img src="${escapeHtml(src)}" alt="${alt}" />${alt ? `<figcaption>${alt}</figcaption>` : ''}</figure>`;
        }
        case 'bookmark': {
          const url = String(node.attrs?.url ?? '');
          const title = escapeHtml(String(node.attrs?.title ?? url));
          if (!isSafeExportUrl(url, false)) return '';
          return `<a class="bookmark" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"><strong>${title}</strong><span>${escapeHtml(url)}</span></a>`;
        }
        case 'horizontalRule':
          return '<hr />';
        default:
          return renderBlockNodes(node.content, syncedBlocks);
      }
    })
    .join('\n');
}

function renderSinglePageArticle(
  page: PageRecord,
  syncedBlocks?: Record<string, SyncedBlockRecord>,
  isSubPage = false
): string {
  const safeIcon = page.icon && !page.icon.startsWith('folio-asset://') ? `${escapeHtml(page.icon)} ` : '';
  const headingTag = isSubPage ? 'h2' : 'h1';
  const propsHtml =
    page.pageProperties.length > 0
      ? `<dl class="props">${page.pageProperties
          .map((p) => {
            const val = Array.isArray(p.value)
              ? p.value.join(', ')
              : typeof p.value === 'boolean'
                ? p.value
                  ? 'Yes'
                  : 'No'
                : String(p.value ?? '');
            return `<div class="prop-row"><dt>${escapeHtml(p.name)}</dt><dd>${escapeHtml(val || '—')}</dd></div>`;
          })
          .join('')}</dl>`
      : '';

  return `<article class="page-article${isSubPage ? ' sub-page' : ''}">
    <${headingTag} class="page-title">${safeIcon}${escapeHtml(page.title || 'Untitled')}</${headingTag}>
    ${propsHtml}
    <div class="page-body">${renderBlockNodes(page.content?.content, syncedBlocks)}</div>
  </article>`;
}

/**
 * Generates a single, self-contained, zero-dependency HTML document for sharing or archiving offline.
 */
export function exportPageToStandaloneHtml(
  page: PageRecord,
  options?: {
    subPages?: PageRecord[];
    syncedBlocks?: Record<string, SyncedBlockRecord>;
    workspaceName?: string;
  }
): string {
  const title = escapeHtml(page.title || 'Untitled');
  const workspaceName = escapeHtml(options?.workspaceName || 'Folio');
  const subPages = (options?.subPages ?? []).filter((p) => p.trashedAt === null);
  const bodySections = [
    renderSinglePageArticle(page, options?.syncedBlocks, false),
    ...subPages.map((sp) => renderSinglePageArticle(sp, options?.syncedBlocks, true)),
  ].join('\n');

  const exportedAt = escapeHtml(new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }));

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title} — ${workspaceName}</title>
  <style>
    :root { --bg: #ffffff; --fg: #37352f; --muted: #787774; --border: #e9e8e4; --surface: #f7f7f5; --accent: #2383e2; }
    @media (prefers-color-scheme: dark) {
      :root { --bg: #191919; --fg: #e3e3e0; --muted: #9b9a97; --border: #2f2f2f; --surface: #222222; --accent: #4c9ef0; }
    }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.65 -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif; padding: 48px 20px 80px; }
    .container { max-width: 760px; margin: 0 auto; }
    .page-title { font-size: 2.3rem; line-height: 1.2; letter-spacing: -0.025em; margin: 0 0 18px; }
    .sub-page { margin-top: 56px; padding-top: 36px; border-top: 1px solid var(--border); }
    .sub-page .page-title { font-size: 1.65rem; }
    .props { margin: 0 0 24px; padding: 12px 14px; background: var(--surface); border-radius: 8px; border: 1px solid var(--border); }
    .prop-row { display: flex; gap: 14px; font-size: 0.875rem; padding: 3px 0; }
    .prop-row dt { min-width: 120px; color: var(--muted); font-weight: 500; }
    .prop-row dd { margin: 0; }
    h1, h2, h3 { letter-spacing: -0.015em; margin: 1.4em 0 0.45em; }
    p { margin: 0.55em 0; }
    a { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
    .wikilink { border-bottom: 1px solid var(--border); font-weight: 500; }
    .inline-code { font-family: ui-monospace, Menlo, monospace; font-size: 0.88em; background: var(--surface); padding: 2px 5px; border-radius: 4px; color: #d44c47; }
    pre.code { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 14px 16px; overflow-x: auto; font: 13px/1.55 ui-monospace, Menlo, monospace; }
    blockquote { margin: 14px 0; padding: 4px 0 4px 16px; border-left: 3px solid var(--fg); color: var(--muted); }
    .callout { display: flex; gap: 12px; padding: 14px 16px; border-radius: 8px; background: var(--surface); border: 1px solid var(--border); margin: 14px 0; }
    .callout-icon { font-size: 1.1rem; line-height: 1.5; }
    details { margin: 10px 0; padding: 8px 12px; border-radius: 6px; border: 1px solid var(--border); }
    summary { cursor: pointer; font-weight: 600; }
    .toggle-body { margin-top: 8px; padding-left: 10px; }
    .task-list { list-style: none; padding-left: 0; }
    .task-item { display: flex; gap: 8px; align-items: flex-start; margin: 6px 0; }
    .task-item.done { color: var(--muted); text-decoration: line-through; }
    .task-item .box { width: 17px; height: 17px; border-radius: 4px; border: 1.5px solid var(--muted); display: inline-flex; align-items: center; justify-content: center; font-size: 11px; flex-shrink: 0; margin-top: 4px; }
    .task-item.done .box { background: var(--accent); border-color: var(--accent); color: #fff; }
    .math-block { text-align: center; padding: 14px; background: var(--surface); border-radius: 8px; margin: 14px 0; font-family: ui-monospace, monospace; }
    .diagram { padding: 16px; background: var(--surface); border: 1px solid var(--border); border-radius: 8px; margin: 14px 0; text-align: center; }
    .synced { border: 1.5px solid rgba(212, 76, 71, 0.55); border-radius: 8px; padding: 12px 14px; margin: 14px 0; }
    .synced-label { font-size: 0.78rem; font-weight: 600; color: #d44c47; margin-bottom: 6px; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 0.92rem; }
    th, td { border: 1px solid var(--border); padding: 8px 10px; text-align: left; }
    th { background: var(--surface); font-weight: 600; }
    .columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 18px; margin: 14px 0; }
    figure { margin: 16px 0; }
    img { max-width: 100%; border-radius: 6px; }
    figcaption { font-size: 0.82rem; color: var(--muted); margin-top: 6px; }
    .bookmark { display: flex; flex-direction: column; gap: 3px; padding: 12px 14px; border: 1px solid var(--border); border-radius: 8px; text-decoration: none; color: inherit; margin: 12px 0; }
    .bookmark span { font-size: 0.8rem; color: var(--muted); }
    hr { border: none; border-top: 1px solid var(--border); margin: 24px 0; }
    footer { margin-top: 56px; padding-top: 16px; border-top: 1px solid var(--border); font-size: 0.78rem; color: var(--muted); }
  </style>
</head>
<body>
  <main class="container">
    ${bodySections}
    <footer>Exported offline from ${workspaceName} on ${exportedAt}</footer>
  </main>
</body>
</html>`;
}
