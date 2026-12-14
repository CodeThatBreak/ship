import 'server-only';

import type { z } from 'zod';
import { db } from '../../../db/app';
import type { Database, QueryExecutor } from '../../../db/database';
import { ConflictError } from '../../../errors';
import { NODE_STATUS, type EngineNodeStatus } from '../../constants/nodeStatus';
import { NODE_TERMINAL_STATUSES } from './constants/statusSets';
import { NODE_LEASE_SECONDS } from '../../constants/leases';
import { NodeAttemptRegistry } from '../nodeAttemptRegistry';
import { ContractPipeline } from '../contractPipeline';
import { RUN_STATUS } from '../../constants/vocabulary';
import { isClaimKey, resolveToStatus, sqlMarks } from './utils/transitionLookup';
import { supersededOrConflict } from './utils/supersededOrConflict';
import { RunSupersededError } from '../../errors/runSupersededError';
import { generateCapabilityToken } from './utils/capabilityToken';
import { TRANSITION_TABLE } from './constants/transitionTable';
import type { NodeOutcome, TransitionKey, TransitionRecord, TriggerClaim } from './types/transitions';
import type { OutcomeContractSource } from './types/contractSource';
import { FlowLifecycleAuthority } from '../flowLifecycle/flowLifecycleAuthority';
import { QUIESCENCE_BLOCKING_NODE_STATUSES } from '../flowLifecycle/constants/flowLifecycle';
import type { TransitionEvents } from './transitionEvents';

/**
 * TransitionAuthority — the ONLY writer of `nodes.status` and `attempt_id`
 * (Invariant 1). Every write resolves a row in the declared transition table
 * first (`constants/transitionTable.ts`, target-architecture §2) and is a
 * single conditional `UPDATE … WHERE status IN (from-set)` — attempt-fenced
 * on every later write, the terminal carrying the validated `output` in the
 * same statement. The CAS UPDATEs are the sanctioned raw-SQL exception (the
 * orm-migration containment list: from-set + `NOT EXISTS` fencing has no
 * Prisma query-API equivalent) and sit on Task 12's lint allowlist.
 *
 * The `NodeSupport.claim`/`NodeStore.claim` duplicates collapsed into this
 * class; `NodeSupport` keeps only thin delegates over it plus its
 * artifact/run/message helpers.
 *
 * Step timing (this class is ALSO the only writer of `nodes.started_at` /
 * `nodes.finished_at`): a claim stamps `started_at` on the DB-server clock,
 * a transition into a terminal status (done/approved/failed/skipped —
 * `NODE_TERMINAL_STATUSES`) stamps `finished_at`. A waiting/approval pause
 * stamps nothing — the resume claim re-stamps `started_at`, so the pair
 * always measures the LAST attempt leg, never a paused wall clock.
 *
 * Must never: write a status outside a declared from→to pair, write
 * `attempt_id` outside `claim`, skip the in-memory transition log (the test
 * helper asserts every recorded entry is declared), emit free-string event
 * kinds (announcements go through {@link TransitionEvents}), or leave a
 * terminal flow holding a blocking node — every write whose `to` status is in
 * `QUIESCENCE_BLOCKING_NODE_STATUSES` (running / waiting / awaiting_approval /
 * approved / failed) re-opens the flow to `active` on the SAME client as the
 * CAS (INV-F3, flow-lifecycle plan §1.2): the caller's open transaction when
 * one was passed, else one transaction wrapping the node CAS and the re-open.
 * The re-open is silent (no event, no recursion) and a no-op on an active
 * flow — {@link FlowLifecycleAuthority.reopenIfTerminal}.
 *
 * Construction: `lib/composition` (decision Q9) — one instance per module
 * graph, every part stateless or DB-fenced, so instances can never disagree.
 */
export class TransitionAuthority {
  private readonly log: TransitionRecord[] = [];
  /** The bound def resolver (step 04's contract seam) — composition binds it. */
  private defs: OutcomeContractSource | null = null;

  constructor(
    private readonly attempts: NodeAttemptRegistry,
    private readonly events: TransitionEvents,
    private readonly contracts?: ContractPipeline,
    /** The flow re-open door (§1.2); injected by the composition root. Unbound
     * direct constructions (tests) default to an instance over the same db —
     * the re-open is a no-op on an active flow. */
    private readonly lifecycle: FlowLifecycleAuthority = new FlowLifecycleAuthority(),
    private readonly database: Database = db
  ) {}

