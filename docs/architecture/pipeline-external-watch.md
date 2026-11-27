---

## node_key: pipeline
kind: builtin
status: draft
owner: engine+flows
last_reviewed: 2026-11-26

# Pipeline gate — external-branch adoption, watch mode, and status propagation

## Summary

The pipeline gate today can only watch merge requests the flow itself created: MR resolution is a
database-only lookup, watch and fix are inseparable, and every non-green terminal blocks the chain.
This design makes the gate composable instead of procedural: naming any branch resolves its open MR
from the git host and **adopts** it into the flow (write-through, persisted as an ordinary branch-fact
row), and a `max_fix_attempts: 0` budget turns the node into a non-blocking **watch mode** that
records the pipeline's status in its output and propagates it to the next node.

**Draft — not yet implemented.** On landing, this doc flips to `current` and
[`pipeline-node.md`](./pipeline-node.md) is updated in the same PR (resolution order, config knobs,
watch terminals). Case rows below are marked **current** (behavior that exists today) or **new**
(introduced by this design).

## Motivation

Today's gaps, with their code anchors:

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

## Design decisions

| Decision                            | Choice                                                                                                              | Why                                                                                                                                                                                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adoption trigger                    | Any **explicitly named** `branchName` with no MR in the flow resolves via the git host                              | "Name a branch and it works" — no procedural prerequisites, no build-first ordering                                                                                                                                                 |
| No config flag                      | No `adopt_external_branches` knob                                                                                   | A per-node opt-in recreates the "you must have used build first" constraint the design removes; structural containment (explicit name required) replaces it                                                                         |
| Adoption placement                  | **Write-through inside** `MrTargetResolver` (upsert + one flow-level lifecycle event)                               | One behavior for every consumer — pipeline, review, resolve all inherit adoption; no per-node wiring                                                                                                                                |
| Fallback chain                      | The no-branchName path (`flow.mrIid` → latest branch-fact row with MR) stays **DB-only**                                 | Without a name there is nothing to look up; a foreign MR can never be attached implicitly                                                                                                                                           |
| Adoption persistence                | `branchStore.upsert` with `status: "done"`                                                                          | Adopted rows become ordinary branch-fact rows (poller, generic panel, and chat coverage); built-in `approve_build` does not enumerate branch facts. Named-fact MR creation belongs to `create_change_request` |
| Watch mode trigger                  | `max_fix_attempts: 0`                                                                                               | Zero fix budget means "never touch the branch"; the same value makes the node non-blocking — one knob, coherent stance of pure observation                                                                                          |
| Propagation mechanics               | Watch terminals finish with `status: "done"`; the existing `afterSuccess` effect (`advanceFrom`) advances the chain | No new advance machinery; the honest pipeline status rides the output blob                                                                                                                                                          |
| Fix mechanics for external branches | Unchanged (`startingRef: mrBranch`); local-mode instruction gains "fetch"                                           | Any origin branch is checkable-outable in the worktree/cloud checkout; only the wording changes                                                                                                                                     |
| Observe-without-fix-but-block       | **Dropped** (see trade-offs)                                                                                        | Rare stance for an agency-first tool; revisit as a `watch_only` knob only if needed                                                                                                                                                 |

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
  L12 -->|"0 — watch mode (new)"| T3
  L12 -->|left| F1
  F5 -->|"grace window"| L2
  L12 -->|exhausted| T4
  L5 -->|"canceled / skipped"| T4
  CYCLE -->|"deadline passed"| T4
  T4{"watch mode?"}
  T4 -->|"yes — new"| T3
  T4 -->|"no"| T2

  T1["done — green gate<br/>afterSuccess: advanceFrom(gate) → review"]
  T3["done — status recorded · fixes: 0 · watchOnly: true<br/>afterSuccess → next node — new"]
  T2["failed — blocking · retryable<br/>a retry re-reads the head, self-heals if green"]

  T1 -->|"poller keeps watching the branch MR"| E3

  classDef new stroke-dasharray: 6 4
  class E2,R4,ADOPT,T3,T4 new
