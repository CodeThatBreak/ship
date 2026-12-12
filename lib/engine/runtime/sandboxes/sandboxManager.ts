import 'server-only';

import { db } from '../../../db/app';
import type { SandboxRow } from '../../../db/rows';
import { EVENT_KIND } from '../../constants/vocabulary';
import { SandboxError } from '../../errors/sandboxError';
import type { FlowCtx } from '../../nodes/shared/runContext/types/flowContext';
import type { SandboxHost } from '../../ports/sandboxHost';
import { MAX_CONCURRENT_SANDBOXES, SANDBOX_HEALTH_POLL_MS } from './constants/sandboxLimits';
import { SANDBOX_STATUS } from './constants/sandboxVocabulary';
import { DockerSandboxHost } from './dockerSandboxHost';
import { SandboxActivity } from './sandboxActivity';
import { SandboxStore } from './sandboxStore';
import { timingFields } from './utils/sandboxTiming';
import type { ExecResult, SandboxBinding, SandboxHandle, SandboxSnapshot, SandboxSpec } from './types/sandboxTypes';

/**
 * SandboxManager — the node ↔ sandbox binding facade (engine §1 runtime
 * services; the WorktreeManager analog for the sandbox runtime). Ensures the
 * node's sandbox is live and healthy (`ensureNodeSandbox` — silent reuse of a
 * healthy one, crash adoption of a provisioning row with a live container,
 * destroy-and-recreate for anything else), runs commands and reads logs
 * through the `SandboxHost` port, and tears sandboxes down at node terminal
 * or flow teardown. The durable truth is the `sandboxes` row: the container
 * follows the row, never the other way round.
 *
 * Invariants:
 * - a returned binding is backed by a `running` row whose container passed
 *   the health probe at `baseUrl` — reuse re-probes once (the app may have
 *   crashed inside a live container), and the host port is persisted on the
 *   row BEFORE health polling so a crash mid-provisioning leaves an adoptable
 *   row;
 * - the quota check runs AFTER the reuse/adoption early-returns, so
 *   re-ensuring your own sandbox never trips `MAX_CONCURRENT_SANDBOXES`;
 * - every destroy path completes the row transition (`destroying` → host
 *   destroy → `done`, reason recorded as the row's error note) — `host.destroy`
 *   never throws, and destroying with no active row is a no-op.
 *
 * Must-never: never fall back to the developer's checkout or the host
 * machine — a sandbox failure is a loud `SandboxError`, never a degraded run;
 * never keep lease heartbeats here — the node owns its lease (`withHeartbeat`
 * in the verify node); never emit events for a healthy reuse (an
 * already-healthy sandbox needs no feed noise).
 *
 * Lifecycle timing (this manager owns the `sandboxes` timing stamps):
 * `provision_started_at` is set at row creation (SandboxStore), `ready_at`
 * when the health probe first passes (fresh or crash-adopted), `destroyed_at`
 * when the destroy path begins. Each timing transition emits its lifecycle
 * event carrying the `EventTiming` contract (`startedAt`/`finishedAt`/
 * `durationMs` in `data`) so the feed and the row agree.
 */
export class SandboxManager {
  constructor(
    private readonly host: SandboxHost = new DockerSandboxHost(),
    private readonly store: SandboxStore = new SandboxStore(),
    private readonly activity: SandboxActivity = new SandboxActivity()
  ) {}

  // ── ensure ──────────────────────────────────────────────────────────────────

