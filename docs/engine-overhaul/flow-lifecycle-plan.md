# Flow lifecycle plan — flow completion, re-open, and the template edit lock

Two coupled defects, one plan:

1. **Flows never complete.** `flows.status` is written `active` at creation and
   nothing ever writes a terminal value. The `FlowStatus` PG enum already carries
   `done`/`failed`/`skipped`; they are dead vocabulary. Everything downstream
   keys on `active` — the worktree sweeper never reaps, the poller scans every
   flow with an MR forever, the reconciler walks every flow every tick, the
   Flows list "Finished" view is permanently empty.
2. **Templates with flow history are permanently locked.** `TemplateStore.update`
   refuses graph replacement while any flow on the template is `active`
   (`assertNotRunning`). Because flows are `active` forever, one flow run locks
   the template's graph for good — and the editor Save always sends the full
   `nodes`+`edges` payload, so even a label tweak trips the 409. The lock mostly
   guards a hazard that flow graph snapshots already eliminated; its one real
   subject (legacy rows without a snapshot) is backfillable.

## Current code (verified anchors)

- `prisma/schema.prisma` (lines 20–27): `enum FlowStatus { active done failed skipped }`
  — `Flow.status @default(active)` (line 165). No migration is needed for the core fix.
- `lib/engine/runtime/flowFactory.ts` (line 119): `status: 'active'` at creation —
  the raw string, not the constant.
- `lib/engine/templates/templateStore/templateStore.ts`:
  - `assertNotRunning` (lines 596–600): counts `flow.count({ templateId, status:
    FLOW_STATUS.ACTIVE })`, throws `ConflictError`. Called from `update()` (line 460)
    only when `nodes`+`edges` are present in the patch.
  - `delete()` (lines 541–545): refuses while ANY flow row references the template
    (regardless of status) — the FK is Restrict.
  - `graphForFlow` (lines 85–103): snapshot-first (`flows.template_graph`), with a
    legacy fallback to the LIVE template when the snapshot is missing. This
    fallback is the only real coupling a running flow has to template structure.
- `components/builder/editor/hooks/useEditorSave.ts` (lines 75–92): Save always
  PATCHes the full graph (`nodes` + `edges`), so every edit is "structural" to the
  server even when only a label changed.
- `lib/engine/runtime/flowPoller.ts`:
  - `reconcileActiveFlows` (lines 214–226): the per-tick reconcile loop over
    `status: 'active'` flows.
  - MR polling (lines 154–163): selects `status: 'active'` flows with MRs —
    unbounded growth today.
- `lib/engine/runtime/reconcile/reconciler.ts` (line 71): `reconcileFlow`
  early-returns for non-`active` flows — a re-armed node on a terminal flow would
  rot here if re-open were not atomic.
- `lib/engine/runtime/worktreeLifecycle/worktreeSweeper.ts` (lines 81–89): removes
  worktrees of non-`active` flows at startup — completion makes disk reaping work
  with zero changes.
- `lib/engine/runtime/waits/waitStore.ts`:
  - `rearmAfterCycle` (line 158): the E-R3 re-arm path (`rearmWait` transition,
    `transitionTable.ts` line 77: `{ from: [DONE], to: [WAITING], actor: 'effect' }`).
  - Due-wait sweep read (line 272): fires only for `f.status='active'` — the reason
    re-open must hold atomically with the node re-arm.
- `lib/engine/runtime/transitions/nodeTransitions.ts`: `TransitionAuthority` — the
  ONLY writer of `nodes.status` (Invariant 1), single conditional CAS statements,
  the sanctioned raw-SQL containment pattern.
- `lib/engine/runtime/jobs/constants/jobVocabulary.ts`: `JOB_KIND` (cancel, mr_create,
  …), `JOB_STATUS` (`queued | claimed | done | failed`), `DISPATCHABLE_JOB_KINDS`.
- `lib/engine/flow/flowCancelService.ts`: the write-ahead journal → claim → handler
  pattern the manual finish service mirrors.
- `app/api/flows/[id]/action/route.ts` (line 15): the action dispatch switch;
  `lib/schemas/flowActionBody.ts`: the Zod discriminated union.