```

---

## Case matrix

Status column: **current** = behavior that exists today; **new** = introduced by this design.

### A. MR resolution — explicit `branchName` in the input

| #   | Case                                                                                | Handling                                                                                                                                  | Status                   |
| --- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| A1  | Branch-fact row exists and carries `mrIid`                                               | DB row wins over the host — never re-adopts; `mrBranch` = persisted `gitBranch` or the named fact                               | current                  |
| A2  | Branch-fact row exists but `mrIid` is null (declarative branch fact without an MR, or pending) | Host lookup by the name; an open MR **adopts into the existing row** (mrIid, mrUrl, `gitBranch = cr.sourceBranch`, status `done`) + event | new                      |
| A3  | No branch-fact row at all (branch exists only on origin)                                 | Host lookup; open MR → **new branch-fact row** (`name` = `gitBranch` = the external branch, status `done`) + event                             | new                      |
| A4  | Host returns MRs but all are closed/merged                                          | Typed error: `no open MR on the git host for branch X` — no adoption, no sermon about the build node                                      | new                      |
| A5  | Host returns multiple open MRs (different targets)                                  | Prefer the MR targeting the repo's default branch; otherwise the first; the adoption event names the chosen MR                            | new                      |
| A6  | Host API call fails                                                                 | Typed error propagates (route maps to HTTP); no adoption, no silent retry                                                                 | new                      |
| A7  | No host credentials for the repo                                                    | Typed error — same failure path as MR creation                                                                                            | current                  |
| A8  | Named branch fact happens to be the built-in flow-level MR's own branch      | Adopts that same MR into a branch-fact row; the flow row is untouched; both resolutions point at one MR                                        | new                      |
| A9  | Typo'd branch-fact name collides with a teammate's external branch                  | Adopts the same-named MR (by design — no flag); the always-emitted adoption event is the tripwire                                         | new (accepted trade-off) |

### B. MR resolution — no `branchName` (fallback chain, DB-only)

| #   | Case                                                              | Handling                                                                   | Status                                 |
| --- | ----------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------- |
| B1  | `flow.mrIid` present                                              | Flow-level MR — unchanged                                                  | current                                |
| B2  | Absent; a branch-fact row with `mrIid` exists (including adopted rows) | Most recently updated such row                                             | current (adopted rows extend coverage) |
| B3  | Neither                                                           | Typed error — nothing to watch                                             | current                                |
| B4  | _Any_ fallback path                                               | **Never contacts the host** — adoption requires an explicitly named branch | pinned by test (new)                   |

### C. Adoption semantics

| #   | Case                                                     | Handling                                                                                                                                                           | Status                   |
| --- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| C1  | First adoption                                           | Write-through in the resolver: `branchStore.upsert` + one **flow-level** lifecycle event (the resolver is node-agnostic, so the event carries no node scope)       | new                      |
| C2  | Second resolve of the same branch fact                        | DB fast path (A1) — the event fires exactly once                                                                                                                   | new                      |
| C3  | Adopted branch fact and `approve_build`                 | No interaction — built-in `approve_build` uses `flows.mr_branch` and never enumerates branch facts; named-fact MR creation uses `create_change_request`                     | current (containment)    |
| C4  | Adopted branch fact and the poller                               | Ordinary branch-fact row → `checkPipeline` coverage; a fresh failure re-triggers the gate                                                                               | new (existing machinery) |
| C5  | Flow whose only MR is adopted (no `flow.mrIid`)          | Chat works: the `chat` guard probes the resolver instead of `flow.mrIid`                                                                                           | new                      |
| C6  | Review/resolve nodes with the same external branch-fact `branchName` | Same resolver → same row (or adopt on demand); uniform, no per-node wiring                                                                                         | new                      |
| C7  | Adoption during gate mode                                | The gate will watch **and fix** (push to the external branch, bounded by budget); push permissions remain a host-level concern                                     | new                      |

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

### E. Watch mode (`max_fix_attempts: 0`) — never fixes, never blocks

| #   | Case                         | Handling                                                                                                                                                                                 | Status                      |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| E1  | Head `success`               | `done`, output `{status: "success", fixes: 0, watchOnly: true}` → advance                                                                                                                | new                         |
| E2  | Head `failed`                | `done`, output `{status: "failed", fixes: 0, watchOnly: true}` + event _"pipeline #N failed — watch-only gate recorded the status and continuing"_ → advance. **No fix run ever starts** | new                         |
| E3  | `canceled` / `skipped`       | `done`, status recorded, `watchOnly: true` → advance                                                                                                                                     | new                         |
| E4  | Deadline passes              | `done`, `{status: <last seen or "unknown">, timedOut: true, watchOnly: true}` → advance                                                                                                  | new                         |
| E5  | `manual` / `blocked`         | Unchanged — `play_manual_jobs` is an independent knob                                                                                                                                    | new (composed from current) |
| E6  | No head pipeline             | Unchanged — `auto_trigger_pipeline` is an independent knob                                                                                                                               | new (composed from current) |
| E7  | Chat guidance in watch mode  | Guidance is accepted but inert — there is no fix run to steer; the rerun still re-watches                                                                                                | new                         |
| E8  | `fixedIds` / grace machinery | Never engaged (no fixes happen)                                                                                                                                                          | new (inert)                 |

### F. Fix runs (gate mode only)

| #   | Case                                | Handling                                                                               | Status      |
| --- | ----------------------------------- | -------------------------------------------------------------------------------------- | ----------- |
| F1  | Local mode, built-in flow-level MR branch             | Agent checks out the branch in the flow's worktree, fixes, commits, pushes             | current     |
| F2  | Local mode, adopted external branch | Same mechanics; instruction is "fetch and check out" so an origin-only branch resolves | wording new |
| F3  | Cloud mode                          | `startingRef = mrBranch` — the cloud checkout resolves the branch from origin          | current     |
| F4  | Cancel/retry mid fix-run            | `RunSupersededError` → fix exits quietly                                               | current     |
| F5  | Fix agent fails (no push)           | No in-loop agent retry — the next poll cycle decides                                   | current     |
| F6  | Log caps                            | Max 3 failed jobs, 8000 chars per trace; every truncation announced                    | current     |

### G. Mid-wait lifecycle

| #   | Case                                       | Handling                                                                                                                                                                                                       | Status                         |
| --- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| G1  | User cancels or retries during the wait    | Loop exits quietly at the next cycle ("pipeline wait cancelled")                                                                                                                                               | current                        |
| G2  | Process restart                            | `recover()` re-enters the same loop from durable `GateProgress` — budget and original deadline kept; missing/unparseable progress → `manual` with reason                                                       | current                        |
| G3  | Duplicate gate trigger while running       | Gateway claim loses — 409 + typed skip event                                                                                                                                                                   | current                        |
| G4  | Adopted MR merged/closed mid-wait          | The gate watches **pipeline** status, not MR state: a still-running pipeline is followed to terminal; a never-landing one hits the deadline (D9 / E4). Treating MR state as a terminal is a future enhancement | current behavior path; flagged |
| G5  | External branch deleted on origin mid-wait | Head lookup errors → keep waiting without triggering (`shouldDeferPipelineTrigger`) → deadline                                                                                                                 | current                        |
| G6  | New push to the external branch mid-wait   | Head supersedes the watched id (D7)                                                                                                                                                                            | current                        |

### H. Chain and containment

| #   | Case                                               | Handling                                                                                                                                                                 | Status                         |
| --- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| H1  | `pipeline` action with `branch` (panel / API)      | `triggerPipelineGate` passes `branchName` through to the run input                                                                                                       | new                            |
| H2  | Watch mode in the builtin SDLC chain, red pipeline | Review proceeds on red CI — the author's explicit choice; event copy carries the nuance, never a green gate implying green CI                                            | new                            |
| H3  | Custom templates                                   | Edge conditions can branch on `nodes.pipeline.output.status` / `watchOnly` (same mechanism as the resolve loop's `pushed` condition) — e.g. red → notify, green → review | new (composition)              |
| H4  | Poller-triggered gate runs (no branchName)         | Fallback chain B — an adopted row is reachable via B2; the known multi-branch-fact polling flip caveat applies unchanged                                                              | new effect; caveat flagged     |
| H5  | Chat first turn with no MR anywhere                | Hint reply — the gate runs after an MR exists (any resolution path)                                                                                                      | current (probe relaxed per C5) |

### I. Failure modes (loud, typed)

| #   | Case                                     | Handling                                                      |
| --- | ---------------------------------------- | ------------------------------------------------------------- |
| I1  | Named branch, no open MR on the host     | `no open MR on the git host for branch X`                     |
| I2  | Fallback chain empty                     | `no merge request yet — nothing to watch`                     |
| I3  | Host API failure                         | Typed error propagates; never swallowed into an empty loop    |
| I4  | No host credentials for the repo         | Typed error — same as the MR-create path                      |
| I5  | Durable progress unparseable on recovery | `manual` with the parse error — never a fabricated fresh wait |

---

## Output and propagation

`PipelineOutput` (additions in **bold**):

| Field        | Type       | Set when                                            |
| ------------ | ---------- | --------------------------------------------------- | --------------------------------------------------- |
| `pipelineId` | `number    | null`                                               | Last watched pipeline; null when none was ever seen |
| `status`     | `string`   | Terminal pipeline status, or `"unknown"` on timeout |
| `fixes`      | `number`   | Fix runs spent (always `0` in watch mode)           |
| `branchName` | `string?`  | Echoed from the input                               |
| `timedOut`   | `boolean?` | Deadline terminal                                   |
| `watchOnly`  | `boolean?` | Any run with `max_fix_attempts: 0`                  |

Propagation is the existing `done` → `afterSuccess` → `advanceFrom(gate)` machinery; watch mode only
changes **which terminal the loop publishes**, never how the chain advances. Downstream nodes and
template edge conditions read `nodes.pipeline.output` (H3).

## Config knobs (final set)

| Knob                    | Default | Meaning                                                                                                                       |
| ----------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `fix_prompt_body`       | —       | User-editable body for fix runs                                                                                               |
| `max_fix_attempts`      | `3`     | Fix runs per failing pipeline; `0` **= watch mode** (record + propagate, never fix, never block). Minimum relaxes from 1 to 0 |
| `poll_interval_sec`     | `20`    | Poll cadence                                                                                                                  |
| `play_manual_jobs`      | `true`  | Press play on manual jobs (independent of watch mode)                                                                         |
| `auto_trigger_pipeline` | `true`  | Trigger when the MR head has none (independent of watch mode)                                                                 |
| `gate_timeout_min`      | `80`    | Deadline for the wait (in watch mode the deadline publishes rather than blocks)                                               |

## Rollout

| Phase           | Content                                                                                                                                                                                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 — Resolver    | Write-through adoption in `MrTargetResolver` (host lookup, open-state filter, default-target preference, upsert, event); error constants; `resolve` return gains the adopted CR — **delivered — implemented by [`resolve-external-branch.md`](./resolve-external-branch.md) Phase 0**; this doc's gate rows build on it |
| 2 — Gate wiring | Chat-guard relax; "fetch and check out" instruction; `max_fix_attempts` min 0 + watch terminals (`done` + `watchOnly` output + honest event copy); `branch` on the `pipeline` action through `triggerPipelineGate`; `pipeline-node.md` updated in the same PR |
| 3 — UI          | Branch input + "Watch branch" in the `PipelineView` footer; loading/error/empty per AGENTS §2.8                                                                                                                                                               |

## Testing matrix

- Resolver: A1 precedence over host; A2 row-hijack adoption; A3 new-row adoption; A4/A5 filtering
  and target preference; A6 loud failure; B4 fallback never adopts (pin); C2 single event.
- Containment: built-in `approve_build` never enumerates branch facts; declarative `create_change_request`
  targets an explicitly named or latest established branch fact (pin).
- Gate episodes (fake host): adoption → green → done; adoption → failed → fix push → new head →
  green; watch-mode failed/canceled/timeout episodes assert node `done`, output shape, and that the
  chain advanced; budget ≥ 1 still blocks on exhaustion (regression pin).
- Fix runner: F2 instruction string; F4 superseded exit.
- Chat: C5 probe relax; E7 inert guidance in watch mode.

## Accepted trade-offs

1. **A9 typo collisions adopt by design.** A mistyped branch-fact name can attach a teammate's

   same-named MR. Tripwires: the always-emitted adoption event, the generic panel's branch-fact row, and the
   bounded fix budget. Accepted to keep the feature flag-free.

2. **"Block on red, never auto-fix" is unexpressible.** Budget `0` now means non-blocking. If that

   stance is ever needed, split watch mode into its own `watch_only` knob then — not now.

3. **H2 builtin-chain watch mode lets review run on red CI.** Author's explicit choice; events carry

   the nuance.

4. **G4 MR state changes are not terminals.** A merged/closed adopted MR followed by the gate

   surfaces as success/timeout, not as "merged". Future enhancement.

## Out of scope

- Chat branch picker (first turns run branchless; the Phase-3 action covers explicit targeting).
- Review/resolve **UI** affordances for external branches (engine behavior already inherits via the
  shared resolver).
- The known multi-branch-fact polling flip (per-branch-fact previous-status scoping) — unchanged by this design.
- `input.pipelineId` cleanup (accepted-but-unused by the loop; the head re-read is the design).
- Making MR state (`merged`/`closed`) a gate terminal.

## Related code index

| Concern                                     | Location                                                              |
| ------------------------------------------- | --------------------------------------------------------------------- |
| MR target resolution + adoption             | `lib/engine/nodes/shared/mrTargetResolver/mrTargetResolver.ts`        |
| Resolver error vocabulary                   | `lib/engine/nodes/shared/mrTargetResolver/constants/resolveErrors.ts` |
| Branch-fact row persistence               | `lib/engine/nodes/kinds/build/branchStore/branchStore.ts`             |
| Gate wait loop + watch terminals            | `lib/engine/nodes/kinds/pipeline/gateWaitLoop.ts`                     |
| Gate input/output schemas                   | `lib/engine/nodes/kinds/pipeline/schema.ts`                           |
| Fix runs                                    | `lib/engine/nodes/kinds/pipeline/gateFixRunner.ts`                    |
| Gate chain trigger (+ `branch` passthrough) | `lib/engine/nodes/chains/sdlcChain.ts`                                |
| `pipeline` action schema                    | `lib/schemas/flowActionBody.ts`, `app/api/flows/[id]/action/route.ts` |
| Host lookup by source branch                | `lib/engine/ports/gitHost.ts` (`listChangeRequestsByBranch`)          |
| Poller coverage                             | `lib/engine/runtime/flowPoller.ts` (`checkPipeline`)                  |
| Current gate behavior (baseline)            | [`pipeline-node.md`](./pipeline-node.md)                              |
