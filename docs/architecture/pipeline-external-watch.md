---
node_key: pipeline
kind: builtin
status: current
owner: engine+flows
last_reviewed: 2026-11-30
---

# Pipeline gate — external-branch adoption, Watch Mode, and status propagation

## Summary

The pipeline gate today can only watch merge requests the flow itself created: MR resolution is a
database-only lookup, watch and fix are inseparable, and every non-green terminal blocks the chain.
This design makes the gate composable instead of procedural: naming any branch resolves its open MR
from the git host and **adopts** it into the flow (write-through, persisted as an ordinary branch-fact
row), and a `max_fix_attempts: 0` budget turns the node into a non-blocking **Watch Mode** that
records the pipeline's status in its output and propagates it to the next node.

Product authoring exposes this stance as a **Watch Mode** toggle in the Pipeline Node Configurator
and as `watch_mode: true` in template YAML. The YAML boundary normalizes that alias to the
persisted `max_fix_attempts: 0` encoding, so users never need to enter or understand the sentinel.

**Isolation is a first-class stance of this revision.** A gate-only (or gateless-chain) custom
template must start at flow creation, adopt its external branch, watch it, and release — no
build/review/resolve upstream required — the same composable shape the resolve plan delivered
for its standing listener. Every failure in the cycle (fix-push rejections, merged/closed MRs,
unreadable heads) is either handled with one bounded action or surfaced with explicit copy.

**Implemented.** Phase 2 — the gate wiring — landed on top of the resolve plan's delivered
Phase 0 (adoption, typed errors, the DB-only fallback pin) and its Phase 1/3 (the gateless-flow
poll guard, the origin-only worktree fix); [`pipeline-node.md`](./pipeline-node.md) is updated in
the same PR (resolution order, config knobs, watch terminals, the MR-state release, chat guard,
fix-push vocabulary). The case matrix keeps its design-time status column — **current** (behavior
that existed before this design), **delivered** (shipped via the resolve plan), or **new**
(introduced by this design) — as the record of what changed. The landed gate rows:

- **Watch Mode** (`max_fix_attempts: 0`): the config min relaxes 1→0
  (`lib/engine/nodes/kinds/pipeline/pipelineNode.ts`); every terminal publishes `done` with the
  honest pipeline status, `fixes: 0`, `watchOnly: true` — success (E1), failed (E2, event copy
  `pipeline #N failed — Watch Mode recorded the status and continued`), canceled/skipped
  (E3), deadline (E4, `timedOut: true`, status last-seen or `"unknown"`); a budget ≥ 1 keeps the
  blocking exhaustion terminal. Terminal shaping lives in
  `lib/engine/nodes/kinds/pipeline/utils/watchTerminal.ts`.
