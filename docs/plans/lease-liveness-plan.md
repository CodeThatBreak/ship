# Plan: Lease liveness — stop failing slow provisioning as dead

A self-contained plan for the lease/reconciler false-positive: a node whose
pre-run provisioning (cold worktree + dep setup) legitimately runs longer than
the claim lease gets killed mid-`yarn build` by the reconciler and reported as
"node was left running without an active run". Written to be executed task by
task, in order, by a model with no prior context. Every phase ends with a green
`npm run check` + `npm run build`.

No Prisma schema changes, no migrations, no new dependencies. The durable
progress record rides the artifact channel the verify node already uses.

---

## 0. The issue (what actually happened)

Reproduced trace (local mode, cold start):

| Time | Event | What the code was doing |
| --- | --- | --- |
| 23:19:41 | Flow started → node claimed | claim stamps `lease_until = now() + 180s` ([`nodeTransitions.ts:125`](../../lib/engine/runtime/transitions/nodeTransitions.ts)) |
| 23:19:45 | Cold worktree created → deps setup starts (`yarn install`) | `WorktreeDepSetup.setupFlowWorktree` emits once and touches the lease ([`worktreeDepSetup.ts:53`](../../lib/engine/runtime/worktreeLifecycle/worktreeDepSetup.ts)) — **the last lease extension** |
| 23:20:51 | `yarn build (packages/docs)` starts | same `await runCommand(...)`, still no heartbeat possible |
| ~23:22:41 | The 180s claim lease expires **while `yarn build` is still running** | nothing notices |
| 23:26:23 | ❌ `custom_node: node was left running without an active run` | next reconciler pass: expired lease + no run row (the agent run hasn't started — pre-run provisioning) → [`recoveryDriver.ts:115-118`](../../lib/engine/runtime/reconcile/recoveryDriver.ts) `failOrphanedNode` |
| 23:26:36 | User retries → "worktree reused", deps skipped | the orphaned `yarn build` was **never killed** — it finished and warmed the worktree. The node was declared dead while its work quietly succeeded |

## 1. Root causes (three, compounding)

### 1.1 A designed-in budget contradiction

The dep-setup policy **allows** each setup command to run 10 minutes
(`DEFAULT_SETUP_TIMEOUT_MS = 600_000`,
[`lib/git/depPolicy/constants/index.ts:13`](../../lib/git/depPolicy/constants/index.ts)).
The claim lease is **180 seconds**
([`lib/engine/constants/leases.ts:16`](../../lib/engine/constants/leases.ts)),
and the heartbeat contract — "every loop that owns a running node re-extends
every `NODE_LEASE_HEARTBEAT_MS`" — has no owner inside the setup command: the
dep-setup loop's ownership spans one opaque
`await runCommand(...)` ([`commandStrategy.ts:11`](../../lib/git/worktrees/setup/step/depPolicy/runners/commandStrategy.ts),
[`setupCommand/index.ts:23`](../../lib/git/worktrees/setup/step/setupCommand/index.ts))
that emits nothing until it resolves. **Any setup command longer than ~3
minutes trips the reconciler by design.**

### 1.2 The reconciler reads "no run row" as proof of death

`RecoveryDriver.recoverNode` probes the newest run row; `runRow?.leaseLive`
gates the fast path, and `!runRow` →
`failOrphanedNode('node was left running without an active run')`
([`recoveryDriver.ts:115-118`](../../lib/engine/runtime/reconcile/recoveryDriver.ts),
[`179-181`](../../lib/engine/runtime/reconcile/recoveryDriver.ts)).
But during provisioning a `running` node **legitimately has no run row yet** —
absence of a run row is the normal pre-run state, not evidence of failure. The
only liveness evidence in that phase is the lease itself, and the lease only
moves when something emits (1.1) or an interval fires (1.3).

### 1.3 The system cannot distinguish "stuck" from "slow"

Three different questions are conflated into one signal:

| Question | Existing signal | Gap |
| --- | --- | --- |
| Did the owner process crash? | `lease_until` heartbeat — correct **when heartbeats fire** | conflated with the other two |
| Is the work hung? | the per-command timeout (`runCommand` kills the process group at 10 min) | one giant cliff with no observation before it |
| Is it just slow? | **nothing** | the reconciler has no third category, so slow ⇒ assumed dead |

`runCommand` already captures stdout/stderr chunks into a rolling tail buffer
([`runCommand.ts:58-63`](../../lib/git/worktrees/setup/utils/runCommand.ts)) —
it just never emits them. Output flowing is a real-time, durable "not stuck"
signal that is being thrown away.

Secondary hardening (not the trace's cause, same class): the lease heartbeat
loops swallow every failure silently
([`agentRunner.ts:140-142`](../../lib/engine/harness/agentRunner/agentRunner.ts)
`.catch(() => {})`; `withHeartbeat`
[`withHeartbeat.ts:14`](../../lib/engine/runtime/sandboxes/utils/withHeartbeat.ts)
propagates errors into a discarded void). A transient DB hiccup stops the
heartbeat without a trace and the node dies 180s later looking exactly like a
crash. Also, `withHeartbeat`'s default interval (`15_000`) is a second
hard-coded number unrelated to `NODE_LEASE_HEARTBEAT_MS`.

## 2. Locked design decisions (do not re-decide these)

| Decision | Choice |
| --- | --- |
| Liveness model | **Unchanged in principle**: liveness is lease + persisted state, never in-process handles (engine §9/Invariant 2 as cited in `recoveryDriver.ts`'s header). This plan adds a *second persisted signal* (progress record) — it does not reintroduce pid/handle checks. |
| Failure rule | A `running` node with an expired lease is failed only when **all** available signals agree it is dead: lease expired **and** (for pre-run-provisioning nodes) no progress record within the stuck threshold **and** the phase deadline passed. Any single live signal ⇒ skip this pass. |
| Progress signal for commands | `runCommand` emits throttled progress through the existing `onEvent` seam (which `worktreeDepSetup` already maps to lifecycle events + `touchNode`). No new runtime, no daemon — the emit rides plumbing that exists. |
| Durable phase record | The verify node's precedent, generalized: an artifact carrying `{ phase, deadlineAt, lastProgressAt }` persisted through `NodeSupport.saveArtifact` ([`verifyNode.ts:750-758`](../../lib/engine/nodes/kinds/verify/verifyNode.ts) is the shape to copy). Verify's existing progress artifact stays untouched. |
| Provisioning budget | The phase deadline is derived from the actual work budget (the dep-policy command timeout) plus a margin — never from `NODE_LEASE_SECONDS`. The 180s lease remains the crash detector it is. |
| Stuck threshold | Distinct from both the lease and the phase deadline: progress silence longer than the threshold (with the deadline unexpired) means hung, and the existing command timeout remains the backstop that actually kills a hung process group. |
| Config | Lease/heartbeat numbers become env-tunable through `lib/config.ts` accessors with today's values as fallbacks (AGENTS §1: env values come from `lib/config.ts`). No silent behavior change — same defaults. |
| Heartbeat failures | Logged, never swallowed, and a failed beat retries after a short backoff instead of waiting a full interval. A heartbeat outage must be visible in logs before the reconciler acts on it. |
| Out of scope | Killing an orphaned setup command's process group on `failOrphanedNode` (the reason the retry saw "deps already done" — benign here, but a known behavior, flagged not fixed). Auto-retry of provision-failed nodes. Reconciler cadence changes. |

## 3. Guardrails (read before writing any code)

1. **No new npm dependencies.** No Prisma schema changes, no migrations — the
   phase record is artifact JSON validated by a Zod schema.
2. **No new raw SQL.** The reconciler's progress probe uses Prisma queries.
   Lease stamps stay in the existing containment-listed files
   (`leaseRows.ts`, `worktreeActivity.ts`) — do not add new ones.
3. **Pure layers stay pure.** `worktreeSetup.ts` and `runCommand.ts` take
   callbacks; they must not import `db`/engine modules. Progress flows through
   the `onEvent`/callback seam only.
4. **Class files are pure** (no module-level constants parked in class files).
   New named values go in the owning `constants/` files
   (`lib/engine/constants/leases.ts`, `lib/git/depPolicy/constants/`).
5. Every new service class gets tests; unit tests must not require Docker, a
   live DB or real long-running commands — inject fakes/clocks through
   constructor seams (the `withHeartbeat.test.ts` and `verifyNode.test.ts`
   patterns).
6. After every phase: `npm run typecheck`, `npm run lint`, `npm test`,
   `npm run build` all pass. Fix violations in touched code; flag the rest.
7. Keep diffs focused. Fix-in-touched-code only (AGENTS §2.10); everything
   else goes in the PR description.

## 4. Phases

### Phase 1 — progress signal inside long commands (fixes the trace)

**Task 1.1 — throttled command progress emits.** `runCommand` gains an
optional `onProgress?: (message: string) => void` (or reuses a caller-provided
emit) that fires at most once per `PROGRESS_TICK_MS` (new constant, e.g. 15s —
comfortably inside the lease) while stdout/stderr data flows, carrying a short
sanitized tail line. Silence between chunks emits nothing — a hung process
with no output stays silent, which Phase 2 wants.

**Task 1.2 — wire it through the setup steps.** `SetupCommandStep` and
`CommandStrategy` pass the progress callback into `runCommand`; the existing
`onEvent → lifecycleData → touchNode` chain in `worktreeDepSetup` picks it up
unchanged, so every progress tick now extends the lease.

**Task 1.3 — tests.** A hermetic `runCommand` progress test (inject the tick
interval; use a short real command or a fake child); step tests asserting the
callback reaches `runCommand`.

### Phase 2 — two-signal reconciler rule (fixes the class of bug)

**Task 2.1 — the shared phase-record schema + artifact kind.** A
`RunPhaseProgressSchema` (`{ phase, deadlineAt, lastProgressAt }`) and one
artifact kind, persisted via `NodeSupport.saveArtifact`/`latestArtifact`
(verify's `loadProgress`/`persistProgress` is the template). Written at phase
boundaries (provisioning armed at claim/worktree-ensure start) and refreshed
on progress ticks (cheap: same write cost as the lease stamp).

**Task 2.2 — reconciler consults the record.** In `RecoveryDriver.recoverNode`,
for a `running` node with an expired lease **and no run row**: read the phase
record. If `lastProgressAt` is within the stuck threshold, or `deadlineAt`
hasn't passed, skip this pass (leave alive; optionally emit an info event once
so the UI shows "provisioning still in progress"). Fail through
`failOrphanedNode` only when the record is stale **and** past deadline — or
absent (missing record on a post-run node keeps today's behavior).

**Task 2.3 — arm the record on the build path.** The build node (and the
worktree-ensure path it drives) writes the phase record when provisioning
starts and clears/updates it when the agent run starts (run rows then own
liveness, as today).

**Task 2.4 — tests.** `recoveryDriver.test.ts` extensions: expired lease +
fresh progress record → skipped; expired lease + stale record + elapsed
deadline → failed; expired lease + no record + no run row → failed (unchanged);
the crash-safety and concurrent-pass behaviors stay green.

### Phase 3 — heartbeat failure visibility

**Task 3.1 — stop the silent swallow.** `agentRunner`'s lease interval and
`withHeartbeat` log a heartbeat failure (existing error event/console channel)
and schedule a fast retry (short backoff, e.g. 5s) instead of silently waiting
the full interval. `withHeartbeat`'s default interval becomes
`NODE_LEASE_HEARTBEAT_MS` (the constant), not a second hard-coded `15_000`.

**Task 3.2 — tests.** `withHeartbeat.test.ts` extensions: failing heartbeat →
retry at backoff, log emitted, work result unaffected.

### Phase 4 — config-driven budgets

**Task 4.1 — env-tunable lease numbers.** `lib/config.ts` accessors
(`NODE_LEASE_SECONDS`, `RUN_LEASE_SECONDS`, `NODE_LEASE_HEARTBEAT_MS`) with
today's values as fallbacks; `lib/engine/constants/leases.ts` sources from
them (module stays `server-only`). Grep-verified single source —
`nodeTransitions.ts`, `leaseRows.ts`, `runRows.ts`, `worktreeActivity.ts`,
`agentRunner.ts` keep importing the same names.

**Task 4.2 — the stuck threshold and provisioning margin** join the same
config surface, with defaults derived from the existing budgets.

## 5. Acceptance criteria

- [ ] A cold-start provisioning run whose dep-setup takes 10 minutes completes
      without the reconciler failing the node (the reported trace).
- [ ] A genuinely hung setup command is still killed — by the command timeout
      and/or the stuck threshold — and the node fails with the command's error
      tail, never with "left running without an active run" while work is live.
- [ ] A crashed owner process (no heartbeats, no progress) is still recovered
      by the next reconciler pass at worst ~the stuck threshold later.
- [ ] Heartbeat failures are visible in logs/events.
- [ ] Lease/heartbeat/threshold numbers are env-overridable with unchanged
      defaults; all four `npm run check` gates green.
