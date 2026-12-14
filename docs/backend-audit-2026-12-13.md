# DevFlow backend audit: consolidated report

Date: 2026-12-13
Scope: `lib/**`, `worker/**`, `app/api/**`, `prisma/**` (~930 TS files)
Method: nine parallel read-only subagent audits (engine core, durable runtime/worker, three node-kind groups, API layer, data layer, reliability, code quality). No code was changed and no test suite was run, so this is static analysis; items marked *needs confirmation* depend on runtime behavior or legacy data.

## Verdict

The engine's core invariants are genuinely well built: one transition authority with CAS claims, attempt-fenced terminals, DB-clock leases and waits, an SSRF guard that pins resolved IPs, journaled worktree removal, encrypted secrets, and zero `any`/`@ts-ignore`/`eslint-disable` in the backend. Quality score from the quality audit: **7/10**.

But there are ten systemic gaps that answer the user-facing questions badly: **yes, work can get stuck; yes, errors can escape; and a transient DB error can crash the worker.**

## The 10 systemic issues (deduplicated, most corroborated by 2+ independent audits)

### 1. Unhandled promise rejections can kill the worker

No global `unhandledRejection` handler exists, and several fire-and-forget paths do DB work without a catch:

- `lib/engine/runtime/bgRunner.ts:27-52` — the voided async IIFE's `catch`/`finally` themselves await DB writes.
- `lib/engine/runtime/flowPoller.ts:110-122` — `runTick` has `try/finally` but no `catch`; a transient DB error rejects a `void`ed promise → Node 22 exits.
- `lib/engine/runtime/sandboxes/utils/withHeartbeat.ts:14` — `setInterval(() => void heartbeatLeases(...))` with no `.catch`.
- `lib/engine/harness/streamBuffer.ts:75`, `harness/agentRunner/agentRunner.ts:181-206` (async callbacks typed `void`), `integrations/localAgent/agent.ts:241-245`, `runtime/reconcile/recoveryDriver.ts:208-233`.
- Fix: catch at the tick/IIFE boundary, `.catch` the heartbeat/cancel emits, add a worker-level `unhandledRejection` logger.

### 2. Writer advisory lock can silently go stale

`lib/engine/runtime/locks/processLock.ts:25-79` + `worker/main.ts:59-93`: `held` is just `client !== null`; no `error`/`end` handler, no ping/re-acquire. A half-open lock connection means two workers do time-driven work. Shutdown also releases the lock before draining the poller.

### 3. Job leases are never renewed or fenced

`lib/engine/runtime/jobs/jobQueue.ts:113-134,172-193,214-220`: 120 s lease, no heartbeat, `reclaimExpired` re-dispatches a job whose handler is still running (e.g. `mr_create` runs a commit-fix agent for minutes), and `complete`/`fail`/`requeue` are not fenced on the lease attempt. Result: duplicate agent runs, duplicate pushes, MR-create attempts.

### 4. Dedup keys leak on no-op paths → cancel / MR creation silently disabled

`lib/engine/runtime/jobs/cancelHandler.ts:53-54` returns before `clearDedupKey`; `flowCancelService.ts:38-46` then treats the deduplicated enqueue as "already handled"; `mrCreateHandler.ts:92-94` completes + clears in two statements (crash between them = permanent dedup). `flowFinishService.ts:121-124` already works around this exact bug.

### 5. Attempt-fencing gaps on terminal writes

`nodeTransitions.ts:218` (`apply`/`failFromRunning`) is from-set fenced but not attempt-fenced despite its JSDoc; `publishOutcome` (`nodeTransitions.ts:395`) fences only when the caller passes `attemptId`, and most don't (`nodeDefinition.ts:433`). Consequences in `pipelineNode.ts:163`, `reviewNode.ts:159-165`, `planNode.ts:270-284` (superseded run fails the *new* attempt via `stageError`), `runRows.ts:81-139`.

### 6. Node-scoped state stored by node *type*

Progress/ledger artifacts keyed by `nodeType` (`planStore.ts:27`, `verifyProgressStore.ts:27-33`, `gateProgressStore.ts:28-44`, `resolveFinisher.ts:428`, `reviewNode.ts:278`) and sandbox rows keyed only by `nodeId` (`verifyNode.ts:616-631`). A template with two plan/verify/resolve/review instances can load, overwrite, or approve the *other* instance's state; a superseded run tears down its successor's sandbox.

### 7. Fire-and-forget edge advance / flow start can strand a flow

- `planFinalizer.ts:32-42` approves the plan then `bg(advanceFrom)`; a transient failure permanently strands the chain.
- `sdlcChain.ts:88-89,132-142`: a requeued MR-create job that later succeeds never resumes the edge walk (`flowPoller.ts:79` only completes the job).
- `flowRetryService.ts:118`: plan replay never dispatches `postTerminal`.
- `flowFactory.ts:136-145` + `flowEngine.ts:418`: `void start()` can reject and leave all entry nodes `pending`.

