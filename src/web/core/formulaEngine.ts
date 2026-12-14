import type { DatabaseColumn, PageRecord, PropertyValue } from '../types';

export interface FormulaEvalResult {
  value: PropertyValue;
  error?: string;
}

type TokenType =
  | 'number'
  | 'string'
  | 'ident'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'eof';

interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

const MAX_TOKENS = 256;
const MAX_DEPTH = 32;

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    if (tokens.length >= MAX_TOKENS) {
      throw new Error('Formula is too complex');
    }
    const ch = input[i];

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen', value: '(', pos: i });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ')', pos: i });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ',', pos: i });
      i += 1;
      continue;
    }

    // Two-character operators
    const two = input.slice(i, i + 2);
    if (
      two === '==' ||
      two === '!=' ||
      two === '>=' ||
      two === '<=' ||
      two === '&&' ||
      two === '||'
    ) {
      tokens.push({ type: 'op', value: two, pos: i });
      i += 2;
      continue;
    }

    // Single-character operators
    if ('+-*/%><!'.includes(ch)) {
      tokens.push({ type: 'op', value: ch, pos: i });
      i += 1;
      continue;
    }

    // String literals ("..." or '...')
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i += 1;
      let str = '';
      let closed = false;
      while (i < input.length) {
        const c = input[i];
        if (c === '\\' && i + 1 < input.length) {
          const next = input[i + 1];
          if (next === 'n') str += '\n';
          else if (next === 't') str += '\t';
          else str += next;
          i += 2;
          continue;
        }
        if (c === quote) {
          closed = true;
          i += 1;
          break;
        }
        str += c;
        i += 1;
      }
      if (!closed) {
        throw new Error('Unterminated string literal');
      }
      tokens.push({ type: 'string', value: str, pos: start });
      continue;
    }

    // Numbers (e.g., 42, 3.14, .5)
    if (/\d/.test(ch) || (ch === '.' && i + 1 < input.length && /\d/.test(input[i + 1]))) {
      const start = i;
      let dotSeen = false;
      while (i < input.length && (/\d/.test(input[i]) || (input[i] === '.' && !dotSeen))) {
        if (input[i] === '.') dotSeen = true;
        i += 1;
      }
      tokens.push({ type: 'number', value: input.slice(start, i), pos: start });
      continue;
    }

    // Identifiers (functions, true/false/and/or/not)
    if (/[a-zA-Z_]/.test(ch)) {
      const start = i;
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) {
        i += 1;
      }
      tokens.push({ type: 'ident', value: input.slice(start, i), pos: start });
      continue;
    }

    throw new Error(`Unexpected character "${ch}"`);
  }

  tokens.push({ type: 'eof', value: '', pos: input.length });
  return tokens;
}

function toBoolean(val: PropertyValue): boolean {
  if (val === null || val === undefined) return false;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0 && !Number.isNaN(val);
  if (Array.isArray(val)) return val.length > 0;
  return val.trim().length > 0 && val.trim().toLowerCase() !== 'false';
}

function toNumber(val: PropertyValue): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (Array.isArray(val)) return val.length;
  const cleaned = val.replace(/[$,%\s,]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function toText(val: PropertyValue): string {
  if (val === null || val === undefined) return '';
  if (Array.isArray(val)) return val.join(', ');
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  return String(val);
}

function isEmptyVal(val: PropertyValue): boolean {
  if (val === null || val === undefined) return true;
  if (typeof val === 'string') return val.trim().length === 0;
  if (Array.isArray(val)) return val.length === 0;
  return false;
}

function parseDateMs(val: PropertyValue): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const [y, m, d] = trimmed.split('-').map(Number);
      return Date.UTC(y, m - 1, d);
    }
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function valuesEqual(a: PropertyValue, b: PropertyValue): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    return toText(a).toLowerCase() === toText(b).toLowerCase();
  }
  if (typeof a === 'string' && typeof b === 'string') {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
  }
  return String(a).toLowerCase() === String(b).toLowerCase();
}

export interface FormulaContext {
  row: PageRecord;
  columns: DatabaseColumn[];
  visitedColumnIds?: Set<string>;
}

class FormulaParser {
  private tokens: Token[];
  private idx = 0;
  private depth = 0;
  private ctx: FormulaContext;