  /**
   * Bind the def resolver the contract seam validates through (step 04):
   * called once by the FlowEngine at construction — the authority must not
   * know how defs hydrate. Unbound (pre-composition direct constructions),
   * the terminal writes skip contract validation.
   */
  bindOutcomeContracts(defs: OutcomeContractSource): void {
    this.defs = defs;
  }

  /** The applied-transition log (tests assert every entry is declared). */
  records(flowId?: string): readonly TransitionRecord[] {
    return flowId ? this.log.filter(r => r.flowId === flowId) : this.log;
  }

  /** Drop the log (test isolation between flows). */
  clearRecords(): void {
    this.log.length = 0;
  }

  /**
   * Claim a node for a run (Invariant 7 — the attempt-fenced CAS: from-set
   * guard, attempt stamp and lease stamp in ONE conditional UPDATE, so a
   * loser can never half-claim): `running` guarded by the key's from-set,
   * stamping a fresh attempt token (marks the registry for reconcile).
   * Leaves `waiting` (wait_until cleared); stamps the durable lease
   * (`lease_until = now() + NODE_LEASE_SECONDS`, DB-server time — the
   * clock-skew rule). Throws {@link ConflictError} outside the from-set.
   *
   * Re-open form (INV-F3, §1.2): in-tx — claim carries no caller-owned tx
   * today, so the CAS and the flow re-open land in ONE transaction.
   */
  async claim(
    flowId: string,
    nodeKey: string,
    key: TransitionKey
  ): Promise<{ attemptId: string; nodeId: string; apiToken: string }> {
    const row = TRANSITION_TABLE[key];
    const attemptId = this.database.uid('att_');
    // step 08: the attempt and its capability token are born together (Invariant 10).
    const apiToken = generateCapabilityToken();
    const claimed = await this.database.transaction(async tx => {
      const hit = (
        await tx.$queryRawUnsafe<{ id: string }[]>(
          `UPDATE nodes SET status=$1, attempt_id=$2, wait_until=NULL,
         lease_until = now() + make_interval(secs => $3), started_at = now(), updated_at=$4
       WHERE flow_id=$5 AND node_key=$6 AND status IN (${sqlMarks(row.from, 7)})
       RETURNING id`,
          NODE_STATUS.RUNNING,
          attemptId,
          NODE_LEASE_SECONDS,
          this.database.now(),
          flowId,
          nodeKey,
          ...row.from
        )
      )[0];
      if (!hit) {
        throw new ConflictError(`Node ${nodeKey} is not in ${row.from.join('/')}`);
      }
      this.attempts.mark(hit.id, attemptId, apiToken);
      // INV-F3: the claim's `running` re-opens a terminal flow in the same tx
      await this.lifecycle.reopenIfTerminal(flowId, tx);
      return hit;
    });
    this.record(flowId, nodeKey, key, NODE_STATUS.RUNNING, attemptId);
    return { attemptId, nodeId: claimed.id, apiToken };
  }

