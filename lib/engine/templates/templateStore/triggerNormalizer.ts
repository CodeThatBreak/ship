import 'server-only';

import type { TemplateNodeTrigger } from '../../../db/rows';
import type { TaskUniverse } from '../templateLint';
import { FLOW_TRIGGER_TYPES, NO_TASK_TYPE, NODE_TRIGGER_TYPES, WAIT_FOR_SOURCES } from '../../constants/triggers';
import { taskRegistry } from '../../tasks/registry';

/**
 * Trigger normalization for the template store: flow-trigger / node-trigger
 * payloads rebuilt from known keys (stray keys on stored rows don't survive),
 * plus the {task.*} lint universe for a normalized trigger. Stateless —
 * extracted verbatim from `TemplateStore` (T33).
 */
export class TriggerNormalizer {
  /** Normalized flow trigger — same rules as save (for /validate). */
  normalizeFlowTrigger(o: unknown): Record<string, unknown> {
    return this.flowTrigger(o);
  }

  /** {{task.*}} lint universe for a normalized trigger. */
  lintTaskUniverse(trigger: Record<string, unknown>): TaskUniverse | null {
    return this.taskUniverse(trigger);
  }

  /**
   * Normalize a flow trigger: the type + per-type knobs, plus the declared
   * task type (`task_type` — which task type the template's flows run on,
   * defaulting to the first registered provider when absent). The output is
   * rebuilt from the known keys — stray keys on stored rows simply don't
   * survive. Task binding is the declared type; a `schedule` trigger may
   * additionally pin one task by key (`taskKey`/`task_key`) so every fire
   * runs on that exact task instead of the latest synced one. The snake_case
   * spellings (`task_type`, `repo_id`, `task_key`) are the editor draft's —
   * accepted as aliases of the canonical camelCase keys.
   */
  flowTrigger(o: unknown): Record<string, unknown> {
    const rec = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
    const rawType = rec.type;
    let type: (typeof FLOW_TRIGGER_TYPES)[number];
    if (rawType === undefined || rawType === null || rawType === '') {
      type = 'manual';
    } else if (typeof rawType !== 'string') {
      throw new Error(`flow trigger type must be a string (got ${typeof rawType})`);
    } else if (!(FLOW_TRIGGER_TYPES as readonly string[]).includes(rawType)) {
      throw new Error(`unknown flow trigger type "${rawType}". Allowed: ${FLOW_TRIGGER_TYPES.join(', ')}`);
    } else {
      type = rawType as (typeof FLOW_TRIGGER_TYPES)[number];
    }
    const out: Record<string, unknown> = { type };
    if (type === 'schedule' && typeof rec.interval_min === 'number' && rec.interval_min > 0) {
      out.interval_min = rec.interval_min;
    }
    // a schedule may pin one task by key: every fire then runs on that exact
    // task (flowFactory resolves it against the declared type); absent = the
    // latest synced task of the type, as before
    if (type === 'schedule') {
      const pinnedKey = typeof rec.taskKey === 'string' ? rec.taskKey : typeof rec.task_key === 'string' ? rec.task_key : '';
      if (pinnedKey.trim()) out.taskKey = pinnedKey.trim();
    }
    // the hook's JSONata filter applies on every trigger type — webhook
    // deliveries are always an available start lever (never removed with the
    // template's trigger type)
    if (typeof rec.filter === 'string') out.filter = rec.filter;
    // the binding feeds auto-starts (schedule fires, webhook deliveries
    // without a `repo` key in the payload): kept whenever a valid id is present
    const repoId = typeof rec.repoId === 'string' ? rec.repoId : typeof rec.repo_id === 'string' ? rec.repo_id : '';
    if (repoId.trim()) out.repoId = repoId.trim();
    out.taskType = this.validTaskType(typeof rec.taskType === 'string' ? rec.taskType : rec.task_type);
    return out;
  }

  /** A registered provider kind, or the default (first registration) when absent/unknown. */
  private validTaskType(v: unknown): string {
    const kind = typeof v === 'string' ? v.trim() : '';
    if (kind && taskRegistry.has(kind)) return kind;
    return taskRegistry.first()?.kind ?? NO_TASK_TYPE;
  }

  /**
   * The {{task.*}} lint universe for a normalized trigger: the declared task
   * type's provider contextFields (null when the kind isn't registered — the
   * linter free-passes instead of guessing).
   */
  taskUniverse(trigger: Record<string, unknown>): TaskUniverse | null {
    const provider = taskRegistry.maybe(String(trigger.taskType ?? ''));
    if (!provider) return null;
    return { kind: provider.kind, fields: provider.contextFields.map(f => ({ key: f.key, label: f.label })) };
  }

  nodeTrigger(o: unknown): TemplateNodeTrigger {
    const rec = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
    const type =
      typeof rec.type === 'string' && (NODE_TRIGGER_TYPES as readonly string[]).includes(rec.type) ? rec.type : 'auto';
    // the stored payload keeps the snake_case `wait_for` key (client + seeder
    // format) — carried beside the camelCase TS vocabulary field
    const out: TemplateNodeTrigger & { wait_for?: string } = { type };
    // minutes: the debounced quiet period, or the timer wait for wait_for: timer
    if (typeof rec.minutes === 'number' && rec.minutes >= 0) out.minutes = rec.minutes;
    if (typeof rec.wait_for === 'string' && (WAIT_FOR_SOURCES as readonly string[]).includes(rec.wait_for)) {
      out.wait_for = rec.wait_for;
    }
    // the approval gate keeps its stored snake_case key (canonical contract,
    // node-trigger-approval-split plan §2) — no writer sends it until the
    // Phase 5 editor toggle; carried so it survives template saves
    if (typeof rec.wait_for_approval === 'boolean') out.wait_for_approval = rec.wait_for_approval;
    return out;
  }
}
