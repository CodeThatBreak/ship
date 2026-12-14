import 'server-only';

import { TRIGGER_SOURCE } from '../triggers/constants/triggerSources';
import { db } from '../../../db/app';
import { NotFoundError, ValidationError } from '../../../errors';
import { NODE_KEYS } from '../../constants/nodeKeys';
import { NODE_STATUS } from '../../constants/nodeStatus';
import { nodeRegistry } from '../../nodes/registry';
import { appLayerConfig, configNumber, mergeConfigLayers } from '../../templates/nodeConfig';
import { templateStore } from '../../templates/templateStore';
import { hookStore } from '../hookStore';
import { WAIT_SWEEP_LIMITS } from './constants/waitSweep';
import type { TransitionEvents } from '../transitions/transitionEvents';
import type { WaitStoreHost } from '../flowEngineHost';

/**
 * WaitStore — durable `wait_for` waits (Invariant 2, step 03). Every wait
 * deadline lives on `nodes.wait_until`: armed by the `armWait` transition
 * (through the authority, in the same statement as the status write),
 * bounced by comment activity, and swept by comparing `wait_until <= now()`
 * on DB-server time. There is no in-memory timer map and therefore no
 * re-arm-on-restart heuristic — a fresh process (or the worker) resumes a
 * wait by sweeping the table.
 *
 * Claim-then-fire ordering (the original resume bug): firing a wait must NOT
 * claim the node here — the claim and the stage run live together in
 * `StageRunner.startNodeStage` (its `resumeWait` claim), so the pair can
 * never split across modules again. This class only guards (`waiting`?),
 * announces, and hands the stage over.
 *
 * Must never: write `nodes.status`/`attempt_id` (the authority owns both),
 * compare a deadline against app-server time, or leave a deadline armed when
 * the node leaves `waiting` (the authority's transitions clear `wait_until`).
 *
 * The remaining raw statements here (`wait_until <= now()` sweep read and the
 * `now() + make_interval(...)` re-arms) are the sanctioned raw-SQL exception —
 * DB-server-time comparisons and interval arithmetic have no Prisma query-API
 * equivalent (the orm-migration containment list); they sit on Task 12's lint
 * allowlist, each behind a named method.
 */
export class WaitStore {
  constructor(
    private readonly host: WaitStoreHost,
    private readonly events: TransitionEvents
  ) {}

  /**
   * The armed wait deadline of the flow's debounced resolve node (epoch ms),
   * read from the durable row — the Resolve panel's scheduled start.
   */
  async resolveScheduleAt(flowId: string): Promise<number | null> {
    const key = await this.debounceKey(flowId);
    if (!key) return null;
    const row = await db.prisma.node.findFirst({
      where: { flowId, nodeKey: key },
      select: { waitUntil: true },
    });
    return row?.waitUntil instanceof Date ? row.waitUntil.getTime() : null;
  }