  /**
   * The atomic trigger claim (Invariant 11 — claim or lose, never queue) with
   * the chain in-flight guard folded into the SAME conditional UPDATE: a
   * post-MR chain trigger loses atomically when a sibling stage runs; a lost
   * claim never throws — the holder's state returns so the TriggerGateway
   * emits the typed skip event.
   */
  async claimTrigger(
    flowId: string,
    nodeKey: string,
    key: TransitionKey,
    opts: { chainKeys?: readonly string[] } = {}
  ): Promise<TriggerClaim> {
    const row = TRANSITION_TABLE[key];
    const chainKeys = opts.chainKeys ?? [];
    // guard excludes the target (itself a chain key); old chainBusy predicate: running siblings only
    const chainGuard = chainKeys.length
      ? ` AND NOT EXISTS (SELECT 1 FROM nodes c WHERE c.flow_id=$5 AND c.node_key <> $6
           AND c.status='${NODE_STATUS.RUNNING}' AND c.node_key IN (${chainKeys.map((_, i) => `$${7 + i}`).join(', ')}))`
      : '';
    const attemptId = this.database.uid('att_');
    const apiToken = generateCapabilityToken(); // step 08: paired capability token
    // Re-open form (INV-F3, §1.2): in-tx — the CAS and the flow re-open land
    // in ONE transaction; a lost claim returns null out of it (nothing to roll back).
    const claimed = await this.database.transaction(async tx => {
      const hit = (
        await tx.$queryRawUnsafe<{ id: string }[]>(
          `UPDATE nodes SET status=$1, attempt_id=$2, wait_until=NULL,
         lease_until = now() + make_interval(secs => $3), started_at = now(), updated_at=$4
       WHERE flow_id=$5 AND node_key=$6${chainGuard}
         AND status IN (${sqlMarks(row.from, 7 + chainKeys.length)})
       RETURNING id`,
          NODE_STATUS.RUNNING,
          attemptId,
          NODE_LEASE_SECONDS,
          this.database.now(),
          flowId,
          nodeKey,
          ...chainKeys,
          ...row.from
        )
      )[0];
      if (!hit) return null;
      this.attempts.mark(hit.id, attemptId, apiToken);
      // INV-F3: the claim's `running` re-opens a terminal flow in the same tx
      await this.lifecycle.reopenIfTerminal(flowId, tx);
      return hit;
    });
    if (!claimed) {
      const holder = await this.database.prisma.node.findFirst({
        where: { flowId, nodeKey },
        select: { status: true, attemptId: true },
      });
      return { claimed: false, status: holder?.status ?? null, holderAttemptId: holder?.attemptId ?? null };
    }
    this.record(flowId, nodeKey, key, NODE_STATUS.RUNNING, attemptId);
    return { claimed: true, attemptId, nodeId: claimed.id, apiToken };
  }

