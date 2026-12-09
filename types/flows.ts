/**
 * Client-safe flow-list types shared by the server-rendered page and the
 * client island. No `lib/` imports here — this module must stay bundleable.
 */
import { RUN_MODE, type RunMode } from '@/constants/execution';

/** One row of the workspace flow list (engine flow projection, §flow list). */
export type FlowSummary = {
  id: string;
  taskId: string;
  name: string;
  status: string;
  taskKey: string;
  taskSummary: string;
  mrUrl?: string;
  mrIid?: number | null;
  executionMode?: RunMode;
  worktreeBranch?: string | null;
  /** Display name of the flow's template (null when none/deleted). */
  templateName?: string | null;
};

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function optStr(v: unknown): string | undefined {
  return typeof v === 'string' && v ? v : undefined;
}

/** The list row selects the task relation as `{ key, summary }` (Prisma row). */
function taskOf(v: unknown): { key: string; summary: string } {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return { key: '', summary: '' };
  const t = v as Record<string, unknown>;
  return { key: str(t.key), summary: str(t.summary) };
}

/** The list row selects the template relation as `{ name }` (Prisma row). */
function templateNameOf(v: unknown): string | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const name = str((v as Record<string, unknown>).name);
  return name ? name : null;
}

/** Narrow the wire execution mode to the closed `RunMode` vocabulary; anything else is absent. */
function runModeOf(v: unknown): RunMode | undefined {
  const mode = optStr(v);
  if (mode === RUN_MODE.CLOUD || mode === RUN_MODE.LOCAL || mode === RUN_MODE.DRY_RUN) return mode;
  return undefined;
}

function optNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * Narrow one engine flow row (`flowEngine.list()` returns camelCase Prisma
 * rows) into the typed list row. Unknown fields are dropped; the missing
 * fallbacks mirror the old client-side JSON handling.
 */
export function flowSummary(row: Record<string, unknown>): FlowSummary {
  const task = taskOf(row.task);
  return {
    id: str(row.id),
    taskId: str(row.taskId),
    name: str(row.name),
    status: str(row.status),
    taskKey: task.key,
    taskSummary: task.summary,
    mrUrl: optStr(row.mrUrl),
    mrIid: optNum(row.mrIid),
    executionMode: runModeOf(row.executionMode),
    worktreeBranch: optStr(row.worktreeBranch) ?? null,
    templateName: templateNameOf(row.template),
  };
}

/** Narrow a list of engine flow rows, dropping rows without an id. */
export function flowSummaries(rows: readonly unknown[] | undefined): FlowSummary[] {
  if (!Array.isArray(rows)) return [];
  return rows.map(r => flowSummary(r as Record<string, unknown>)).filter(f => f.id);
}