  async resolveScheduleClock(flowId: string): Promise<string | null> {
    const at = await this.resolveScheduleAt(flowId);
    if (at == null) return null;
    return new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  async resolveScheduleLabel(flowId: string): Promise<string> {
    return (
      (await this.resolveScheduleClock(flowId)) ??
      new Date(Date.now() + (await this.resolveDelayMs(flowId))).toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    );
  }

  async resolveDelayMs(flowId?: string): Promise<number> {
    const resolveDef = nodeRegistry.all().find(d => d.chainRole === NODE_KEYS.RESOLVE);
    const base = resolveDef ? await appLayerConfig(resolveDef.key) : {};
    if (!flowId || !resolveDef) {
      return configNumber(mergeConfigLayers(base), 'quiet_minutes', 10) * 60_000;
    }
    const resolveKey =
      (await templateStore.graphForFlow(flowId))?.nodes.find(n => n.defKey === resolveDef.key)?.key ??
      (
        await db.prisma.node.findFirst({
          where: { flowId, type: resolveDef.key },
          select: { nodeKey: true },
        })
      )?.nodeKey ??
      null;
    const cfg = mergeConfigLayers(base, resolveKey ? await this.host.nodeConfigFor(flowId, resolveKey) : {});
    return configNumber(cfg, 'quiet_minutes', 10) * 60_000;
  }

  /**
   * Arm a `wait_for` wait on a pending node: the `armWait` transition moves
   * it to `waiting` and stamps `wait_until` in the same conditional UPDATE.
   * Timer/comments waits carry a deadline (app clock at arm time — only the
   * sweep compares, and it compares on DB time); webhook waits are indefinite
   * (`wait_until` stays null) and bind an inbound hook instead.
   */
  async armNodeWait(
    flowId: string,
    nodeKey: string,
    wait: 'webhook' | 'timer' | 'comments',
    minutes: number | null
  ): Promise<void> {
    const nodeStatus = await this.host.nodeStatus(flowId, nodeKey);
    if (nodeStatus !== NODE_STATUS.PENDING) return;
    const hook = wait === 'webhook' ? await hookStore.ensureForNode(flowId, nodeKey) : undefined;
    const patch: Record<string, unknown> = {};
    if (wait === 'timer' || wait === 'comments') {
      const mins = minutes ?? (wait === 'comments' ? 10 : 1);
      patch.wait_until = new Date(Date.now() + mins * 60_000);
    }
    // the authority announces the arm with the wait-specific detail line
    await this.host.setNodeStatus(flowId, nodeKey, 'armWait', {
      patch,
      detail:
        wait === 'timer'
          ? `waits for a timer (${minutes ?? 1} min. The poller resumes it)`
          : wait === 'comments'
            ? `waits for the comment quiet period (${minutes ?? 10} min. New comments restart it; the poller fires it when the gate is clear)`
            : `waits for a webhook delivery. POST to /api/hooks/${hook?.id ?? '(hook unbound)'}`,
    });
  }

  /**
   * Flow-start arming (the standing listener, resolve-external-branch.md
   * B1/B10): every ENTRY-position debounced-comments node — no incoming
   * `next` edge, so no upstream completion will ever arm it — holds its
   * quiet window when the flow starts, with the per-node `quiet_minutes`
   * winning over the default. A node already moved past `pending`
   * (running/waiting/done) is never touched; loop edges into the node do
   * NOT disqualify — only a `next` edge means "has an upstream".
   */
  async armEntryCommentWaits(flowId: string): Promise<void> {
    const g = await templateStore.graphForFlow(flowId);
    if (!g) return;
    for (const spec of g.nodes) {
      if (spec.trigger.type !== 'debounced' || spec.trigger.waitFor !== 'comments') continue;
      if (g.edges.some(e => e.kind === 'next' && e.to === spec.key)) continue;
      if ((await this.host.nodeStatus(flowId, spec.key)) !== NODE_STATUS.PENDING) continue;
      await this.armNodeWait(flowId, spec.key, 'comments', await this.debounceMinutesForNode(flowId, spec.key, spec));
    }
  }

  /**
   * Re-arm after a cycle (resolve-external-branch.md B5/B7 — the listener
   * must survive its own success): a debounced-comments node that still
   * holds `done` re-arms its quiet window through the declared `rearmWait`
   * transition — the fresh `wait_until` rides the same statement as the
   * status write. A loop-reset node is `pending` (LoopJoin owns it) and a
   * failed node holds for manual retry — neither re-arms. App-clock
   * stamping matches `armNodeWait` (only the sweep compares, and it
   * compares on DB time).
   */
  async rearmAfterCycle(flowId: string, nodeKey: string): Promise<void> {
    if ((await this.host.nodeStatus(flowId, nodeKey)) !== 'done') return;
    const spec = (await templateStore.graphForFlow(flowId))?.byKey.get(nodeKey);
    if (spec?.trigger.type !== 'debounced' || spec.trigger.waitFor !== 'comments') return;
    const minutes = await this.debounceMinutesForNode(flowId, nodeKey, spec);
    await this.host.setNodeStatus(flowId, nodeKey, 'rearmWait', {
      patch: { wait_until: new Date(Date.now() + minutes * 60_000) },
      detail:
        `re-armed for new comments (quiet period ${minutes} min. New comments restart it; ` +
        'the poller fires it when the gate is clear)',
    });
  }

  /**
   * Restart the comment quiet period: every waiting debounced node's
   * `wait_until` moves to `now() + debounce minutes` (DB-server time). Each
   * new open comment calls this — the resolve only fires once the flow has
   * been quiet for the configured delay.
   */
  async bounceCommentWaits(flowId: string): Promise<void> {
    const g = await templateStore.graphForFlow(flowId);
    if (!g) return;
    for (const spec of g.nodes) {
      if (spec.trigger.type !== 'debounced' || spec.trigger.waitFor !== 'comments') continue;
      if ((await this.host.nodeStatus(flowId, spec.key)) !== 'waiting') continue;
      await this.deferDebounceWait(flowId, spec.key, await this.debounceMinutesForNode(flowId, spec.key, spec));
    }
  }

  /**
   * Sweep every due durable wait (of active flows — optionally one flow) and
   * fire it. This is the poller tick's wait driver, the reconciler's
   * expired-wait action, AND the "restart resume": the deadline is in the
   * table, so a fresh process picks up exactly where the dead one left off.
   * The comments-debounce gate re-defers while comments are still open or
   * the chain is busy (the resolve only fires on a quiet flow).
   */
  async sweepDueWaits(flowId?: string): Promise<void> {
    const due = await this.dueWaitingNodes(flowId);
    for (const { flowId, nodeKey } of due) {
      const spec = (await templateStore.graphForFlow(flowId))?.byKey.get(nodeKey);
      if (spec?.trigger.type === 'debounced' && spec.trigger.waitFor === 'comments') {
        const open = await db.prisma.comment.count({
          where: { flowId, status: 'open' },
        });
        if (open === 0 || (await this.host.chainBusy(flowId))) {
          await this.deferDebounceWait(flowId, nodeKey, await this.debounceMinutesForNode(flowId, nodeKey, spec));
          continue;
        }
      }
      await this.fire(flowId, nodeKey, spec?.trigger.type === 'debounced' ? 'quiet period elapsed' : undefined);
    }
  }

  /**
   * Resume a webhook-waiting node from an inbound delivery. Validates the
   * binding, announces, and hands the stage to `startNodeStage` — the claim
   * (and the run it fences) happen there, in one owner.
   */
  async resumeNodeFromWebhook(flowId: string, nodeKey: string, payload: unknown): Promise<void> {
    const node = await db.prisma.node.findFirst({
      where: { flowId, nodeKey },
      select: { status: true },
    });
    if (!node) throw new NotFoundError('node', nodeKey);
    const spec = (await templateStore.graphForFlow(flowId))?.byKey.get(nodeKey);
    if (spec?.trigger.waitFor !== 'webhook') {
      throw new ValidationError(`${nodeKey} is not waiting on a webhook`);
    }
    if (node.status !== NODE_STATUS.WAITING) {
      // a concurrent delivery already resumed it — the delivery is done
      return;
    }
    await this.events.lifecycle(flowId, nodeKey, `${nodeKey} resumed by a webhook delivery`);
    this.host.bg(flowId, nodeKey, () =>
      this.host
        .startNodeStage(flowId, nodeKey, {
          resumeWaiting: true,
          rawInput: { payload, prompt: null, model: null },
          rawPayload: payload,
          source: TRIGGER_SOURCE.WEBHOOK,
        })
        .then(() => {})
    );
  }

  /**
   * Fire a due wait: guard on `waiting`, announce, and hand the stage to
   * `startNodeStage` (its `resumeWait` claim + run are one owner — the
   * original stranding bug was a pre-claim here that made the stage's own
   * claim conflict and silently return).
   */
  private async fire(flowId: string, nodeKey: string, note?: string): Promise<void> {
    if ((await this.host.nodeStatus(flowId, nodeKey)) !== 'waiting') return;
    await this.events.lifecycle(
      flowId,
      nodeKey,
      note ? `${nodeKey} ${note}. Resuming` : `${nodeKey} timer elapsed. Resuming`
    );
    this.host.bg(flowId, nodeKey, () =>
      this.host.startNodeStage(flowId, nodeKey, { resumeWaiting: true, source: TRIGGER_SOURCE.POLLER }).then(() => {})
    );
  }

  /**
   * The sweep's due-wait read: `wait_until <= now()` compared on DB-server
   * time (the clock-skew rule — never against app-server time), so the
   * deadline comparison stays raw like the interval arithmetic it pairs with
   * (Invariant 2; the orm-migration containment list, Task 12 lint allowlist).
   */
  private async dueWaitingNodes(flowId?: string): Promise<{ flowId: string; nodeKey: string }[]> {
    // T24: bounded batch — earliest due first (the partial index
    // `idx_nodes_waiting_due` serves exactly this filter/order), at most
    // WAIT_SWEEP_LIMITS.BATCH_SIZE rows per sweep call; the next tick
    // drains the rest. `FOR UPDATE OF n SKIP LOCKED` skips rows a
    // concurrent claim transaction currently holds (the per-row
    // `resumeWait` claim downstream remains the exactly-once fence — the
    // select-level lock is released at statement end in autocommit).
    return db.prisma.$queryRawUnsafe<{ flowId: string; nodeKey: string }[]>(
      `SELECT n.flow_id AS "flowId", n.node_key AS "nodeKey" FROM nodes n
       JOIN flows f ON f.id = n.flow_id
       WHERE n.wait_until <= now() AND f.status='active' AND n.status='waiting'
         AND ($1::text IS NULL OR n.flow_id=$1)
       ORDER BY n.wait_until ASC
       LIMIT $2
       FOR UPDATE OF n SKIP LOCKED`,
      flowId ?? null,
      WAIT_SWEEP_LIMITS.BATCH_SIZE
    );
  }

  /**
   * Re-arm a debounced wait's deadline on DB-server time:
   * `wait_until = now() + make_interval(mins => $n)` is interval arithmetic
   * Prisma cannot express (the orm-migration containment list, Task 12 lint
   * allowlist). Writes `wait_until` only — never `status`/`attempt_id` (the
   * authority owns those).
   */
  private async deferDebounceWait(flowId: string, nodeKey: string, minutes: number): Promise<void> {
    await db.prisma.$executeRawUnsafe(
      `UPDATE nodes SET wait_until = now() + make_interval(mins => $1), updated_at = now()
       WHERE flow_id=$2 AND node_key=$3`,
      minutes,
      flowId,
      nodeKey
    );
  }

  private async debounceKey(flowId: string): Promise<string | null> {
    return (
      (await templateStore.graphForFlow(flowId))?.nodes.find(
        n => n.trigger.type === 'debounced' && n.trigger.waitFor === 'comments'
      )?.key ?? null
    );
  }

  async debounceMinutesForNode(
    flowId: string,
    nodeKey: string,
    spec?: { trigger: { minutes?: number } }
  ): Promise<number> {
    if (typeof spec?.trigger.minutes === 'number' && spec?.trigger.minutes >= 0) return spec.trigger.minutes;
    return configNumber(await this.host.nodeConfigFor(flowId, nodeKey), 'quiet_minutes', 10);
  }
}