  /**
   * Apply a keyed transition by (flow, nodeKey) (Invariant 7 — CAS: from-set
   * guard + attempt clear in ONE conditional UPDATE, attempt-fenced when the
   * caller passes its held token via `opts.attemptId` — T05): guarded by the
   * row's from-set (and the token when held), clearing `attempt_id` (never
   * targets `running` — claims do). Returns false when the from-set missed
   * (fire-and-forget callers tolerate the race; loud callers use
   * {@link applyOrThrow}); a fenced token mismatch throws
   * {@link RunSupersededError}.
   * `tx` joins the UPDATE and its announcement into a caller's open
   * transaction (Invariant 7 — the hold batch's writes land in ONE
   * transaction).
   *
   * Re-open form (INV-F3, §1.2): in-tx — the caller's open tx when one was
   * passed, else ONE transaction wrapping the CAS and the re-open (apply is
   * the hot path). A non-blocking `to` (`pending`/`done`/`skipped`) keeps the
   * plain single-statement path — there is no re-open to pair with.
   */
  async apply(
    flowId: string,
    nodeKey: string,
    key: TransitionKey,
    opts: {
      toStatus?: EngineNodeStatus;
      patch?: Record<string, unknown>;
      detail?: string;
      tx?: QueryExecutor;
      /** The caller's held attempt token (T05): when present the CAS also
       *  requires `attempt_id = attemptId`, and a token mismatch throws
       *  `RunSupersededError` instead of returning false — a superseded run
       *  must never move its successor. Absent = the legacy from-set-only
       *  fence, reserved for reconciler/user writes that hold no token. */
      attemptId?: string | null;
    } = {}
  ): Promise<boolean> {
    const to = resolveToStatus(key, opts.toStatus);
    if (isClaimKey(key)) {
      throw new Error(`transition "${key}" targets running. Claim it instead`);
    }
    const row = TRANSITION_TABLE[key];
    const attemptId = opts.attemptId ?? null;
    const patchEntries = Object.entries(opts.patch ?? {});
    // leaving a state releases its liveness/wait markers: a terminal (or any
    // non-claim) transition clears the node lease, and wait_until goes with
    // it unless the transition itself arms a new wait (armWait patches it)
    const clearsWaitUntil = !patchEntries.some(([column]) => column === 'wait_until');
    // step timing: only a TERMINAL `to` stamps `finished_at` (DB-server clock
    // — a waiting/approval pause leaves the leg open for its resume claim)
    const stampsFinish = NODE_TERMINAL_STATUSES.includes(to);
    const sets =
      `status=$1, attempt_id=NULL, lease_until=NULL, updated_at=$2` +
      (stampsFinish ? `, finished_at = now()` : '') +
      (clearsWaitUntil ? `, wait_until=NULL` : '') +
      (patchEntries.length ? `, ${patchEntries.map((e, i) => `${e[0]}=$${i + 3}`).join(', ')}` : '');
    const params: unknown[] = [
      to,
      this.database.now(),
      ...patchEntries.map(e => e[1]),
      ...(attemptId ? [attemptId] : []),
      flowId,
      nodeKey,
      ...row.from,
    ];
    // 1-based param indexes: $1=to, $2=now, $3..=patch, then attempt, then
    // flow_id/node_key, then the from-set marks.
    const flowIdx = 3 + patchEntries.length + (attemptId ? 1 : 0);
    const attemptGuard = attemptId ? ` AND attempt_id=$${flowIdx - 1}` : '';
    const casAndReopen = async (client: QueryExecutor): Promise<{ id: string } | null> => {
      const hit = (
        await client.$queryRawUnsafe<{ id: string }[]>(
          `UPDATE nodes SET ${sets}
       WHERE flow_id=$${flowIdx} AND node_key=$${flowIdx + 1}${attemptGuard} AND status IN (${sqlMarks(row.from, flowIdx + 2)})
       RETURNING id`,
          ...params
        )
      )[0];
      // INV-F3: a blocking `to` re-opens a terminal flow on the SAME client
      if (hit && QUIESCENCE_BLOCKING_NODE_STATUSES.includes(to)) {
        await this.lifecycle.reopenIfTerminal(flowId, client);
      }
      return hit ?? null;
    };
    // the raw CAS runs on the caller's tx when one is open (Invariant 7)
    const applied = opts.tx
      ? await casAndReopen(opts.tx)
      : QUIESCENCE_BLOCKING_NODE_STATUSES.includes(to)
        ? await this.database.transaction(casAndReopen)
        : await casAndReopen(this.database.prisma);
    if (!applied) {
      if (attemptId) {
        // fenced miss: token mismatch ⇒ superseded (typed, handled quietly by
        // BgRunner/StageRunner); token intact but status outside the from-set
        // ⇒ the legacy false return.
        const current = await (opts.tx ?? this.database.prisma).node.findFirst({
          where: { flowId, nodeKey },
          select: { id: true, attemptId: true, status: true },
        });
        if (!current || current.attemptId !== attemptId) {
          throw new RunSupersededError(
            current?.id ?? nodeKey,
            current?.status ?? 'unknown',
            attemptId
          );
        }
      }
      return false;
    }
    this.attempts.clear(applied.id, attemptId);
    const record = this.record(flowId, nodeKey, key, to, attemptId ?? undefined);
    await this.events.announcedTransition(record, opts.detail, opts.tx);
    return true;
  }

  /** {@link apply} for callers whose contract says the from-set MUST hold. */
  async applyOrThrow(
    flowId: string,
    nodeKey: string,
    key: TransitionKey,
    opts: {
      toStatus?: EngineNodeStatus;
      patch?: Record<string, unknown>;
      detail?: string;
      attemptId?: string | null;
    } = {}
  ): Promise<void> {
    const applied = await this.apply(flowId, nodeKey, key, opts);
    if (!applied) {
      const row = TRANSITION_TABLE[key];
      throw new ConflictError(`Node ${nodeKey} is not in ${row.from.join('/')}`);
    }
  }

