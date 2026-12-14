import type { DatabaseAutomationRule, DatabaseSchema, PropertyValue } from '../types';

export interface AutomationExecutionResult {
  nextValues: Record<string, PropertyValue>;
  triggeredRules: string[];
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function ruleMatches(
  rule: DatabaseAutomationRule,
  nextValues: Record<string, PropertyValue>,
  changedColumnId: string | null,
  isNewRow: boolean
): boolean {
  if (!rule.enabled) return false;
  if (rule.triggerType === 'rowCreated') {
    return isNewRow;
  }
  if (!rule.triggerColumnId) return false;
  if (!isNewRow && changedColumnId && changedColumnId !== rule.triggerColumnId) {
    return false;
  }
  const current = nextValues[rule.triggerColumnId];
  if (rule.triggerType === 'checkboxChecked') {
    return current === true;
  }
  if (rule.triggerType === 'propertyEquals') {
    const target = String(rule.triggerValue ?? '').trim().toLowerCase();
    if (!target) return false;
    if (Array.isArray(current)) {
      return current.some((item) => String(item).trim().toLowerCase() === target);
    }
    return String(current ?? '').trim().toLowerCase() === target;
  }
  return false;
}

/**
 * Pure, declarative, cycle-safe local database automation engine.
 * Evaluates each enabled rule at most once per cell edit or row creation.
 */
export function applyDatabaseAutomations(
  db: DatabaseSchema,
  currentValues: Record<string, PropertyValue>,
  changedColumnId: string | null,
  isNewRow = false,
  todayIso = getTodayIso()
): AutomationExecutionResult {
  const rules = db.automations ?? [];
  if (rules.length === 0) {
    return { nextValues: currentValues, triggeredRules: [] };
  }

  let nextValues: Record<string, PropertyValue> = { ...currentValues };
  const triggeredRules: string[] = [];
  const validColIds = new Set(db.columns.map((c) => c.id));
  const maxFirings = 10;

  for (const rule of rules) {
    if (triggeredRules.length >= maxFirings) break;
    if (!validColIds.has(rule.actionColumnId)) continue;
    if (!ruleMatches(rule, nextValues, changedColumnId, isNewRow)) continue;

    const col = db.columns.find((c) => c.id === rule.actionColumnId);
    if (!col || col.type === 'formula' || col.type === 'rollup' || col.type === 'createdTime' || col.type === 'lastEditedTime') {
      continue;
    }

    if (rule.actionType === 'setTodayDate') {
      if (nextValues[rule.actionColumnId] !== todayIso) {
        nextValues[rule.actionColumnId] = todayIso;
        triggeredRules.push(rule.name);
      }
    } else if (rule.actionType === 'appendTag') {
      const tag = String(rule.actionValue ?? '').trim();
      if (!tag) continue;
      const existing = Array.isArray(nextValues[rule.actionColumnId])
        ? [...(nextValues[rule.actionColumnId] as string[])]
        : [];
      if (!existing.includes(tag)) {
        existing.push(tag);
        nextValues[rule.actionColumnId] = existing;
        triggeredRules.push(rule.name);
      }
    } else if (rule.actionType === 'setProperty') {
      let coerced: PropertyValue = rule.actionValue ?? null;
      if (col.type === 'checkbox') {
        coerced = coerced === true || String(coerced).toLowerCase() === 'true';
      } else if (col.type === 'number') {
        const num = Number(coerced);
        coerced = Number.isFinite(num) ? num : null;
      }
      if (nextValues[rule.actionColumnId] !== coerced) {
        nextValues[rule.actionColumnId] = coerced;
        triggeredRules.push(rule.name);
      }
    }
  }

  return { nextValues, triggeredRules };
}