  /**
   * Ensure a live, healthy sandbox for THIS node. Idempotent: a running
   * container is health-probed once and silently reused (`reused: true`); a
   * provisioning row with a live container finishes its health check (crash
   * adoption, `reused: true` — the container was not created by this call);
   * anything else is destroyed and re-created (`reused: false`). Throws
   * `SandboxError('quota')` past `MAX_CONCURRENT_SANDBOXES` (after the
   * reuse/adoption early-returns), `SandboxError('create_failed')` when the
   * container dies mid-provisioning, and `SandboxError('health_timeout')`
   * when the app never becomes healthy (the sandbox is destroyed first).
   */
  async ensureNodeSandbox(params: {
    ctx: FlowCtx;
    nodeId: string;
    spec: SandboxSpec;
    healthPath: string;
    healthTimeoutMs: number;
  }): Promise<SandboxBinding> {
    const { ctx, nodeId, spec, healthPath, healthTimeoutMs } = params;
    const flowId = ctx.flow.id;
    const existing = await this.store.forNode(nodeId);

    if (existing?.status === SANDBOX_STATUS.RUNNING) {
      const baseUrl = existing.baseUrl;
      const live = (await this.host.status(existing.handle)) === 'running';
      // probe health ONCE even on a live container — the app may have crashed
      if (live && baseUrl !== null && (await this.probeHealthOnce(baseUrl, healthPath))) {
        return { sandboxId: existing.id, containerName: existing.handle, baseUrl, reused: true };
      }
      await this.destroyNodeSandbox(nodeId, { reason: 'unhealthy sandbox replaced' });
    } else if (existing?.status === SANDBOX_STATUS.PROVISIONING) {
      const baseUrl = existing.baseUrl;
      const live = (await this.host.status(existing.handle)) === 'running';
      if (live && baseUrl !== null) {
        // crash adoption: the previous process died mid-provisioning with a
        // live container — finish its health check and adopt the row
        await this.awaitHealthy({ nodeId, containerName: existing.handle, baseUrl, healthPath, healthTimeoutMs });
        const readyAt = new Date();
        await this.store.markStatus(existing.id, SANDBOX_STATUS.RUNNING, { baseUrl, readyAt });
        await this.emitLifecycle(flowId, nodeId, `sandbox ready at ${baseUrl}`, {
          baseUrl,
          ...timingFields(existing.provisionStartedAt, readyAt),
        });
        return { sandboxId: existing.id, containerName: existing.handle, baseUrl, reused: true };
      }
      await this.destroyNodeSandbox(nodeId, { reason: 'stale provisioning row replaced' });
    }

    const activeCount = await this.store.activeCount();
    if (activeCount >= MAX_CONCURRENT_SANDBOXES) {
      throw new SandboxError(
        'quota',
        `sandbox quota reached (${activeCount} active, cap ${MAX_CONCURRENT_SANDBOXES}). Wait for a running sandbox to finish or raise the cap`
      );
    }

    const containerName = db.uid('devflow-sbx-');
    const row = await this.store.create({ flowId, nodeId, handle: containerName, spec: { ...spec } });
    await this.emitLifecycle(flowId, nodeId, `sandbox provisioning (image ${spec.image})…`, {
      image: spec.image,
      container: containerName,
    });
    let handle: SandboxHandle;
    try {
      handle = await this.host.create(spec, containerName);
    } catch (e: unknown) {
      // the host already best-effort-destroyed the container — terminal the
      // row so the durable truth matches, then fail loudly
      await this.store.markStatus(row.id, SANDBOX_STATUS.FAILED, { error: e instanceof Error ? e.message : String(e) });
      throw e;
    }
    if (handle.baseUrl === null) {
      await this.destroyNodeSandbox(nodeId, { reason: 'docker reported no host port' });
      throw new SandboxError('create_failed', `docker reported no host port for sandbox ${containerName}`);
    }
    // persist the host port BEFORE health polling — a crash mid-provisioning
    // must leave a row the retry can adopt
    await this.store.markStatus(row.id, SANDBOX_STATUS.PROVISIONING, { baseUrl: handle.baseUrl });
    await this.awaitHealthy({
      nodeId,
      containerName,
      baseUrl: handle.baseUrl,
      healthPath,
      healthTimeoutMs,
    });
    const readyAt = new Date();
    await this.store.markStatus(row.id, SANDBOX_STATUS.RUNNING, { baseUrl: handle.baseUrl, readyAt });
    await this.emitLifecycle(flowId, nodeId, `sandbox ready at ${handle.baseUrl}`, {
      baseUrl: handle.baseUrl,
      ...timingFields(row.provisionStartedAt, readyAt),
    });
    return { sandboxId: row.id, containerName, baseUrl: handle.baseUrl, reused: false };
  }