  /**
   * Attempt-fenced transition by node id (Invariants 7/11 — fences on the
   * attempt token AND the from-set, so a superseded attempt never reverts a
   * newer one; a chat turn's revert to its pre-claim status, plan retry
   * reverts). Throws {@link RunSupersededError} when the attempt token no
   * longer matches, {@link ConflictError} when the status left the from-set.
   * `tx` joins the UPDATE into a caller's open transaction (Invariant 7 —
   * the hold batch's writes land in ONE transaction).
   *
   * Re-open form (INV-F3, §1.2): in-tx — the caller's open tx when one was
   * passed, else ONE transaction wrapping the CAS and the re-open (the chat
   * revert / input-wait hot path). A non-blocking `to` keeps the plain
   * single-statement path.
   */
  async transitionFenced(params: {
    flowId: string;
    nodeKey: string;
    nodeId: string;
    attemptId: string;
    key: TransitionKey;
    toStatus?: EngineNodeStatus;
    patch?: Record<string, unknown>;
    tx?: QueryExecutor;
  }): Promise<void> {
    const to = resolveToStatus(params.key, params.toStatus);
    const row = TRANSITION_TABLE[params.key];
    const patchEntries = Object.entries(params.patch ?? {});
    // step timing: only a TERMINAL `to` stamps `finished_at` (same rule as
    // {@link apply} — a pause leaves the leg open for its resume claim)
    const stampsFinish = NODE_TERMINAL_STATUSES.includes(to);
    const sets =
      `status=$1, attempt_id=NULL, lease_until=NULL, wait_until=NULL, updated_at=$2` +
      (stampsFinish ? `, finished_at = now()` : '') +
      (patchEntries.length ? `, ${patchEntries.map((e, i) => `${e[0]}=$${i + 3}`).join(', ')}` : '');
    const values: unknown[] = [to, this.database.now(), ...patchEntries.map(e => e[1])];
    const attemptIdx = values.length + 1;
    const idIdx = values.length + 2;
    values.push(params.attemptId, params.nodeId, ...row.from);
    const casAndReopen = async (client: QueryExecutor): Promise<number> => {
      const changes = await client.$executeRawUnsafe(
        `UPDATE nodes SET ${sets}
       WHERE id=$${idIdx} AND attempt_id=$${attemptIdx} AND status IN (${sqlMarks(row.from, idIdx + 1)})`,
        ...values
      );
      // INV-F3: a blocking `to` re-opens a terminal flow on the SAME client
      if (changes === 1 && QUIESCENCE_BLOCKING_NODE_STATUSES.includes(to)) {
        await this.lifecycle.reopenIfTerminal(params.flowId, client);
      }
      return changes;
    };
    const changes = params.tx
      ? await casAndReopen(params.tx)
      : QUIESCENCE_BLOCKING_NODE_STATUSES.includes(to)
        ? await this.database.transaction(casAndReopen)
        : await casAndReopen(this.database.prisma);
    if (changes !== 1) {
      await supersededOrConflict(this.database, params.nodeId, params.attemptId, row.from, params.nodeKey);
    }
    this.attempts.clear(params.nodeId, params.attemptId);
    this.record(params.flowId, params.nodeKey, params.key, to);
  }

