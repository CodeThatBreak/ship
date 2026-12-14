import 'server-only';

import { db } from '../../../db/app';
import type { SandboxRow } from '../../../db/rows';
import type { EventMeta } from '../../../db/types/eventMeta';
import { EVENT_CODE } from '@/constants/eventCodes';
import { EVENT_KIND } from '../../constants/vocabulary';
import { SandboxError } from '../../errors/sandboxError';
import type { FlowCtx } from '../../nodes/shared/runContext/types/flowContext';
import type { SandboxHost } from '../../ports/sandboxHost';
import { MAX_CONCURRENT_SANDBOXES, SANDBOX_HEALTH_POLL_MS, SANDBOX_PROBE_EVENT_MIN_INTERVAL_MS } from './constants/sandboxLimits';
import { SANDBOX_STATUS } from './constants/sandboxVocabulary';
import { DockerSandboxHost } from './dockerSandboxHost';
import { SandboxActivity } from './sandboxActivity';
import { SandboxStore } from './sandboxStore';
import { timingFields } from './utils/sandboxTiming';
import { SANDBOX_PHASE, type SandboxPhaseValue } from './constants/sandboxVocabulary';
import type {
  ExecResult,
  SandboxBinding,
  SandboxHandle,
  SandboxOwner,
  SandboxPhaseTracker,
  SandboxSnapshot,
  SandboxSnapshotSpec,
  SandboxSpec,
} from './types/sandboxTypes';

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
 *   never throws, and destroying with no active row is a no-op;
 * - T11 ownership: rows are stamped (`spec` JSONB) with the owning attempt
 *   token or the preview marker at create, and adoption re-stamps to the
 *   adopter. Destroys may be conditional on `sandboxId`/`attemptId`/
 *   `previewOnly` — a superseded run or a preview stop can never tear down
 *   a successor's/run's row. Destroy stays best-effort and non-throwing.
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
 *
 * Provisioning phases (this manager owns the `phase`/`phases` columns):
 * every ensure drives a per-attempt `SandboxPhaseTracker` — the host reports
 * `pull`/`install`/`create` through its progress hook (install is a one-shot
 * container of its own), and `start` is the app's boot window until the
 * health probe passes. Each step emits a begin + end lifecycle event (end
 * carrying the EventTiming) and lands its timing in the row's `phases`
 * JSONB, so "which step is running" and "how long each step took" are both
 * durable facts.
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
    /** T11: the claiming run's attempt token — stamped on the row so the
     *  run's terminal destroy is conditional on it (a superseded run cannot
     *  destroy the row its successor adopted and re-stamped). */
    attemptId?: string | null;
    /** T11: deploy-to-inspect preview — the row is stamped with the preview
     *  marker instead of an attempt, and a preview never adopts or destroys
     *  a run-owned row. */
    preview?: boolean;
  }): Promise<SandboxBinding> {
    const { ctx, nodeId, spec, healthPath, healthTimeoutMs } = params;
    const flowId = ctx.flow.id;
    const desiredOwner: SandboxOwner = params.preview
      ? { attemptId: null, preview: true }
      : { attemptId: params.attemptId ?? null, preview: false };
    const existing = await this.store.forNode(nodeId);

    // T11 ownership fence: a preview must never adopt, claim or destroy a
    // sandbox a run owns (the preview door's node-status check races a run
    // adopting the row — this is the durable backstop). A run, conversely,
    // adopts preview rows and re-claims rows of superseded attempts.
    if (existing && this.isActive(existing) && desiredOwner.preview) {
      const existingOwner = this.store.ownerOf(existing);
      if (existingOwner.attemptId != null) {
        throw new SandboxError(
          'unavailable',
          `sandbox for node ${nodeId} is owned by a running verification — preview cannot adopt it`
        );
      }
    }

    if (existing?.status === SANDBOX_STATUS.RUNNING) {
      const baseUrl = existing.baseUrl;
      const live = (await this.host.status(existing.handle)) === 'running';
      // probe health ONCE even on a live container — the app may have crashed
      if (live && baseUrl !== null && (await this.probeHealthOnce(baseUrl, healthPath)).healthy) {
        await this.claimOnAdopt(existing.id, desiredOwner);
        return { sandboxId: existing.id, containerName: existing.handle, baseUrl, reused: true };
      }
      await this.destroyNodeSandbox(nodeId, { reason: 'unhealthy sandbox replaced', sandboxId: existing.id });
    } else if (existing?.status === SANDBOX_STATUS.PROVISIONING) {
      const baseUrl = existing.baseUrl;
      const live = (await this.host.status(existing.handle)) === 'running';
      if (live && baseUrl !== null) {
        // crash adoption: the previous process died mid-provisioning with a
        // live container — finish its health check and adopt the row
        const tracker = this.phaseTracker(flowId, nodeId, existing.id);
        await tracker.begin(SANDBOX_PHASE.START, baseUrl);
        await this.awaitHealthy({
          nodeId,
          flowId,
          containerName: existing.handle,
          baseUrl,
          healthPath,
          healthTimeoutMs,
          tracker,
          sandboxId: existing.id,
        });
        await this.claimOnAdopt(existing.id, desiredOwner);
        const readyAt = new Date();
        await this.store.markStatus(existing.id, SANDBOX_STATUS.RUNNING, { baseUrl, readyAt, phase: null });
        await this.emitLifecycle(
          flowId,
          nodeId,
          `sandbox ready at ${baseUrl}`,
          {
            baseUrl,
            ...timingFields(existing.provisionStartedAt, readyAt),
          },
          { code: EVENT_CODE.SANDBOX_READY }
        );
        return { sandboxId: existing.id, containerName: existing.handle, baseUrl, reused: true };
      }
      await this.destroyNodeSandbox(nodeId, { reason: 'stale provisioning row replaced', sandboxId: existing.id });
    }

    const activeCount = await this.store.activeCount();
    if (activeCount >= MAX_CONCURRENT_SANDBOXES) {
      throw new SandboxError(
        'quota',
        `sandbox quota reached (${activeCount} active, cap ${MAX_CONCURRENT_SANDBOXES}). Wait for a running sandbox to finish or raise the cap`
      );
    }

    const containerName = db.uid('devflow-sbx-');
    const row = await this.store.create({ flowId, nodeId, handle: containerName, spec: { ...spec }, owner: desiredOwner });
    await this.emitLifecycle(
      flowId,
      nodeId,
      `sandbox provisioning (image ${spec.image})…`,
      {
        image: spec.image,
        container: containerName,
      },
      { code: EVENT_CODE.SANDBOX_PROVISIONING }
    );
    const tracker = this.phaseTracker(flowId, nodeId, row.id, (phase) =>
      phase === SANDBOX_PHASE.PULL ? spec.image : undefined
    );
    let handle: SandboxHandle;
    try {
      handle = await this.host.create(spec, containerName, tracker.progress);
    } catch (e: unknown) {
      // the host already best-effort-destroyed the container — record the
      // phase we died in, terminal the row so the durable truth matches,
      // then fail loudly
      await tracker.close();
      await this.store.markStatus(row.id, SANDBOX_STATUS.FAILED, { error: e instanceof Error ? e.message : String(e) });
      throw e;
    }
    if (handle.baseUrl === null) {
      await tracker.close();
      await this.destroyNodeSandbox(nodeId, { reason: 'docker reported no host port', sandboxId: row.id });
      throw new SandboxError('create_failed', `docker reported no host port for sandbox ${containerName}`);
    }
    // persist the host port BEFORE health polling — a crash mid-provisioning
    // must leave a row the retry can adopt
    await this.store.markStatus(row.id, SANDBOX_STATUS.PROVISIONING, { baseUrl: handle.baseUrl });
    // the app container is booting: install (if any) already ran as its own
    // one-shot container, so the remaining window is the app start
    await tracker.begin(SANDBOX_PHASE.START, handle.baseUrl);
    await this.awaitHealthy({
      nodeId,
      flowId,
      containerName,
      baseUrl: handle.baseUrl,
      healthPath,
      healthTimeoutMs,
      tracker,
      sandboxId: row.id,
    });
    const readyAt = new Date();
    await this.store.markStatus(row.id, SANDBOX_STATUS.RUNNING, { baseUrl: handle.baseUrl, readyAt, phase: null });
    await this.emitLifecycle(
      flowId,
      nodeId,
      `sandbox ready at ${handle.baseUrl}`,
      {
        baseUrl: handle.baseUrl,
        ...timingFields(row.provisionStartedAt, readyAt),
      },
      { code: EVENT_CODE.SANDBOX_READY }
    );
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
      flowId: row.flowId,
      containerName: row.handle,
      baseUrl: row.baseUrl,
      healthPath,
      healthTimeoutMs,
      sandboxId: row.id,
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
      return {
        status: null,
        baseUrl: null,
        logs: null,
        provisionStartedAt: null,
        readyAt: null,
        destroyedAt: null,
        phase: null,
        phases: null,
        containerName: null,
        spec: null,
        error: null,
      };
    }
    const logs = this.isActive(row) ? await this.tryLogs(row.handle, tail) : null;
    return {
      status: row.status,
      baseUrl: row.baseUrl,
      logs,
      provisionStartedAt: row.provisionStartedAt,
      readyAt: row.readyAt,
      destroyedAt: row.destroyedAt,
      phase: row.phase,
      phases: row.phases,
      containerName: row.handle,
      spec: this.snapshotSpec(row.spec),
      // only a failed row's note is an error — a done row's note is its
      // destroy reason ("verification finished"), never an error surface
      error: row.status === SANDBOX_STATUS.FAILED ? row.error : null,
    };
  }

  /** The deployment card's allocated-limits subset of the persisted spec
   *  snapshot — each field narrowed defensively (legacy rows may omit keys);
   *  a field the snapshot never carried reads null, never a guessed default. */
  private snapshotSpec(spec: Record<string, unknown> | null): SandboxSnapshotSpec {
    if (spec == null) return { image: null, containerPort: null, cpus: null, memoryMb: null };
    return {
      image: typeof spec.image === 'string' && spec.image.length > 0 ? spec.image : null,
      containerPort: typeof spec.containerPort === 'number' ? spec.containerPort : null,
      cpus: typeof spec.cpus === 'number' ? spec.cpus : null,
      memoryMb: typeof spec.memoryMb === 'number' ? spec.memoryMb : null,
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
  async destroyNodeSandbox(
    nodeId: string,
    opts?: { reason?: string; attemptId?: string | null; previewOnly?: boolean; sandboxId?: string }
  ): Promise<void> {
    const row = await this.store.forNode(nodeId);
    if (!row || !this.isActive(row)) return;
    if (opts?.sandboxId !== undefined && row.id !== opts.sandboxId) return;
    if (opts?.attemptId !== undefined || opts?.previewOnly === true) {
      const owner = this.store.ownerOf(row);
      if (opts.attemptId !== undefined && owner.attemptId !== opts.attemptId) return;
      if (opts.previewOnly === true && !(owner.preview && owner.attemptId === null)) return;
    }
    await this.destroyRow(row, opts?.reason);
  }

  /**
   * Adoption claim (T11): re-stamp an adopted row to the adopter — a run's
   * attempt token replaces a preview marker or a superseded attempt's stamp;
   * a preview re-stamps only the marker (its attempt is null by the fence
   * above). A run without a token (legacy callers) claims nothing rather
   * than erasing the current owner's stamp. Conditions documented on
   * {@link destroyNodeSandbox}: `sandboxId` pins one exact row, `attemptId`
   * only destroys rows stamped with the caller's token, `previewOnly` only
   * preview-marked attempt-free rows.
   */
  private async claimOnAdopt(sandboxId: string, desired: SandboxOwner): Promise<void> {
    const row = await this.store.byId(sandboxId);
    if (!row) return;
    const current = this.store.ownerOf(row);
    if (desired.preview) {
      if (!current.preview) await this.store.stampOwner(sandboxId, desired);
      return;
    }
    if (desired.attemptId == null) return;
    if (current.attemptId !== desired.attemptId || current.preview) {
      await this.store.stampOwner(sandboxId, desired);
    }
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

  /**
   * One provisioning attempt's phase machine (fresh per ensure call — the
   * only state is the active phase + its start stamp, method-scoped, never
   * module-level). `begin` closes the previous phase first (the pipeline is
   * sequential), stamps the row's `phase` column and emits the step's begin
   * event; `close` records the active phase's EventTiming into the row's
   * `phases` JSONB and emits its end event. Idempotent for the already-active
   * phase — repeated marker reads and host progress calls never double-emit.
   * `detailFor` enriches the begin message (the pull's image).
   */
  private phaseTracker(
    flowId: string,
    nodeId: string,
    sandboxId: string,
    detailFor?: (phase: SandboxPhaseValue) => string | undefined
  ): SandboxPhaseTracker {
    let active: { phase: SandboxPhaseValue; startedAt: Date } | null = null;
    const close = async (): Promise<void> => {
      const current = active;
      if (!current) return;
      active = null;
      const finishedAt = new Date();
      const timing = {
        startedAt: current.startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        durationMs: finishedAt.getTime() - current.startedAt.getTime(),
      };
      await this.store.recordPhase(sandboxId, current.phase, timing);
      await this.emitLifecycle(flowId, nodeId, `sandbox ${current.phase} step ended`, timing);
    };
    const begin = async (phase: SandboxPhaseValue, detail?: string): Promise<void> => {
      if (active?.phase === phase) return;
      await close();
      await this.store.markPhase(sandboxId, phase);
      active = { phase, startedAt: new Date() };
      await this.emitLifecycle(flowId, nodeId, this.phaseStartMessage(phase, detail), {
        startedAt: active.startedAt.toISOString(),
      }, { code: this.phaseStartCode(phase) });
    };
    return {
      begin,
      close,
      progress: async (phase: SandboxPhaseValue) => begin(phase, detailFor?.(phase)),
    };
  }

  /** The begin-event message per provisioning step (lookup table, §2.7). */
  private phaseStartMessage(phase: SandboxPhaseValue, detail?: string): string {
    const labels: Record<SandboxPhaseValue, string> = {
      pull: 'sandbox pulling image',
      install: 'sandbox installing dependencies',
      create: 'sandbox creating container',
      start: 'sandbox starting app',
    };
    const label = labels[phase];
    return detail ? `${label} ${detail}…` : `${label}…`;
  }

  /** The begin-event code per provisioning step (lookup table, §2.7) — the
   *  timeline's bring-up sub-step rows classify by code, never by message. */
  private phaseStartCode(phase: SandboxPhaseValue): string {
    const codes: Record<SandboxPhaseValue, string> = {
      pull: EVENT_CODE.SANDBOX_PULL_STARTED,
      install: EVENT_CODE.SANDBOX_INSTALL_STARTED,
      create: EVENT_CODE.SANDBOX_CREATE_STARTED,
      start: EVENT_CODE.SANDBOX_START_STARTED,
    };
    return codes[phase];
  }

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
   * that exits during boot fails loudly as `create_failed`; a deadline
   * that elapses destroys the sandbox and fails as `health_timeout`. When a
   * phase tracker is running it is closed (the `start` step's EventTiming
   * recorded) before both the success return and the failure throws.
   */
  private async awaitHealthy(params: {
    nodeId: string;
    containerName: string;
    baseUrl: string;
    healthPath: string;
    healthTimeoutMs: number;
    tracker?: SandboxPhaseTracker;
    /** the caller's emission target — every awaitHealthy call has its flow ctx */
    flowId: string;
    /** T11: pin failure destroys to this exact row (never a successor's newer row) */
    sandboxId?: string;
  }): Promise<void> {
    const deadline = Date.now() + params.healthTimeoutMs;
    // the throttled probe-failure feed: one coded row per window carrying the
    // last probe's result, so "why isn't the health step passing" (404, wrong
    // path, app bound to localhost) is visible without flooding the feed
    let lastProbeEventAt = 0;
    for (;;) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        await params.tracker?.close();
        await this.emitLifecycle(
          params.flowId,
          params.nodeId,
          `health check timed out: ${params.baseUrl}${params.healthPath} answered ${params.healthTimeoutMs}ms of probes with no 2xx/3xx`,
          { baseUrl: params.baseUrl, healthPath: params.healthPath, healthTimeoutMs: params.healthTimeoutMs },
          { code: EVENT_CODE.SANDBOX_HEALTH_TIMEOUT }
        );
        await this.destroyNodeSandbox(params.nodeId, { reason: 'health check timed out', sandboxId: params.sandboxId });
        throw new SandboxError(
          'health_timeout',
          `sandbox at ${params.baseUrl}${params.healthPath} did not become healthy within ${params.healthTimeoutMs}ms`
        );
      }
      if ((await this.host.status(params.containerName)) !== 'running') {
        await params.tracker?.close();
        await this.emitLifecycle(
          params.flowId,
          params.nodeId,
          `sandbox container ${params.containerName} exited before becoming healthy`,
          { container: params.containerName },
          { code: EVENT_CODE.SANDBOX_BOOT_FAILED }
        );
        await this.destroyNodeSandbox(params.nodeId, { reason: 'container exited during boot', sandboxId: params.sandboxId });
        throw new SandboxError(
          'create_failed',
          `sandbox container ${params.containerName} exited before becoming healthy`
        );
      }
      const probe = await this.probeHealthOnce(params.baseUrl, params.healthPath);
      if (probe.healthy) {
        await params.tracker?.close();
        return;
      }
      const now = Date.now();
      if (now - lastProbeEventAt >= SANDBOX_PROBE_EVENT_MIN_INTERVAL_MS) {
        lastProbeEventAt = now;
        await this.emitLifecycle(
          params.flowId,
          params.nodeId,
          `health probe failed: ${probe.detail}`,
          { baseUrl: params.baseUrl, healthPath: params.healthPath, detail: probe.detail },
          { code: EVENT_CODE.SANDBOX_HEALTH_PROBE_FAILED }
        );
      }
      await this.delay(Math.min(SANDBOX_HEALTH_POLL_MS, remaining));
    }
  }

  /** One health probe: 2xx/3xx (status < 400) counts as healthy; any error does
   *  not. The `detail` is the probe's observable outcome (status line or error
   *  message) — the probe-failure event's "why" field. */
  private async probeHealthOnce(baseUrl: string, healthPath: string): Promise<{ healthy: boolean; detail: string }> {
    try {
      // 5s bounds ONE probe; the overall budget is `healthTimeoutMs` (caller)
      const res = await fetch(`${baseUrl}${healthPath}`, { signal: AbortSignal.timeout(5_000) });
      const healthy = res.status >= 200 && res.status < 400;
      return { healthy, detail: healthy ? `HTTP ${res.status}` : `HTTP ${res.status} at ${healthPath}` };
    } catch (e: unknown) {
      return {
        healthy: false,
        detail: e instanceof Error ? `${e.message} at ${healthPath}` : `unknown probe error at ${healthPath}`,
      };
    }
  }

  /** The single destroy path: destroying → host destroy → done, reason as the error note.
   *  The destroyed lifecycle event is flow-scoped, and `events.flow_id` is an
   *  FK to a flow that may already be gone (the startup sweeper's "flow no
   *  longer exists" path, an in-flight run racing `deleteFlow`) — an emit into
   *  a deleted flow is a P2003 the caller never caused, so the event is skipped
   *  when the flow row no longer exists (the WorktreeRemover precedent). */
  private async destroyRow(row: SandboxRow, reason?: string): Promise<void> {
    const destroyedAt = new Date();
    await this.store.markStatus(row.id, SANDBOX_STATUS.DESTROYING, { destroyedAt });
    await this.host.destroy(row.handle);
    await this.store.markStatus(row.id, SANDBOX_STATUS.DONE, reason === undefined ? undefined : { error: reason });
    // the destroyed event measures the up phase: ready → destroyed, or, when
    // the container never became healthy, provision-start → destroyed
    const upStartIso = row.readyAt !== null ? row.readyAt : row.provisionStartedAt;
    const flowExists = await db.prisma.flow.findUnique({ where: { id: row.flowId }, select: { id: true } });
    if (!flowExists) return;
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

  /**
   * The sandbox lifecycle emit: the activity's data/meta (nodeKey routing;
   * `activityGroup`/`attemptId` on the meta columns) merged with the caller's
   * optional meta — the caller wins on conflicts (only `code` is ever
   * caller-supplied).
   */
  private async emitLifecycle(
    flowId: string,
    nodeId: string | null,
    message: string,
    extra?: Record<string, unknown>,
    meta?: EventMeta
  ): Promise<void> {
    const emission = await this.activity.lifecycle(flowId, nodeId, extra);
    await db.emitEvent(flowId, nodeId, EVENT_KIND.LIFECYCLE, message, emission.data, undefined, {
      ...emission.meta,
      ...meta,
    });
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
