---
node_key: resolve
kind: builtin
status: current
owner: engine+flows
last_reviewed: 2026-11-30
---

# Resolve node — standalone listener flows, external-branch adoption, and isolation fixes

## Summary

Before this design, the resolve node only worked as the SDLC chain's tail. Isolated from the chain it
could run — but only manually, only against an MR the chain (or a hand-seeded row) had already
created, and every run path failed loudly on build-flavored errors before any agent work started.
This design makes
resolve composable instead of procedural: a shared write-through MR adoption in the resolver
(Phase 0 below; co-designed with [`pipeline-external-watch.md`](./pipeline-external-watch.md))
gives every named branch — including one that exists **only on origin** — a first-class MR
target; entry-position debounced nodes arm at flow start and re-arm after each cycle, so a
resolve-only custom template becomes a standing comment listener; and the isolation failure
modes become typed and honest. Every failure in the cycle — pushes, host effects, MR state,
concurrent movement — is classified once and either handled with one bounded repair or surfaced
with explicit copy; no failure path discards the run's work.

**Implemented** (Phases 0–3 landed on `development`; Phase 4's `ResolveView` branch entry
point landed with this flip — since migrated into the panels' shared run-input dialog, see
[`review-standalone-flows.md`](./review-standalone-flows.md)'s modal-convention pass).
[`resolve-node.md`](./resolve-node.md) is updated in the same PR
(listener phases, action surface, adoption rows). The case matrix keeps its design-time
status column — **current** (behavior that existed before this design) vs **new** (introduced
by it) — as the record of what changed.

**Scope:** the external-branch adoption seam — the shared write-through in `MrTargetResolver` — is
co-designed with [`pipeline-external-watch.md`](./pipeline-external-watch.md) and **implemented
here as Phase 0** of this plan. It is one seam for every consumer: pipeline, review, and resolve
inherit it with no per-node wiring. Phases 1–2 are useful even before adoption lands (they work
against DB-resolvable MRs); external branches light up the moment Phase 0 lands.

## Motivation

Gaps found by evaluating `ResolveNode` outside the SDLC chain, with code anchors:

1. **Every run path dies on an MR wall with chain-flavored copy.** `run()` resolves the MR target
   before anything else; the unnamed fallback throws
   `no merge request yet — approve the build to create one first` — a build-chain sermon, wrong for
   a standalone resolve. Named branches throw `no merge request for branch X — create it first`
   even when `X` exists on origin with an open MR (`lib/engine/nodes/shared/mrTargetResolver/mrTargetResolver.ts`).
   The wall precedes the zero-comments early exit, so even the graceful no-op needs an MR.
2. **The debounced listener never arms in isolation.** A debounced `wait_for: comments` node is
   armed only by `advanceFrom` (upstream completion); `flowEngine.start` skips debounced nodes
   (`flowEngine.ts` — "debounced nodes wait for their scheduler") and a resolve-only flow has no
   upstream. The quiet period — the node's entire automatic mode — is structurally dead on
   creation, and `quiet_minutes` with it.
3. **The listener is also dead after its first cycle.** After a `done` resolve with no loop fired
   (an answered-only cycle, or any gateless flow), new comments bounce nothing: `bounceCommentWaits`
   only defers `waiting` nodes. Today even the SDLC chain goes deaf after a non-pushed cycle —
   new reviewer comments sit unanswered until someone re-runs the chain.
4. **The feed lies about it.** With the node never armed, the poller's comment bounce still emits
   `resolve queued for HH:MM` from the fallback label (a fabricated `now + quiet_minutes`), and the
   panel clock renders the same phantom time.
5. **Gateless flows get poll noise.** A red head pipeline makes `checkPipeline` (and the webhook's
   failure path) call `triggerPipelineGate`, which throws `this flow template has no pipeline gate
node` — surfaced as repeating `poll:` error events on every status change.
6. **Chat's first turn throws the wall instead of answering.** The pipeline gate guards its chat
   (`pipelineNode.ts:195`); resolve's first-turn recipe runs straight into the resolver throw.
7. **Local mode would silently fabricate the external branch.** `worktrees.createWorktree` resolves
   only `refs/heads/<branch>`; for an origin-only name it takes the create-new branch path
   (`worktree add --no-track -b <branch> <base>`) — a fresh branch with the external branch's
   **name** but none of its commits. (This also invalidates the pipeline doc's F2 assumption —
   that fix is specified here because resolve's local runs hit it first.)
8. **No branch entry point on the action.** `ResolveInput.branchName` exists, but neither the
   `resolve` flow action nor the panel can name one.
9. **Push failures are misclassified.** `error: failed to push some refs` sits in
   `HOOK_PATTERNS` (`mergeRequest/constants/hookPatterns.ts`), and git's non-fast-forward and
   permission-denied output both contain that line. A behind-remote push (rebase needed) today
   burns the hook-fix turn on the wrong instruction ("fix the checks so the gate passes"), then
   fails the node blaming "the repo's hooks" — neither handled (no rebase attempt) nor honestly
   shown.
10. **Terminal push failures discard the run.** The exhausted-repair `throw` in
    `pushLocalBranch` unwinds `finish` before `persistProgress` and `effects.apply` — the agent's
    summary, decisions, artifact, and **replies are all lost**; the only trace is the generic
    error event. The "infra failures degrade because the agent's work is real" philosophy stops at
    the push wall.
11. **The pre-run flush can kill the run before it starts.** The stranded-commit flush
    (`resolveNode.run`) calls the same throwing `pushLocalBranch`: a non-FF strand runs a fix
    turn, fails, throws — the resolve never reaches its agent.
12. **Verification attributes any head movement to the run.** `verifyPushState` counts a moved
    MR head as `pushed` (`resolveFinisher.ts`) — on a shared external branch a teammate's push
    during the run closes threads under false authority (§6A's blind spot, rare on flow-owned
    branches, likely on adopted ones). A deleted remote branch is the inverse trap: a plain push
    would silently **re-create** a ref the MR no longer tracks.
13. **No merged/closed gate.** The listener happily fires agent turns into a merged MR, where
    closes 4xx into `hostFailures` noise. `ChangeRequest.state` is already read at
    `captureState` — the check is free.
14. **Unfixable host-auth failures loop forever.** A 401/403 on replies is permanent
    (`withHostRetry` retries only timeouts/429/5xx) — under a re-arming listener it burns one
    agent turn per quiet window for a token problem no run can fix.

## Design decisions

| Decision                                            | Choice                                                                                                                                                                                                                                                                                                                      | Why                                                                                                                                                                                                                          |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| External-branch adoption                            | **Implemented here** as Phase 0 (shared `MrTargetResolver` write-through; pipeline-external-watch.md's Phase 1 row points here on landing)                                                                                                                                                                                  | One behavior for every consumer — the pipeline doc's decision already promised pipeline, review, and resolve all inherit it (its C6); owning the seam here keeps this plan buildable end-to-end without cross-doc sequencing |
| Listener arming                                     | **Entry-position** debounced comments nodes (no incoming `next` edges) arm at flow start                                                                                                                                                                                                                                    | "Create the flow and it listens" — no upstream required; the SDLC resolve (incoming `review → resolve`) is untouched because it is not entry-position                                                                        |
| Re-arm after a cycle                                | New declared transition `rearmWait` (`done → waiting`), fired from the resolve's existing `loopReentry` registration when the node still holds the comments wait                                                                                                                                                            | The listener must survive its own success; a loop-reset resolve is `pending` (loopJoin owns it) and skips the re-arm — the two mechanisms compose                                                                            |
| Re-arm scope                                        | **All** debounced-comments resolve nodes, including the SDLC chain's                                                                                                                                                                                                                                                        | Restores the documented phase-1 behavior ("a new open MR comment arrived … and the resolve node holds at `waiting`"); today an answered-only cycle goes permanently deaf                                                     |
| Re-arm on failure                                   | `done` only — a failed resolve holds for manual retry                                                                                                                                                                                                                                                                       | Auto-re-arming a failing node turns every infra blip into a 10-minute failure loop; the debounce window makes it safe eventually, but conservative first                                                                     |
| Manual claims                                       | No changes — `manualResolve` and `chatRefine` from-sets already include `waiting`                                                                                                                                                                                                                                           | Arming cannot break the panel/chat paths (`transitionTable.ts`)                                                                                                                                                              |
| Origin-only worktree                                | `refs/heads` → `refs/remotes/origin/<branch>` fallback in `createWorktree` + the switch path (`--track` off the remote ref)                                                                                                                                                                                                 | Without it, local-mode resolve (and the gate's fix runs) would commit onto a fabricated branch lacking the MR's commits — silent wrong work, the worst failure class                                                         |
| Branch entry point                                  | `resolve` action gains `branch` (mirrors the pipeline doc's H1); the panel grows a branch input (since migrated into the shared run-input dialog — the modal convention)                                                                                                                                                    | The only attach lever for a cold standalone flow; `RUN_NODE`'s `input.branchName` already exists as the power-user path                                                                                                      |
| Chat guard                                          | Probe the resolver (can _anything_ be resolved?) before the first-turn run; unresolvable → hint reply                                                                                                                                                                                                                       | The pipeline doc's C5 pattern; resolve names its own affordances in the hint                                                                                                                                                 |
| Error vocabulary                                    | Resolver errors go neutral (`no open MR on the git host for branch X` / `no merge request yet — name a branch with an open MR or run a build first`), shared copy, no per-node sermon                                                                                                                                       | The resolver serves pipeline, review, and resolve; node context already rides the event feed                                                                                                                                 |
| Push-failure taxonomy                               | One shared classifier over push stderr — `denied` (no rights / protected branch), `rebase` (non-fast-forward / "fetch first" / "behind"), `hook` (code gates), `infra` — ordered **before** the hook patterns                                                                                                               | Today non-FF and permission denials both match `failed to push some refs`: the wrong repair runs, then the failure blames "hooks". Classification owns the vocabulary in one place, pinned against real git output           |
| Rebase handling                                     | `rebase` class → ONE bounded agent turn with a rebase prompt (fetch origin, rebase, resolve conflicts, commit), then ONE engine re-push                                                                                                                                                                                     | The hook-repair precedent; the agent resolves conflicts semantically — an engine-side `pull --rebase` would only leave conflict markers for it                                                                               |
| Push-denied handling                                | `denied` class → **no** fix turn; degrade `done`: replies post, threads stay open, explicit event naming the permission                                                                                                                                                                                                     | Unfixable by the agent, and the likely posture for adopted external MRs where the bot holds comment but not push rights — resolve becomes a coherent reply-only responder                                                    |
| Terminal push failures publish outcomes, not throws | Repair exhausted (`rebase`/`hook`) → `persistProgress` + effects still run (replies, ledger, artifact), then the node publishes a **FAILED outcome carrying the output**                                                                                                                                                    | Today the throw skips both — summary, decisions, and replies are discarded. A failed-but-work-preserving outcome retries cleanly; the already-replied marker (G11) keeps the retry from duplicating answers                  |
| Pre-run flush is best-effort                        | The stranded-commit flush classifies and emits but never spends a repair turn and never throws; repair stays in finalize (≤ one fix turn per cycle)                                                                                                                                                                         | Today the flush shares the throwing path — a non-FF strand kills the run before its agent starts, after burning a fix turn                                                                                                   |
| MR-state gate                                       | `captureState` also reads `state` (already fetched): merged/closed **before** the run → `done`, zero counts, explicit skip event, no agent; merged/closed **mid-run** → replies only, closes skipped, event                                                                                                                 | A listener must not spend agent turns on a merged MR; the CR is already read at capture — the check is free                                                                                                                  |
| Concurrent-push attribution                         | Local mode: `pushed` requires the engine's own push **or** the local head contained in the fetched `origin/<branch>` — head movement alone is never credited; a fetch that finds no `origin/<branch>` (deleted remote) skips the push with an explicit event instead of re-creating it; cloud stays movement-only (flagged) | On shared external branches a teammate's push during the run would otherwise close threads under unverifiable authority — the exact §6A blind spot                                                                           |
| Permanent auth failures on host effects             | A 401/403 during reply/close → remaining effects continue, then a **FAILED outcome** with explicit token/scope copy                                                                                                                                                                                                         | Unfixable by retrying; under a re-arming listener it would burn an agent turn every cycle — the failure stops the loop (B8) and names the fix                                                                                |
| Output / schemas                                    | **No changes** — `ResolveInput.branchName` and `ResolveOutput.pushed` already exist; the listener is status-only                                                                                                                                                                                                            | `pushed` stays the loop-edge value where a loop exists, informational elsewhere                                                                                                                                              |

## The flow

Adoption itself (the resolver seam) is implemented by this plan's Phase 0; the listener steps are
Phase 2.

```mermaid
flowchart TB
  subgraph ATTACH["How an external MR enters the flow — new levers"]
    T1["resolve action with branch<br/>(panel / API)"]
    T2["template inputMap<br/>trigger.payload.branch → branchName"]
  end

  subgraph RES["MR target resolution — shared MrTargetResolver"]
    R0{"branchName given?"}
    R1["branch-fact row (DB fast path)"]
    R4["host: listChangeRequestsByBranch<br/>open MRs only — adoption, shared"]
    R5["flow.mrIid → latest branch fact with MR"]
    RERR["typed, neutral error"]
    R0 -->|yes| R1
    R1 -->|has MR| TGT
    R1 -->|no MR| R4 -->|open MR| TGT
    R4 -->|none / failure| RERR
    R0 -->|no| R5 -->|present| TGT
    R5 -->|empty| RERR
  end

  ATTACH --> R0

  TGT["Resolved: mrIid + mrBranch (adopted rows are ordinary branch facts)"]
  TGT --> POLL
  POLL["poller + webhook comment ingest — MR-scoped, chain-independent (current)"]

  subgraph LISTEN["The standing listener — new"]
    ARM["arm at flow start<br/>entry-position debounced node"]
    WAIT["resolve waiting — quiet window stamped"]
    REARM["re-arm after a done cycle<br/>declared rearmWait transition"]
  end

  POLL -->|"new open comment bounces"| WAIT
  ARM --> WAIT
  WAIT -->|"quiet elapsed · open > 0 · chain idle"| RUN
  RUN["resolve run — fixes, replies, closes (current §6 pipeline)"]
  RUN --> DONE["done — counts + verified pushState (current)"]
  DONE --> REARM --> WAIT
  DONE -->|"loop edge pushed=true (SDLC)"| LOOP["loopJoin reset → gate → review → resolve (current)"]
```

---

## Case matrix

Status column: **current** = behavior that exists today; **new** = introduced by this design.

### A0. Adoption mechanics — implemented by this plan's Phase 0

The resolver's named-branch path gains a host-backed write-through (the pipeline doc's A1–A9 /
B1–B4 / C1–C7 rows, carried here so the plan is buildable standalone):

- **DB fast path first:** a branch-fact row carrying `mrIid` always wins — never re-adopted (A1);
  `mrBranch` = the persisted `gitBranch` or the named fact.
- **Host fallback:** row without `mrIid`, or no row at all → `listChangeRequestsByBranch(repoUrl,
name)`; **open MRs only**; prefer the MR targeting the repo's default branch, else the first; the
  adoption event names the chosen MR (A4/A5).
- **Write-through:** `branchStore.upsert` — existing row adopts in place, else a new row
  (`name` = `gitBranch` = `cr.sourceBranch`, `mrIid`, `mrUrl`, status `done`) — plus **one
  flow-level lifecycle event** (the resolver is node-agnostic). Second resolve takes the fast
  path; the event fires exactly once (C2).
- **The unnamed fallback chain stays DB-only** (`flow.mrIid` → latest branch-fact row with an MR,
  adopted rows included): a foreign MR can never be attached implicitly (B4 — pinned by test).
- **Typed, neutral errors:** `no open MR on the git host for branch X` (none open), host API
  failure / no credentials propagate typed, no silent retry (A6/A7 → F-R1/F-R3).
- **Containment:** the built-in build's flow-level MR path never enumerates branch facts; named-fact MR creation
  stays with `create_change_request` (C3).

### A. External-branch adoption through resolve

| #    | Case                                                                        | Handling                                                                                                             | Status                   |
| ---- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| A-R1 | Resolve run with a named branch that exists only on origin, open MR present | Phase-0 adoption → branch-fact row (`gitBranch`, `mrIid`, `mrUrl`, status `done`) → resolve proceeds on its comments | new                      |
| A-R2 | Resolve run unnamed, flow's only MR is an adopted branch fact               | The `latestWithMr` fallback picks the adopted row — ordinary branch fact                                             | new (existing machinery) |
| A-R3 | `recover()` replays a run whose recorded `branchName` was external          | Re-resolve hits the DB fast path (row adopted on the first run); the adoption event fired exactly once               | new (C2 semantics)       |
| A-R4 | Webhook comment delivery for an adopted MR                                  | `findFlowByMR` matches the branch row → ingest + bounce work for external MRs                                        | new (existing machinery) |
| A-R5 | Second resolve on the same adopted branch                                   | DB fast path — no host lookup, no duplicate adoption event                                                           | new (C2)                 |

### B. The standing listener lifecycle

| #   | Case                                                                                | Handling                                                                                                                                                                        | Status                                                                                                                                                                                                                                                                                                                                                   |
| --- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Flow created from a resolve-only (or gateless) template, debounced comments trigger | Entry-position node arms at flow start → `waiting` with `wait_until` stamped; no upstream needed                                                                                | delivered (start-walk path). Outstanding half: UI-created flows pass no `autoStart` and chainless templates have no auto start node, so `flowFactory.create` never calls the walk — tracked as the shared entry-position auto-start condition in [`pipeline-external-watch.md`](./pipeline-external-watch.md) Phase 2 (closes this and gate J1 together) |
| B2  | Armed, zero open comments (or no MR attached yet)                                   | Sweep defers each quiet window — holds indefinitely; the first comment after attach starts the first real window                                                                | new                                                                                                                                                                                                                                                                                                                                                      |
| B3  | Cold flow invisibility (nothing attached)                                           | Comment ingestion is MR-scoped: an unattached flow is not polled — the first attach comes from the `resolve` action with `branch`, a `RUN_NODE` input, or the template inputMap | pinned by test (new)                                                                                                                                                                                                                                                                                                                                     |
| B4  | Quiet elapsed, comments open, chain idle                                            | Sweep fires (`resumeWait` claim) → normal resolve run                                                                                                                           | current (arming is new)                                                                                                                                                                                                                                                                                                                                  |
| B5  | Run finishes `done`, no loop edge (gateless flow)                                   | `rearmWait` → `waiting`, fresh window — the listener cycles                                                                                                                     | new                                                                                                                                                                                                                                                                                                                                                      |
| B6  | Run finishes `done`, loop edge fired `pushed=true` (SDLC)                           | loopJoin reset takes the node to `pending` → re-arm skips (status guard) → the chain re-arms resolve through `review → resolve`                                                 | current; guard new                                                                                                                                                                                                                                                                                                                                       |
| B7  | Run finishes `done`, loop edge present but falsy (answered-only cycle)              | Node still `done` → re-arm — **SDLC behavior change**: the chain keeps listening after non-pushed cycles (previously went deaf)                                                 | new (flagged trade-off)                                                                                                                                                                                                                                                                                                                                  |
| B8  | Run fails                                                                           | No re-arm — failed node holds for manual retry; the listener resumes on the retry's success                                                                                     | new (conservative)                                                                                                                                                                                                                                                                                                                                       |
| B9  | Manual `resolve` action / chat refine while `waiting`                               | Claims work unchanged (`manualResolve`, `chatRefine` from-sets include `waiting`)                                                                                               | current                                                                                                                                                                                                                                                                                                                                                  |
| B10 | SDLC template at flow start                                                         | Resolve is **not** entry-position (incoming `review → resolve` edge) → not armed early — unchanged sequencing                                                                   | pinned regression (new test)                                                                                                                                                                                                                                                                                                                             |
| B11 | `chainBusy` in a gateless template                                                  | `chainNodeKeys` treats the whole graph as the chain — the running resolve (or any running node) defers the sweep fire                                                           | current                                                                                                                                                                                                                                                                                                                                                  |

### C. Manual entries and chat

| #    | Case                                                  | Handling                                                                                                                                 | Status                    |
| ---- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| C-R1 | `resolve` action with `branch`                        | Schema gains `branch`; `triggerResolve` passes it through to the run input; resolver adopts on the first run                             | new (mirrors pipeline H1) |
| C-R2 | Chat first turn, nothing resolvable                   | Hint reply naming the levers (panel run dialog / run a build first) — no claim, no run                                                   | new (C5 pattern)          |
| C-R3 | Chat first turn, resolvable (flow MR or adopted fact) | Runs as today (message as prompt body)                                                                                                   | current                   |
| C-R4 | Prompt preview pre-MR                                 | Unchanged — keeps the documented "pre-MR flows keep the flow's configured branch" behavior (preview-only fabrication, run never sees it) | current (accepted)        |

### D. Local-mode external branches

| #    | Case                                                              | Handling                                                                                                                                                                               | Status                                |
| ---- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| D-R1 | First worktree create for an origin-only branch                   | `refs/remotes/origin/<branch>` fallback: check out the **remote** branch (track it), never fabricate a fresh branch off base                                                           | new (bugfix; shared with pipeline F2) |
| D-R2 | Existing worktree switched to an origin-only branch               | Same fallback in the switch path                                                                                                                                                       | new                                   |
| D-R3 | Pre-run push flush / push-state verification on an adopted branch | Safe already: `localBranchState` degrades to `none` for missing local refs; after a correct checkout `origin/<branch>` exists → `pushed: true`, `unpushedAhead: 0` → no spurious flush | current (pinned by test)              |
| D-R4 | Cloud mode                                                        | `startingRef: mrBranch` resolves the external branch from origin — no worktree involvement                                                                                             | current                               |

### E. Gateless containment

| #    | Case                                                             | Handling                                                                                                                                                                              | Status                |
| ---- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| E-R1 | Poller sees a pipeline status change on a flow with no gate node | Status event still emitted (useful); the gate **trigger is skipped** — no `poll:` error spam                                                                                          | new                   |
| E-R2 | Webhook pipeline-failure on a flow with no gate node             | Same guard at the `commentIngestor` failure path                                                                                                                                      | new                   |
| E-R3 | Resolve `done` in a gateless flow                                | `loopReentry` registration: `advanceFrom` finds no edges → re-arm owns the follow-on; the flow stays `active` (nothing auto-completes it) and the poller keeps watching the branch MR | new                   |
| E-R4 | Custom template loops on resolve output                          | Authors may draw their own `loop` edges with conditions over `nodes.resolve.output.pushed` / `codeChanged` (existing mechanism, the seeded edge's precedent)                          | current (composition) |

### F. Failure modes — classified once, handled or shown

Resolution-phase failures (Phases 0–1):

| #    | Case                                                | Handling                                                                                               | Status                |
| ---- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------- |
| F-R1 | Named branch, no open MR on the host                | `no open MR on the git host for branch X` (shared adoption vocabulary)                                 | new                   |
| F-R2 | Unnamed fallback empty                              | `no merge request yet — name a branch with an open MR or run a build first` (neutral; no build sermon) | new copy              |
| F-R3 | Host API failure / no credentials during resolution | Typed error propagates; no adoption, no silent retry                                                   | new                   |
| F-R4 | Manual run with nothing resolvable                  | Node `failed` with the typed event — retry once a target exists                                        | current (better copy) |

Push-phase failures — the `classifyPushFailure` taxonomy (one vocabulary for every push site in
the cycle: finalize push, flush push, re-push after repair):

| #     | Case                                                                      | Handling                                                                                                                                                                                    | Status                                      |
| ----- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| F-R5  | Push rejected: remote ahead (non-fast-forward / "fetch first" / "behind") | `rebase` class → ONE bounded rebase turn (fetch + rebase + conflicts + commit) → ONE engine re-push → `pushed`                                                                              | new (today: misrouted into the hook path)   |
| F-R6  | Rebase turn lands but the re-push still fails                             | Effects run first (replies, ledger, artifact), then a **FAILED outcome carrying the output** + event: `remote moved ahead and the rebase did not land — rebase <branch> manually and retry` | new (work preserved; today: throw loses it) |
| F-R7  | Push denied: no rights / protected branch                                 | **No** fix turn; `done`, replies post, threads stay open, explicit event naming the permission — the reply-only responder stance                                                            | new                                         |
| F-R8  | Hook rejection survives its fix turn                                      | Same work-preserving FAILED outcome + today's loud hook copy                                                                                                                                | improved (work preserved)                   |
| F-R9  | Infra push failure (network / VPN / credential env)                       | Current degrade: error event, `pushed: false`, replies post, next cycle retries                                                                                                             | current (pinned)                            |
| F-R10 | Pre-run flush of stranded commits fails (any class)                       | Classify + emit + continue — never a repair turn, never a throw; finalize owns repair                                                                                                       | new (today: can kill the run pre-agent)     |
| F-R11 | A concurrent push / force-push moves the MR head during the run           | Local: containment check — the movement is not the run's commits ⇒ `none`, threads stay open, event; cloud: movement accepted                                                               | new (local); cloud flagged                  |
| F-R12 | Remote branch deleted on origin mid-cycle                                 | The fetch finds no `origin/<branch>` → **skip the push** with an explicit event (a plain push would re-create a ref the MR no longer tracks); threads stay open                             | new                                         |
| F-R13 | MR merged/closed before the run                                           | `done`, zero counts, `MR merged/closed — nothing to resolve` event, **no agent run**                                                                                                        | new                                         |
| F-R14 | MR merged/closed mid-run                                                  | Replies post, closes skipped, event                                                                                                                                                         | new                                         |
| F-R15 | Cloud agent's own push fails (run finished, head unmoved)                 | `codeChanged` self-report + verified `none` ⇒ heuristic event pointing at the run transcript; threads stay open                                                                             | new (visibility only)                       |

Host-effect failures (`ResolveEffects`, bounded retry then permanence):

| #     | Case                                                        | Handling                                                                                                                          | Status                   |
| ----- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| F-R16 | Reply / close fails transiently (timeout / 429 / 5xx)       | Bounded retry with backoff honoring `retryAfterMs`                                                                                | current (pinned)         |
| F-R17 | Reply / close fails permanently (400 / 404 / locked thread) | `hostFailures` + error event naming the thread; thread open; next cycle re-presents it                                            | current (pinned)         |
| F-R18 | Reply / close fails on auth (401 / 403)                     | Remaining effects continue, then a **FAILED outcome** with explicit token/scope copy — the listener stops (B8) instead of looping | new                      |
| F-R19 | Close on a thread a human already resolved on the host      | Idempotent success or a counted `hostFailure` — never a local-row desync                                                          | new (pin with fake host) |

Verification failures (§6A — unchanged posture, pinned):

| #     | Case               | Handling                                                                                | Status               |
| ----- | ------------------ | --------------------------------------------------------------------------------------- | -------------------- |
| F-R20 | MR head unreadable | `unknown`, loud error event, threads stay open — nothing resolves on unverifiable facts | current (G6, pinned) |

---

## Output and propagation

**No schema or output changes.** `ResolveInput.branchName` (existing) is the adoption lever;
`ResolveOutput` keeps its shape — `pushed` remains the loop-edge condition where a loop exists and
informational elsewhere. The listener is a **status-only** effect: `rearmWait` writes
`waiting` + a fresh `wait_until` through the transition authority, never an output.

One addition to the outcome discipline: terminal failure paths (F-R6, F-R8, F-R18) publish a
**FAILED outcome that carries the validated output** (counts, `pushState`, `hostFailures`) — the
authority's terminal writes already carry output in the same statement, so the run's work survives
its own failure and `finishEvent`'s copy (`finishNotes.ts`) stays the one visibility surface for
counts, the push story, and host failures.

## Config knobs

**None added.** `quiet_minutes` (existing) becomes _functional_ in standalone flows — it arms,
bounces, and re-arms the listener window. `prompt_body` and `mcp_sources` are untouched.

## Rollout

| Phase                    | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Depends on                                                   |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 0 — shared adoption      | The resolver write-through (A0 above) implemented in `MrTargetResolver` + `branchStore.upsert` + the adoption event + the typed error vocabulary (`resolveErrors` constants); open-state filter, default-target preference; the DB-only fallback pin (B4). One seam — pipeline, review, and resolve light up together                                                                                                                                            | —                                                            |
| 1 — honesty & levers     | Resolve chat guard (C-R2); poller/webhook gate-guard (E-R1/R2); `branch` on the `resolve` action through `triggerResolve` (C-R1); **the push-failure taxonomy**: shared `classifyPushFailure` (deny / rebase / hook / infra, ordered before the hook patterns), the rebase fix prompt, work-preserving FAILED outcomes (F-R6/R8/R18), best-effort flush (F-R10), the MR-state gate (F-R13/R14), local containment verification + deleted-remote skip (F-R11/R12) | useful without Phase 0 (works on DB MRs)                     |
| 2 — the listener         | Entry-position arming in the flow-start walk (`flowEngine.start` + `flowFactory.create`'s auto-start condition); declared `rearmWait` transition + the resolve `loopReentry` registration's re-arm step; SDLC regression pins (B6/B7/B10)                                                                                                                                                                                                                        | Phase 0 for external branches; standalone-arming independent |
| 3 — origin-only worktree | `createWorktree`/switch remote-ref fallback (D-R1/R2) — **must land with or before trusting any local-mode external-branch run** (today's behavior is silently wrong, not loud)                                                                                                                                                                                                                                                                                  | independent of Phases 1–2                                    |
| 4 — UI & docs            | `ResolveView` run-input dialog (the shared `BranchInputDialog`; originally a footer branch input, migrated by the modal-convention pass) + submit states (AGENTS §2.8); `resolve-node.md` updated; `pipeline-external-watch.md` Phase-1 row marked as delivered by Phase 0; this doc flips to `current`                                                                                                                                                          | Phases 0–2                                                   |

## Testing matrix

- Resolver (Phase 0, fake host): DB fast-path precedence over the host (never re-adopts); row-hijack
  and new-row adoption; open-only filtering + default-target preference; loud host failure; the
  DB-only fallback pin (no name → never contacts the host); one adoption event per fact (C2).
- Adoption through resolve (fake host): named origin-only branch → adopt → run → comments resolved;
  unnamed run resolves the adopted fact (A-R2); second run takes the DB fast path (A-R5).
- Listener: resolve-only template → created flow holds `waiting` with a stamped window (B1);
  sweep defers at zero comments (B2); attach → comment → quiet → fires (B4); done → re-armed
  (B5); failed → not re-armed (B8); manual claim from `waiting` (B9).
- SDLC pins: seeded template resolve **not** armed at flow start (B10); loop-fired cycle re-arms
  through the chain, not the re-arm guard (B6); answered-only cycle re-arms (B7 — the deliberate
  behavior change, asserted).
- Chat: unresolvable first turn → hint, no claim (C-R2); resolvable first turn → run (C-R3).
- Gateless containment: pipeline status event without a gate node, no `poll:` error, no gate
  trigger (E-R1/R2); post-done re-arm keeps the flow `active` and polled (E-R3).
- Worktree: origin-only checkout lands on the remote branch's commits (assert head SHA =
  `origin/<branch>`, not base) (D-R1); switch path (D-R2); no spurious pre-run flush on an
  adopted branch (D-R3).
- Action: `resolve` + `branch` end-to-end through the route (C-R1); duplicate-claim 409 unchanged.
- Push taxonomy: each class classified from captured real git output samples (non-FF, protected
  branch, pre-receive hook, network) — non-FF must **not** route to the hook prompt; rebase path
  lands the rebase + re-push; exhausted repair publishes FAILED with counts/artifact/replies
  intact (F-R6/R8); denied degrades reply-only with the explicit event and zero fix turns
  (F-R7); a failed flush never blocks the run (F-R10); deleted-remote never re-creates the ref
  (F-R12).
- Attribution: a teammate push mid-run (local mode) leaves threads open + emits the event
  (F-R11); cloud movement-only behavior pinned as the documented limitation.
- MR state: merged-before skips the agent with zero counts + event (F-R13); merged-mid posts
  replies and skips closes (F-R14).
- Host effects: transient retries, permanent 4xx counts + re-presents next cycle, 401/403 →
  FAILED outcome with token copy, human-resolved close race pinned (F-R16–R19); the `unknown`
  verification posture pinned (F-R20).

## Accepted trade-offs

1. **B7 changes SDLC behavior**: after answered-only (non-pushed) cycles the chain previously went
   deaf; it now keeps listening. This restores the behavior `resolve-node.md`'s phase 1 already
   describes. Pinned by test, flagged here for review.
2. **B11/zero-comment armed listeners sweep forever** — each quiet window re-stamps `wait_until`
   (bounded churn, one row per flow per window). That is the listener stance, not a leak.
3. **Chat stays branchless** — first turns cannot adopt; the action/panel carries the branch name
   (same out-of-scope call as the pipeline doc).
4. **Failed resolves do not auto re-arm** — manual retry resumes the listener; a blip cannot
   become a self-driving failure loop.
5. **Typo-collision adoption is inherited** (pipeline doc A9) — the always-emitted adoption event
   is the tripwire.
6. **Preview keeps its pre-MR fabricated branch** (C-R4) — preview-only, byte-parity (I7)
   preserved by leaving the preview math untouched.
7. **Cloud attribution stays head-movement-only** — a concurrent push during a cloud run can
   still close threads; adopted shared branches make this likelier. Flagged for a future
   host-side comparison (e.g. the agent's reported commit range against the moved head).
8. **The classifier reads stderr text** — hosts can reword messages; the vocabulary lives in one
   place and is pinned against captured output; unrecognized text degrades to `infra` (the safe
   bucket: replies still post, threads stay open).

## Out of scope

- An adopt-without-run affordance (attach a branch without spending a resolve run).
- Chat branch picker (first turns stay branchless).
- Making MR state (`merged`/`closed`) a resolve terminal (mirror of the pipeline doc's G4).
- The known multi-branch-fact polling flip.
- Flow auto-completion semantics for listener flows (they stay `active` by design today).

## Related code index

| Concern                                          | Location                                                                                                                                                                                                                                                                          |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MR target resolution + shared adoption (Phase 0) | `lib/engine/nodes/shared/mrTargetResolver/mrTargetResolver.ts` (implemented here), `lib/engine/nodes/shared/mrTargetResolver/constants/resolveErrors.ts`, `lib/engine/ports/gitHost.ts` (`listChangeRequestsByBranch`), `lib/engine/nodes/kinds/build/branchStore/branchStore.ts` |
| Resolve def (run/recover/chat walls)             | `lib/engine/nodes/kinds/resolve/resolveNode.ts`                                                                                                                                                                                                                                   |
| Resolve post-terminal slot (re-arm hook)         | `lib/engine/nodes/chains/sdlcEffects.ts` (resolve `loopReentry` registration), `lib/engine/runtime/staging/stageRunner.ts` (`postTerminal`)                                                                                                                                       |
| Flow-start walk (entry-position arming)          | `lib/engine/flowEngine/flowEngine.ts` (`start`), `lib/engine/runtime/flowFactory.ts` (`create` auto-start condition)                                                                                                                                                              |
| Declared transitions (new `rearmWait`)           | `lib/engine/runtime/transitions/constants/transitionTable.ts`, `transitionMessages.ts`                                                                                                                                                                                            |
| Wait arming / bounce / sweep                     | `lib/engine/runtime/waits/waitStore.ts`                                                                                                                                                                                                                                           |
| Manual claims from `waiting`                     | `lib/engine/runtime/transitions/constants/transitionTable.ts` (`manualResolve`, `chatRefine` — already include `waiting`)                                                                                                                                                         |
| `resolve` action + `branch` passthrough          | `lib/schemas/flowActionBody.ts`, `app/api/flows/[id]/action/route.ts`, `lib/engine/nodes/chains/sdlcChain.ts` (`triggerResolve`)                                                                                                                                                  |
| Poller / webhook gate-guard                      | `lib/engine/runtime/flowPoller.ts` (`checkPipeline`), `lib/engine/runtime/commentIngestor.ts` (`handleHostEvent`)                                                                                                                                                                 |
| Push-failure classification (Phase 1)            | `lib/engine/nodes/kinds/mergeRequest/constants/hookPatterns.ts` (extended vocabulary), `lib/engine/nodes/kinds/mergeRequest/utils/classifyPushFailure.ts` (new)                                                                                                                   |
| Engine push + repair turns                       | `lib/engine/nodes/kinds/resolve/resolveFinisher.ts` (`pushLocalBranch`, `finish`), `lib/engine/nodes/kinds/resolve/constants/hookFix.ts`, `lib/engine/nodes/kinds/resolve/constants/rebaseFix.ts` (new)                                                                           |
| Stranded-commit flush (best-effort)              | `lib/engine/nodes/kinds/resolve/resolveNode.ts` (`run` pre-run flush)                                                                                                                                                                                                             |
| MR-state capture + verification                  | `lib/engine/nodes/kinds/resolve/resolveFinisher.ts` (`captureState`, `verifyPushState`), `lib/engine/ports/gitHost/types/gitHost.ts` (`ChangeRequest.state`)                                                                                                                      |
| Containment check / deleted-remote detection     | `lib/git/local.ts` (`localBranchState`, containment + fetch-probe additions)                                                                                                                                                                                                      |
| Host-effect retry + permanence                   | `lib/engine/nodes/kinds/resolve/utils/hostRetry.ts`, `lib/engine/nodes/kinds/resolve/resolveEffects.ts`, `lib/engine/nodes/kinds/resolve/utils/planResolveEffects.ts` (resolve authority)                                                                                         |
| Failure visibility (event copy)                  | `lib/engine/nodes/kinds/resolve/utils/finishNotes.ts` (`finishEvent`, `pushNote`)                                                                                                                                                                                                 |
| Origin-only worktree fallback                    | `lib/git/worktrees/worktrees.ts` (`createWorktree`, `switchWorktreeBranch`)                                                                                                                                                                                                                 |
| Push-state verification (safe today, pin)        | `lib/engine/nodes/kinds/resolve/resolveFinisher.ts`, `lib/git/local.ts` (`localBranchState`)                                                                                                                                                                                      |
| Panel                                            | `components/flows/panels/views/components/ResolveView.tsx`                                                                                                                                                                                                                        |
| Current resolve behavior (baseline)              | [`resolve-node.md`](./resolve-node.md)                                                                                                                                                                                                                                            |