  /** The node's live sandbox row, or null. Tools resolve through this. */
  async sandboxForNode(nodeId: string): Promise<SandboxRow | null> {
    return this.store.forNode(nodeId);
  }

  /**
   * Wait for the node's sandbox to become healthy again (the fix loop's
   * post-restart wait): resolve the row first — anything but a `running` row
   * is a loud `not_found` — then poll the row's baseUrl with the SAME
   * probe/deadline semantics provisioning uses (the one shared
   * {@link awaitHealthy} implementation; no duplicated poll loop).
   */
  async awaitNodeHealthy(nodeId: string, healthPath: string, healthTimeoutMs: number): Promise<void> {
    const row = await this.requireRunning(nodeId);
    if (row.baseUrl == null) {
      throw new SandboxError('not_found', `sandbox for node ${nodeId} has no base URL to health-probe`);
    }
    await this.awaitHealthy({
      nodeId,
      containerName: row.handle,
      baseUrl: row.baseUrl,
      healthPath,
      healthTimeoutMs,
    });
  }

  // ── exec / logs / restart ───────────────────────────────────────────────────

  async execInNode(params: {
    nodeId: string;
    command: string[];
    opts?: { timeoutMs?: number; env?: Record<string, string> };
  }): Promise<ExecResult> {
    const row = await this.requireRunning(params.nodeId);
    return this.host.exec(row.handle, params.command, params.opts);
  }

  async logsForNode(nodeId: string, tail: number): Promise<string> {
    const row = await this.requireRunning(nodeId);
    return this.host.logs(row.handle, tail);
  }

  /**
   * The UI's log-drawer read: the node's sandbox status + base URL and, while
   * the container exists (provisioning or running), its log tail. Absent rows
   * and terminal rows return nulls — a destroyed or never-created container
   * is the drawer's expected empty state, never a loud not_found. A log read
   * that lost a race with a concurrent destroy yields null logs (a read-only
   * snapshot never throws at the caller for a teardown it did not cause).
   */
  async describeNode(nodeId: string, tail: number): Promise<SandboxSnapshot> {
    const row = await this.store.forNode(nodeId);
    if (!row) {
      return { status: null, baseUrl: null, logs: null, provisionStartedAt: null, readyAt: null, destroyedAt: null };
    }
    const logs = this.isActive(row) ? await this.tryLogs(row.handle, tail) : null;
    return {
      status: row.status,
      baseUrl: row.baseUrl,
      logs,
      provisionStartedAt: row.provisionStartedAt,
      readyAt: row.readyAt,
      destroyedAt: row.destroyedAt,
    };
  }

  private async tryLogs(containerName: string, tail: number): Promise<string | null> {
    try {
      return await this.host.logs(containerName, tail);
    } catch (e: unknown) {
      if (e instanceof SandboxError) return null;
      throw e;
    }
  }

  /** Restart the container (the fix loop re-verifies against a fresh app). */
  async restartNode(nodeId: string): Promise<void> {
    const row = await this.requireRunning(nodeId);
    await this.host.restart(row.handle);
  }

  // ── destroy ─────────────────────────────────────────────────────────────────

  /** Destroy the node's sandbox and terminal the row. Idempotent, never throws. */
  async destroyNodeSandbox(nodeId: string, opts?: { reason?: string }): Promise<void> {
    const row = await this.store.forNode(nodeId);
    if (!row || !this.isActive(row)) return;
    await this.destroyRow(row, opts?.reason);
  }

  /** Flow terminal / flow deletion hook: terminal every active row of the flow. */
  async destroyFlowSandboxes(flowId: string, opts?: { reason?: string }): Promise<void> {
    const rows = await this.store.listStale();
    for (const row of rows) {
      if (row.flowId !== flowId || !this.isActive(row)) continue;
      await this.destroyRow(row, opts?.reason);
    }
  }

