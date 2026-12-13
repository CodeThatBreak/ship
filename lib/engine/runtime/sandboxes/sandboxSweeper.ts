import 'server-only';

import { db } from '../../../db/app';
import type { SandboxRow } from '../../../db/rows';
import { FLOW_STATUS } from '@/constants/flow';
import { NODE_STATUS } from '../../constants/nodeStatus';
import type { SandboxHost } from '../../ports/sandboxHost';
import { SANDBOX_STATUS } from './constants/sandboxVocabulary';
import { DockerSandboxHost } from './dockerSandboxHost';
import { SandboxManager } from './sandboxManager';
import { moduleLogger } from '../../../logging/logger';

const logger = moduleLogger('sandbox-sweeper');
import { SandboxStore } from './sandboxStore';

/**
 * SandboxSweeper — the reconcile of stale `sandboxes` rows (the
 * WorktreeSweeper analog for the sandbox runtime): every
 * provisioning/running/destroying row is checked against the node and flow
 * that own it, and the container is destroyed when nothing live can still
 * claim it — a crashed server must never leak containers. Runs at poller
 * start AND on every poller tick (T11), so a crashed node's sandbox is
 * reclaimed without a worker restart.
 *
 * Invariants:
 * - interrupted destroys are resumed FIRST: a row stuck `destroying` (crash
 *   between the status write and the terminal write) is finished here — the
 *   manager's destroy paths only act on provisioning/running rows, so the
 *   sweeper alone completes the transition (host destroy is idempotent and
 *   never throws, so the replay converges).
 * - a row survives the sweep only when its flow is ACTIVE, its node is
 *   `running` with a LIVE LEASE (`leaseUntil > now` — liveness is the lease,
 *   never status alone: a crashed node's row sits `running` with an expired
 *   lease and must be reclaimed in-process), AND its container answers
 *   `host.status === 'running'` — an in-flight verify across a server
 *   restart is adopted by the retry (the row is the durable truth).
 *   Everything else is destroyed through the manager (the owning destroy
 *   path + feed events) with a `swept:` reason, pinned to the exact row id
 *   so a successor's newer row is never hit.
 *   Deploy-to-inspect PREVIEW sandboxes (node pending/done/failed by design)
 *   are deliberately ephemeral: this sweep is their backstop — a preview
 *   never survives a server restart.
 * - a flow-scoped row (nodeId null) is decided per flow and destroyed via
 *   the manager's flow destroy, called once per flow (it terminals every
 *   active row of the flow itself).
 * - one failed row must never block the sweep: a row whose checks throw is
 *   skipped with a warning — a failed lookup is never an authoritative
 *   "gone" verdict — and the caller treats a failed sweep as non-fatal (a
 *   sweep failure must not block boot).
 *
 * Must-never: never destroy the live container of a running node in an
 * active flow (the retry's `ensureNodeSandbox` adopts it); never write row
 * statuses outside the store's `markStatus`; never shell out to docker
 * except through the `SandboxHost` port.
 */
export class SandboxSweeper {
  constructor(
    private readonly manager: SandboxManager = new SandboxManager(),
    private readonly host: SandboxHost = new DockerSandboxHost(),
    private readonly store: SandboxStore = new SandboxStore()
  ) {}

  /**
   * `reapPreviews` (default true) preserves the startup-sweep contract: a
   * preview never survives a restart. The poller's PERIODIC tick passes
   * false — a live preview (node pending by design, container kept until
   * the user tears it down or a verify run adopts it) must not be reaped
   * just because its node is not `running`.
   */
  async sweepSandboxes(opts: { reapPreviews?: boolean } = {}): Promise<void> {
    const reapPreviews = opts.reapPreviews ?? true;
    const rows = await this.store.listStale();
    /** Flow-scoped rows already destroyed through the flow path (once per flow). */
    const sweptFlows = new Set<string>();
    for (const row of rows) {
      try {
        await this.sweepRow(row, sweptFlows, reapPreviews);
      } catch (e: unknown) {
        logger.warn({ err: e, rowId: row.id }, 'sandbox sweep skipped row');
      }
    }
  }

