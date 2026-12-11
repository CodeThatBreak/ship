---
node_key: build
kind: builtin
status: current
owner: engine+flows
last_reviewed: 2026-11-30
---

# Build node

## Summary

The built-in build node turns the single approved plan into code: one build run on one git branch (in a local git worktree or a cloud checkout), a published `diff` artifact, and one flow-level merge request. MR creation is the build's declared `afterApproval` / `afterSuccess` effect (`SdlcChain.mrCreateSequence`): when the flow's approval gate is on, a generic `approve_node` ("Accept & create MR") dispatches it; when the gate is off, it runs automatically the moment the build succeeds — with a bounded commit-fix agent on push rejection either way — and hands off to the pipeline gate. Plans are not decomposed into branches, and the build does not create or enumerate `Branch` fact rows; those rows remain generic state for declarative agents.

## Capabilities contract

| Field        | Value          | UI / engine effect                                                                                      |
| ------------ | -------------- | ------------------------------------------------------------------------------------------------------- |
| `refinable`  | `true`         | Chat rail is shown; a message reruns the build with the text as `feedback` (the `build_refine` prompt). |
| `chatMode`   | —              | Generic `NodeChat` rail (refine / converse toggle).                                                     |
| `promptNode` | `build`        | Prompt preview reads `previewPrompt` via `GET /prompt?node=build` directly.                             |
| `panelTitle` | `Code changes` | Panel header title.                                                                                     |

Engine-only (not serialized to UI):

- `chainRole: build` — the SDLC chain resolves the build role by key.
- Approval is the generic gate, not a build capability: `BuildFinalizer`, refine and recovery return `done`, and the central outcome policy holds the build at `awaiting_approval` only when the flow's `wait_for_approval` flag is on (the seeded SDLC template defaults the flag ON for build nodes). MR creation is registered for BOTH lifecycles (`afterSuccess` gate-off / `afterApproval` gate-on).
- `edges: [[pipeline, "next"]]`, `order: 20` — graph position between plan and pipeline.

## User-visible phases

### Phase 1 — Build running

