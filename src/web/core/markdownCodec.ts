import type {
  CoverConfig,
  NotionColor,
  PageFontStyle,
  PagePropertyDef,
  PageRecord,
  RichDocNode,
  RichTextMark,
} from '../types';

function renderInlineMarks(text: string, marks?: RichTextMark[]): string {
  if (!marks || marks.length === 0) return text;
  let out = text;
  for (const mark of marks) {
    switch (mark.type) {
      case 'code':
        out = `\`${out}\``;
        break;
      case 'bold':
        out = `**${out}**`;
        break;
      case 'italic':
        out = `*${out}*`;
        break;
      case 'strike':
        out = `~~${out}~~`;
        break;
      case 'underline':
        out = `<u>${out}</u>`;
        break;
      case 'highlight':
        out = `==${out}==`;
        break;
      case 'link': {
        const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : '';
        if (href) out = `[${out}](${href})`;
        break;
      }
      default:
        break;
    }
  }
  return out;
}

function renderInlineContent(nodes?: RichDocNode[]): string {
  if (!nodes) return '';
  return nodes
    .map((node) => {
      if (node.type === 'text') {
        return renderInlineMarks(node.text ?? '', node.marks);
      }
      if (node.type === 'hardBreak') {
        return '  \n';
      }
      if (node.type === 'wikilink') {
        const title = typeof node.attrs?.title === 'string' ? node.attrs.title : 'Untitled';
        return `[[${title}]]`;
      }
      if (node.content) {
        return renderInlineContent(node.content);
      }
      return '';
    })
    .join('');
}

function renderListItems(
  items: RichDocNode[],
  indent: string,
  childIndent: string,
  markerForIdx: (idx: number, item: RichDocNode) => string
): string {
  return items
    .map((item, idx) => {
      const marker = markerForIdx(idx, item);
      const children = item.content ?? [];
      if (children.length === 0) {
        return `${indent}${marker}`;
      }
      const lines: string[] = [];
      children.forEach((child, cIdx) => {
        if (child.type === 'paragraph' && cIdx === 0) {
          lines.push(`${indent}${marker}${renderInlineContent(child.content)}`);
        } else {
          const rendered = renderBlockNodes([child], childIndent);
          if (rendered) lines.push(rendered);
        }
      });
      if (children[0]?.type !== 'paragraph') {
        lines.unshift(`${indent}${marker}`.trimEnd());
      }
      return lines.join('\n');
    })
    .join('\n');
}