### 8. `pending` nodes are not reconciled → "done" flows that never ran

`reconciler.ts:182` excludes `pending`; the lifecycle authority treats `pending` as non-blocking (`flowLifecycle/constants/flowLifecycle.ts:14,26-32`). A crash between terminal commit and `advanceFrom`, or a manual-entry template, yields a flow marked `done` with zero nodes run. Related: `flowFinishService.ts:76` cannot actually finish a flow whose held node is `approved` (heal pass re-opens it).

### 9. No loop-iteration cap

`loopJoin.ts:33` + `stageRunner.ts:82-97`: a loop edge whose condition stays truthy re-runs forever (agent spend, no terminal state).

### 10. DB contention and missing guards

- Pool queries issued *inside* open transactions (`flowFactory`, `hookStore.ensureForNode`, `nodeConfig.ts:76-79`) → with pg's default pool of 10, transactions can deadlock on `maxWait`.
- No statement/connection timeout on Prisma (`db/prismaClient.ts:26-31`); Prisma defaults (2 s maxWait / 5 s tx timeout) can abort large flow creation/deletion.
- Missing indexes: `jobs.flow_id`, `nodes(status, wait_until)`, `flows(updated_at)`; `jobs` never pruned; `runs.run_ref` not unique though treated as identity; hooks lack unique `(flow_id,node_key)`/`template_id`.
- Flow deletion leaves `jobs` rows that later abort the sweep (FK violation on events).
- Migration `20261115152001_template_graph_map` is destructive with no backfill; `20261123000000_remove_child_flows` mixes autocommit deletes with explicit `BEGIN/COMMIT`, so a failure leaves the DB half-migrated.
- `planStepStore.syncFromPlan` (`planStepStore.ts:35-105`) is a multi-row write without a transaction.

## Node-kind highlights (worst per kind)

| Kind | Worst findings |
|---|---|
| **plan** | `planNode.ts:270-284` superseded run escapes into `stageError`; plan artifact persisted *before* terminal (`planContract.ts:223-239`); reply-only turn drops the agent's reply (`planNode.ts:150-169`); `reply` required in schema though a default constant exists. |
| **build** | `buildNode.ts:318-323` first-turn check reads the post-claim status (always "not first turn"); `buildNode.ts:252-259` no-agent fallback drops `branchName` → fix can push to the wrong branch; `sdlcChain.ts:184-208` commit-fix handback restores a SUCCESS terminal even when the fix run threw. |
| **review** | `reviewNode.ts:280-281` `max_comments` applied before dedupe; `reviewNode.ts:319-342` one invalid inline comment blocks all later comments across retries. |
| **verify** | `verifyNode.ts:379-387` an elapsed timeout deadline is never cleared → the node is permanently unretryable despite the "Retry" message; `verifyCommandRunner.ts:129-144` stale `$DEVFLOW_OUTPUT` can fabricate a pass; `docker restart` exit code ignored. |
| **pipeline** | `gateWaitLoop.ts:89-92` + `pipelineNode.ts:163` unfenced terminal; `gateWaitLoop.ts:128-131` fix grace lasts one poll → same pipeline re-fixed and budget burned; progress has no episode identity; deadline skipped after starting a fix. |
| **resolve** | `resolveContract.ts:78-96` caps the presented comments but the contract still demands a decision for **all** ids → unsatisfiable on large MRs; `resolveEffects.ts:85-88` retries non-idempotent POST replies (duplicate comments). |
| **mergeRequest** | `mergeRequestService.ts:77-83` classifies `failed to push some refs` as a repairable hook rejection → the commit-fix agent runs on auth/network failures. |
| **http** | `httpNode.ts:128-133` loads *all* secrets into an unrestricted resolver (any template can exfiltrate them to an allowlisted host); `ssrfGuard.ts:106-112` overall deadline is dead code (`Math.max(1, …)`), and timeout is a per-hop socket idle timeout → slow-drip hang. |
| **script** | Uncapped output (`scriptNode.ts:153-158`); temp file leak on launch failure; misleading timeout text when the default applies. |
| **decision** | Output contract compiled from the catalog def, not merged instance config (`decisionNode.ts:120`) → instance `pass` fields silently stripped; `chooseBranch` CAS result ignored (`decisionNode.ts:145`). |
| **agent** | First chat turn misclassified as refine (`agentRunNode.ts:191-194`) — same root cause as build. |
| **start** | Invalid contract silently treated as "no contract" (`startNode.ts:57`); `recover()` violates the documented ABI (currently unreachable). |

## API layer