- `eslint/rawSqlContainment.mjs` + `tests/architecture/noRawSqlOutsideContainment.test.ts`:
  the raw-SQL allowlist every new CAS statement must join (with justification).
- `docs/engine-overhaul/phase2-spec.md` (line 165, E-R3): "the flow stays `active`,
  no auto-completion" — documents today's behavior; must be updated when re-open lands.
- UI is already terminal-ready: `components/flows/components/FlowsView.tsx`
  (lines 42–43) splits Running/Finished on `status !== 'active'`;
  `components/flows/components/flowHeader/constants/flowHeader.ts` (lines 22–27)
  already maps `done`/`failed` badge tones.

## Locked design decisions

1. **Completion = quiescence, and it is reversible.** A flow is completable when
   it has zero nodes in `running | waiting | awaiting_approval | approved | failed`
   and zero live jobs (`queued | claimed`). `pending` nodes do NOT block (dormant,
   runnable later via RUN_NODE — the flow re-opens if they are). Loop flows keep an
   armed `waiting` node (`rearmWait`), so they are never quiescent while listening —
   E-R3's behavior is preserved structurally, not by special-casing.
2. **A resting `failed` node blocks auto-completion** (decided). A failed node is
   actionable: Retry re-runs the agent on the flow's worktree, and the startup
   sweeper removes worktrees of non-`active` flows — auto-completing a failed flow
   would leave Retry pointing at a deleted checkout. Failed flows stay `active`
   until a human retries (re-opens work) or closes them.
3. **The reconciler only ever auto-writes `done`** (decided). The engine never
   stamps `failed` or `skipped`.
4. **`failed` at flow level is exclusively the manual verdict.** The Mark-finished
   action stamps `failed` when failed nodes exist at close time, else `done`. One
   writer, one meaning: "a human closed a flow that died."
5. **`skipped` stays reserved** — written by nobody for now; available later
   (e.g. dry-run semantics) without a migration. Enum values are sticky (AGENTS §1):
   these meanings are permanent once rows carry them.
6. **The TransitionAuthority is the re-open choke point.** It is the only writer of
   `nodes.status`; hooking "landed in a non-terminal node status ⇒ flow `active`"
   there covers every revive path (`rearmAfterCycle`, retries, manual runs, chat
   refine, comment-debounce bounces) with one change. A reconciler heal pass
   backstops crash windows.
7. **The template edit lock is relaxed, not just unblocked.** Completion alone
   makes the lock behave, but a flow legitimately waiting on an MR for a week
   should not freeze the template. Flows run their snapshotted graph; after the
   legacy snapshot backfill, structural edits are safe for in-flight flows, with
   an in-editor banner instead of a save-time 409.
8. **The delete guard stays as-is for now** (open decision, deferred): template
   deletion requires no flow rows at all. Relaxing to "no ACTIVE flows + detach"
   needs a Prisma FK change (`SetNull`) and a migration — ask-first territory
   (AGENTS §1). Ship the clearer error message instead.

## Invariants (each enforced by a test)

- **INV-F1 (completion):** a flow with zero blocking nodes, zero armed waits, zero
  live jobs must not remain `active` after one reconcile pass.
- **INV-F2 (no false completion):** a flow with any blocking node / live job must
  never be written terminal by the automatic path. The CAS re-checks `NOT EXISTS`
  at write time — a node claim landing between candidate select and the UPDATE
  cannot be missed.
- **INV-F3 (work started ⇒ flow active):** any transition landing a node in a
  non-terminal status leaves the flow `active` in the same transaction.
- **INV-F4 (no stuck terminal):** a terminal flow found with a non-terminal node is
  re-opened by the heal pass within one tick (self-heals missed writes and
  mid-transaction crashes).

## Stage 1 — flow status lifecycle (the core PR)

### 1.1 New module `lib/engine/runtime/flowLifecycle/`

- `constants/flowLifecycle.ts`: `QUIESCENCE_BLOCKING_NODE_STATUSES`
  (`running, waiting, awaiting_approval, approved, failed`),
  `LIVE_JOB_STATUSES` (`queued, claimed`), completion/reopen event copy. Reuse
  `RECENTLY_SETTLED_SECONDS` (`lib/engine/runtime/reconcile/constants/recencyWindow.ts`)
  as the settle window.