function renderBlockNodes(nodes?: RichDocNode[], indent = ''): string {
  if (!nodes || nodes.length === 0) return '';
  const blocks: string[] = [];

  for (const node of nodes) {
    switch (node.type) {
      case 'paragraph': {
        const line = renderInlineContent(node.content);
        blocks.push(`${indent}${line}`);
        break;
      }
      case 'heading': {
        const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
        const hashes = '#'.repeat(level);
        blocks.push(`${indent}${hashes} ${renderInlineContent(node.content)}`);
        break;
      }
      case 'bulletList': {
        blocks.push(
          renderListItems(node.content ?? [], indent, `${indent}  `, () => '- ')
        );
        break;
      }
      case 'orderedList': {
        const start = Number(node.attrs?.start ?? 1);
        blocks.push(
          renderListItems(node.content ?? [], indent, `${indent}   `, (idx) => `${start + idx}. `)
        );
        break;
      }
      case 'taskList': {
        blocks.push(
          renderListItems(
            node.content ?? [],
            indent,
            `${indent}  `,
            (_idx, item) => `- [${item.attrs?.checked ? 'x' : ' '}] `
          )
        );
        break;
      }
      case 'blockquote': {
        const inner = renderBlockNodes(node.content)
          .split('\n')
          .map((l) => (l.length > 0 ? `${indent}> ${l}` : `${indent}>`))
          .join('\n');
        blocks.push(inner);
        break;
      }
      case 'callout': {
        const icon = typeof node.attrs?.icon === 'string' && node.attrs.icon ? node.attrs.icon : '💡';
        const color = typeof node.attrs?.color === 'string' ? node.attrs.color : 'gray';
        const meta = color && color !== 'gray' ? `${indent}<!-- callout: ${JSON.stringify({ color })} -->\n` : '';
        const inner = renderBlockNodes(node.content)
          .split('\n')
          .map((l, idx) =>
            idx === 0
              ? `${indent}> ${icon}${l ? ` ${l}` : ''}`
              : l.length > 0
              ? `${indent}> ${l}`
              : `${indent}>`
          )
          .join('\n');
        blocks.push(`${meta}${inner}`);
        break;
      }
      case 'toggle': {
        const rawSummary = typeof node.attrs?.summary === 'string' ? node.attrs.summary : '';
        const summary = rawSummary.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const openAttr = node.attrs?.open === false ? '' : ' open';
        const inner = renderBlockNodes(node.content);
        blocks.push(
          `${indent}<details${openAttr}>\n${indent}<summary>${summary}</summary>\n\n${inner}\n\n${indent}</details>`
        );
        break;
      }
      case 'columnList': {
        const widths = Array.isArray(node.attrs?.widths) ? node.attrs.widths : [];
        const cols = node.content ?? [];
        const parts: string[] = [`${indent}<!-- folio-columns: ${JSON.stringify(widths)} -->`];
        for (const col of cols) {
          parts.push(`${indent}<!-- folio-column -->`);
          const inner = renderBlockNodes(col.content, indent);
          if (inner) parts.push(inner);
        }
        parts.push(`${indent}<!-- /folio-columns -->`);
        blocks.push(parts.join('\n\n'));
        break;
      }
      case 'codeBlock': {
        const lang = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
        const codeText = (node.content ?? []).map((c) => c.text ?? '').join('');
        blocks.push(`${indent}\`\`\`${lang}\n${codeText}\n${indent}\`\`\``);
        break;
      }
      case 'horizontalRule': {
        blocks.push(`${indent}---`);
        break;
      }
      case 'image': {
        const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : 'Image';
        const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
        const caption = typeof node.attrs?.caption === 'string' ? node.attrs.caption : '';
        const rawWidth = node.attrs?.width;
        const metaObj: Record<string, unknown> = {};
        if (typeof rawWidth === 'number' && rawWidth > 0 && rawWidth !== 100) {
          metaObj.width = rawWidth;
        } else if (
          typeof rawWidth === 'string' &&
          rawWidth.trim() !== '' &&
          rawWidth.trim() !== '100%' &&
          rawWidth.trim() !== '100'
        ) {
          metaObj.width = rawWidth.trim();
        }
        if (caption) metaObj.caption = caption;
        const meta = Object.keys(metaObj).length > 0 ? `${indent}<!-- image: ${JSON.stringify(metaObj)} -->\n` : '';
        const escapedAlt = alt.replace(/\[/g, '\\[').replace(/\]/g, '\\]');
        blocks.push(`${meta}${indent}![${escapedAlt}](${src})`);
        break;
      }
      case 'inlineDatabase': {
        const dbTitle = typeof node.attrs?.title === 'string' ? node.attrs.title : 'Inline Database';
        blocks.push(`${indent}<!-- inline-database: ${dbTitle} -->`);
        break;
      }
      case 'simpleTable': {
        const rows = Array.isArray(node.attrs?.rows) ? (node.attrs.rows as string[][]) : [];
        if (rows.length > 0) {
          const cols = Math.max(1, ...rows.map((r) => r.length));
          const pad = (r: string[]) =>
            Array.from({ length: cols }, (_, i) => String(r[i] ?? '').replace(/\|/g, '\\|'));
          const headerMeta = node.attrs?.hasHeader === false ? `${indent}<!-- table-no-header -->\n` : '';
          const header = `${indent}| ${pad(rows[0]).join(' | ')} |`;
          const sep = `${indent}| ${Array.from({ length: cols }, () => '---').join(' | ')} |`;
          const bodyRows = rows.slice(1).map((r) => `${indent}| ${pad(r).join(' | ')} |`);
          blocks.push(`${headerMeta}${[header, sep, ...bodyRows].join('\n')}`);
        }
        break;
      }
      case 'bookmark': {
        const url = typeof node.attrs?.url === 'string' ? node.attrs.url : '';
        const title = typeof node.attrs?.title === 'string' ? node.attrs.title : url;
        const description = typeof node.attrs?.description === 'string' ? node.attrs.description : '';
        if (url) {
          const meta = `${indent}<!-- bookmark: ${JSON.stringify({ url, title, description })} -->\n`;
          blocks.push(`${meta}${indent}[${title}](${url})`);
        }
        break;
      }
      case 'tableOfContents': {
        blocks.push(`${indent}<!-- table-of-contents -->`);
        break;
      }
      case 'mathBlock': {
        const latex = typeof node.attrs?.latex === 'string' ? node.attrs.latex.trim() : '';
        blocks.push(`${indent}$$\n${latex}\n${indent}$$`);
        break;
      }
      case 'mermaidBlock': {
        const code = typeof node.attrs?.code === 'string' ? node.attrs.code.trim() : '';
        blocks.push(`${indent}\`\`\`mermaid\n${code}\n${indent}\`\`\``);
        break;
      }
      case 'syncedBlock': {
        const syncId = typeof node.attrs?.syncId === 'string' ? node.attrs.syncId : '';
        const title = typeof node.attrs?.title === 'string' ? node.attrs.title : 'Synced Block';
        blocks.push(`${indent}<!-- synced-block: ${JSON.stringify({ syncId, title })} -->`);
        break;
      }
      case 'sectionEmbed': {
        const pageId = typeof node.attrs?.pageId === 'string' ? node.attrs.pageId : '';
        const heading = typeof node.attrs?.heading === 'string' ? node.attrs.heading : '';
        blocks.push(`${indent}<!-- section-embed: ${JSON.stringify({ pageId, heading })} -->`);
        break;
      }
      case 'audioNote': {
        const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
        const title = typeof node.attrs?.title === 'string' ? node.attrs.title : 'Voice Note';
        const durationSec = typeof node.attrs?.durationSec === 'number' ? node.attrs.durationSec : 0;
        blocks.push(`${indent}<!-- audio-note: ${JSON.stringify({ src, title, durationSec })} -->`);
        break;
      }
      case 'pdfEmbed': {
        const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
        const title = typeof node.attrs?.title === 'string' ? node.attrs.title : 'Document.pdf';
        blocks.push(`${indent}<!-- pdf-embed: ${JSON.stringify({ src, title })} -->`);
        break;
      }
      case 'dashboardBlock': {
        const title = typeof node.attrs?.title === 'string' ? node.attrs.title : 'Live Database Dashboard';
        const databaseId = typeof node.attrs?.databaseId === 'string' ? node.attrs.databaseId : '';
        const metricColumnId = typeof node.attrs?.metricColumnId === 'string' ? node.attrs.metricColumnId : '';
        const groupByColumnId = typeof node.attrs?.groupByColumnId === 'string' ? node.attrs.groupByColumnId : '';
        blocks.push(
          `${indent}<!-- dashboard-block: ${JSON.stringify({ title, databaseId, metricColumnId, groupByColumnId })} -->`
        );
        break;
      }
      case 'actionButton': {
        const label = typeof node.attrs?.label === 'string' ? node.attrs.label : 'Log Quick Update';
        const icon = typeof node.attrs?.icon === 'string' ? node.attrs.icon : '⚡';
        const actionKind = node.attrs?.actionKind === 'runMacro' ? 'runMacro' : 'dailyLog';
        const databaseId = typeof node.attrs?.databaseId === 'string' ? node.attrs.databaseId : '';
        const macroId = typeof node.attrs?.macroId === 'string' ? node.attrs.macroId : '';
        const logText = typeof node.attrs?.logText === 'string' ? node.attrs.logText : '';
        blocks.push(
          `${indent}<!-- action-button: ${JSON.stringify({ label, icon, actionKind, databaseId, macroId, logText })} -->`
        );
        break;
      }
      default: {
        if (node.content) {
          blocks.push(renderBlockNodes(node.content, indent));
        }
        break;
      }
    }
  }

  return blocks.join('\n\n');
}