- `app/api/templates/[id]/preview/route.ts:9` — missing `await` on an async check → the 404 branch is dead code.
- `app/api/repos/test-setup/route.ts:37-66` — client disconnect can cause an unhandled rejection (`controller.close()` in `finally` on a cancelled stream), and the probe keeps running with no abort.
- `lib/composition/container.ts:46-59` — returns store *classes*, not instances; unused dead composition root.
- Unvalidated `as` casts at boundaries: `templates/[id]/route.ts:29-44`, `tasks/materialize/route.ts:15-24`, `templates/[id]/validate/route.ts:12-16`.
- `lib/comments/commentService.ts:36-54` parses persisted JSON with `JSON.parse … as` and `??` fallbacks instead of a Zod row mapper.
- `templateStore.ts:547` removes the webhook hook *before* the delete transaction → a failed delete silently breaks the webhook.
- Webhook deliveries without `X-Gitlab-Event-UUID` bypass the job journal (`webhooks/gitlab/route.ts:43-47`).

## Reliability

- Cloud agent runs have **no deadline** (`cursorSdk.ts:270-281`) while the lease heartbeat keeps the node alive → a wedged run pins the node forever; local runs are bounded, cloud runs are not. The local-agent *start* handshake is also unbounded (`localAgentHost.ts:71-106`).
- `GitCommandError` drops the process exit code (`gitCommandError.ts:16-28`) → `push.autoSetupRemote` is never set.
- Timeout kills only send SIGTERM with no SIGKILL escalation (`worktrees/setup/utils/runCommand.ts`).
- `agentRunner.ts:153-155` swallows heartbeat failures silently; usage-capture errors are only `console.error`.
- Jira search hard-caps at 50 with no pagination or truncation signal (`tasks/providers/jira.ts:316-343`).

## Code quality / architecture

Strengths: no `any` outside a lint probe, no `@ts-ignore`/suppression, no non-null assertions, no skipped tests, 351 test files for 674 backend source files, and 14 source-scanning architecture tests.

Debt:

- `TemplateStore` is a 1247-line, 45-method god class (`templateStore.ts:44`); `TemplateSeeder.seed()` is a 731-line method.
- `nodeSharedExports.ts` is a barrel imported by 76 non-test modules, violating the repo's own no-barrel rule.
- The enqueue→claim→dispatch→complete envelope is duplicated in 6 places, including two API routes.
- Four parallel status vocabularies (`constants/flow.ts`, `db/constants/rowStatuses.ts`, `engine/constants/vocabulary.ts`, `nodeStatus.ts`) with raw literals still used in the reconciler and pipeline.
- Dead/legacy modules kept alive only by their own tests (`migrateLegacyNodeTrigger`, `migratePromptVars`), dead exports, one runtime import cycle (`templateRenderer ↔ templateComposer`), and several store services with no tests (`EventStore`, `SettingsStore`, `MessageStore`, `RepoStore`, `CommentService`).

## Recommended fix order

1. **Worker resilience** (small diff, biggest payoff): catch in `runTick`, `.catch` every fire-and-forget emit/heartbeat, add `unhandledRejection` handling.
2. **Lease/dedup/fencing correctness**: heartbeat job leases, fence `complete`/`fail`, always clear dedup keys, attempt-fence every terminal.
3. **Lock monitoring**: error/end handlers, periodic validation, drain before release.
4. **Stranded-flow recovery**: journal edge advance, reconcile `pending`, loop cap, fix `finish` for `approved`.
5. **Node-scoped state**: key artifacts/sandbox/progress by node id (+ attempt).
6. **Kind-specific bugs**: verify retry deadline, build first turn, resolve comment cap, pipeline fix grace, review dedupe order.
7. **Data layer**: indexes, transaction timeouts, pool-in-transaction fixes, job retention, migration cleanup.
8. **Quality refactors**: split TemplateStore/Seeder, kill the barrel, one job-dispatch envelope, one vocabulary source.

## Verified good (highlights)

- Transition authority: single writer, from-set fenced CAS, attempt-fenced terminals, terminal output in the same statement, flow re-open in the same transaction.
- Job claim is atomic (`FOR UPDATE SKIP LOCKED` + status fence) with bounded attempts and exponential backoff.
- Durable waits survive restart via `nodes.wait_until` on DB time.
- SSRF guard: scheme/host allowlist, every DNS answer validated, pinned IP, per-redirect re-validation, 5 MB cap.
- Worktree removal is journaled, containment-gated, and crash-safe.
- Hook verification uses standardwebhooks or constant-time shared secret with a replay window.
- Secret storage is AES-256-GCM with UI masking.
- Git subprocesses are timeout-bounded and secret-redacted.
- Raw SQL is contained and parameterized (no injection found).