- **Entry:** The plan finalized — `PlanFinalizer` marked the latest plan artifact approved and released the plan → build edge (via the generic approval when the plan's gate is on, automatically when it is off); the approved plan artifact is the run input.
- **Surface:** Panel running state (`Agent is implementing the plan…`) plus the event feed; the plan checklist turns green as the agent reports progress.
- **Action:** None required; chat can steer (Phase 4).
- **Outcome:** Branch pushed, `diff` artifact saved, `flows.mr_branch` set. The node rests on the gate's terminal — `awaiting_approval` when the flow's approval flag is on, `done` when it is off (the MR-create sequence then dispatches on its own). Exactly one build run materializes from the approved plan; no plan-branch rows or per-branch runs are created.

### Phase 2 — Diff review and approval (gate on)

- **Entry:** Node `awaiting_approval` (the flow's `wait_for_approval` flag is on).
- **Surface:** `BuildView` — latest `diff` artifact, plan-step progress, usage, and one footer approval action.
- **Action:** `Accept & create MR` → generic `approve_node` with the build node's key; no branch selector or branch payload.
- **Outcome:** Node `approved`; the `afterApproval` effect starts the MR-create sequence — one flow-level MR (bounded commit-fix agent on hook rejection, `max_commit_fix_attempts`, default 2). Failure emits `mr_failed` and hands back: the node returns to `awaiting_approval` (gate on — the button becomes a retry) or transitions to `failed` (gate off — Retry, no approval prompt). Success advances to the pipeline gate.

### Phase 3 — Automatic MR creation (gate off)

- **Entry:** Node `done` with the approval flag off; no MR exists yet.
- **Surface:** `BuildView` renders the same "Creating the merge request…" busy state while the sequence runs.
- **Action:** None — the `afterSuccess` effect dispatches `mr_create` automatically (journaled through the jobs table, deduped per flow).
- **Outcome:** Same as Phase 2's success path: one flow-level MR, then the build → pipeline edge advances. A budget-exhausted commit-fix loop fails the node visibly (`mr_failed` + `mrFail` transition → `failed`); a job-less, MR-less `done` build is reverted to `failed` by the reconciler (`DoneHandler`).

### Phase 4 — Chat refine

- **Entry:** Any time after a build agent exists (or none — see guards).
- **Surface:** Chat rail.
- **Action:** Send a message → rerun with `feedback` (refine mode) or a read-only question (converse mode).
- **Outcome:** Follow-up run on the same branch, new `diff` artifact (meta carries `feedback`); the node returns to the gate's terminal (`awaiting_approval` when the flow's gate is on, `done` when off).

## UI architecture

### Workspace routing

`components/flows/panels/panelFactory.tsx`:

- Panel: `node.type === 'build'` → `BuildView`.
- Chat: `capabilities.refinable` (no `chatMode`) → generic `NodeChat`.

### Panel (`BuildView`)

- Reads `node.artifacts` (kind `diff`), `flow.planSteps`, the flow-level MR fields, and events from the panel context; no own fetching beyond `ArtifactLoader`.
- `Code diff`: latest diff; `Steps`: checklist progress; `Usage`: run usage. The footer has one approve button and an `mr_failed` error/retry alert derived from the event stream (`mrErrorFor`). The approve affordance shows while the node is `awaiting_approval`; when the gate is off and the node rests at `done` with no MR yet, the view recognizes the automatic MR path and shows the "Creating the merge request" busy state instead (`useBuildView.creatingMr`).
- A pending, never-run build (`useBuildView.canStartBuild`) offers a **Start build** button opening the build input dialog — a required Plan textarea plus an optional monospace branch-fact name — dispatching `run_node` with `{ plan, branchName }`; the footer's empty state names the levers ("No build yet — approve a plan in the Plan panel, or start one here with a plan.").
- There are no per-plan-branch cards, branch pickers, per-branch approve actions, or “accept all” action.
- Busy state: `approved` — or `done` with no MR yet (the approval-off automatic path) — renders a "Creating the merge request" message until the MR exists.

### Chat rail

Generic `NodeChat`: refine sends rerun the node with the message as `feedback`; converse questions hit the existing agent without state changes. Sends go to `POST /api/flows/:id/chat` with `nodeKey`.

### Async states

- Running: `PanelShell` `runningLabel`; MR creation: footer busy message.
- Diff loading: `ArtifactLoader`; empty: `EmptyHint` ("No changes yet.").
- Worktree badges (flows list): `useWorktreeStatus` polls `GET /api/flows/worktree-status` every 5 s with `keepPreviousData` (dirty / ahead / behind per local flow).

### Key files

- `components/flows/panels/views/components/BuildView.tsx`, `views/components/build/` (hook, types, input dialog)
- `components/flows/panels/components/node/NodeChat.tsx`, `components/flows/panels/panelFactory.tsx`
- `components/flows/hooks/useWorktreeStatus.ts`

## Backend architecture

### Node class

`BuildNode` (`lib/engine/nodes/kinds/build/buildNode.ts`) extends `AgentRunNode<BuildInput, BuildOutput>`; key `build`.

### Collaborators

- `BuildTriggerPlanner` — validates the approved plan artifact and materializes exactly one build run, carrying the plan run's model into it.
- `BuildPromptAssembler` — composes the whole-plan prompt, checklist context, and build-progress contract.
- `BuildFinalizer` — applies checklist progress, records the result branch on the flow, writes the `diff` artifact, and returns the `done` outcome (the central approval policy turns it into the hold when the gate is on). It does not upsert a `Branch` row or tag the run with a branch id.
- `BuildRunSupport` — branch naming, worktree binding, result-branch detection, and `diff` artifact writes.
- `BranchStore` (`branchStore`) — generic branch-fact persistence and named-fact lookup for declarative agents and commit-fix targeting; it is not a plan-decomposition store.
- `planSteps` — checklist reads (`markdown`) and `build-progress` application (`markDone`).
- `prompts` (PromptLibrary), `BranchNameGenerator`, `worktreeManager`, `mcpSourcesOf` — prompt assembly, naming, local checkouts, and ambient MCP config.

### Run lifecycle (`run`)

1. `triggerRuns(ctx)`: the plan-node artifact is the plan source when one exists; with no artifact, the node template's `input_map.plan` (evaluated over the flow context) materializes the run instead — the artifact always wins over the map (the map is the fallback, never the override). With neither source the run fails typed, naming the levers: "no plan to build yet — approve a plan first, or feed one via the build node's input_map (template editor)". A corrupt plan meta is a typed failure; exactly one build run is materialized, carrying the plan run's validated model when the artifact supplied it (a mapped plan carries no plan-run model).
2. `run(ctx, input, config)`: `feedback` present → `refine`. Otherwise compose the prompt (instructions + whole plan + checklist block with the `build-progress` contract; the `prompt_body` knob folds in), then resolve the branch: a named `input.branchName` selects the branch — the named branch fact's git branch, resolved through the same typed guard the refine/commit-fix path uses (an unknown fact or a fact without a git branch fails with copy naming the fact, e.g. `branch fact "X" has no git branch — cannot build on it`); with no `branchName`, one computed `branch_pattern` branch (the SDLC path). Bind the worktree (cloud mode starts from the fact's ref on a named-branch build, the default ref on a computed one), and `execute` the agent on that branch.
3. `BuildFinalizer.finalize`: apply `build-progress` to the checklist, resolve the pushed branch (worktree HEAD locally, agent-reported in cloud; on a named-branch build the recorded branch is the named fact's git branch outright — `input.branchName ? gitBranch : detected`), set `flows.mr_branch`, save the `diff` artifact (its meta carries the branch), and return `done` (held at `awaiting_approval` by the central gate when the flow's flag is on). It does not upsert a `Branch` row or tag the run with a branch id.
4. Orphaned runs (restart mid-build) recover via `recover` / `recoverBranch`: the branch is the recorded input's `branchName` fact ref when one resolves (re-resolved through the store; every miss — no blob, absent field, ref-less fact — falls back to the agent-reported branch or the flow's build branch, never a recovery crash), and the `diff` artifact is rebuilt before the node re-gates.