  /** Reconcile one stale row: resume an interrupted destroy, else check the
   *  flow → node → container chain and destroy whatever nothing live claims. */
  private async sweepRow(row: SandboxRow, sweptFlows: Set<string>, reapPreviews: boolean): Promise<void> {
    // 1. resume interrupted destroys FIRST (the WorktreeSweeper's
    //    removal-resume rule): the manager's destroy paths skip a
    //    `destroying` row, so the sweeper finishes it — host destroy is
    //    idempotent, and the row transition completes here
    if (row.status === SANDBOX_STATUS.DESTROYING) {
      await this.host.destroy(row.handle);
      await this.store.markStatus(row.id, SANDBOX_STATUS.DONE, { error: 'swept: interrupted destroy resumed' });
      return;
    }

    // 2. the flow: a gone or terminal (non-active) flow owns nothing live
    const flow = await db.prisma.flow.findUnique({
      where: { id: row.flowId },
      select: { status: true },
    });
    if (!flow) {
      await this.destroyRow(row, sweptFlows, 'swept: flow no longer exists');
      return;
    }
    if (flow.status !== FLOW_STATUS.ACTIVE) {
      await this.destroyRow(row, sweptFlows, `swept: flow is ${flow.status}`);
      return;
    }

    // an ACTIVE flow's flow-scoped row (nodeId null) has no node to check —
    // the flow is live, so the row is left alone
    if (row.nodeId === null) return;

    // A live preview in an active flow is kept by the periodic sweep: its
    // node is pending by design and the container lives until the user
    // tears it down or a run adopts it. Only the startup sweep reaps it.
    if (!reapPreviews && this.store.ownerOf(row).preview) return;

    // 3. the node: only a `running` node can still claim the sandbox (the
    //    retry re-runs a crashed verify and adopts the row)
    const node = await db.prisma.node.findUnique({
      where: { id: row.nodeId },
      select: { status: true, leaseUntil: true },
    });
    if (!node) {
      await this.manager.destroyNodeSandbox(row.nodeId, { reason: 'swept: node no longer exists', sandboxId: row.id });
      return;
    }
    if (node.status !== NODE_STATUS.RUNNING) {
      await this.manager.destroyNodeSandbox(row.nodeId, { reason: `swept: node is ${node.status}`, sandboxId: row.id });
      return;
    }
    // T11 lease liveness: `running` alone is not liveness — a crashed node's
    // lease expired (or was never stamped) while the row still says running.
    // Liveness is `lease_until > now` (schema Invariant 2); the live node's
    // heartbeat keeps extending it, so only a dead claim reads expired.
    if (node.leaseUntil == null || node.leaseUntil.getTime() <= Date.now()) {
      await this.manager.destroyNodeSandbox(row.nodeId, { reason: 'swept: node lease expired', sandboxId: row.id });
      return;
    }

    // 4. liveness: the container must answer too — a dead container is
    //    unrecoverable (the retry's ensure destroys and re-creates), a live
    //    one is adopted
    if ((await this.host.status(row.handle)) !== 'running') {
      await this.manager.destroyNodeSandbox(row.nodeId, { reason: 'swept: container is not running', sandboxId: row.id });
      return;
    }
    // left alone: running node + live container + active flow — the row is
    // the durable truth and the retry adopts it
  }

  /** Destroy one stale row through the manager — the owning destroy path
   *  (row transitions + feed events). Flow-scoped rows go through the flow
   *  destroy, once per flow. */
  private async destroyRow(row: SandboxRow, sweptFlows: Set<string>, reason: string): Promise<void> {
    if (row.nodeId === null) {
      // destroyFlowSandboxes terminals every active row of the flow itself —
      // call it once per flow, not once per row
      if (sweptFlows.has(row.flowId)) return;
      sweptFlows.add(row.flowId);
      await this.manager.destroyFlowSandboxes(row.flowId, { reason });
      return;
    }
    await this.manager.destroyNodeSandbox(row.nodeId, { reason, sandboxId: row.id });
  }
}