  constructor(tokens: Token[], ctx: FormulaContext) {
    this.tokens = tokens;
    this.ctx = ctx;
  }

  private peek(): Token {
    return this.tokens[this.idx] ?? { type: 'eof', value: '', pos: 0 };
  }

  private consume(): Token {
    const t = this.peek();
    if (t.type !== 'eof') this.idx += 1;
    return t;
  }

  private enter(): void {
    this.depth += 1;
    if (this.depth > MAX_DEPTH) {
      throw new Error('Formula nesting limit exceeded');
    }
  }

  private leave(): void {
    this.depth -= 1;
  }

  public parse(): PropertyValue {
    const result = this.parseOr();
    if (this.peek().type !== 'eof') {
      throw new Error(`Unexpected token "${this.peek().value}"`);
    }
    return result;
  }

  private parseOr(): PropertyValue {
    let left = this.parseAnd();
    while (
      (this.peek().type === 'op' && this.peek().value === '||') ||
      (this.peek().type === 'ident' && this.peek().value.toLowerCase() === 'or')
    ) {
      this.consume();
      const right = this.parseAnd();
      left = toBoolean(left) || toBoolean(right);
    }
    return left;
  }

  private parseAnd(): PropertyValue {
    let left = this.parseEquality();
    while (
      (this.peek().type === 'op' && this.peek().value === '&&') ||
      (this.peek().type === 'ident' && this.peek().value.toLowerCase() === 'and')
    ) {
      this.consume();
      const right = this.parseEquality();
      left = toBoolean(left) && toBoolean(right);
    }
    return left;
  }

  private parseEquality(): PropertyValue {
    let left = this.parseComparison();
    while (this.peek().type === 'op' && (this.peek().value === '==' || this.peek().value === '!=')) {
      const op = this.consume().value;
      const right = this.parseComparison();
      left = op === '==' ? valuesEqual(left, right) : !valuesEqual(left, right);
    }
    return left;
  }

  private parseComparison(): PropertyValue {
    let left = this.parseAdditive();
    while (
      this.peek().type === 'op' &&
      (this.peek().value === '>' ||
        this.peek().value === '>=' ||
        this.peek().value === '<' ||
        this.peek().value === '<=')
    ) {
      const op = this.consume().value;
      const right = this.parseAdditive();
      if (typeof left === 'string' && typeof right === 'string' && !/^-?\d+(\.\d+)?$/.test(left.trim())) {
        const cmp = left.localeCompare(right);
        left = op === '>' ? cmp > 0 : op === '>=' ? cmp >= 0 : op === '<' ? cmp < 0 : cmp <= 0;
      } else {
        const a = toNumber(left);
        const b = toNumber(right);
        left = op === '>' ? a > b : op === '>=' ? a >= b : op === '<' ? a < b : a <= b;
      }
    }
    return left;
  }

  private parseAdditive(): PropertyValue {
    let left = this.parseMultiplicative();
    while (this.peek().type === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.consume().value;
      const right = this.parseMultiplicative();
      if (op === '+') {
        if (typeof left === 'string' || typeof right === 'string') {
          left = toText(left) + toText(right);
        } else {
          left = toNumber(left) + toNumber(right);
        }
      } else {
        left = toNumber(left) - toNumber(right);
      }
    }
    return left;
  }

  private parseMultiplicative(): PropertyValue {
    let left = this.parseUnary();
    while (
      this.peek().type === 'op' &&
      (this.peek().value === '*' || this.peek().value === '/' || this.peek().value === '%')
    ) {
      const op = this.consume().value;
      const right = this.parseUnary();
      const a = toNumber(left);
      const b = toNumber(right);
      if (op === '*') {
        left = a * b;
      } else if (op === '/') {
        if (b === 0) throw new Error('Division by zero');
        left = a / b;
      } else {
        if (b === 0) throw new Error('Division by zero');
        left = a % b;
      }
    }
    return left;
  }

  private parseUnary(): PropertyValue {
    const t = this.peek();
    if (t.type === 'op' && t.value === '-') {
      this.consume();
      return -toNumber(this.parseUnary());
    }
    if (t.type === 'op' && t.value === '+') {
      this.consume();
      return toNumber(this.parseUnary());
    }
    if (
      (t.type === 'op' && t.value === '!') ||
      (t.type === 'ident' && t.value.toLowerCase() === 'not')
    ) {
      this.consume();
      return !toBoolean(this.parseUnary());
    }
    return this.parsePrimary();
  }