### Chat lifecycle (`chat` / `converse`)

The first turn on a never-run node probes plan materializability (the plan-node artifact **or** the node template's `input_map.plan`): a plan is materializable → the message runs as the editable build prompt body against it; nothing is materializable → the turn answers the neutral `BUILD_CHAT_HINT` ("No plan to build yet — approve a plan in the Plan panel, or feed one via the build node's input_map (template editor) or the panel's plan input.") with **no claim and no run** — the planless first turn never 500s. Later turns use the default `AgentRunNode.chat` path: rerun with the message mapped into `feedback` (`build_refine` prompt, `followUpOn` the recorded agent). With no prior agent, refine refuses loudly when no plan artifact exists (`build refine has no build agent to follow up on and no approved plan to build from — start a build first`) — it never builds from an empty plan; with a plan it runs a full build plus a "Developer note". A named `branchName` is accepted for an internal commit-fix run against an established branch fact (and for a whole build — see Run lifecycle); it is not a plan-branch choice.

The reply envelope never holds a live build run: the finalizer's fence parse swallows everything, so an `AgentReplySignal` can only surface through recovery's restart-window replay (`recover` replays a recorded reply envelope as the hold, never `manual`).

### Approval and advance

The build never has a bespoke approval path. `BuildFinalizer` publishes `done` through the single `applyOutcome` door; when the flow's `wait_for_approval` flag is on, the central policy holds the node at `awaiting_approval` and the generic `approve_node` action (`flowEngine.approvals.approveNode` → the `approve` transition) releases it — its label stays **Accept & create MR**. Either way (`afterApproval` gate-on, `afterSuccess` gate-off), the effect registry dispatches **`SdlcChain.mrCreateSequence`**: `MergeRequestService.createWithFixes` creates or reuses one MR from `flows.mr_branch` (bounded commit-fix on push rejection), persists `mr_url` / `mr_iid` / `gitlab_project_id` on the flow, and the build → pipeline edge advances. The enqueue payload carries the build's recorded `branchName` when one was named (the named-MR path: `create` reuses the branch's open MR instead of duplicating it and upserts the named branch-fact row; the SDLC chain always records `branchName: null`, so the payload simply omits the field there — byte-identical). The enqueue payload carries the flow's gate as an `approvalRequired` snapshot — the handler's exhausted-fix terminal (`mrHandback` → `awaiting_approval` gate-on, `mrFail` → `failed` gate-off; pre-cutover payloads without the field default to gate-on) and the commit-fix handback target (`commitFix` claims from `approved` AND `done`) both read that snapshot, never the live graph. MR creation never enumerates `Branch` rows; named branch-fact MR creation belongs to the declarative `create_change_request` verb.

### Branch naming

Built-in `{prefix}/{slug}-{id}` (`feature`/`bugfix` prefix from the ticket type; `{id}` is the final six characters of the flow id). The `branch_pattern` knob accepts exactly `{prefix}`, `{slug}`, `{ticket}`, and `{id}`. There is no `{suffix}` token.

### Standalone-build posture

The build composes into standalone (non-SDLC) templates; the details live in [`build-standalone-flows.md`](./build-standalone-flows.md):

- **Plan levers.** The trigger path falls back to the node template's `input_map.plan` when no plan-node artifact exists (the artifact always wins); the panel's build input dialog dispatches `run_node` with an explicit `input.plan` (plus an optional `branchName` fact).
- **Entry-build lint.** An entry-position build node with an `auto` trigger and no `input_map.plan` mapping is blocked at template save/validate/import — a plan-less auto entry build would otherwise fail at every flow creation (`an entry auto build has no plan source — put a plan node upstream, or feed plan via the node's input_map`).
- **Gateless MR-create.** With no pipeline gate node, `mrCreateSequence` enqueues `mr_create` with null gate/review keys, the flow-level MR still lands, and `advanceFrom` finds no edge — the flow stays `active` and the poller covers the MR; the old `no pipeline gate node` throw (which reverted every finished build to `failed`) is gone.
- **Always-MR stance.** The kind-level `afterSuccess`/`afterApproval` effect plus the reconciler's DoneHandler matrix mean a build node always intends one flow-level MR; MR-less code-change work belongs to declarative agent nodes, not to an `mr_enabled` knob.

### Key files

- `lib/engine/nodes/kinds/build/buildNode.ts`, `buildTriggerPlanner.ts`, `buildPromptAssembler.ts`, `buildFinalizer.ts`, `buildRunSupport.ts`, `branchStore/branchStore.ts`, `schema.ts`
- `lib/engine/nodes/chains/sdlcChain.ts` (`approveBuild`)

## API surface

### HTTP

| Route                                  | Caller                           | Purpose                                                                                                            |
| -------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `POST /api/flows/:id/action`           | `BuildView`                      | All actions below.                                                                                                 |
| `POST /api/flows/:id/chat`             | `NodeChat`                       | Refine / converse turns → `BuildNode.chat`.                                                                        |
| `GET /api/flows/:id/prompt?node=build` | Prompt preview (`useFlowPrompt`) | `previewPrompt` assembly (same path as `run`).                                                                     |
| `GET /api/flows/worktree-status`       | `useWorktreeStatus` (flows list) | Per-flow worktree `dirty` / `ahead` / `behind` for local flows.                                                    |
| `GET /api/flows/:id`                   | Flow snapshot                    | Flow-level MR fields and `planSteps` checklist state; generic branch facts remain available to declarative panels. |

### Flow actions

| Action             | When                            | Engine                                                                                    |
| ------------------ | ------------------------------- | ----------------------------------------------------------------------------------------- |
| `approve_node`     | Diff held for the approval gate | Generic approve transition → the `afterApproval` MR-create sequence; no branch parameter. |
| `retry` / `cancel` | Failed / stuck run              | Standard node lifecycle.                                                                  |

### Actions not used

- `approve_plan`, `update_plan_steps`, `set_plan_step` — plan-node actions.
- `approve_build` — deleted; the build dispatches the generic `approve_node` like every kind.

## Data model

### Input

`BuildInput`: `plan` (nullable; required unless `feedback`), `prompt`, `promptIsBody`, `branchName` (nullable; on a whole build it **selects the branch the run builds on** — the named branch fact, with the finalizer recording it and the `mr_create` payload carrying it; on a refine it stays the commit-fix target), `feedback`, `model`. Normal SDLC builds leave `branchName` null. There is no `branchInfo` / `BuildBranchInfo` and no per-plan-branch input.

### Output / artifacts

`BuildOutput`: `{branch, latestArtifact}`. Artifacts: kind `diff`, meta `{branch, stat, feedback?, recovered?}`.

### Side effects

- `flows.mr_branch` set to the result branch; MR creation (either lifecycle) persists the one flow-level MR's `mr_url` / `mr_iid` / `gitlab_project_id`.
- `plan_steps`: checklist rows synced from the published plan, updated by hand edits and by `build-progress`.
- Local worktrees under the flow's workspace.
- No built-in `branches` rows are created from plan steps, and there is no `runs.branch_id` tagging. Generic branch facts may exist independently for declarative agents.

## Agent contracts

### Prompt keys

`build` (run), `build_refine` (chat refine).

### Response shapes

Whole build: free-form reply plus completed step ids reported through the authenticated `claim_checklist_progress` tool, with the terminal ` ```json build-progress ` block `{"completed": ["s1", …]}` as the fallback. Parsed fence ids are merged into checklist `done` marks; a missing/unparseable report while steps remain pending fails the node.

### Retries and guards

- Missing plan throws before any run (the typed, levers-naming copy); a refine without a build agent **refuses loudly** when no plan artifact exists — `build refine has no build agent to follow up on and no approved plan to build from — start a build first` — never a silent build from an empty plan; with a plan artifact present it runs a full build with the feedback as a developer note. The refine fallback reads through the same nodeType-filtered "latest plan" read the trigger path uses (plan-node artifacts only).
- Branch names validated (`BranchNameValidator.rejectInvalidShape`, `BranchNameValidator.assertValid`).
- Bounded fix loop: `max_commit_fix_attempts` (MR creation) — exhaustion fails visibly, never loops silently.
- Reconcile requires `flow.mrIid` for an `approved` built-in build. An MR attached only to an unrelated branch-fact row does not satisfy that flow-level requirement. A gate-off build resting `done` with no flow MR and no live `mr_create` job is reverted to a visible `failed` by the reconciler's `DoneHandler` (recency window + MR-producing + gate-off guards; `mrFail` transition + typed event).

## Out of scope

- Plan authoring — see `plan-node.md`.
- MR creation internals (`mergeRequests` service, commit-fix), the pipeline gate, review/resolve — separate docs.
- Worktree lifecycle internals (`worktreeManager`) and webhook/poller machinery.

## Related code index

| Concern                                      | Location                                                                                              |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Build def (run / refine / recover)           | `lib/engine/nodes/kinds/build/buildNode.ts`                                                           |
| Shared branch/worktree/diff machinery        | `lib/engine/nodes/kinds/build/buildRunSupport.ts`                                                     |
| Input/output + trigger payload schemas       | `lib/engine/nodes/kinds/build/schema.ts`                                                              |
| Generic branch-fact rows (not plan branches) | `lib/engine/nodes/kinds/build/branchStore/branchStore.ts`                                             |
| MR-create effect (both lifecycles)           | `lib/engine/nodes/chains/sdlcChain.ts` (`mrCreateSequence`), `lib/engine/nodes/chains/sdlcEffects.ts` |
| Gate-off MR-less reconcile revert            | `lib/engine/runtime/reconcile/doneHandler.ts`                                                         |
| Panel / chat rail                            | `components/flows/panels/views/components/BuildView.tsx`, `panels/components/node/NodeChat.tsx`       |
| Worktree status route + hook                 | `app/api/flows/worktree-status/route.ts`, `components/flows/hooks/useWorktreeStatus.ts`               |
