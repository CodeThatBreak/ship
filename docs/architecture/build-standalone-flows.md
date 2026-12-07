---
node_key: build
kind: builtin
status: current
owner: engine+flows
last_reviewed: 2026-12-05
---

# Build node — standalone flows, plan-less materialization, and gateless MR creation

## Summary

The build node was never given the isolation treatment its downstream siblings got. The resolve
plan ([`resolve-external-branch.md`](./resolve-external-branch.md)) and the pipeline plan
([`pipeline-external-watch.md`](./pipeline-external-watch.md)) made "name a branch and it works"
and "create the flow and it listens/watches" first-class, but the build — the stage that
_produces_ the branch and the MR — still assumes the SDLC chain around it in three places: its
MR-create effect throws when the template has no pipeline gate, its trigger path can only read a
plan-node artifact, and its chat rail throws instead of hinting. The net effect: a **gateless
build-led custom template is structurally unable to complete** — the build finishes, MR creation
never starts, and the reconciler reverts the build to `failed` on every pass; a retry can never
succeed.

This design closes the cycle the siblings opened: a standalone build (build-only, or build →
gate → … custom template) materializes its plan from the template's `input_map` when no plan
artifact exists, creates its MR with or without a gate, can run **on a named branch fact** (the
full loop on an adopted external branch: build → reuse its MR → gate watch), and every failure
in the cycle is typed with copy that names the levers. UX refinement rides the same shapes the
siblings delivered: a plan/branch input dialog in `BuildView`, a chat hint instead of a 500, and
authoring-time lint for the one genuinely broken shape.

**Implemented.** All four phases landed: the gateless `mr_create` (the
`no pipeline gate node` throw is gone — null gate/review keys, `advanceFrom` finds no edge, the
flow stays `active` under poller coverage), the trigger planner's `input_map.plan` fallback (the
plan-node artifact always wins), the neutral levers-naming no-plan copy, the `BUILD_CHAT_HINT`
first turn (no claim, no run, no 500), named-branch whole builds (`input.branchName` selects the
branch — typed guards, the finalizer records it, the `mr_create` payload carries it with
existing-MR reuse), the entry-build authoring lint, and the panel's build input dialog with the
levers empty state; [`build-node.md`](./build-node.md) is updated in the same PR. The case
matrix keeps its design-time status column — **current** (behavior that existed before this
design) and **new** (introduced by it) — as the record of what changed.

## Motivation

Gaps found by evaluating `BuildNode` outside the SDLC chain, with code anchors:

1. **A gateless build template can never create its MR.** `SdlcChain.mrCreateSequence` throws
   `this flow template has no pipeline gate node` when `gateKey` is null
   (`lib/engine/nodes/chains/sdlcChain.ts`) — the build's registered `afterSuccess` effect dies
   inside the `BgRunner` (a nodeless flow-level error event, no node fail), **no `mr_create` job
   is ever enqueued**, and the reconciler's `DoneHandler` then reverts the finished build to
   `failed` with `no MR exists (automatic creation was interrupted)` — copy that is false:
   creation was never attempted. The user retries, the build re-runs to `done`, and the loop
   repeats. Everything beneath the throw is already null-tolerant:
   `mrCreatePayloadSchema.gateKey` is `.nullable().optional()`
   (`lib/engine/runtime/jobs/schemas/jobPayloads.ts`), `MergeRequestService.resetGateReview`
   skips null gate/review keys, and `advanceFrom` walks the template's own edges (none in a
   gateless template → the flow stays `active`). The poller and webhook got exactly this guard
   in the resolve plan (its E-R1/R2); the build's own effect never did.

2. **An entry-position auto build fails at flow creation (the J1 interaction).** The pipeline
   plan's entry-position auto-start (`flowFactory.create` → `hasAutoEntryPosition`,
   `lib/engine/runtime/flowFactory/utils/entryPositionStart.ts`) is trigger-shape-blind by
   design — pipeline and resolve are self-sufficient at entry, the build is not: a build-led
   template with an `auto` entry build starts its walk at creation,
   `BuildTriggerPlanner.triggerRuns → approvedPlan` throws
   `no plan to build — approve the plan first` (a plan-node sermon in a template that has **no
   plan node**), and `startNodeStage` contains it as a failed node at creation
   (`lib/engine/runtime/staging/stageRunner.ts` — the generic `stageError` catch). The
   template's `input_map` cannot rescue it: `runNode` applies the map _after_ `triggerRuns`
   (`stageRunner.ts` — materialization at the trigger, mapping at the run).