function escapeYaml(val: string): string {
  if (/[:#\n"'[\]{},&*?|>!%@`]/.test(val) || val.startsWith(' ') || val.endsWith(' ')) {
    return JSON.stringify(val);
  }
  return val;
}

export function exportPageToMarkdown(page: PageRecord): string {
  const fm: string[] = ['---'];
  fm.push(`title: ${escapeYaml(page.title || 'Untitled')}`);
  if (page.icon) fm.push(`icon: ${escapeYaml(page.icon)}`);
  if (page.favorite) fm.push('favorite: true');
  if (page.locked) fm.push('locked: true');
  if (page.fontStyle !== 'default') fm.push(`font: ${page.fontStyle}`);
  if (page.smallText) fm.push('smallText: true');
  if (page.fullWidth) fm.push('fullWidth: true');
  if (page.cover) {
    fm.push(`cover: ${escapeYaml(JSON.stringify(page.cover))}`);
  }
  for (const prop of page.pageProperties) {
    if (prop.value === null || prop.value === '') continue;
    if (Array.isArray(prop.value)) {
      if (prop.value.length > 0) {
        fm.push(`${escapeYaml(prop.name)}: [${prop.value.map(escapeYaml).join(', ')}]`);
      }
    } else if (typeof prop.value === 'boolean') {
      fm.push(`${escapeYaml(prop.name)}: ${prop.value ? 'true' : 'false'}`);
    } else {
      fm.push(`${escapeYaml(prop.name)}: ${escapeYaml(String(prop.value))}`);
    }
  }
  fm.push('---');

  const body = renderBlockNodes(page.content?.content);
  return `${fm.join('\n')}\n\n${body}\n`;
}

export interface ImportedMarkdownPage {
  title: string;
  icon: string;
  favorite: boolean;
  locked: boolean;
  fontStyle?: PageFontStyle;
  smallText?: boolean;
  fullWidth?: boolean;
  cover?: CoverConfig | null;
  pageProperties?: PagePropertyDef[];
  content: RichDocNode;
}

function isSafeHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) return true;
  return /^https?:\/\/|^mailto:/i.test(trimmed);
}

function unescapeSummaryHtml(raw: string): string {
  return raw.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
}