- `flowLifecycle.ts`: `FlowLifecycleAuthority`, constructor-injected, registered in
  `engineParts` (`lib/composition/container.ts`). Two CAS methods, single
  conditional statements (the `nodeTransitions.ts` containment justification —
  from-set + `NOT EXISTS` fencing has no Prisma equivalent):

  ```sql
  -- completeIfQuiescent(flowId): atomic re-check at write time
  UPDATE flows SET status='done', updated_at=now()
  WHERE id=$1 AND status='active'
    AND NOT EXISTS (SELECT 1 FROM nodes n
                    WHERE n.flow_id=$1 AND n.status IN ('running','waiting','awaiting_approval','approved','failed'))
    AND NOT EXISTS (SELECT 1 FROM jobs j
                    WHERE j.flow_id=$1 AND j.status IN ('queued','claimed'))
  RETURNING id

  -- reopenIfTerminal(flowId)
  UPDATE flows SET status='active', updated_at=now()
  WHERE id=$1 AND status IN ('done','failed')
  RETURNING id
  ```

  Announcements go through `TransitionEvents` (no free-string kinds). Add the new
  file to `eslint/rawSqlContainment.mjs` (mirrored by the architecture test).

### 1.2 Re-open choke point (INV-F3)

In `TransitionAuthority`: when a transition's `to` status is in the blocking set,
run the node CAS and `reopenIfTerminal(flowId)` in ONE Prisma transaction
(`$transaction([...])`). If two-statement transactions prove awkward for the
authority's helpers, fall back to post-write reopen + the 1.3 heal pass covering
the crash window — prefer in-tx. Must-never: a `waiting` node on a terminal flow
(the due-wait sweep would silently never fire — `waitStore.ts` line 272).

### 1.3 Reconciler passes (driven by the poller tick, advisory-lock holder only)

Two idempotent passes beside `reconcileActiveFlows`:

- **Complete pass:** select candidates — `flows.status='active'`, no blocking
  nodes, no live jobs, `updated_at < now() - make_interval(secs => $recency)` —
  then `completeIfQuiescent(f.id)` per candidate (the CAS re-verifies) + lifecycle
  event `flow completed — all work settled`. The recency window mirrors
  `DoneHandler`'s guard against the sub-second gap between a terminal write and a
  bg effect's journal enqueue.
- **Heal pass:** terminal flows that HAVE blocking nodes → `reopenIfTerminal` +
  warning event (INV-F4).

Both live in the `Reconciler` class (its "state walk" home), wired as a new
`reconcileFlowLifecycle()` step in the poller phase. Cost: two indexed queries per
tick (`idx_flows_status` exists). Free wins once flows complete: sweeper reaping,
poller/comment-count pruning, Finished view, badge dimming — all already key on
`status !== 'active'`.

### 1.4 Manual Mark finished (stale-flow escape hatch)

- `constants/flow.ts`: `FLOW_ACTION.FINISH: 'finish'`; `lib/schemas/flowActionBody.ts`:
  union arm `{ action: FINISH }`; the exhaustive `switch` in the action route forces
  the new case.
- `lib/engine/flow/flowFinishService.ts` (mirrors `FlowCancelService`;
  `flowEngine.ts` gets `readonly finishes: FlowFinishService`):
  1. Typed `ConflictError` while any node is `running` ("stop the run first" —
     the Stop Run affordance already exists).
  2. Journal per-node cancels for `waiting | awaiting_approval | approved` nodes
     via the existing `JOB_KIND.CANCEL` + `cancelDedupKey` + `CancelHandler` path —
     the common stale case is an abandoned event listener with a null-deadline wait.
  3. Forced completion CAS:
     `status = CASE WHEN EXISTS(failed nodes) THEN 'failed' ELSE 'done' END` —
     safe because running work was refused and in-flight work was just cancelled.
     The `CASE WHEN` lives ONLY here (manual path), never in the reconciler.

### 1.5 Finish UI