- **G4 MR-state terminal**: `classifyHeadPipeline`/`fetchHeadPipeline`
  (`lib/engine/nodes/kinds/pipeline/pipelineHead.ts`) carry the fetched CR's raw `state` on
  `ok`/`none`/`stale`; a merged/closed MR releases the gate each cycle as terminal `done` BEFORE
  the supersede/fix/auto-trigger machinery — the output carries the LAST-SEEN status (never the
  current head pipeline, trade-off #4) plus `mrState` (`"merged"`/`"closed"`, the schema derives
  `z.enum` from resolve's `MERGED_MR_STATES`). Release shaping in
  `lib/engine/nodes/kinds/pipeline/utils/mrStateRelease.ts`; the vocabulary is reused from
  `lib/engine/nodes/kinds/resolve/constants/mrStates.ts`.
- **F7–F9 fix-push visibility**: the `pipeline_fix` template is authored in
  `lib/engine/nodes/kinds/pipeline/promptTemplate.ts` (registered in `promptDefaults` — AGENTS
  §3.2's node-owned rule) with the push vocabulary (rebase-once when the remote is ahead; a DENIED
  push is reported as the run's failure). F2: the local-mode instruction is now "Start by fetching
  origin and checking out branch X." — one shared helper `utils/fixInstructions.ts` used by both
  `gateFixRunner` and `previewPrompt`. F9: `utils/fixPushVisibility.ts` — when the grace ends
  while the still-head pipeline is one already in `fixedIds` (head sha unchanged → the push never
  landed), the loop emits `fix run N did not move the MR head — its push may have failed`, one-shot
  per attempt.
- **C5 chat-guard relax**: `PipelineNode.chat`'s first turn now probes
  `mrTargetResolver.resolve(ctx, null)` (DB-only) instead of the `!ctx.flow.mrIid` wall;
  unresolvable → `PIPELINE_CHAT_HINT` (`lib/engine/nodes/kinds/pipeline/constants/chatHint.ts`:
  "No merge request to watch yet — name a branch with an open MR, or run a build to create one
  first."). Later turns unchanged. An adopted-only flow's first turn now runs (J5).
- **H1**: the `pipeline` flow action gains `branch` (`lib/schemas/flowActionBody.ts`, mirroring
  the resolve action) → route → `triggerPipelineGate(flowId, pipelineId?, model?, source?, branch?)`
  → the run input's `branchName`.
- **J1 entry-position auto-start**: `flowFactory.create` (non-`autoStart` path) starts the walk
  when any entry-position node (no incoming `next` edges; loop edges don't disqualify) is `auto`
  or debounced-comments — helper
  `lib/engine/runtime/flowFactory/utils/entryPositionStart.ts`. Closes resolve B1's UI-create half
  too. New `WAIT_FOR` closed-set constant in `lib/engine/constants/triggers.ts`.
- **H7 lint**: `debounced` + `wait_for: pipeline` is blocked at template save/validate — rule in
  `lib/engine/templates/graphStructure.ts` (`GraphStructureNode` gained an optional `trigger`
  field), message: "a debounced node can only wait for comments — put the pipeline wait on an auto
  node's wait_for".

## Motivation

Today's gaps, with their code anchors — all closed: gaps 1 and 3 with the resolve plan's Phase 0
(the resolver write-through and typed errors), the F2 origin-only worktree fix with its Phase 3,
and the rest with this design's Phase 2:

1. **Named-branch resolution is DB-only.** `MrTargetResolver.resolve` reads only the `branches`

   table and throws `no merge request for branch X — create it first` when the flow has no row —
   misleading for a branch that exists on origin with an open MR. The git host port already has
   `listChangeRequestsByBranch`; only `MergeRequestService.create` uses it.

2. **Watch and fix are inseparable.** A red pipeline always enters the fix loop (when budget

   remains) or blocks (when exhausted); there is no "observe and report" configuration.

3. **No adoption path.** An MR opened outside the flow can never become a first-class target for

   the gate, the poller, the UI, or chat.

4. **Terminals are blocking only.** A red/canceled/timed-out gate wedges the chain; custom

   templates cannot branch on CI status.

5. **Standalone gate flows never start.** `flowFactory.create` calls the start walk only for
   `autoStart` deliveries (webhook/schedule) or when the registry _start_ node is auto
   (`flowFactory.ts`) — a gate-only template created from the UI (`POST /api/flows` passes no
   `autoStart`) neither runs its entry auto gate nor arms any listener. The same factory condition
   is the outstanding half of the resolve plan's B1 (its arming test passes `autoStart: true`
   explicitly): the walk itself was extended, the call condition was not.
6. **Merged/closed MRs burn the wait.** The loop fetches the CR every cycle (`headPipeline` →
   `getChangeRequest`) — `cr.state` is in hand — but treats a merged MR like an open one,
   including auto-triggering a pipeline on it and deadlining a never-landing one. The resolve
   plan delivered its MR-state gate; the gate is the remaining consumer.
7. **Fix-run push rejections are invisible.** The fix agent pushes (`gateFixRunner` — "Agent
   commits and pushes"); a rejected push — remote ahead (rebase), no push rights, a repo hook —
   surfaces only as a grace-window expiry and budget burn. No event names it, and the fix prompt
   gives no rebase guidance, though the shared `classifyPushFailure` vocabulary (resolve Phase 1
   Pass A) is right there to reuse.
8. **A debounced node configured with `wait_for: pipeline` dead-pends silently.** The debounced
   arm path in `stageRunner` only handles `comments`; template lint lets the combination
   through, and the node holds `pending` forever with no explanation.

## Design decisions

| Decision                            | Choice                                                                                                                                                                                                                                                                                                                            | Why                                                                                                                                                                                                                          |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adoption trigger                    | Any **explicitly named** `branchName` with no MR in the flow resolves via the git host                                                                                                                                                                                                                                            | "Name a branch and it works" — no procedural prerequisites, no build-first ordering                                                                                                                                          |
| No config flag                      | No `adopt_external_branches` knob                                                                                                                                                                                                                                                                                                 | A per-node opt-in recreates the "you must have used build first" constraint the design removes; structural containment (explicit name required) replaces it                                                                  |
| Adoption placement                  | **Write-through inside** `MrTargetResolver` (upsert + one flow-level lifecycle event)                                                                                                                                                                                                                                             | One behavior for every consumer — pipeline, review, resolve all inherit adoption; no per-node wiring                                                                                                                         |
| Fallback chain                      | The no-branchName path (`flow.mrIid` → latest branch-fact row with MR) stays **DB-only**                                                                                                                                                                                                                                          | Without a name there is nothing to look up; a foreign MR can never be attached implicitly                                                                                                                                    |
| Adoption persistence                | `branchStore.upsert` with `status: "done"`                                                                                                                                                                                                                                                                                        | Adopted rows become ordinary branch-fact rows (poller, generic panel, and chat coverage); the built-in build's flow-level MR path does not enumerate branch facts. Named-fact MR creation belongs to `create_change_request` |
| Watch Mode trigger                  | `max_fix_attempts: 0`                                                                                                                                                                                                                                                                                                             | Zero fix budget means "never touch the branch"; the same value makes the node non-blocking — one knob, coherent stance of pure observation                                                                                   |
| Propagation mechanics               | Watch terminals finish with `status: "done"`; the existing `afterSuccess` effect (`advanceFrom`) advances the chain                                                                                                                                                                                                               | No new advance machinery; the honest pipeline status rides the output blob                                                                                                                                                   |
| Fix mechanics for external branches | Unchanged (`startingRef: mrBranch`); local-mode instruction gains "fetch"                                                                                                                                                                                                                                                         | Any origin branch is checkable-outable in the worktree/cloud checkout; only the wording changes                                                                                                                              |
| Observe-without-fix-but-block       | **Dropped** (see trade-offs)                                                                                                                                                                                                                                                                                                      | Rare stance for an agency-first tool; revisit as a `watch_only` knob only if needed                                                                                                                                          |
| Standalone auto-start               | `flowFactory.create` starts the walk whenever any **entry-position** node (no incoming `next` edges) is `auto` or debounced-comments — not just when the registry start node is auto                                                                                                                                              | One condition, two beneficiaries: entry auto gates run at creation (J1) and the resolve listener's arming finally covers UI-created flows (the outstanding half of resolve B1)                                               |
| MR-state terminal                   | The CR the head lookup already fetches carries `state`; `merged`/`closed` classified each cycle is a terminal `done` carrying the last-seen pipeline status and a `mrState` output field — before any auto-trigger fires                                                                                                          | A merged MR never gets an engine-triggered pipeline and never deadlines; symmetric with the resolve plan's delivered MR-state gate (F-R13/R14)                                                                               |
| Fix-push visibility                 | The fix prompt gains the landed push-failure vocabulary: fetch+rebase once when the remote is ahead; a denied push is **reported as the run's failure** (loud node failure, one budget attempt) instead of a silent no-head; a grace expiry that never saw a new head emits the explicit "the fix did not move the MR head" event | The fix agent owns its push — the engine cannot classify it, but it can instruct and observe: rejections stop burning budget invisibly                                                                                       |
| Misconfiguration lint               | `debounced` + `wait_for: pipeline` is blocked at template save (structure lint)                                                                                                                                                                                                                                                   | Today the combination dead-pends silently (stageRunner's debounced arm only handles `comments`); fail at authoring time, not run time                                                                                        |

## The flow

Dashed nodes are new in this design.

```mermaid
flowchart TB
  subgraph ENTRY["Who starts the gate"]
    E1["Build approval<br/>MR create effect → build → pipeline edge"]
    E2["Panel 'Check pipeline' with a branch — new"]
    E3["Flow poller<br/>fresh failure on a branch-row MR"]
    E4["Git host webhook"]
    E5["Chat rail<br/>guidance · first turn = prompt body"]
    E6["Restart recovery<br/>reconciler re-enters the wait"]
    E7["Flow start — standalone watcher<br/>entry-position gate runs at creation — new"]
  end

  START["PipelineNode.run — input: branchName · guidance · prompt · model"]
  ENTRY --> START

  subgraph RESOLVE["MR target resolution — MrTargetResolver"]
    R0{"branchName given?"}
    R1["Branch-fact row: branches table<br/>flowId + name → mrIid"]
    R2{"row carries an MR?"}
    R4["Git host: listChangeRequestsByBranch<br/>open MRs only · prefer default-branch target — new"]
    ADOPT["Write-through adoption — new<br/>branchStore.upsert: gitBranch · mrIid · mrUrl · status done<br/>one flow-level lifecycle event"]
    R5["flow.mrIid — flow-level MR"]
    R6{"present?"}
    R7["Latest branch-fact row with an MR<br/>adopted rows included"]
    RERR["Typed error — no open MR on the git host"]
    R0 -->|yes| R1 --> R2
    R2 -->|yes| TGT
    R2 -->|no| R4
    R4 -->|open MR| ADOPT --> TGT
    R4 -->|none / host failure| RERR
    R0 -->|no| R5 --> R6
    R6 -->|yes| TGT
    R6 -->|no| R7
    R7 -->|found| TGT
    R7 -->|none| RERR
  end

  TGT["Resolved: mrIid + mrBranch"]
  TGT --> L0

  subgraph LOOP["GateWaitLoop — durable GateProgress: watchedId · lastSeen · fixes · fixedIds · deadline"]
    L0["Arm the deadline once<br/>a resume keeps the original window"]
    L1["Node still running?<br/>cancel or retry exits quietly"]
    L2["Read the MR head pipeline<br/>the head is the only status worth reporting"]
    L4{"head differs from watched id?"}
    L4b["watchedId = head id<br/>push, retry, or UI start supersedes"]
    LS{"pipeline found?"}
    L5{"status?"}
    L12{"fix budget?"}
    L10["Auto-trigger once per episode<br/>MR pipeline first, branch pipeline fallback"]
    L13["Play manual jobs via the API<br/>bounded at 20 plays"]
    CYCLE["Heartbeat the node lease<br/>sleep poll_interval_sec"]
    L0 --> L1 --> L2 --> L4
    L4 -->|yes| L4b --> LS
    L4 -->|no| LS
    LS -->|none| L10 --> CYCLE
    LS -->|found| L5
    L5 -->|"manual / blocked"| L13 --> CYCLE
  end

  subgraph FIX["GateFixRunner — gate mode only (budget ≥ 1)"]
    F1["Fetch failed job traces<br/>max 3 jobs, 8000 chars each"]
    F2["Assemble fix prompt<br/>branch · pipelineId · guidance · logs"]
    F3["Agent run — startingRef = mrBranch<br/>local mode: fetch + check out — new wording"]
    F4["Agent commits and pushes<br/>fix artifact persisted"]
    F5["Mark fixed: fixedIds += id<br/>grace window waits for the push's new head"]
    F1 --> F2 --> F3 --> F4 --> F5
  end

  L5 -->|success| T1
  L5 -->|failed| L12
  L12 -->|"0 — Watch Mode (new)"| T3
  L12 -->|left| F1
  F5 -->|"grace window"| L2
  L12 -->|exhausted| T4
  L5 -->|"canceled / skipped"| T4
  CYCLE -->|"deadline passed"| T4
  T4{"Watch Mode?"}
  T4 -->|"yes — new"| T3
  T4 -->|"no"| T2

  T1["done — green gate<br/>afterSuccess: advanceFrom(gate) → review"]
  T3["done — status recorded · fixes: 0 · watchOnly: true<br/>afterSuccess → next node — new"]
  T2["failed — blocking · retryable<br/>a retry re-reads the head, self-heals if green"]

  T1 -->|"poller keeps watching the branch MR"| E3

  classDef new stroke-dasharray: 6 4
  class E2,E7,R4,ADOPT,T3,T4 new
```

---

## Case matrix

Status column: **current** = behavior that exists today; **new** = introduced by this design.

### A. MR resolution — explicit `branchName` in the input

| #   | Case                                                                                           | Handling                                                                                                                                  | Status                         |
| --- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| A1  | Branch-fact row exists and carries `mrIid`                                                     | DB row wins over the host — never re-adopts; `mrBranch` = persisted `gitBranch` or the named fact                                         | current                        |
| A2  | Branch-fact row exists but `mrIid` is null (declarative branch fact without an MR, or pending) | Host lookup by the name; an open MR **adopts into the existing row** (mrIid, mrUrl, `gitBranch = cr.sourceBranch`, status `done`) + event | delivered                      |
| A3  | No branch-fact row at all (branch exists only on origin)                                       | Host lookup; open MR → **new branch-fact row** (`name` = `gitBranch` = the external branch, status `done`) + event                        | delivered                      |
| A4  | Host returns MRs but all are closed/merged                                                     | Typed error: `no open MR on the git host for branch X` — no adoption, no sermon about the build node                                      | delivered                      |
| A5  | Host returns multiple open MRs (different targets)                                             | Prefer the MR targeting the repo's default branch; otherwise the first; the adoption event names the chosen MR                            | delivered                      |
| A6  | Host API call fails                                                                            | Typed error propagates (route maps to HTTP); no adoption, no silent retry                                                                 | delivered                      |
| A7  | No host credentials for the repo                                                               | Typed error — same failure path as MR creation                                                                                            | current                        |
| A8  | Named branch fact happens to be the built-in flow-level MR's own branch                        | Adopts that same MR into a branch-fact row; the flow row is untouched; both resolutions point at one MR                                   | delivered                      |
| A9  | Typo'd branch-fact name collides with a teammate's external branch                             | Adopts the same-named MR (by design — no flag); the always-emitted adoption event is the tripwire                                         | delivered (accepted trade-off) |

### B. MR resolution — no `branchName` (fallback chain, DB-only)

| #   | Case                                                                   | Handling                                                                   | Status                                 |
| --- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------- |
| B1  | `flow.mrIid` present                                                   | Flow-level MR — unchanged                                                  | current                                |
| B2  | Absent; a branch-fact row with `mrIid` exists (including adopted rows) | Most recently updated such row                                             | current (adopted rows extend coverage) |
| B3  | Neither                                                                | Typed error — nothing to watch                                             | current                                |
| B4  | _Any_ fallback path                                                    | **Never contacts the host** — adoption requires an explicitly named branch | pinned by test (delivered)             |

### C. Adoption semantics

| #   | Case                                                                 | Handling                                                                                                                                                     | Status                         |
| --- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| C1  | First adoption                                                       | Write-through in the resolver: `branchStore.upsert` + one **flow-level** lifecycle event (the resolver is node-agnostic, so the event carries no node scope) | delivered                      |
| C2  | Second resolve of the same branch fact                               | DB fast path (A1) — the event fires exactly once                                                                                                             | delivered                      |
| C3  | Adopted branch fact and the build's MR-create effect                 | No interaction — the flow-level MR path uses `flows.mr_branch` and never enumerates branch facts; named-fact MR creation uses `create_change_request`        | current (containment)          |
| C4  | Adopted branch fact and the poller                                   | Ordinary branch-fact row → `checkPipeline` coverage; a fresh failure re-triggers the gate                                                                    | delivered (existing machinery) |
| C5  | Flow whose only MR is adopted (no `flow.mrIid`)                      | Chat works: the `chat` guard probes the resolver instead of `flow.mrIid`                                                                                     | new                            |
| C6  | Review/resolve nodes with the same external branch-fact `branchName` | Same resolver → same row (or adopt on demand); uniform, no per-node wiring                                                                                   | delivered                      |
| C7  | Adoption during gate mode                                            | The gate will watch **and fix** (push to the external branch, bounded by budget); push permissions remain a host-level concern                               | delivered                      |

### D. Gate mode poll cycle (`max_fix_attempts ≥ 1`)

| #   | Case                                               | Handling                                                                              | Status  |
| --- | -------------------------------------------------- | ------------------------------------------------------------------------------------- | ------- |
| D1  | Head pipeline `success`                            | `done` → `afterSuccess` → advance to review                                           | current |
| D2  | Head `failed`, budget remaining                    | One fix run (F-row), `fixedIds += id`, grace window, re-read head                     | current |
| D3  | Head `failed`, budget exhausted                    | `failed` (blocking) — retry re-reads the head and self-heals if green                 | current |
| D4  | `canceled` / `skipped`                             | `failed` (blocking)                                                                   | current |
| D5  | `manual` / `blocked`                               | Play manual jobs via the API, bounded at 20 per pipeline                              | current |
| D6  | No head pipeline                                   | Auto-trigger once per episode (MR pipeline first, branch fallback)                    | current |
| D7  | Head newer than watched id (push, retry, UI start) | Switch `watchedId` to the head — superseded pipelines never drag the UI back          | current |
| D8  | Pipeline already in `fixedIds` during grace        | Treated as no pipeline until the push's own head appears                              | current |
| D9  | Deadline passes                                    | `failed` (retryable), output fully populated from durable progress (`timedOut: true`) | current |
| D10 | Stale head SHA                                     | Classified `stale` — treated as no pipeline                                           | current |

### E. Watch Mode (`max_fix_attempts: 0`) — never fixes, never blocks

| #   | Case                         | Handling                                                                                                                                                                           | Status                      |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| E1  | Head `success`               | `done`, output `{status: "success", fixes: 0, watchOnly: true}` → advance                                                                                                          | new                         |
| E2  | Head `failed`                | `done`, output `{status: "failed", fixes: 0, watchOnly: true}` + event _"pipeline #N failed — Watch Mode recorded the status and continued"_ → advance. **No fix run ever starts** | new                         |
| E3  | `canceled` / `skipped`       | `done`, status recorded, `watchOnly: true` → advance                                                                                                                               | new                         |
| E4  | Deadline passes              | `done`, `{status: <last seen or "unknown">, timedOut: true, watchOnly: true}` → advance                                                                                            | new                         |
| E5  | `manual` / `blocked`         | Unchanged — `play_manual_jobs` is an independent knob                                                                                                                              | new (composed from current) |
| E6  | No head pipeline             | Unchanged — `auto_trigger_pipeline` is an independent knob                                                                                                                         | new (composed from current) |
| E7  | Chat guidance in Watch Mode  | Guidance is accepted but inert — there is no fix run to steer; the rerun still re-watches                                                                                          | new                         |
| E8  | `fixedIds` / grace machinery | Never engaged (no fixes happen)                                                                                                                                                    | new (inert)                 |

### F. Fix runs (gate mode only)

| #   | Case                                                                               | Handling                                                                                                                                                                                | Status                                                      |
| --- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| F1  | Local mode, built-in flow-level MR branch                                          | Agent checks out the branch in the flow's worktree, fixes, commits, pushes                                                                                                              | current                                                     |
| F2  | Local mode, adopted external branch                                                | Same mechanics; instruction is "fetch and check out" so an origin-only branch resolves                                                                                                  | mechanics delivered (origin-only worktree fix); wording new |
| F3  | Cloud mode                                                                         | `startingRef = mrBranch` — the cloud checkout resolves the branch from origin                                                                                                           | current                                                     |
| F4  | Cancel/retry mid fix-run                                                           | `RunSupersededError` → fix exits quietly                                                                                                                                                | current                                                     |
| F5  | Fix agent fails (no push)                                                          | No in-loop agent retry — the next poll cycle decides                                                                                                                                    | current                                                     |
| F6  | Log caps                                                                           | Max 3 failed jobs, 8000 chars per trace; every truncation announced                                                                                                                     | current                                                     |
| F7  | Fix push rejected: remote ahead (non-fast-forward)                                 | The fix prompt carries the rebase instruction (fetch, rebase once, resolve conflicts, push) — the agent repairs inside its own run; no engine-side repair exists for agent-owned pushes | new                                                         |
| F8  | Fix push denied: no rights / protected branch                                      | The fix run **reports failure with the rejection reason** (loud node failure, one budget attempt) instead of completing with nothing landed                                             | new                                                         |
| F9  | Fix "landed" but the MR head never moved (silent push failure / nothing committed) | Grace expiry emits the explicit event `fix run N did not move the MR head — its push may have failed` before the next decision                                                          | new (visibility)                                            |

### G. Mid-wait lifecycle

| #   | Case                                       | Handling                                                                                                                                                                                                                                                                                                                                                                                                                                   | Status                      |
| --- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| G1  | User cancels or retries during the wait    | Loop exits quietly at the next cycle ("pipeline wait cancelled")                                                                                                                                                                                                                                                                                                                                                                           | current                     |
| G2  | Process restart                            | `recover()` re-enters the same loop from durable `GateProgress` — budget and original deadline kept; missing/unparseable progress → `manual` with reason                                                                                                                                                                                                                                                                                   | current                     |
| G3  | Duplicate gate trigger while running       | Gateway claim loses — 409 + typed skip event                                                                                                                                                                                                                                                                                                                                                                                               | current                     |
| G4  | Adopted MR merged/closed mid-wait          | The CR the head lookup already fetches carries `state`: `merged`/`closed` classified **each cycle** is a terminal `done` carrying the last-seen pipeline status and a `mrState` output field (see Output) — releasing both gate and Watch Modes, and checked **before** any auto-trigger (a merged MR never gets an engine-triggered pipeline, never deadlines). A still-running pipeline at merge time is not followed; the MR state wins | new (upgraded from flagged) |
| G5  | External branch deleted on origin mid-wait | Head lookup errors → keep waiting without triggering (`shouldDeferPipelineTrigger`) → deadline. (Resolve's stance differs — it skips its engine push on a deleted remote, F-R12 — each posture fits its node: the gate only waits, resolve would write.)                                                                                                                                                                                   | current                     |
| G6  | New push to the external branch mid-wait   | Head supersedes the watched id (D7)                                                                                                                                                                                                                                                                                                                                                                                                        | current                     |

### H. Chain and containment

| #   | Case                                                | Handling                                                                                                                                                                                                                                               | Status                                            |
| --- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| H1  | `pipeline` action with `branch` (panel / API)       | `triggerPipelineGate` passes `branchName` through to the run input                                                                                                                                                                                     | new                                               |
| H2  | Watch Mode in the builtin SDLC chain, red pipeline  | Review proceeds on red CI — the author's explicit choice; event copy carries the nuance, never a green gate implying green CI                                                                                                                          | new                                               |
| H3  | Custom templates                                    | Edge conditions can branch on `nodes.pipeline.output.status` / `watchOnly` (same mechanism as the resolve loop's `pushed` condition) — e.g. red → notify, green → review                                                                               | new (composition)                                 |
| H4  | Poller-triggered gate runs (no branchName)          | Fallback chain B — an adopted row is reachable via B2; the known multi-branch-fact polling flip caveat applies unchanged                                                                                                                               | new effect; caveat flagged                        |
| H5  | Chat first turn with no MR anywhere                 | Hint reply — the gate runs after an MR exists (any resolution path)                                                                                                                                                                                    | current (guard exists); the C5 probe relax is new |
| H6  | Failed pipeline on a flow with **no** gate node     | Status event still emitted; the gate trigger is skipped — no `poll:` error spam (delivered with the resolve plan's gate guards)                                                                                                                        | delivered                                         |
| H7  | `debounced` + `wait_for: pipeline` misconfiguration | Blocked at template save by structure lint (today: the node dead-pends silently — the debounced arm path only handles `comments`)                                                                                                                      | new                                               |
| H8  | Gate-only template plumbing                         | `gateKey` / `waitNodeKey("pipeline")` / `triggerPipelineGate` / the chat route resolve through role lookups with no chain nodes; `chainNodeKeys` = the gate + its downstream, so the claim's duplicate fence covers concurrent poller+webhook triggers | current (pin)                                     |
| H9  | Gate + debounced-resolve composition (no build)     | The SDLC loop's shape minus the build: `gate → resolve` next edge + `resolve → gate` loop edge (condition over `pushed`) author fine in custom templates; the delivered resolve re-arm keeps the listener alive between gate cycles                    | new (composition; resolve re-arm delivered)       |

### I. Failure modes (loud, typed)

| #   | Case                                     | Handling                                                                                                                                                                                                 |
| --- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I1  | Named branch, no open MR on the host     | `no open MR on the git host for branch X` — **delivered** (`resolveErrors.ts`, shared with resolve/review)                                                                                               |
| I2  | Fallback chain empty                     | `no merge request yet — name a branch with an open MR or run a build first` — **delivered**: one neutral shared line (`NO_MERGE_REQUEST_YET`), replacing this doc's earlier pipeline-flavored draft copy |
| I3  | Host API failure                         | Typed error propagates; never swallowed into an empty loop                                                                                                                                               |
| I4  | No host credentials for the repo         | Typed error — same as the MR-create path                                                                                                                                                                 |
| I5  | Durable progress unparseable on recovery | `manual` with the parse error — never a fabricated fresh wait                                                                                                                                            |

### J. Standalone watch flows (isolation)

The gate outside any SDLC chain — a gate-only (or gateless-chain) custom template. Mirrors the
resolve plan's standing-listener section.

| #   | Case                                                    | Handling                                                                                                                                                                                                                                     | Status                               |
| --- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| J1  | Gate-only template, `auto` gate, flow created           | Entry-position start at flow creation (the factory condition, see decisions): the walk runs the gate — it resolves (adopting a named branch), arms its deadline, and polls — no build/review/resolve needed                                  | new                                  |
| J2  | Standalone watch-mode lifecycle (`max_fix_attempts: 0`) | `done` → `afterSuccess` → `advanceFrom` finds no edges → the flow stays `active`; the poller keeps covering the adopted branch MR (C4) and re-triggers the gate on a fresh failure — the standing watcher                                    | new (composed from delivered parts)  |
| J3  | Cold flow attach                                        | Same levers as resolve B3: the `pipeline` action `branch` (H1) or a template `inputMap` (`trigger.payload.branch → branchName`); until the first attach, nothing runs the gate implicitly (an unattached flow is invisible to the MR poller) | new (pin)                            |
| J4  | Manual entries in a standalone flow                     | The panel/API `pipeline` action and the generic runner claim from pending/failed/done (`manualStage`); the loop itself holds `running` while it polls; cancel/retry exit quietly (G1)                                                        | current (pin)                        |
| J5  | Chat first turn, adopted-only flow (no `flow.mrIid`)    | The C5 probe relax — an adopted branch fact must pass the guard, not be refused                                                                                                                                                              | new (C5)                             |
| J6  | Restart recovery in a standalone flow                   | The reconciler re-enters the wait from durable `GateProgress` (G2) — chain-independent machinery, no upstream required                                                                                                                       | current (pin)                        |
| J7  | The resolve listener + gate in one template             | Both listeners compose: the gate's poll loop runs while resolve holds `waiting`; `chainBusy` (no gate wait — whole graph is the chain) defers the resolve fire while the gate runs                                                           | new (composed from delivered arming) |

---

## Output and propagation

`PipelineOutput` (additions in **bold**):

| Field | Type | Set when |
| ------------ | ---------- | --------------------------------------------------- | --------------------------------------------------- |
| `pipelineId` | `number    | null` | Last watched pipeline; null when none was ever seen |
| `status` | `string` | Terminal pipeline status, or `"unknown"` on timeout |
| `fixes` | `number` | Fix runs spent (always `0` in Watch Mode) |
| `branchName` | `string?` | Echoed from the input |
| `timedOut` | `boolean?` | Deadline terminal |
| `watchOnly` | `boolean?` | Any run with `max_fix_attempts: 0` |
| `mrState` | `string?` | `"merged"` or `"closed"` — the G4 terminal; absent on every other path |

Propagation is the existing `done` → `afterSuccess` → `advanceFrom(gate)` machinery; Watch Mode only
changes **which terminal the loop publishes**, never how the chain advances. Downstream nodes and
template edge conditions read `nodes.pipeline.output` (H3).

## Config knobs (final set)

| Knob                    | Default | Meaning                                                                                                   |
| ----------------------- | ------- | --------------------------------------------------------------------------------------------------------- |
| `fix_prompt_body`       | —       | User-editable body for fix runs                                                                           |
| `watch_mode`            | `false` | Authoring toggle / YAML alias for Watch Mode; normalized to `max_fix_attempts: 0`, not stored separately  |
| `max_fix_attempts`      | `3`     | Persisted fix budget; `0` encodes Watch Mode. Authoring controls require 1 or more when Watch Mode is off |
| `poll_interval_sec`     | `20`    | Poll cadence                                                                                              |
| `play_manual_jobs`      | `true`  | Press play on manual jobs (independent of Watch Mode)                                                     |
| `auto_trigger_pipeline` | `true`  | Trigger when the MR head has none (independent of Watch Mode)                                             |
| `gate_timeout_min`      | `80`    | Deadline for the wait (in Watch Mode the deadline publishes rather than blocks)                           |

## Rollout

| Phase           | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 — Resolver    | Write-through adoption in `MrTargetResolver` (host lookup, open-state filter, default-target preference, upsert, event); error constants; `resolve` return gains the adopted CR — **delivered — implemented by [`resolve-external-branch.md`](./resolve-external-branch.md) Phase 0**; this doc's gate rows build on it                                                                                                                                                                                                                                                                                          |
| 2 — Gate wiring | **delivered** — chat-guard relax (C5); "fetch and check out" instruction; `max_fix_attempts` min 0 + watch terminals (`done` + `watchOnly` output + honest event copy); `branch` on the `pipeline` action through `triggerPipelineGate` (H1); **entry-position auto-start** — the factory start condition (J1; also closes the resolve listener's UI-create half); **MR-state terminal** (`mrState` output + the pre-auto-trigger state check, G4); **fix-prompt push vocabulary + the grace-expiry event** (F7–F9); **`debounced` + `wait_for: pipeline` lint** (H7); `pipeline-node.md` updated in the same PR |
| 3 — UI          | Branch input + "Watch branch" in the `PipelineView` footer; loading/error/empty per AGENTS §2.8 — **delivered** (`PipelineFooter` + `pipelineCheckPayload`; the green banner keys off the recorded status, H2)                                                                                                                                                                                                                                                                                                                                                                                                   |

## Testing matrix

- Resolver: A1 precedence over host; A2 row-hijack adoption; A3 new-row adoption; A4/A5 filtering
  and target preference; A6 loud failure; B4 fallback never adopts (pin); C2 single event.
- Containment: the built-in build's flow-level MR path never enumerates branch facts; declarative `create_change_request`
  targets an explicitly named or latest established branch fact (pin).
- Gate episodes (fake host): adoption → green → done; adoption → failed → fix push → new head →
  green; watch-mode failed/canceled/timeout episodes assert node `done`, output shape, and that the
  chain advanced; budget ≥ 1 still blocks on exhaustion (regression pin).
- Fix runner: F2 instruction string; F4 superseded exit.
- Fix-push taxonomy: the fix prompt's rebase instruction renders when the remote is ahead (F7); a
  denied push fails the fix run loudly with the reason (F8); a grace expiry without head movement
  emits the explicit event (F9).
- MR-state terminal (fake host): merged before the run → `done` with `mrState` and the last-seen
  status, no fix, no auto-trigger; merged mid-fix → releases with the event; a merged MR is never
  auto-triggered (G4 pin, ordered before the trigger branch).
- Standalone: a gate-only template created via the UI path runs its gate at creation (J1) and a
  resolve-only template arms at creation (the resolve B1 UI-create half — one shared
  regression); watch-mode done → flow stays `active`, poller re-triggers from `done` (J2/J4);
  cold-flow invisibility pinned (J3); role lookups + duplicate fence in a gate-only template
  (H8); `debounced`+`pipeline` rejected by lint (H7).
- Chat: C5 probe relax; E7 inert guidance in Watch Mode; an adopted-only flow's first turn runs
  (J5).

## Accepted trade-offs

1. **A9 typo collisions adopt by design.** A mistyped branch-fact name can attach a teammate's

   same-named MR. Tripwires: the always-emitted adoption event, the generic panel's branch-fact row, and the
   bounded fix budget. Accepted to keep the feature flag-free.

2. **"Block on red, never auto-fix" is unexpressible.** Budget `0` now means non-blocking. If that

   stance is ever needed, split Watch Mode into its own `watch_only` knob then — not now.

3. **H2 builtin-chain Watch Mode lets review run on red CI.** Author's explicit choice; events carry

   the nuance.

4. **G4: a still-running pipeline at merge time is not followed.** MR state now wins over the
   pipeline terminal — the gate releases `done` with `mrState` the moment it sees `merged`/`closed`,
   even if a head pipeline is mid-flight. Chosen for symmetry with the resolve plan's delivered
   MR-state gate and to stop deadlining merged MRs; revisit only if "follow to pipeline terminal,
   then release" is ever needed.
5. **Entry-position auto gates run at creation.** A gate-only template created speculatively
   burns a watch/fix run the moment the flow is created. That is the coherent stance — `auto`
   means auto — and the author who wants manual control picks the `manual` trigger.

## Out of scope

- Chat branch picker (first turns run branchless; the Phase-3 action covers explicit targeting).
- Review/resolve **UI** affordances for external branches (engine behavior already inherits via the
  shared resolver).
- The known multi-branch-fact polling flip (per-branch-fact previous-status scoping) — unchanged by this design.
- `input.pipelineId` cleanup (accepted-but-unused by the loop; the head re-read is the design).

## Related code index

| Concern                                           | Location                                                                                                                                                                                                                  |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MR target resolution + adoption                   | `lib/engine/nodes/shared/mrTargetResolver/mrTargetResolver.ts`                                                                                                                                                            |
| Resolver error vocabulary                         | `lib/engine/nodes/shared/mrTargetResolver/constants/resolveErrors.ts`                                                                                                                                                     |
| Branch-fact row persistence                       | `lib/engine/nodes/kinds/build/branchStore/branchStore.ts`                                                                                                                                                                 |
| Gate wait loop + watch terminals                  | `lib/engine/nodes/kinds/pipeline/gateWaitLoop.ts`, `lib/engine/nodes/kinds/pipeline/utils/watchTerminal.ts`                                                                                                               |
| Head classification (carries the CR `state`)      | `lib/engine/nodes/kinds/pipeline/pipelineHead.ts`                                                                                                                                                                         |
| MR-state release terminal (G4)                    | `lib/engine/nodes/kinds/pipeline/utils/mrStateRelease.ts`, vocabulary from `lib/engine/nodes/kinds/resolve/constants/mrStates.ts`                                                                                         |
| Gate input/output schemas                         | `lib/engine/nodes/kinds/pipeline/schema.ts`                                                                                                                                                                               |
| Fix runs + push-rejection guidance                | `lib/engine/nodes/kinds/pipeline/gateFixRunner.ts`, `lib/engine/nodes/kinds/pipeline/utils/fixInstructions.ts` (F2), `lib/engine/nodes/kinds/pipeline/utils/fixPushVisibility.ts` (F9)                                    |
| Fix prompt template (node-owned, push vocabulary) | `lib/engine/nodes/kinds/pipeline/promptTemplate.ts` (registered in `promptDefaults.ts`)                                                                                                                                   |
| Chat first-turn guard (C5)                        | `lib/engine/nodes/kinds/pipeline/pipelineNode.ts` (`chat`), `lib/engine/nodes/kinds/pipeline/constants/chatHint.ts`                                                                                                       |
| Shared push-failure vocabulary                    | `lib/engine/nodes/kinds/mergeRequest/utils/classifyPushFailure.ts` (delivered, resolve Phase 1 Pass A)                                                                                                                    |
| Flow creation auto-start condition                | `lib/engine/runtime/flowFactory.ts` (`create`), `lib/engine/runtime/flowFactory/utils/entryPositionStart.ts` (`hasAutoEntryPosition`), `lib/engine/constants/triggers.ts` (`WAIT_FOR`) — shared with the resolve listener |
| Structure lint (debounced + pipeline block)       | `lib/engine/templates/graphStructure.ts`                                                                                                                                                                                  |
| Gate chain trigger (+ `branch` passthrough)       | `lib/engine/nodes/chains/sdlcChain.ts`                                                                                                                                                                                    |
| `pipeline` action schema                          | `lib/schemas/flowActionBody.ts`, `app/api/flows/[id]/action/route.ts`                                                                                                                                                     |
| Host lookup by source branch                      | `lib/engine/ports/gitHost.ts` (`listChangeRequestsByBranch`)                                                                                                                                                              |
| Poller coverage + gate existence guard            | `lib/engine/runtime/flowPoller.ts` (`checkPipeline`), `lib/engine/runtime/commentIngestor.ts` — guard delivered                                                                                                           |
| Delivered sibling plan (listener shape)           | [`resolve-external-branch.md`](./resolve-external-branch.md)                                                                                                                                                              |
| Current gate behavior (refreshed)                 | [`pipeline-node.md`](./pipeline-node.md)                                                                                                                                                                                  |