function parseInlineMarkdown(line: string): RichDocNode[] {
  const nodes: RichDocNode[] = [];
  const tokenRe =
    /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*]+\*|~~[^~]+~~|==[^=]+==|<u>[^<]+<\/u>|`[^`]+`|\[\[[^\]]+\]\]|\[[^\]]+\]\((?:[^()\s]+|\([^()\s]*\))+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push({ type: 'text', text: line.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('***') && token.endsWith('***')) {
      nodes.push({
        type: 'text',
        text: token.slice(3, -3),
        marks: [{ type: 'bold' }, { type: 'italic' }],
      });
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push({ type: 'text', text: token.slice(2, -2), marks: [{ type: 'bold' }] });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push({ type: 'text', text: token.slice(1, -1), marks: [{ type: 'italic' }] });
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push({ type: 'text', text: token.slice(2, -2), marks: [{ type: 'strike' }] });
    } else if (token.startsWith('==') && token.endsWith('==')) {
      nodes.push({ type: 'text', text: token.slice(2, -2), marks: [{ type: 'highlight' }] });
    } else if (token.startsWith('<u>') && token.endsWith('</u>')) {
      nodes.push({ type: 'text', text: token.slice(3, -4), marks: [{ type: 'underline' }] });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push({ type: 'text', text: token.slice(1, -1), marks: [{ type: 'code' }] });
    } else if (token.startsWith('[[') && token.endsWith(']]')) {
      const targetTitle = token.slice(2, -2).trim();
      nodes.push({
        type: 'wikilink',
        attrs: { pageId: '', title: targetTitle, icon: '📄' },
      });
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\((.+)\)$/.exec(token);
      if (linkMatch && isSafeHref(linkMatch[2])) {
        nodes.push({
          type: 'text',
          text: linkMatch[1],
          marks: [{ type: 'link', attrs: { href: linkMatch[2].trim() } }],
        });
      } else if (linkMatch) {
        nodes.push({ type: 'text', text: linkMatch[1] });
      } else {
        nodes.push({ type: 'text', text: token });
      }
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    nodes.push({ type: 'text', text: line.slice(lastIndex) });
  }
  return nodes;
}

function unescapeYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === 'string') return parsed;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function splitEscapedTableRow(rawRow: string): string[] {
  let inner = rawRow.trim();
  if (inner.startsWith('|')) inner = inner.slice(1);
  if (inner.endsWith('|') && !inner.endsWith('\\|')) inner = inner.slice(0, -1);

  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < inner.length; i += 1) {
    if (inner[i] === '\\' && inner[i + 1] === '|') {
      cur += '|';
      i += 1;
    } else if (inner[i] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += inner[i];
    }
  }
  cells.push(cur.trim());
  return cells;
}

type ListKind = 'task' | 'ordered' | 'bullet';

function classifyListLine(line: string): {
  kind: ListKind;
  indent: number;
  text: string;
  checked?: boolean;
  orderNum?: number;
} | null {
  const taskMatch = /^(\s*)-\s+\[([ xX])\]\s+(.*)$/.exec(line);
  if (taskMatch) {
    return {
      kind: 'task',
      indent: taskMatch[1].length,
      text: taskMatch[3],
      checked: taskMatch[2].toLowerCase() === 'x',
    };
  }
  const ordMatch = /^(\s*)(\d+)\.\s+(.*)$/.exec(line);
  if (ordMatch) {
    return {
      kind: 'ordered',
      indent: ordMatch[1].length,
      text: ordMatch[3],
      orderNum: Number(ordMatch[2]),
    };
  }
  const bulMatch = /^(\s*)[-*]\s+(.*)$/.exec(line);
  if (bulMatch) {
    return {
      kind: 'bullet',
      indent: bulMatch[1].length,
      text: bulMatch[2],
    };
  }
  return null;
}

function parseListBlock(lines: string[], startIndex: number): { node: RichDocNode; nextIndex: number } {
  const first = classifyListLine(lines[startIndex])!;
  const baseIndent = first.indent;
  const kind = first.kind;
  const startNum = first.orderNum ?? 1;
  const items: RichDocNode[] = [];
  let i = startIndex;

  while (i < lines.length) {
    const info = classifyListLine(lines[i]);
    if (!info || info.indent < baseIndent) break;
    if (info.indent === baseIndent && info.kind !== kind) break;

    const itemContent: RichDocNode[] = [
      { type: 'paragraph', content: parseInlineMarkdown(info.text) },
    ];
    i += 1;

    while (i < lines.length) {
      const nextInfo = classifyListLine(lines[i]);
      if (!nextInfo || nextInfo.indent <= baseIndent) break;
      const sub = parseListBlock(lines, i);
      itemContent.push(sub.node);
      i = sub.nextIndex;
    }

    if (kind === 'task') {
      items.push({
        type: 'taskItem',
        attrs: { checked: Boolean(info.checked) },
        content: itemContent,
      });
    } else {
      items.push({
        type: 'listItem',
        content: itemContent,
      });
    }
  }

  if (kind === 'task') {
    return { node: { type: 'taskList', content: items }, nextIndex: i };
  }
  if (kind === 'ordered') {
    return { node: { type: 'orderedList', attrs: { start: startNum }, content: items }, nextIndex: i };
  }
  return { node: { type: 'bulletList', content: items }, nextIndex: i };
}

function parseMarkdownBlockLines(lines: string[]): RichDocNode[] {
  const content: RichDocNode[] = [];
  let i = 0;
  let pendingImageMeta: { width?: number | string; caption?: string } | null = null;
  let pendingCalloutColor: NotionColor | null = null;
  let pendingBookmarkMeta: { url?: string; title?: string; description?: string } | null = null;
  let pendingTableNoHeader = false;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === '') {
      i++;
      continue;
    }

    if (trimmed === '<!-- table-of-contents -->') {
      content.push({ type: 'tableOfContents' });
      i++;
      continue;
    }

    const dbCommentMatch = /^<!--\s*inline-database:\s*(.+?)\s*-->$/.exec(trimmed);
    if (dbCommentMatch) {
      content.push({
        type: 'callout',
        attrs: { icon: '🗂️', color: 'gray' },
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: `Database: ${dbCommentMatch[1].trim()}` }],
          },
        ],
      });
      i++;
      continue;
    }

    const colsStartMatch = /^<!--\s*folio-columns:\s*(\[[^\]]*\])\s*-->$/.exec(trimmed);
    if (colsStartMatch) {
      let widths: number[] = [];
      try {
        const parsedWidths = JSON.parse(colsStartMatch[1]);
        if (Array.isArray(parsedWidths)) widths = parsedWidths.map((n) => Number(n));
      } catch {
        widths = [];
      }
      i++;
      const columns: RichDocNode[] = [];
      let currentColLines: string[] | null = null;
      while (i < lines.length) {
        const curTrim = lines[i].trim();
        if (curTrim === '<!-- /folio-columns -->') {
          i++;
          break;
        }
        if (curTrim === '<!-- folio-column -->') {
          if (currentColLines !== null) {
            const colBlocks = parseMarkdownBlockLines(currentColLines);
            columns.push({
              type: 'column',
              content: colBlocks.length > 0 ? colBlocks : [{ type: 'paragraph' }],
            });
          }
          currentColLines = [];
          i++;
          continue;
        }
        if (currentColLines === null) {
          if (curTrim === '') {
            i++;
            continue;
          }
          currentColLines = [];
        }
        currentColLines.push(lines[i]);
        i++;
      }
      if (currentColLines !== null) {
        const colBlocks = parseMarkdownBlockLines(currentColLines);
        columns.push({
          type: 'column',
          content: colBlocks.length > 0 ? colBlocks : [{ type: 'paragraph' }],
        });
      }
      if (columns.length >= 2) {
        content.push({
          type: 'columnList',
          attrs: { widths: widths.length === columns.length ? widths : [] },
          content: columns,
        });
      } else if (columns.length === 1 && columns[0].content) {
        content.push(...columns[0].content);
      }
      continue;
    }

    const imgCommentMatch = /^<!--\s*image:\s*(\{.*\})\s*-->$/.exec(trimmed);
    if (imgCommentMatch) {
      try {
        pendingImageMeta = JSON.parse(imgCommentMatch[1]) as {
          width?: number | string;
          caption?: string;
        };
      } catch {
        pendingImageMeta = null;
      }
      i++;
      continue;
    }

    const calloutCommentMatch = /^<!--\s*callout:\s*(\{.*\})\s*-->$/.exec(trimmed);
    if (calloutCommentMatch) {
      try {
        const parsed = JSON.parse(calloutCommentMatch[1]) as { color?: NotionColor };
        pendingCalloutColor = parsed.color ?? null;
      } catch {
        pendingCalloutColor = null;
      }
      i++;
      continue;
    }

    const bookmarkCommentMatch = /^<!--\s*bookmark:\s*(\{.*\})\s*-->$/.exec(trimmed);
    if (bookmarkCommentMatch) {
      try {
        pendingBookmarkMeta = JSON.parse(bookmarkCommentMatch[1]) as {
          url?: string;
          title?: string;
          description?: string;
        };
      } catch {
        pendingBookmarkMeta = null;
      }
      i++;
      continue;
    }

    if (trimmed === '<!-- table-no-header -->') {
      pendingTableNoHeader = true;
      i++;
      continue;
    }

    const syncedMatch = /^<!--\s*synced-block:\s*(\{.*\})\s*-->$/.exec(trimmed);
    if (syncedMatch) {
      try {
        const parsed = JSON.parse(syncedMatch[1]) as { syncId?: string; title?: string };
        if (parsed.syncId) {
          content.push({
            type: 'syncedBlock',
            attrs: { syncId: parsed.syncId, title: parsed.title ?? 'Synced Block' },
          });
        }
      } catch {
        // Ignore malformed synced block comment
      }
      i++;
      continue;
    }

    const sectionEmbedMatch = /^<!--\s*section-embed:\s*(\{.*\})\s*-->$/.exec(trimmed);
    if (sectionEmbedMatch) {
      try {
        const meta = JSON.parse(sectionEmbedMatch[1]) as { pageId?: string; heading?: string };
        content.push({
          type: 'sectionEmbed',
          attrs: { pageId: meta.pageId ?? '', heading: meta.heading ?? '' },
        });
      } catch {
        // Ignore malformed section embed comment
      }
      i++;
      continue;
    }

    const audioNoteMatch = /^<!--\s*audio-note:\s*(\{.*\})\s*-->$/.exec(trimmed);
    if (audioNoteMatch) {
      try {
        const meta = JSON.parse(audioNoteMatch[1]) as {
          src?: string;
          title?: string;
          durationSec?: number;
        };
        content.push({
          type: 'audioNote',
          attrs: {
            src: meta.src ?? '',
            title: meta.title ?? 'Voice Note',
            durationSec: typeof meta.durationSec === 'number' ? meta.durationSec : 0,
          },
        });
      } catch {
        // Ignore malformed audio note comment
      }
      i++;
      continue;
    }

    const pdfEmbedMatch = /^<!--\s*pdf-embed:\s*(\{.*\})\s*-->$/.exec(trimmed);
    if (pdfEmbedMatch) {
      try {
        const meta = JSON.parse(pdfEmbedMatch[1]) as { src?: string; title?: string };
        content.push({
          type: 'pdfEmbed',
          attrs: { src: meta.src ?? '', title: meta.title ?? 'Document.pdf' },
        });
      } catch {
        // Ignore malformed pdf embed comment
      }
      i++;
      continue;
    }

    const dashboardMatch = /^<!--\s*dashboard-block:\s*(\{.*\})\s*-->$/.exec(trimmed);
    if (dashboardMatch) {
      try {
        const meta = JSON.parse(dashboardMatch[1]) as {
          title?: string;
          databaseId?: string;
          metricColumnId?: string;
          groupByColumnId?: string;
        };
        content.push({
          type: 'dashboardBlock',
          attrs: {
            title: meta.title ?? 'Live Database Dashboard',
            databaseId: meta.databaseId ?? '',
            metricColumnId: meta.metricColumnId ?? '',
            groupByColumnId: meta.groupByColumnId ?? '',
          },
        });
      } catch {
        // Ignore malformed dashboard comment
      }
      i++;
      continue;
    }

    const actionButtonMatch = /^<!--\s*action-button:\s*(\{.*\})\s*-->$/.exec(trimmed);
    if (actionButtonMatch) {
      try {
        const meta = JSON.parse(actionButtonMatch[1]) as {
          label?: string;
          icon?: string;
          actionKind?: string;
          databaseId?: string;
          macroId?: string;
          logText?: string;
        };
        content.push({
          type: 'actionButton',
          attrs: {
            label: meta.label ?? 'Log Quick Update',
            icon: meta.icon ?? '⚡',
            actionKind: meta.actionKind === 'runMacro' ? 'runMacro' : 'dailyLog',
            databaseId: meta.databaseId ?? '',
            macroId: meta.macroId ?? '',
            logText: meta.logText ?? '',
          },
        });
      } catch {
        // Ignore malformed action button comment
      }
      i++;
      continue;
    }

    if (trimmed === '$$') {
      const mathLines: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== '$$') {
        mathLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      content.push({
        type: 'mathBlock',
        attrs: { latex: mathLines.join('\n').trim() },
      });
      continue;
    }

    const singleLineMath = /^\$\$(.+?)\$\$$/.exec(trimmed);
    if (singleLineMath) {
      content.push({
        type: 'mathBlock',
        attrs: { latex: singleLineMath[1].trim() },
      });
      i++;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      if (language.toLowerCase() === 'mermaid') {
        content.push({
          type: 'mermaidBlock',
          attrs: { code: codeLines.join('\n') },
        });
      } else {
        content.push({
          type: 'codeBlock',
          attrs: { language },
          content: codeLines.length > 0 ? [{ type: 'text', text: codeLines.join('\n') }] : [],
        });
      }
      continue;
    }

    const detailsOpenMatch = /^<details(?:\s+(open))?>$/i.exec(trimmed);
    if (detailsOpenMatch) {
      let summary = '';
      const isOpen = Boolean(detailsOpenMatch[1]);
      const innerLines: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== '</details>') {
        const sumMatch = /^<summary>(.*)<\/summary>$/.exec(lines[i].trim());
        if (sumMatch) {
          summary = unescapeSummaryHtml(sumMatch[1]);
        } else {
          innerLines.push(lines[i]);
        }
        i++;
      }
      if (i < lines.length) i++;
      const innerBlocks = parseMarkdownBlockLines(innerLines);
      content.push({
        type: 'toggle',
        attrs: { summary, open: isOpen || !summary },
        content: innerBlocks.length > 0 ? innerBlocks : [{ type: 'paragraph' }],
      });
      continue;
    }

    if (/^(?:---+|___+|\*\*\*+)$/.test(trimmed)) {
      content.push({ type: 'horizontalRule' });
      i++;
      continue;
    }

    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(lines[i + 1])
    ) {
      const rows: string[][] = [splitEscapedTableRow(line)];
      i += 2; // skip header + separator
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(splitEscapedTableRow(lines[i]));
        i++;
      }
      content.push({
        type: 'simpleTable',
        attrs: { hasHeader: !pendingTableNoHeader, rows },
      });
      pendingTableNoHeader = false;
      continue;
    }
    pendingTableNoHeader = false;

    const imgMatch = /^!\[((?:\\\]|[^\]])*)\]\(([^)]+)\)$/.exec(trimmed);
    if (imgMatch && (isSafeHref(imgMatch[2]) || imgMatch[2].startsWith('folio-asset://') || imgMatch[2].startsWith('data:image/'))) {
      const alt = imgMatch[1].replace(/\\\[/g, '[').replace(/\\\]/g, ']') || 'Image';
      const attrs: Record<string, unknown> = { src: imgMatch[2].trim(), alt };
      if (pendingImageMeta?.width !== undefined) {
        const w = pendingImageMeta.width;
        if (typeof w === 'number' && Number.isFinite(w) && w > 0) {
          attrs.width = w;
        } else if (typeof w === 'string' && /^\d{1,3}%$/.test(w.trim())) {
          attrs.width = w.trim();
        }
      }
      if (pendingImageMeta?.caption) attrs.caption = pendingImageMeta.caption;
      pendingImageMeta = null;
      content.push({
        type: 'image',
        attrs,
      });
      i++;
      continue;
    }
    pendingImageMeta = null;

    if (pendingBookmarkMeta) {
      const linkLineMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(trimmed);
      const bmUrl = (linkLineMatch?.[2] ?? pendingBookmarkMeta.url ?? '').trim();
      if (bmUrl && isSafeHref(bmUrl)) {
        content.push({
          type: 'bookmark',
          attrs: {
            url: bmUrl,
            title: linkLineMatch?.[1] ?? pendingBookmarkMeta.title ?? bmUrl,
            description: pendingBookmarkMeta.description ?? '',
          },
        });
        pendingBookmarkMeta = null;
        i++;
        continue;
      }
      pendingBookmarkMeta = null;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line);
    if (headingMatch) {
      content.push({
        type: 'heading',
        attrs: { level: headingMatch[1].length },
        content: parseInlineMarkdown(headingMatch[2]),
      });
      i++;
      continue;
    }

    if (classifyListLine(line)) {
      const { node, nextIndex } = parseListBlock(lines, i);
      content.push(node);
      i = nextIndex;
      continue;
    }

    if (/^\s*>/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      const firstLine = quoteLines[0] ?? '';
      const emojiPrefixRe =
        /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*|(?:ℹ️|⚠️|🛠️|✅|📌|💡|🔒|🎯|⚡|📝|🚀|📌))\s*([\s\S]*)$/u;
      const calloutMatch = emojiPrefixRe.exec(firstLine);
      if (calloutMatch || pendingCalloutColor) {
        const icon = calloutMatch ? calloutMatch[1] : '💡';
        const calloutLines = calloutMatch
          ? [calloutMatch[2], ...quoteLines.slice(1)]
          : quoteLines;
        const innerBlocks = parseMarkdownBlockLines(calloutLines);
        content.push({
          type: 'callout',
          attrs: { icon, color: pendingCalloutColor ?? 'gray' },
          content: innerBlocks.length > 0 ? innerBlocks : [{ type: 'paragraph' }],
        });
        pendingCalloutColor = null;
      } else {
        const innerBlocks = parseMarkdownBlockLines(quoteLines);
        content.push({
          type: 'blockquote',
          content: innerBlocks.length > 0 ? innerBlocks : [{ type: 'paragraph' }],
        });
      }
      continue;
    }
    pendingCalloutColor = null;

    content.push({
      type: 'paragraph',
      content: parseInlineMarkdown(line),
    });
    i++;
  }

  return content;
}

function parseFrontmatterCover(raw: string): CoverConfig | null {
  try {
    const parsed = JSON.parse(unescapeYamlScalar(raw)) as Partial<CoverConfig>;
    if (parsed && parsed.type === 'gradient' && typeof parsed.value === 'string') {
      if (!/url\s*\(|expression\s*\(|;/i.test(parsed.value)) {
        return {
          type: 'gradient',
          value: parsed.value,
          positionY: typeof parsed.positionY === 'number' ? parsed.positionY : 50,
        };
      }
    }
    if (parsed && parsed.type === 'image' && typeof parsed.value === 'string') {
      const v = parsed.value.trim();
      if (v.startsWith('folio-asset://') || v.startsWith('data:image/') || /^https?:\/\//i.test(v)) {
        return {
          type: 'image',
          value: v,
          positionY: typeof parsed.positionY === 'number' ? parsed.positionY : 50,
        };
      }
    }
  } catch {
    // Ignore malformed cover metadata
  }
  return null;
}

export function importMarkdownToPageDraft(
  rawMarkdown: string,
  fallbackTitle = 'Imported Page'
): ImportedMarkdownPage {
  let title = fallbackTitle;
  let icon = '📄';
  let favorite = false;
  let locked = false;
  let fontStyle: PageFontStyle = 'default';
  let smallText = false;
  let fullWidth = false;
  let cover: CoverConfig | null = null;
  const pageProperties: PagePropertyDef[] = [];
  let body = rawMarkdown.replace(/\r\n/g, '\n');

  const RESERVED_FM_KEYS = new Set([
    'title',
    'icon',
    'favorite',
    'locked',
    'font',
    'smalltext',
    'fullwidth',
    'cover',
  ]);

  if (body.startsWith('---\n')) {
    const endIdx = body.indexOf('\n---\n', 4);
    if (endIdx !== -1) {
      const fmBlock = body.slice(4, endIdx);
      body = body.slice(endIdx + 5).replace(/^\n+/, '');
      let propIdx = 1;
      for (const rawLine of fmBlock.split('\n')) {
        const colon = rawLine.indexOf(':');
        if (colon === -1) continue;
        const rawKey = unescapeYamlScalar(rawLine.slice(0, colon).trim());
        const key = rawKey.toLowerCase();
        const rawVal = rawLine.slice(colon + 1).trim();
        const val = unescapeYamlScalar(rawVal);
        if (key === 'title' && val) title = val;
        else if (key === 'icon' && val) icon = val;
        else if (key === 'favorite') favorite = val === 'true';
        else if (key === 'locked') locked = val === 'true';
        else if (key === 'font' && (val === 'default' || val === 'serif' || val === 'mono')) {
          fontStyle = val;
        } else if (key === 'smalltext') smallText = val === 'true';
        else if (key === 'fullwidth') fullWidth = val === 'true';
        else if (key === 'cover') cover = parseFrontmatterCover(rawVal);
        else if (rawKey && !RESERVED_FM_KEYS.has(key) && rawVal !== '') {
          const propId = `imp-prop-${propIdx++}`;
          if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
            const inner = rawVal.slice(1, -1).trim();
            const items = inner
              ? inner
                  .split(',')
                  .map((s) => unescapeYamlScalar(s.trim()))
                  .filter(Boolean)
              : [];
            pageProperties.push({
              id: propId,
              name: rawKey,
              type: 'multiSelect',
              value: items,
              color: 'blue',
            });
          } else if (rawVal === 'true' || rawVal === 'false') {
            pageProperties.push({
              id: propId,
              name: rawKey,
              type: 'checkbox',
              value: rawVal === 'true',
            });
          } else if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
            pageProperties.push({
              id: propId,
              name: rawKey,
              type: 'date',
              value: val,
            });
          } else if (/^https?:\/\//i.test(val)) {
            pageProperties.push({
              id: propId,
              name: rawKey,
              type: 'url',
              value: val,
            });
          } else {
            pageProperties.push({
              id: propId,
              name: rawKey,
              type: 'text',
              value: val,
            });
          }
        }
      }
    }
  }

  const content = parseMarkdownBlockLines(body.split('\n'));

  if (content.length === 0) {
    content.push({ type: 'paragraph' });
  }

  return {
    title,
    icon,
    favorite,
    locked,
    fontStyle,
    smallText,
    fullWidth,
    cover,
    pageProperties,
    content: { type: 'doc', content },
  };
}

const plainTextCache = new WeakMap<RichDocNode, string>();
const wikilinksCache = new WeakMap<
  RichDocNode,
  Array<{ pageId: string; title: string; context: string }>
>();

const BLOCK_BOUNDARY_NODES = new Set([
  'paragraph',
  'heading',
  'listItem',
  'taskItem',
  'codeBlock',
  'blockquote',
  'callout',
]);

export function extractPlainTextFromDoc(doc: RichDocNode | undefined): string {
  if (!doc) return '';
  if (doc.type === 'doc') {
    const cached = plainTextCache.get(doc);
    if (cached !== undefined) return cached;
  }

  let out = '';

  const appendSeparated = (chunk: string): void => {
    if (!chunk) return;
    if (out.length > 0 && !/[\s\n]$/.test(out) && !/^[\s\n.,;:!?)]/.test(chunk)) {
      out += ' ';
    }
    out += chunk;
  };

  const walk = (node: RichDocNode): void => {
    if (node.type === 'text' && node.text) {
      out += node.text;
    } else if (node.type === 'hardBreak') {
      out += '\n';
    } else if (node.type === 'wikilink' && typeof node.attrs?.title === 'string') {
      appendSeparated(node.attrs.title);
    } else if (node.type === 'toggle' && typeof node.attrs?.summary === 'string') {
      appendSeparated(node.attrs.summary);
      out += '\n';
    } else if (node.type === 'simpleTable' && Array.isArray(node.attrs?.rows)) {
      for (const row of node.attrs.rows as string[][]) {
        appendSeparated(row.join(' '));
        out += '\n';
      }
    } else if (node.type === 'image') {
      if (typeof node.attrs?.alt === 'string' && node.attrs.alt !== 'Image') {
        appendSeparated(node.attrs.alt);
      }
      if (typeof node.attrs?.caption === 'string') {
        appendSeparated(node.attrs.caption);
      }
      out += '\n';
    } else if (node.type === 'inlineDatabase') {
      if (typeof node.attrs?.title === 'string') appendSeparated(node.attrs.title);
      out += '\n';
    } else if (node.type === 'bookmark') {
      if (typeof node.attrs?.title === 'string') appendSeparated(node.attrs.title);
      if (typeof node.attrs?.description === 'string') appendSeparated(node.attrs.description);
      if (typeof node.attrs?.url === 'string') appendSeparated(node.attrs.url);
      out += '\n';
    } else if (node.type === 'mathBlock') {
      if (typeof node.attrs?.latex === 'string') appendSeparated(node.attrs.latex);
      out += '\n';
    } else if (node.type === 'mermaidBlock') {
      if (typeof node.attrs?.code === 'string') appendSeparated(node.attrs.code);
      out += '\n';
    } else if (node.type === 'syncedBlock') {
      if (typeof node.attrs?.title === 'string') appendSeparated(node.attrs.title);
      out += '\n';
    } else if (node.type === 'dashboardBlock') {
      if (typeof node.attrs?.title === 'string') appendSeparated(node.attrs.title);
      out += '\n';
    } else if (node.type === 'actionButton') {
      if (typeof node.attrs?.label === 'string') appendSeparated(node.attrs.label);
      out += '\n';
    }
    if (node.content) {
      for (const child of node.content) {
        walk(child);
      }
      if (BLOCK_BOUNDARY_NODES.has(node.type) && !out.endsWith('\n')) {
        out += '\n';
      }
    }
  };

  walk(doc);
  const result = out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n+/g, '\n')
    .trim();

  if (doc.type === 'doc') {
    plainTextCache.set(doc, result);
  }
  return result;
}

export function extractWikilinkTargets(
  doc: RichDocNode | undefined
): Array<{ pageId: string; title: string; context: string }> {
  if (!doc) return [];
  if (doc.type === 'doc') {
    const cached = wikilinksCache.get(doc);
    if (cached) return cached;
  }

  const results: Array<{ pageId: string; title: string; context: string }> = [];

  const walk = (node: RichDocNode, parentText?: string): void => {
    const localText =
      node.type === 'paragraph' || node.type === 'heading'
        ? extractPlainTextFromDoc(node).slice(0, 140)
        : parentText;

    if (node.type === 'wikilink') {
      const pageId = typeof node.attrs?.pageId === 'string' ? node.attrs.pageId : '';
      const title = typeof node.attrs?.title === 'string' ? node.attrs.title : '';
      if (pageId || title) {
        results.push({ pageId, title, context: localText ?? '' });
      }
    }
    if (node.content) {
      for (const child of node.content) {
        walk(child, localText);
      }
    }
  };

  walk(doc);
  if (doc.type === 'doc') {
    wikilinksCache.set(doc, results);
  }
  return results;
}

export function countWordsInDoc(doc: RichDocNode | undefined): number {
  const plain = extractPlainTextFromDoc(doc);
  if (!plain) return 0;
  return plain.split(/\s+/).filter(Boolean).length;
}