3. **The plan has no attach lever for a standalone build.** `approvedPlan` reads only the plan
   node's artifacts (`latestArtifact(flowId, "plan", { nodeType: NODE_KEYS.PLAN })`), so a
   `start → build` template's start-contract artifact can never feed the build. The levers that
   _do_ work today are API/templating-only and documented nowhere: `run_node` with an explicit
   `input.plan`, and the manual path's `input_map` (`runNodeManual` → `runNode` → the mapped
   field wins over the raw input — `lib/engine/runtime/staging/utils/evalInputMap.ts`). The
   engine-trigger path has no fallback at all.

4. **The chat first turn throws instead of hinting.** `BuildNode.chat`'s first turn calls
   `approvedPlan` directly (`lib/engine/nodes/kinds/build/buildNode.ts`); planless → the raw
   throw → the chat route answers 500. The C5 hint pattern (pipeline's `PIPELINE_CHAT_HINT`,
   resolve's `RESOLVE_CHAT_HINT`) never reached build — the throw is pinned as deliberate
   (`lib/engine/nodes/chatFirstTurn.test.ts`: _a never-run build with no approved plan refuses
   with the trigger's error_), but that pin predates the pattern. The rail even labels the send
   button **"Start build"** (`startLabel`), inviting the 500. (`converse` already degrades
   gracefully with no agent — `agentRunNode.ts`.)

5. **`input.branchName` is silently ignored on a whole build.** Only the refine/commit-fix path
   consumes it (`buildNode.ts` — the `branchStore.gitBranch` lookup, the explicit-branch
   finalizer precedent); `run()` always computes its own branch
   (`BuildRunSupport.branchName(ctx, config)`). A `RUN_NODE` caller passing `branchName` gets a
   silently different branch than requested — against the explicit-lever stance of both sibling
   docs.

6. **Two "latest plan" reads in one kind.** The refine-without-agent fallback reads
   `latestArtifact(flowId, "plan")` **unfiltered** (`buildNode.ts`); `approvedPlan` filters by
   the plan node. Same drift class the domain-constant rules target.

7. **The doc lies in one place and is silent in others.** `build-node.md`'s "Retries and guards"
   still says the refine fallback _"falls back to a full build with the feedback as a developer
   note"_ — the code refuses loudly when no plan artifact exists (the step-05 change,
   `buildNode.ts`: _refuses loudly instead_). The doc nowhere states the always-MR stance, the
   plan-nodeType constraint, or any standalone lever.

## Design decisions

| Decision                  | Choice                                                                                                                                                                                                                                                                                                                                                                               | Why                                                                                                                                                                                                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Gateless MR-create        | **Drop the `no pipeline gate node` throw** in `mrCreateSequence`: the sequence enqueues `mr_create` with `gateKey`/`reviewKey` as null (the payload schema already nullable), the handler creates the MR, and `advanceFrom` walks the template's edges — gateless, none, so the flow stays `active` with its flow-level MR                                                           | Everything beneath the throw is already null-tolerant; the gate is needed only for the gate/review reset (null-skipping) and the advance (template-driven); matches the delivered E-R1/R2 posture — the _useful_ work proceeds, the missing consumer is skipped, nothing throws                                                      |
| Entry-build plan source   | `BuildTriggerPlanner.triggerRuns` falls back to the node template's `input_map.plan` (evaluated over the flow context through a new narrow `NodeSupport` accessor that reuses the shared `evalJsonata`/`evalInputMapOver` path) when no plan-node artifact exists; **the artifact wins over the map**                                                                                | Node-owned fallback (AGENTS §3.2 — the planner lives in the kind); makes the J1 shape composable (auto entry build + `input_map.plan` runs at creation); the manual path already behaves this way — one behavior for both trigger paths                                                                                              |
| Misconfiguration lint     | An **entry-position** build node (no incoming `next` edges) with an `auto` trigger and **no** `input_map.plan` mapping is blocked at template save/validate/import — structure lint; `GraphStructureNode` gains an optional `inputMap` field (mirroring the H7 `trigger` field)                                                                                                      | The genuinely broken authoring shape (no artifact, no map) must fail at authoring time, not burn a failed node at every flow creation (H7 precedent). Manual and webhook/timer entry builds materialize at user/delivery time — no lint needed                                                                                       |
| Chat first turn           | Probe plan materializability (artifact **or** `input_map` plan — the same helper the planner fallback uses) before the first run; unresolvable → `BUILD_CHAT_HINT` reply, **no claim, no run**                                                                                                                                                                                       | The C5 pattern, verbatim; the "Start build"-labeled send button stops 500-ing. The pinned throw test flips — flagged as a deliberate behavior change                                                                                                                                                                                 |
| Named-branch builds       | `run()` honors `input.branchName`: resolve the branch fact (`branchStore.gitBranch` — the refine path's guard, reused), build **on it** (worktree bind / `startingRef`), the finalizer records it (`input.branchName ? gitBranch : detected` — the refine precedent); `mrCreateSequence` carries the recorded input's `branchName` into the `mr_create` payload (the named-row path) | "Name a branch and it works" — the same stance both siblings delivered; composes the whole loop on an adopted external branch: build on it → `create` **reuses the branch's existing MR** (its existing-CR-first lookup) → the gate watches it. The build becomes the fourth consumer of the branch-fact model with no new machinery |
| Latest-plan reads unified | The refine-without-agent fallback reads through `approvedPlan` (nodeType-filtered) — one definition per kind                                                                                                                                                                                                                                                                         | One "latest plan" per kind; the unfiltered read is unreachable drift                                                                                                                                                                                                                                                                 |
| Error copy                | The no-plan errors go neutral and name the levers (lint message, trigger error, chat hint — each surface names its own affordances, no sermon)                                                                                                                                                                                                                                       | The pipeline doc's C5/I2 precedent, applied to build's own upstream                                                                                                                                                                                                                                                                  |
| Always-MR stance          | **Documented, unchanged.** The kind-level effect + the DoneHandler matrix mean a build node always intends one flow-level MR; MR-less code-change work belongs to declarative agent nodes                                                                                                                                                                                            | Coherent with the reconciler's MR-producing scope guard; the build's job is code → MR → gate                                                                                                                                                                                                                                         |

## The flow

Dashed nodes are new in this design.

```mermaid
flowchart TB
  subgraph ENTRY["Who starts a standalone build"]
    E1["Plan → build edge<br/>(SDLC, artifact plan)"]
    E2["Entry-position auto build<br/>J1 starts the walk at creation"]
    E3["run_node with input<br/>(panel dialog / API)"]
    E4["Chat rail — first turn = prompt body"]
  end

  START["BuildNode.run — input: plan · branchName? · prompt · model"]
  E1 --> START
  E2 --> P0
  E3 --> P0
  E4 --> P0

  subgraph PLAN["Plan materialization — BuildTriggerPlanner"]
    P0{"plan source?"}
    P1["Plan-node artifact<br/>(approvedPlan — nodeType-filtered)"]
    P2["input_map.plan — new<br/>(shared evalJsonata seam)"]
    PERR["Typed error naming the levers — new copy<br/>(authoring lint blocks this shape at save — new)"]
    P0 -->|"artifact"| P1
    P0 -->|"no artifact"| P2
    P2 -->|"mapped plan"| P1
    P2 -->|"none"| PERR
  end
  P1 --> START

  subgraph BRANCH["Branch resolution"]
    B0{"input.branchName?"}
    B1["Computed branch<br/>(branch_pattern knob — current)"]
    B2["Named branch fact<br/>branchStore.gitBranch — new"]
    BERR["Typed error — fact unknown or ref-less — new"]
    B0 -->|"no"| B1
    B0 -->|"yes"| B2
    B2 -->|"found"| B1
    B2 -->|"miss"| BERR
  end
  START --> B0

  RUN["One build run — worktree bind / startingRef<br/>diff artifact · flows.mr_branch = result branch"]
  B1 --> RUN

  subgraph MR["mrCreateSequence — afterSuccess / afterApproval"]
    M0{"gate node?"}
    M1["gateKey + reviewKey in the payload<br/>gateReset → advance to the gate"]
    M2["null keys — new<br/>create → advanceFrom finds no edge<br/>flow stays active, poller covers the MR"]
    M0 -->|"present"| M1
    M0 -->|"absent"| M2
  end
  RUN --> MR

  ADV["build → next edge advance<br/>(gate → review → … where the template draws them)"]
  M1 --> ADV
  M2 -->|"none"| IDLE["Standing flow — MR polled,<br/>red CI emits status events, no gate trigger (delivered H6/E-R1)"]

  classDef new stroke-dasharray: 6 4
  class P2,PERR,B2,BERR,M2,IDLE new
```

---

## Case matrix

### A. Plan materialization

| #   | Case                                                             | Handling                                                                                                                                                                                           | Status                                                          |
| --- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| A1  | Plan-node artifact exists (the SDLC path)                        | `approvedPlan` wins over `input_map` — byte-identical SDLC (the map is the fallback, never the override)                                                                                           | current; precedence pinned (new test)                           |
| A2  | No artifact, `input_map.plan` present, **auto** entry build      | The planner's fallback materializes the run from the mapped plan at flow creation (J1-true) — the walk runs the build                                                                              | new                                                             |
| A3  | No artifact, `input_map.plan` present, manual/panel/API entry    | `run_node` → inputMap merge fills `plan` (works today via the manual path — pinned so the two trigger paths cannot drift)                                                                          | current; pinned (new test)                                      |
| A4  | No artifact, no map, **auto** entry build                        | **Blocked at template save/validate/import** by the structure lint; a pre-lint (already-saved) template fails at creation with the typed levers-naming error, contained as the node's `stageError` | new (lint); current (runtime failure, new copy)                 |
| A5  | No artifact, no map, manual entry                                | The input contract violation — typed, names the field (`plan is required for a build (or pass feedback for a refine)`)                                                                             | current                                                         |
| A6  | `input_map` expression fails                                     | Loud, names the field (existing `evalInputMapOver` behavior)                                                                                                                                       | current                                                         |
| A7  | `input_map.plan` evaluates to empty / non-string                 | The value never lands in the input (undefined-value skip) → A5's contract violation; the lint's presence-check does not save it at run time                                                        | current (mechanics); row new (documented)                       |
| A8  | Corrupt plan artifact meta                                       | The existing typed failure (`the approved plan artifact's meta does not satisfy the plan contract`) — unchanged; a mapped plan carries no meta to corrupt                                          | current                                                         |
| A9  | Plan artifact authored by a **non-plan** node                    | Invisible to the build (the nodeType filter) — and the refine fallback is unified onto the same filtered read, so it stops reaching across node kinds too                                          | current (build); flagged behavior change (refine fallback, new) |
| A10 | Manual/chat entry against a **draft** (unapproved) plan artifact | `approvedPlan` reads the latest artifact without checking the approval mark — the SDLC ordering is enforced by the edge, manual/chat entries build what is there                                   | current (accepted; documented here for the first time)          |

### B. Chat first turn

| #   | Case                                     | Handling                                                                                                             | Status                        |
| --- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| B1  | Plan materializable (artifact or mapped) | First turn runs — the message is the build's prompt body against the materialized plan                               | current                       |
| B2  | Nothing materializable                   | `BUILD_CHAT_HINT` reply — no claim, no run, no 500. **Flips the pinned throw** (`chatFirstTurn.test.ts` B-row)       | new (flagged behavior change) |
| B3  | Converse with no prior agent             | The existing graceful `converse` reply (no state changes)                                                            | current                       |
| B4  | Second turn after a run                  | The feedback refine (unchanged; its no-agent no-plan refusal keeps the loud copy but the hint names the same levers) | current; copy unified (new)   |

### C. Named-branch builds (`input.branchName` on a whole build)

| #   | Case                                                                   | Handling                                                                                                                                                                                                                                                             | Status                                |
| --- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| C1  | Branch fact exists and carries `gitBranch`                             | The build runs **on it** (worktree bind locally / `startingRef` in cloud — the delivered origin-only worktree fallback resolves an origin-only branch); the finalizer records the named branch (`flows.mr_branch` = it, output.branch = it, diff artifact meta = it) | new                                   |
| C2  | Branch fact exists but carries no `gitBranch`                          | Typed error — the refine path's copy, reused for the whole build (`branch fact "X" has no git branch`)                                                                                                                                                               | new (whole build; current for refine) |
| C3  | Unknown fact name                                                      | Typed error naming it — same throw shape as refine's commit-fix guard                                                                                                                                                                                                | new (whole build)                     |
| C4  | Named-branch build + MR-create                                         | The `mr_create` payload carries the recorded `branchName` → the **named-row path**: `branchStore.upsert` (mrUrl, mrIid, status `approved`) — and `create`'s existing-CR-first lookup **reuses** the branch's open MR instead of duplicating it                       | new                                   |
| C5  | The named fact is an **adopted external branch** (pipeline doc A-rows) | Full composition: resolver adoption (delivered) → build on the adopted branch → its MR reused → the gate watches it. Push permissions remain a host-level concern (the pipeline doc's C7 posture)                                                                    | new (composition of delivered parts)  |
| C6  | SDLC chain runs                                                        | `branchName` is always null on the chain's build inputs → computed branch, flow-level MR path — byte-identical (pin)                                                                                                                                                 | current; pinned (new test)            |
| C7  | `branchName` + `feedback` (refine / commit-fix)                        | Unchanged semantics — the existing explicit-branch path                                                                                                                                                                                                              | current                               |
| C8  | Restart mid-build of a named-branch run                                | `recover`/`recoverBranch` prefers the recorded input's `branchName` (re-resolved through the fact) over the agent-reported branch                                                                                                                                    | new (pin)                             |

### D. Gateless MR-create and post-build containment

| #   | Case                                                   | Handling                                                                                                                                                                                                                         | Status                                          |
| --- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| D1  | Build-only template, approval gate off                 | `afterSuccess` → `mr_create` enqueued with null gate/review keys → the flow-level MR lands → `advanceFrom` finds no edge → **the flow stays `active`**, the poller covers the MR (branch-row and flow-level coverage both exist) | new (the throw is gone)                         |
| D2  | Build-only template, approval gate **on**              | Approval → `afterApproval` → same creation; the enqueue-time `approvalRequired` snapshot still selects the exhausted-fix handback (`mrHandback` → `awaiting_approval`)                                                           | current (machinery); reachable standalone (new) |
| D3  | Gate present (the SDLC shape)                          | Byte-identical — the keys ride as today, `gateReset` + advance unchanged (pin)                                                                                                                                                   | current; pinned (new test)                      |
| D4  | Commit-fix budget exhausted (gateless)                 | `mrFail` → `failed` + the `mr_failed` event naming the retry — the Retry button, no approval prompt                                                                                                                              | current (unaffected)                            |
| D5  | Genuinely interrupted creation (crash before persist)  | The DoneHandler revert still owns it — only a truly job-less, MR-less, approval-off, MR-producing `done` reverts                                                                                                                 | current (unaffected)                            |
| D6  | Red pipeline on a gateless build flow                  | The status event is emitted, the gate trigger is skipped (the delivered E-R1/R2 guards) — no `poll:` error spam                                                                                                                  | delivered; pinned here for the build-led shape  |
| D7  | Entry build with `wait_for_approval` and a plan source | Runs to its hold (`awaiting_approval`) at creation — the documented approval-Start semantics change (`entryPositionAutoStart.test.ts`)                                                                                           | current (pin)                                   |

### E. Failure modes (typed, levers named)

| #   | Case                                               | Handling                                                                                                                                              |
| --- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | No plan anywhere (trigger path, pre-lint template) | Typed error: `no plan to build yet — approve a plan first, or feed one via the build node's input_map (template editor)` — never the plan-node sermon |
| E2  | Branch fact miss (unknown / ref-less)              | The refine guard's copy, reused — `branch fact "X" has no git branch` / unknown-name error                                                            |
| E3  | MR-create infra failure                            | The journal auto-retries with backoff, terminal-fails past `MAX_ATTEMPTS` (current, pinned)                                                           |
| E4  | Corrupt plan meta                                  | The existing typed failure (current)                                                                                                                  |
| E5  | `input_map` evaluation failure                     | Loud with the field name (current)                                                                                                                    |

### F. Chain composition

| #   | Case                                                                                 | Handling                                                                                                                                                                          | Status                                                                        |
| --- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| F1  | `build → gate → review → resolve` custom template (plan via artifact or `input_map`) | The SDLC loop minus the plan node: every stage's role lookups (`gateKey`, `keyOfRole`) work without the missing kinds — the gateless throw is gone; each delivered guard composes | new (composition)                                                             |
| F2  | Duplicate build triggers while running (poller/webhook/manual)                       | The gateway claim's duplicate fence — one run, typed skip events                                                                                                                  | current (pin, `duplicateTrigger.test.ts` precedent — extend to the build key) |
| F3  | Plan → build (SDLC)                                                                  | Unchanged — A1 precedence pin, the B10-style regression set                                                                                                                       | current; pinned                                                               |

### G. UX surface

| #   | Case                                   | Handling                                                                                                                                                                                                                                                                                                                                                                                                                     | Status                       |
| --- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| G1  | Pending, never-run build panel         | The footer grows a **Start build** affordance opening a build input dialog (`BuildInputDialog` + `BuildPlanFields`, mirroring the pipeline `inputDialog` shape): a **Plan** textarea (required) and an optional monospace **Branch** field; submit dispatches `run_node` with `{ plan, branchName? }`. Loading / error / empty per AGENTS §2.8 (submit pending state, inline error with retry, disabled while the node runs) | new                          |
| G2  | Planless pending footer copy           | The current `The diff appears here once the build finishes.` is misleading when nothing will start it — replaced by an explicit empty state naming the levers (approve a plan, feed one via the dialog, or the node's `input_map`)                                                                                                                                                                                           | new                          |
| G3  | Chat hint                              | `BUILD_CHAT_HINT` — neutral, names the levers (the panel dialog, the `input_map`, or running the plan node first)                                                                                                                                                                                                                                                                                                            | new                          |
| G4  | Failed entry build (pre-lint template) | The feed's error event and the panel's failure notice carry the levers-naming copy (E1) — the failure is legible without the template source                                                                                                                                                                                                                                                                                 | new (copy)                   |
| G5  | Authoring lint                         | The template editor's lint list shows the entry-build message (the H7 precedent's surface)                                                                                                                                                                                                                                                                                                                                   | new                          |
| G6  | SDLC pending build                     | Unchanged — the plan → build edge usually wins; a manual start with a typed plan is a legitimate override (A10), the dialog does not special-case it                                                                                                                                                                                                                                                                         | new (affordance; documented) |

---

## Output and propagation

**No schema changes.** `BuildOutput` keeps `{branch, latestArtifact}`. The one semantic upgrade
is `BuildInput.branchName`: on a whole build it now **selects the branch the run builds on** (C
rows) instead of being silently ignored — the schema comment ("named branch fact targeted by a
commit-fix run") is updated in the same PR. Propagation after the build is unchanged
(`afterSuccess`/`afterApproval` → `mrCreateSequence` → template edges); Watch/gate machinery
downstream is the pipeline doc's territory and untouched here.

## Config knobs

**None added.** The plan attach lever is the template's `input_map` (existing §3 machinery) and
the panel dialog; the branch lever is `input.branchName` (existing field, upgraded semantics);
`branch_pattern`, `prompt_body`, `max_commit_fix_attempts`, `mcp_sources` are untouched.

## Rollout

| Phase                              | Content                                                                                                                                                                                                                                                                                                              | Depends on                | Status    |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | --------- |
| 1 — gateless honesty & plan levers | Drop the `no pipeline gate node` throw in `mrCreateSequence` (D1–D5); the planner's `input_map.plan` fallback (A2/A3) through the new `NodeSupport` map-evaluation accessor; the neutral no-plan error copy (E1); the latest-plan read unification (A9); `build-node.md` not yet touched (lands with Phase 4's flip) | —                         | delivered |
| 2 — chat & branch levers           | `BUILD_CHAT_HINT` + the shared materializability probe (B2 — flips the pinned throw test); `branchName` honored on the whole build with the typed guards (C1–C3), the finalizer's named-branch record, and the `mr_create` payload passthrough (C4); the recover preference (C8); SDLC pins (A1, C6, F3)             | Phase 1's probe helper    | delivered |
| 3 — authoring lint                 | The entry-build structure lint (`GraphStructureNode.inputMap`, entry-position + auto + no plan mapping) at save/validate/import (A4); the lint message constant                                                                                                                                                      | independent of Phases 1–2 | delivered |
| 4 — UI & docs                      | `BuildInputDialog` + footer/empty-state copy (G1/G2/G6); event copy (G4); `build-node.md` updated in the same PR (the refine-guard correction, the always-MR stance, the standalone levers); this doc flips to `current`                                                                                             | Phases 1–2                | delivered |

## Testing matrix

- **Gateless (fake host):** a build-only template, gate off → the build lands `done`, the flow
  MR exists, the flow stays `active`, no `this flow template has no pipeline gate node` event
  (D1); gate on → approval → creation (D2); the SDLC byte-parity pin (D3); exhausted commit-fix
  → `mrFail` (D4); a killed `mr_create` still reverts via the DoneHandler (D5).
- **Plan materialization (fake host):** artifact beats `input_map` (A1 pin); auto entry build +
  `input_map.plan` runs at creation (A2); manual `run_node` + map (A3 pin — both trigger paths
  materialize identically); no source → the levers-naming error (E1); expression failure and
  empty-map-value rows (A6/A7); corrupt-meta typed failure unchanged (A8).
- **Lint:** entry auto build without a plan mapping rejected at save/validate/import (A4);
  `input_map`-fed and plan-upstream shapes pass; manual and webhook/timer entries pass; the SDLC
  seeded template passes (its plan is upstream, the build is not entry-position).
- **Chat:** materializable first turn runs (B1); planless first turn → the hint, no claim, no
  run, no 500 (B2 — the flipped pin asserted); converse without an agent still answers (B3).
- **Named-branch builds (fake host):** build on a fact's `gitBranch` → output.branch and the
  diff meta carry it (C1); ref-less and unknown facts fail typed (C2/C3); the `mr_create`
  payload carries the branchName and the named row is upserted, an existing MR reused — no
  duplicate CR call (C4); adopted-external-branch composition end-to-end: adopt → build → reuse
  → gate watch (C5); the SDLC build input's `branchName` is always null (C6 pin); recover
  prefers the recorded branchName (C8).
- **Composition:** the gateless four-stage loop (`build → gate → review → resolve`) end-to-end
  (F1); duplicate build triggers collapse to one run (F2).
- **UX:** the dialog dispatches `run_node` with `{plan, branchName}` and handles pending/error
  states (G1); the planless pending footer renders the levers empty state (G2); the hint renders
  in the rail (G3).

## Accepted trade-offs

1. **The plan artifact beats `input_map` silently (A1).** An author's mapped plan is ignored
   once a plan artifact exists. Tripwire: the run's recorded input blob carries the plan the run
   actually used. Accepted to keep the SDLC byte-identical.
2. **B2 flips a pinned behavior** — the planless chat first turn answered a 500-by-design; it
   now answers the hint. The old pin's intent ("never build from an empty string silently") is
   preserved: nothing runs, nothing is fabricated.
3. **Named-branch builds push to external branches** — the same permission posture the pipeline
   doc accepted for gate fix runs (its C7); bounded by the host, tripwired by the diff artifact
   and the MR-create event naming the branch.
4. **The always-MR stance stands** — an MR-less builtin build is unexpressible (the kind-level
   effect + the DoneHandler matrix); declarative agent nodes cover that authoring intent. This
   design documents the constraint rather than adding an `mr_enabled` knob.
5. **The lint checks the mapping's _presence_, not its value** — a plan-mapped entry that
   evaluates empty still fails at run time with the typed contract event (A7). Authoring-time
   value evaluation would duplicate the runtime's JSONata machinery in the linter.
6. **The refine fallback's read is narrowed** (A9) — a plan-kind artifact authored by a non-plan
   node no longer feeds the refine fallback. Flagged as a deliberate unification; no known
   template authors plan artifacts outside the plan node.
7. **The creation walk can race a fast build's MR-create (found during the F1 pin).**
   `flowEngine.start`'s walk starts every join-satisfied auto node inline, so a build that
   finishes _inside_ the walk can have its downstream gate claimed before the bg `mr_create`
   lands — the gate attempt fails with the resolver's typed no-MR error, and the sequence's
   later `advanceFrom` no-ops on the non-pending gate (sometimes self-healed by the creation's
   `gateReset`, sometimes stranded). Production timing cannot hit it — a real build runs for
   minutes and the walk exits long before its outcome — and the F1 pin works around it with the
   approval hold (the documented choice in `tests/engine-overhaul/buildLoopComposition.test.ts`).
   The general fix — the walk snapshots join states before starting anything, leaving all
   mid-walk advancement to the post-terminal machinery (step 07's single-place doctrine) — is an
   engine-walk semantics change that needs its own invariant pass; tracked as follow-up, not
   smuggled into this design.

## Out of scope

- Conversational plan intake for planless builds — the plan node stays the chat-driven plan
  authoring surface; the dialog and `input_map` are the attach levers.
- A dedicated `build` flow action (mirroring `pipeline`/`resolve` + branch) — `run_node` with
  `input` covers the dialog and the API; reconsider only if the dialog outgrows it.
- A chat plan/branch picker (first turns stay single-source).
- MR-less build stance (trade-off 4).
- Multi-branch plan decomposition (stays deleted — `build-node.md`'s contract).
- The draft-plan wrinkle's semantics (A10) — documented, not changed.

## Related code index

| Concern                                           | Location                                                                                                                   |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Build def (run / refine / chat / recover)         | `lib/engine/nodes/kinds/build/buildNode.ts`                                                                                |
| Trigger materialization + the new plan fallback   | `lib/engine/nodes/kinds/build/buildTriggerPlanner.ts`                                                                      |
| Shared input-map evaluation (the fallback's seam) | `lib/engine/runtime/staging/utils/evalInputMap.ts`, `lib/engine/nodes/shared/nodeSupport.ts` (new accessor)                |
| MR-create sequence (the gateless guard)           | `lib/engine/nodes/chains/sdlcChain.ts` (`mrCreateSequence`, `dispatchJournaledMrCreate`)                                   |
| Journaled creation (null-tolerant payload)        | `lib/engine/runtime/jobs/mrCreateHandler.ts`, `lib/engine/runtime/jobs/schemas/jobPayloads.ts`                             |
| MR create/reuse + gate/review reset               | `lib/engine/nodes/kinds/mergeRequest/mergeRequestService/mergeRequestService.ts`                                           |
| DoneHandler revert (the backstop)                 | `lib/engine/runtime/reconcile/doneHandler.ts`, `lib/engine/runtime/reconcile/utils/mrProducingNode.ts`                     |
| Branch-fact persistence + the named-MR path       | `lib/engine/nodes/kinds/build/branchStore/branchStore.ts`                                                                  |
| Entry-position auto-start (the J1 condition)      | `lib/engine/runtime/flowFactory/utils/entryPositionStart.ts`, `lib/engine/runtime/flowFactory.ts`                          |
| Trigger staging (the materialize-then-map order)  | `lib/engine/runtime/staging/stageRunner.ts` (`startNodeStage`, `runNode`)                                                  |
| Manual runs (the `run_node` lever)                | `lib/engine/flow/flowManualRunService.ts`, `app/api/flows/[id]/action/route.ts`                                            |
| Chat first turn + the new hint                    | `lib/engine/nodes/kinds/build/buildNode.ts` (`chat`), `lib/engine/nodes/kinds/build/constants/chatHint.ts` (new)           |
| Structure lint (the entry-build rule)             | `lib/engine/templates/graphStructure.ts`                                                                                   |
| Delivered sibling plans                           | [`resolve-external-branch.md`](./resolve-external-branch.md), [`pipeline-external-watch.md`](./pipeline-external-watch.md) |
| Current build behavior (baseline)                 | [`build-node.md`](./build-node.md)                                                                                         |
| Panel                                             | `components/flows/panels/views/components/BuildView.tsx`, `components/flows/panels/views/components/build/`                |