  private parsePrimary(): PropertyValue {
    this.enter();
    try {
      const t = this.peek();

      if (t.type === 'number') {
        this.consume();
        return Number(t.value);
      }
      if (t.type === 'string') {
        this.consume();
        return t.value;
      }
      if (t.type === 'lparen') {
        this.consume();
        const inner = this.parseOr();
        if (this.peek().type !== 'rparen') {
          throw new Error('Expected ")"');
        }
        this.consume();
        return inner;
      }
      if (t.type === 'ident') {
        const name = this.consume().value;
        const lower = name.toLowerCase();

        if (lower === 'true') return true;
        if (lower === 'false') return false;
        if (lower === 'null') return null;

        if (this.peek().type === 'lparen') {
          this.consume(); // '('
          const args: PropertyValue[] = [];
          if (this.peek().type !== 'rparen') {
            args.push(this.parseOr());
            while (this.peek().type === 'comma') {
              this.consume();
              args.push(this.parseOr());
            }
          }
          if (this.peek().type !== 'rparen') {
            throw new Error(`Expected ")" after ${name}(...)`);
          }
          this.consume(); // ')'
          return this.invokeFunction(lower, args);
        }

        // Bare identifier fallback: allow matching a column name directly (e.g. Effort * 2)
        const bareCol = this.findColumn(name);
        if (bareCol) {
          return this.resolveColumnValue(bareCol);
        }

        throw new Error(`Unknown identifier "${name}"`);
      }

      throw new Error(`Unexpected token "${t.value || 'end of expression'}"`);
    } finally {
      this.leave();
    }
  }

  private findColumn(refName: string): DatabaseColumn | undefined {
    const clean = refName.trim().toLowerCase();
    return (
      this.ctx.columns.find((c) => c.name.trim().toLowerCase() === clean) ??
      this.ctx.columns.find((c) => c.id.toLowerCase() === clean)
    );
  }

  private resolveColumnValue(col: DatabaseColumn): PropertyValue {
    if (col.type === 'title') return this.ctx.row.title;
    if (col.type === 'createdTime') return this.ctx.row.createdAt;
    if (col.type === 'lastEditedTime') return this.ctx.row.updatedAt;
    if (col.type === 'formula') {
      const visited = this.ctx.visitedColumnIds ?? new Set<string>();
      if (visited.has(col.id)) {
        throw new Error(`Circular formula reference "${col.name}"`);
      }
      const nextVisited = new Set(visited);
      nextVisited.add(col.id);
      const res = evaluateFormulaExpression(col.formula ?? '', {
        row: this.ctx.row,
        columns: this.ctx.columns,
        visitedColumnIds: nextVisited,
      });
      if (res.error) throw new Error(res.error);
      return res.value;
    }
    const val = this.ctx.row.dbValues[col.id];
    return val === undefined ? null : val;
  }