  /**
   * THE terminal door for a finished run (Invariants 7/11 — the terminal CAS:
   * status + validated output land in ONE attempt-fenced UPDATE inside the
   * caller's completion transaction): validate the outcome against the node's
   * declared output contract (step 04 — a violation throws
   * {@link OutputContractError}, mapped by the caller to a failed node +
   * typed event), then write status + output + agent cursor in ONE
   * conditional `UPDATE` — attempt-fenced when the run holds a token,
   * from-set fenced otherwise. The unfenced form is reconciler-only (T05):
   * node code always passes its held attempt token (see
   * `NodeDefinition.applyOutcome`'s default fence).
   *
   * `outputSchema` is the run-scoped contract a config-overridden run
   * compiled from its effective merged config: the authority must re-check
   * the SAME contract the run validated against (prompt, shaping, and
   * persistence all rode it) — the def-resolved catalog schema is the
   * fallback for kinds whose contract is not config-derived.
   *
   * Re-open form (INV-F3, §1.2): the caller's completion transaction when one
   * is open; a blocking terminal with no caller tx lands in ONE transaction.
   */
  async publishOutcome(params: {
    flowId: string;
    nodeKey: string;
    nodeId: string;
    attemptId?: string | null;
    outcome: NodeOutcome;
    tx?: QueryExecutor;
    outputSchema?: z.ZodType<Record<string, unknown>>;
  }): Promise<void> {
    const to = resolveToStatus('outcome', params.outcome.status);
    const row = TRANSITION_TABLE.outcome;
    if (this.contracts && this.defs) {
      const def = await this.defs.defOf(params.flowId, params.nodeKey);
      if (def) {
        this.contracts.validateTerminalOutput(def, to, params.outcome.output, params.outputSchema);
      }
    }
    const agentId = params.outcome.agentId ?? null;
    const blocking = QUIESCENCE_BLOCKING_NODE_STATUSES.includes(to);
    // step timing: a terminal outcome (done/approved/failed/skipped) stamps
    // `finished_at` on the DB-server clock, in the SAME statement as the
    // status write (Invariant 7 — the terminal batch stays atomic)
    const stampsFinish = NODE_TERMINAL_STATUSES.includes(to);
    const casOn = (client: QueryExecutor): Promise<number> =>
      client.$executeRawUnsafe(
        `UPDATE nodes SET status=$1, attempt_id=NULL, lease_until=NULL, output=$2::jsonb, agent_id=$3${
          stampsFinish ? ', finished_at = now()' : ''
        }, updated_at=$4
       WHERE id=$5${params.attemptId ? ` AND attempt_id=$6` : ''} AND status IN (${sqlMarks(row.from, params.attemptId ? 7 : 6)})`,
        ...([
          to,
          JSON.stringify(params.outcome.output),
          agentId,
          this.database.now(),
          params.nodeId,
          ...(params.attemptId ? [params.attemptId] : []),
          ...row.from,
        ] as unknown[])
      );
    // the raw CAS runs on the caller's tx when one is open (Invariant 7 — the
    // terminal write joins the completion transaction)
    const client = params.tx ?? this.database.prisma;
    // Re-open form (INV-F3, §1.2): the caller's completion transaction when
    // one is open; a blocking terminal (`awaiting_approval`/`failed` — `done`
    // is NOT blocking) with no caller tx lands the CAS + token clear + reopen
    // in ONE transaction (in-tx form). A `done` terminal keeps the plain path.
    let changes: number;
    if (params.tx || !blocking) {
      changes = await casOn(client);
      if (changes === 1) {
        if (blocking) await this.lifecycle.reopenIfTerminal(params.flowId, client);
        await this.clearRunTokens(params.nodeId, client, params.attemptId);
      }
    } else {
      changes = await this.database.transaction(async tx => {
        const landed = await casOn(tx);
        if (landed === 1) {
          await this.lifecycle.reopenIfTerminal(params.flowId, tx);
          await this.clearRunTokens(params.nodeId, tx, params.attemptId);
        }
        return landed;
      });
    }
    if (changes !== 1) {
      if (params.attemptId) {
        await supersededOrConflict(this.database, params.nodeId, params.attemptId, row.from, params.nodeKey);
      }
      throw new ConflictError(`Node ${params.nodeKey} is not in ${row.from.join('/')}`);
    }
    this.attempts.clear(params.nodeId, params.attemptId);
    this.record(params.flowId, params.nodeKey, 'outcome', to);
  }

  /**
   * Fail a node whose fire-and-forget run errored (`bg` catch / stage catch):
   * the declared `stageError` transition (`running → failed`, attempt
   * cleared). `stageError` stays a declared transition (T05 decision) but is
   * only ever fired attempt-fenced from node code: pass the run's held token
   * and a superseded attempt's late failure throws
   * {@link RunSupersededError} (handled quietly by BgRunner/StageRunner)
   * instead of failing the successor. With no token the write is from-set
   * fenced only — reserved for callers that hold no attempt. Silent when the
   * node already moved on under the SAME attempt (the caller's error event
   * carries the failure detail).
   */
  async failFromRunning(flowId: string, nodeKey: string, attemptId?: string | null): Promise<void> {
    await this.apply(flowId, nodeKey, 'stageError', attemptId ? { attemptId } : {});
  }

  /** Step 08: the attempt's capability token dies with the terminal — same
   *  client/tx as the status write, so a crash can't leave a live token behind.
   *  Scoped to the publishing attempt (T05): a successor's run rows keep
   *  their tokens. */
  private async clearRunTokens(
    nodeId: string,
    client: QueryExecutor,
    attemptId?: string | null
  ): Promise<void> {
    await client.run.updateMany({
      where: { nodeId, status: RUN_STATUS.RUNNING, ...(attemptId ? { attemptId } : {}) },
      data: { apiToken: null, updatedAt: this.database.now() },
    });
  }

  private record(
    flowId: string,
    nodeKey: string,
    key: TransitionKey,
    to: EngineNodeStatus,
    attemptId?: string
  ): TransitionRecord {
    const entry: TransitionRecord = {
      flowId,
      nodeKey,
      key,
      to,
      actor: TRANSITION_TABLE[key].actor,
      attemptId,
      at: Date.now(),
    };
    this.log.push(entry);
    return entry;
  }
}