- `FlowsView.tsx`: "Mark finished" row action (active flows only), a
  `FinishFlowDialog` modeled on `DeleteFlowDialog` (confirm copy covering worktree
  cleanup + the running-node refusal), invalidate `queryKeys.flows.list`.
- Flow-header placement is an optional follow-up; skip this round.

## Stage 2 — template editability (separate PR, after Stage 1 soaks)

### 2.1 Snapshot backfill (prerequisite to dropping the guard)

- Make the `graphForFlow` fallback write-through: when a flow lacks a snapshot,
  read the live graph and persist the snapshot in ONE transaction (the read spans
  several tables — a torn read would freeze an inconsistent graph), then return it.
- One-time idempotent startup backfill (the `usageTracker.backfillCosts()` precedent,
  `reconciler.ts` line 73) for `template_graph IS NULL AND template_id IS NOT NULL`.
- Extend `lib/engine/templates/flowGraphSnapshot.test.ts`: write-through case +
  post-restructure immutability case.

### 2.2 Replace the lock with informed save

- `TemplateStore.update()`: delete the `assertNotRunning` call (keep `assertEditable`
  — builtins stay read-only). Add `activeFlowCount(templateId)`; include
  `activeFlows` in `editorPayload`.
- Editor banner when `activeFlows > 0`: "N running flows keep the graph they
  started with — changes apply to new flows only." Save proceeds; the 409 disappears.
- `useEditorSave.ts` hygiene: send `nodes`/`edges` only when the graph draft is
  dirty, so meta-only saves stop rewriting the graph wholesale.
- No test pins the current 409 message (verified by grep) — sweep
  `templateGraphSave.test.ts` / `templateStoreTransaction.test.ts` for guard
  assertions while touching.

### 2.3 Delete guard (deferred decision)

Keep "any flow blocks delete" for now. Follow-up option: allow delete when no
ACTIVE flow exists and detach finished flows (`templateId` → null) — requires
`onDelete: SetNull` in `prisma/schema.prisma` + a coordinated migration (AGENTS §1
ask-first). Flows keep their `templateGraph` snapshot, so history stays intact.

## Stage 3 — hygiene (fold into the PRs that touch each file)

- Replace raw `'active'` literals with `FLOW_STATUS.ACTIVE`: `flowFactory.ts:119`,
  `flowPoller.ts` (~155–160), `worktreeSweeper.ts:81`, `reconciler.ts:71`.
- Update `phase2-spec.md` E-R3: "stays `active`" becomes "re-opens `active` via the
  lifecycle authority".
- Optional follow-ups (flag, don't bundle): desktop notification for flow completion;
  a `finishedAt` column (schema change — ask); a sweeper min-age window to protect
  flapping flows' worktrees.

## Test matrix

| Test | Asserts |
| --- | --- |
| `flowLifecycle.test.ts` truth table | running/waiting/approved/failed + live job block; pending/done/skipped + no jobs don't; recency window skips fresh writes |
| CAS race | node claim between candidate select and CAS ⇒ no false completion |
| Re-open | `rearmAfterCycle` on a `done` flow ⇒ flow `active`, same tx; loop flow with armed wait never auto-completes |
| Heal pass | fixture terminal flow with a `waiting` node ⇒ one tick ⇒ `active` + event |
| `FlowFinishService` | refuses `running`; cascade-cancels listeners; stamps `failed` when failed nodes exist, else `done`; second finish ⇒ typed conflict |
| Integration (`tests/helpers/flowHarness.ts`) | flow run to completion ⇒ `flows.status='done'`, Finished list shows it, worktree removal journaled |
| Architecture | raw-SQL containment entry + justification; `npm run check` green |

## Sequencing

1. **PR 1** — Stage 1.1–1.3 (authority, choke point, passes) + tests. The keystone;
   independently valuable (worktree reaping, poller scaling, list hygiene).
2. **PR 2** — Stage 1.4–1.5 (finish action + UI).
3. **PR 3** — Stage 2.1–2.2 (backfill + guard relaxation + banner). Only after PR 1
   has soaked.
4. **PR 4 (optional)** — delete-guard relaxation, pending the §2.3 decision.

Every PR must pass the Definition of Done (AGENTS §0): typecheck, lint, test,
build; no new raw SQL outside containment; focused diffs.