  private invokeFunction(fn: string, args: PropertyValue[]): PropertyValue {
    switch (fn) {
      case 'prop': {
        const refName = toText(args[0] ?? '');
        if (!refName) throw new Error('prop() requires a property name');
        const col = this.findColumn(refName);
        if (!col) throw new Error(`Property "${refName}" not found`);
        return this.resolveColumnValue(col);
      }
      case 'if': {
        if (args.length < 2) throw new Error('if(condition, then, else) needs at least 2 arguments');
        return toBoolean(args[0]) ? args[1] : args[2] ?? null;
      }
      case 'round': {
        const num = toNumber(args[0] ?? 0);
        const digits = args[1] !== undefined ? Math.max(0, Math.min(8, Math.trunc(toNumber(args[1])))) : 0;
        const factor = 10 ** digits;
        return Math.round(num * factor) / factor;
      }
      case 'floor':
        return Math.floor(toNumber(args[0] ?? 0));
      case 'ceil':
        return Math.ceil(toNumber(args[0] ?? 0));
      case 'abs':
        return Math.abs(toNumber(args[0] ?? 0));
      case 'min': {
        if (args.length === 0) return 0;
        return Math.min(...args.map(toNumber));
      }
      case 'max': {
        if (args.length === 0) return 0;
        return Math.max(...args.map(toNumber));
      }
      case 'tonumber':
        return toNumber(args[0] ?? 0);
      case 'concat':
        return args.map(toText).join('');
      case 'format':
        return toText(args[0] ?? '');
      case 'upper':
        return toText(args[0] ?? '').toUpperCase();
      case 'lower':
        return toText(args[0] ?? '').toLowerCase();
      case 'length':
      case 'len': {
        const v = args[0] ?? '';
        if (Array.isArray(v)) return v.length;
        return toText(v).length;
      }
      case 'empty':
        return isEmptyVal(args[0] ?? null);
      case 'contains': {
        const haystack = args[0] ?? '';
        const needle = toText(args[1] ?? '').toLowerCase();
        if (!needle) return true;
        if (Array.isArray(haystack)) {
          return haystack.some((item) => item.toLowerCase().includes(needle));
        }
        return toText(haystack).toLowerCase().includes(needle);
      }
      case 'now': {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
          d.getDate()
        ).padStart(2, '0')}`;
      }
      case 'datebetween': {
        const msA = parseDateMs(args[0] ?? null);
        const msB = parseDateMs(args[1] ?? null);
        if (msA === null || msB === null) return null;
        const unit = toText(args[2] ?? 'days').toLowerCase();
        const diffMs = msA - msB;
        if (unit === 'hours' || unit === 'hour') return Math.round(diffMs / 3_600_000);
        if (unit === 'weeks' || unit === 'week') return Math.round(diffMs / (7 * 86_400_000));
        return Math.round(diffMs / 86_400_000);
      }
      case 'daysuntil': {
        const targetMs = parseDateMs(args[0] ?? null);
        if (targetMs === null) return null;
        const today = new Date();
        const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
        return Math.round((targetMs - todayUtc) / 86_400_000);
      }
      default:
        throw new Error(`Unknown function "${fn}()"`);
    }
  }
}

export function evaluateFormulaExpression(
  expression: string,
  ctx: FormulaContext
): FormulaEvalResult {
  const trimmed = expression.trim();
  if (!trimmed) {
    return { value: null };
  }
  try {
    const tokens = tokenize(trimmed);
    const parser = new FormulaParser(tokens, ctx);
    const val = parser.parse();
    if (typeof val === 'number' && !Number.isFinite(val)) {
      return { value: null, error: 'Result is not a finite number' };
    }
    return { value: val };
  } catch (err) {
    return {
      value: null,
      error: err instanceof Error ? err.message : 'Invalid formula',
    };
  }
}

const columnsSigCache = new WeakMap<DatabaseColumn[], string>();
const rowFormulaCache = new WeakMap<PageRecord, Map<string, FormulaEvalResult>>();

function getColumnsSignature(columns: DatabaseColumn[]): string {
  const existing = columnsSigCache.get(columns);
  if (existing !== undefined) return existing;
  const sig = columns
    .map((c) => `${c.id}:${c.name}:${c.type}:${c.formula ?? ''}`)
    .join('\u0001');
  columnsSigCache.set(columns, sig);
  return sig;
}

function isVolatileFormula(formula: string): boolean {
  return /\b(now|daysuntil)\s*\(/i.test(formula);
}

export function evaluateFormulaColumn(
  row: PageRecord,
  column: DatabaseColumn,
  columns: DatabaseColumn[]
): FormulaEvalResult {
  const formula = column.formula ?? '';
  const canCache = !isVolatileFormula(formula);
  const cacheKey = canCache
    ? `${column.id}\u0000${formula}\u0000${getColumnsSignature(columns)}`
    : '';

  if (canCache) {
    const perRow = rowFormulaCache.get(row);
    const cached = perRow?.get(cacheKey);
    if (cached) return cached;
  }

  const visited = new Set<string>([column.id]);
  const result = evaluateFormulaExpression(formula, {
    row,
    columns,
    visitedColumnIds: visited,
  });

  if (canCache) {
    let perRow = rowFormulaCache.get(row);
    if (!perRow) {
      perRow = new Map<string, FormulaEvalResult>();
      rowFormulaCache.set(row, perRow);
    }
    perRow.set(cacheKey, result);
  }

  return result;
}