  // ── internals ───────────────────────────────────────────────────────────────

  /** An active row is one the manager may still owe a container: provisioning or running. */
  private isActive(row: SandboxRow): boolean {
    return row.status === SANDBOX_STATUS.PROVISIONING || row.status === SANDBOX_STATUS.RUNNING;
  }

  /** The node's sandbox row, guaranteed `running` — everything else is a loud not_found. */
  private async requireRunning(nodeId: string): Promise<SandboxRow> {
    const row = await this.store.forNode(nodeId);
    if (!row || row.status !== SANDBOX_STATUS.RUNNING) {
      throw new SandboxError('not_found', `no running sandbox for node ${nodeId}`);
    }
    return row;
  }

  /**
   * Poll the sandbox's health endpoint until it answers 2xx/3xx. A container
   * that exits mid-provisioning fails loudly as `create_failed`; a deadline
   * that elapses destroys the sandbox and fails as `health_timeout`.
   */
  private async awaitHealthy(params: {
    nodeId: string;
    containerName: string;
    baseUrl: string;
    healthPath: string;
    healthTimeoutMs: number;
  }): Promise<void> {
    const deadline = Date.now() + params.healthTimeoutMs;
    for (;;) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        await this.destroyNodeSandbox(params.nodeId, { reason: 'health check timed out' });
        throw new SandboxError(
          'health_timeout',
          `sandbox at ${params.baseUrl}${params.healthPath} did not become healthy within ${params.healthTimeoutMs}ms`
        );
      }
      if ((await this.host.status(params.containerName)) !== 'running') {
        await this.destroyNodeSandbox(params.nodeId, { reason: 'container exited during provisioning' });
        throw new SandboxError(
          'create_failed',
          `sandbox container ${params.containerName} exited before becoming healthy`
        );
      }
      if (await this.probeHealthOnce(params.baseUrl, params.healthPath)) return;
      await this.delay(Math.min(SANDBOX_HEALTH_POLL_MS, remaining));
    }
  }

  /** One health probe: 2xx/3xx (status < 400) counts as healthy; any error does not. */
  private async probeHealthOnce(baseUrl: string, healthPath: string): Promise<boolean> {
    try {
      // 5s bounds ONE probe; the overall budget is `healthTimeoutMs` (caller)
      const res = await fetch(`${baseUrl}${healthPath}`, { signal: AbortSignal.timeout(5_000) });
      return res.status >= 200 && res.status < 400;
    } catch {
      return false;
    }
  }

  /** The single destroy path: destroying → host destroy → done, reason as the error note. */
  private async destroyRow(row: SandboxRow, reason?: string): Promise<void> {
    const destroyedAt = new Date();
    await this.store.markStatus(row.id, SANDBOX_STATUS.DESTROYING, { destroyedAt });
    await this.host.destroy(row.handle);
    await this.store.markStatus(row.id, SANDBOX_STATUS.DONE, reason === undefined ? undefined : { error: reason });
    // the destroyed event measures the up phase: ready → destroyed, or, when
    // the container never became healthy, provision-start → destroyed
    const upStartIso = row.readyAt !== null ? row.readyAt : row.provisionStartedAt;
    await this.emitLifecycle(
      row.flowId,
      row.nodeId ?? null,
      reason === undefined ? 'sandbox destroyed' : `sandbox destroyed (${reason})`,
      {
        ...(reason === undefined ? {} : { reason }),
        ...timingFields(upStartIso, destroyedAt),
      }
    );
  }

  private async emitLifecycle(
    flowId: string,
    nodeId: string | null,
    message: string,
    extra?: Record<string, unknown>
  ): Promise<void> {
    await db.emitEvent(flowId, nodeId, EVENT_KIND.LIFECYCLE, message, await this.activity.lifecycleData(flowId, nodeId, extra));
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
