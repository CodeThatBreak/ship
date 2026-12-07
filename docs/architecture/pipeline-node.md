---
node_key: pipeline
kind: builtin
status: current
owner: engine+flows
last_reviewed: 2026-11-29
---

# Pipeline node

## Summary

The pipeline node is the CI gate between the build's merge request and code review: it watches the MR's head pipeline, triggers one via the git host API when none starts on its own (manual-CI projects), plays manual jobs, and waits for green. On failure it runs a bounded fix agent — failed job logs in, code push to the same branch out — and re-watches the new head pipeline, looping until green or budget exhausted. By default only a green gate completes the node (`done`) and lets the chain advance to review — but a **watch-mode** gate (`max_fix_attempts: 0`) records the pipeline's status on every terminal and completes `done` without blocking, and a **merged/closed MR** also completes `done`, releasing the gate with the last-seen status (design: [`pipeline-external-watch.md`](./pipeline-external-watch.md)).

Unlike the other agent nodes it has no approval step and no dedicated conversation mode: chat messages rerun the gate with the text as developer `message` for the next fix run.

## Capabilities contract

| Field        | Value         | UI / engine effect                                                             |
| ------------ | ------------- | ------------------------------------------------------------------------------ |
| `refinable`  | `true`        | Chat rail is shown; a message reruns the gate with the text as `message`.      |
| `chatMode`   | —             | Generic `NodeChat` rail.                                                       |
| `promptNode` | —             | The prompt modal reads `GET /prompt?node=pipeline` directly (`previewPrompt`). |
| `panelTitle` | `CI pipeline` | Panel header title.                                                            |

Engine-only (not serialized to UI):

- `waitForKind: pipeline` — the engine resolves a template's gate node through this event-source marker (`flowEngine.gateKey`), not a literal key.
- `edges: [[review, "next"]]`, `order: 25` — graph position between build and review.
- Approval: the gate carries the same generic `wait_for_approval` flag as every kind, but its seeded trigger leaves it off — its terminal states are `done` and `failed`.
- Template lint: a `debounced` node with `wait_for: pipeline` is rejected at template save/validate (`lib/engine/templates/graphStructure.ts`) — the debounced arm path only handles `comments`, so the combination would otherwise dead-pend silently.

## User-visible phases

### Phase 1 — Watching

- **Entry:** An MR exists — normally right after the build's MR-create effect created it (the chain starts the gate via the build → pipeline edge), or adopted from a named branch; also on manual `Check pipeline`, a poller-detected failed head pipeline, or a git host webhook. A gate-only template's `auto` gate also starts at flow creation: `flowFactory.create` runs the start walk when any entry-position node (no incoming `next` edges) is `auto` or debounced-comments.
- **Surface:** Panel running state (`Waiting for a green pipeline…`) plus `pipeline` events (`pipeline #N: <status>`) emitted on status change.
- **Action:** None required; the loop polls every `poll_interval_sec` (default 20 s).
- **Outcome:** Side-effect-free until the watched pipeline turns terminal. A missing head pipeline is auto-triggered once per episode (`auto_trigger_pipeline`); `manual` / `blocked` pipelines have their manual jobs played via the API (bounded at 20 plays per pipeline, `play_manual_jobs`).

### Phase 2 — Fixing

- **Entry:** Watched pipeline `failed`, fix budget remaining (`max_fix_attempts`, default 3).
- **Surface:** Event feed (`fix run N/M`), plus a `fix` artifact per run listed in the panel.
- **Action:** Automatic — the fix agent reads up to 3 failed job traces and pushes to the MR branch. The prompt carries the push rules: a push rejected because the remote is ahead is repaired inside the run (fetch, rebase the branch onto its remote once, resolve conflicts, push again); a DENIED push (no rights / protected branch) is reported as the run's failure. In local mode the checkout instruction is "Start by fetching origin and checking out branch X." — an adopted external branch may exist only on origin.
- **Outcome:** The gate enters a 2-minute grace window waiting for the push's own pipeline, then re-reads the head. A pipeline already fixed once is never re-fixed; a newer head supersedes the watched id. If the grace ends while the head is still a pipeline the loop already fixed (head sha unchanged — the push never landed), the loop emits `fix run N did not move the MR head — its push may have failed` (one-shot per attempt).

### Phase 3 — Green

- **Entry:** Head pipeline `success`.
- **Surface:** Success alert (`Pipeline #N is green…`), footer `Re-check pipeline`.
- **Action:** Optional manual re-run.
- **Outcome:** Node `done` with `{pipelineId, status, fixes}` output (plus `watchOnly: true` in Watch Mode); the chain advances to review.

### Phase 4 — Failed gate

- **Entry:** Fix budget exhausted, pipeline `canceled` / `skipped`, or the gate deadline passes (`gate_timeout_min`, default 80 min). Watch Mode never reaches here — every watch terminal publishes `done`.
- **Surface:** Failed node status with the reason; footer `Check pipeline` retries.
- **Action:** `pipeline` action (optionally with an edited prompt) or generic `retry`.
- **Outcome:** A retry re-reads the current head — an already-green pipeline finishes immediately.

### Phase 5 — Chat guidance

- **Entry:** MR exists and the developer wants to steer the next fix.
- **Surface:** Chat rail.
- **Action:** Send a message → the gate reruns with `message` injected into the fix prompt.
- **Outcome:** Same lifecycle as Phase 1; when nothing is resolvable (no flow MR, no branch fact with an MR) the first turn answers with the hint: `No merge request to watch yet — name a branch with an open MR, or run a build to create one first.`

## UI architecture

### Workspace routing

`components/flows/panels/panelFactory.tsx`:

- Panel: `node.type === 'pipeline'` → `PipelineView`.
- Chat: `capabilities.refinable` → generic `NodeChat`.

### Panel (`pipelineView/PipelineView`)

- Composition: the default export is a thin shell/content/dialog composition; `usePipelineView` owns tab, dialog, and action state.
- Pending: a focused `Ready to check CI` state. `Check pipeline` opens `PipelineInputDialog`, whose field descriptors currently render branch and fix guidance; new run inputs can be added without rebuilding the dialog. The modal preserves the last explicit `node.input.branchName` / `output.branchName` target and requires a branch when multiple MRs make the unnamed fallback ambiguous.
- Running: the shell owns the running/cancel surface. Last-published output is not shown as the current episode.
- Terminal: `Runs` / `Usage` tabs with the current pipeline status as an alert above the tab strip (`PipelineStatusAlert`); `Runs` uses the shared `PipelineStatusBody` (its own banner suppressed) plus versioned `fix` artifacts; `Usage` uses the shared `UsageArtifact`.
- Footer: action-only re-check and failed-pipeline retrigger. `Configure` lives in the panel header for pending/failed nodes. Every dispatch is guarded by pending state.
- Config: `PipelineConfigDialog` is a typed form for the shared pipeline config schema. It edits only this flow's snapshot through `SET_NODE_CONFIG`; the engine accepts changes only while the node is `pending` or `failed`.

### Chat rail

Generic `NodeChat`; sends go to `POST /api/flows/:id/chat` with `nodeKey`, landing in the overridden `PipelineNode.chat` (a gate rerun, not a lightweight follow-up). Composer-as-Prompt supplies the first fix-run body; there is no pipeline `PromptModal` in the current panel.

### Async states

- Running: `PanelShell` force-renders a mode-aware label and `Stop gate` even though pipeline has a chat rail.
- Config/run dialogs: local validation, inline field errors, disabled controls while submitting, and server errors kept open.
- Failures: `PanelShell` derives the latest node-scoped event and renders it through the shared `ErrorMessage` with Retry, instead of a generic activity-feed hint.
- Artifacts: `GenericArtifact` / `ArtifactLoader` own loading, error, and empty states.
- No MR yet: the ready state keeps the branch entry point available instead of hiding all actions.

### Key files

- `components/flows/panels/views/components/pipelineView/PipelineView.tsx`
- `components/flows/panels/views/components/pipelineView/hooks/usePipelineView.ts`
- `components/flows/panels/views/components/pipelineView/components/configDialog/PipelineConfigDialog.tsx`
- `components/flows/panels/views/components/pipelineView/components/inputDialog/PipelineInputDialog.tsx`
- `modules/pipelineConfig/schemas.ts`, `modules/pipelineConfig/constants/pipelineConfig.ts`
- `components/flows/panels/components/node/NodeChat.tsx`, `components/flows/panels/panelFactory.tsx`

## Backend architecture

### Node class

`PipelineNode` (`lib/engine/nodes/kinds/pipeline/pipelineNode.ts`) extends `AgentRunNode<PipelineInput, PipelineOutput>`; key `pipeline`.

### Collaborators

- `GitHostResolver` (`gitHostRegistry`) — `getChangeRequest`, `getPipeline`, `createCRPipeline` / `createPipeline`, `listPipelineJobs`, `playJob`, `getJobTrace`.
- `mrTargetResolver` — resolves the watched MR (iid + branch): a named branch takes its branch-fact DB row first; a row without an MR (or no row at all) consults the git host and an open MR **adopts** write-through into a branch-fact row; the unnamed fallback (`flow.mrIid` → latest branch fact carrying an MR) stays DB-only.
- `prompts` (PromptLibrary) — the `pipeline_fix` template, authored in the node's own `promptTemplate.ts` and registered in `promptDefaults`.
- `classifyHeadPipeline` / `shouldDeferPipelineTrigger` (`pipelineHead.ts`) — head-pipeline lookup kinds (`ok` / `none` / `stale` / `error`) and trigger backoff; every non-error kind carries the fetched CR's raw `state` (the MR-state release input).
- `RunSupersededError` — a superseded fix run exits quietly.

### Run lifecycle (`run`)

1. Resolve the MR via `mrTargetResolver` (`input.branchName`: the branch-fact DB row wins; without an MR on the row — or with no row — an open MR is adopted from the git host, write-through; null uses the flow-level MR / branch-fact fallback, DB-only); fold the `fix_prompt_body` knob into `input.prompt` (`promptIsBody`). `markRunning` records the input and clears the previous episode's published output before the first poll.
2. Poll loop until the deadline: re-read the MR **head** pipeline every cycle, switch the watched id when the head changes, and emit `pipeline` events only on `<id>:<status>` change. A stale-sha head is treated as no pipeline.
3. Terminal handling: a merged/closed MR (the `state` the head lookup carries) releases the gate as `done` with the last-seen status and `mrState` **before** anything else — no engine-triggered pipeline, no deadline. Then: `success` → `done`; `failed` → fix run (budgeted); `canceled` / `skipped` → `failed`; `manual` / `blocked` → play manual jobs (bounded); no pipeline → one API trigger per episode (merge-request pipeline first, branch pipeline fallback), deferred during post-fix grace or lookup errors. In Watch Mode (`max_fix_attempts: 0`) every terminal publishes `done` with `watchOnly: true`, `fixes: 0`, and the honest status; a budget ≥ 1 keeps the blocking exhaustion terminal.
4. Deadline → `failed` (retryable); in Watch Mode the deadline publishes `done` with `timedOut: true` and the last-seen (or `unknown`) status. Each cycle touches the node row so the reconciler reads the wait as alive; a mid-wait cancel/retry exits quietly.
5. `recover()` re-enters the **same wait loop** from the durable `gate_progress` snapshot — the persisted budget (`fixes`, `manualPlays`, `lastSeen`) and original deadline are kept, never re-spent; missing or unparseable progress is `manual` with the reason (never a fabricated fresh wait).

### Chat lifecycle (`chat` / `converse`)

`chat` is overridden. **First turn** (a never-run gate): it probes `mrTargetResolver.resolve(ctx, null)` — DB-only, never the host — and when nothing resolves answers with `PIPELINE_CHAT_HINT` (`No merge request to watch yet — name a branch with an open MR, or run a build to create one first.`); otherwise it runs the gate with the message as the fix-run prompt body (`promptIsBody`). An adopted-only flow (no `flow.mrIid`) passes the probe and runs. **Later turns** parse the previous input plus `message: content` and rerun the gate; an unresolvable target surfaces the resolver's typed error like resolve's does. `converse` keeps the tier default (read-only follow-up on the last fix agent). The tier's reply-envelope turn semantics apply (a refine turn's reply reverts the claim and returns the message), but recovery skips the reply replay: the gate's `recover()` ABI never reads the agent result, so there is nothing to replay from.

### Approval and advance

No approval: `done` flows straight through `advanceFrom(gate)` onto the pipeline → review edge (started by `SdlcChain` after MR creation, or by `triggerPipelineGate` for manual/poller/webhook triggers, which claims `pending`/`failed` and no-ops while the chain is busy). The gate's seeded trigger leaves the generic `wait_for_approval` flag off; like every kind it CAN carry the gate, in which case a green pipeline holds at `awaiting_approval` for the generic `approve_node` before review starts.

### Key files

- `lib/engine/nodes/kinds/pipeline/pipelineNode.ts`, `pipelineHead.ts`, `schema.ts`
- `lib/engine/nodes/chains/sdlcChain.ts` (`triggerPipelineGate`)
- `lib/engine/runtime/flowPoller.ts` (`checkPipeline`), `lib/engine/runtime/commentIngestor.ts` (webhook-triggered gate runs)

## API surface

### HTTP

| Route                                     | Caller                                 | Purpose                                                                  |
| ----------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------ |
| `POST /api/flows/:id/action`              | Pipeline run/config dialogs and footer | `pipeline`, `retrigger_pipeline`, or `set_node_config`.                  |
| `POST /api/flows/:id/chat`                | `NodeChat`                             | Guidance turns → `PipelineNode.chat`.                                    |
| `GET /api/flows/:id/prompt?node=pipeline` | Composer prompt prefill                | `previewPrompt`: fix body + rules assembly.                              |
| `POST /api/webhooks/gitlab`               | Git host                               | Pipeline/comment events can re-trigger the gate (via `commentIngestor`). |

### Flow actions

| Action                                                      | When                                        | Engine                                                                                                                  |
| ----------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `pipeline` (`pipelineId?`, `branch?`, `message?`, `model?`) | Manual (re-)check                           | `triggerPipelineGate` → `runNode` + `advanceFrom`; `branch` feeds `branchName` and `message` steers automatic fix runs. |
| `retrigger_pipeline`                                        | Failed gate with a recorded failed pipeline | Panel verb retries that pipeline on the git host; the gate still needs a re-check/retry to observe the result.          |
| `set_node_config`                                           | Pending or failed gate                      | Validates and merges this flow's config snapshot; the template is unchanged.                                            |
| `retry`                                                     | Failed gate                                 | Standard node retry (re-runs `run`, re-reads the head).                                                                 |
| `cancel`                                                    | Stuck wait                                  | Stops the loop at the next poll cycle.                                                                                  |

### Actions not used

- `run_node` from the client — gate reruns go through the `pipeline` action's claim-and-advance wrapper.

## Data model

### Input

`PipelineInput`: `branchName` (optional named branch fact whose MR pipeline is watched), `pipelineId` (explicit pipeline to watch; default = MR head), `message` (run-dialog or chat-supplied fix steering — the `dev.message` prompt var; renamed from `guidance`, prompt-mechanism.md §10-D1), `prompt` + `promptIsBody` (fix prompt override / edited body), `model`.

### Output / artifacts

`PipelineOutput`: `{pipelineId, status, fixes, branchName?, timedOut?, watchOnly?, mrState?}` — `branchName` echoes the named branch fact when one was targeted; `timedOut` marks the deadline terminal; `watchOnly: true` marks every watch-mode terminal (`max_fix_attempts: 0`), where `fixes` is always `0` and the honest pipeline status (`"unknown"` if none was ever seen) rides the output without blocking; `mrState` (`"merged"` / `"closed"`) rides only the merged/closed release, which carries the **last-seen** pipeline status, never the current head pipeline. Artifacts: kind `fix` per fix run, meta `{pipelineId, attempt}`, content = the agent's reply.

### Side effects

- `pipeline` events on status change; lifecycle events for triggers, manual-job plays, fix runs, supersession, watch-mode recordings, and fix-push visibility.
- Fix runs push commits to the MR branch; the agent run is recorded through the standard runner (cost/activity).
- Config knobs: `fix_prompt_body`, `max_fix_attempts` (3; persisted `0` encoding = Watch Mode — record the status and continue, never fix, never block), `poll_interval_sec` (20), `play_manual_jobs` (true), `auto_trigger_pipeline` (true), `gate_timeout_min` (80). Product authoring exposes a **Watch Mode** toggle instead of asking for `0`; template YAML uses `watch_mode: true`, normalized to the persisted encoding at the YAML boundary. The numeric budget is shown only when Watch Mode is off and accepts whole numbers of 1 or more. `modules/pipelineConfig/schemas.ts` is the shared client/server schema, and normal template lint/save validates the effective pipeline config.

## Agent contracts

### Prompt keys

`pipeline_fix` (`FIX_PROMPT_KEY`) — the only template, authored next to the node def (`lib/engine/nodes/kinds/pipeline/promptTemplate.ts`, registered in `promptDefaults`); resolved with the canonical vars `{run.branch, run.checkoutNote, ci.pipelineId, ci.logs, dev.message}`. Its `rules` block carries the push vocabulary: rebase once when the remote is ahead; a DENIED push is reported as the run's failure. The `run.checkoutNote` var is the local-mode checkout line ("Start by fetching origin and checking out branch X."), shared by the fix runner and `previewPrompt`.

### Response shapes

The fix agent's reply is stored verbatim as the `fix` artifact; there is no structured response contract — the gate's truth is the next head pipeline, not agent claims.

### Retries and guards

- Fix budget `max_fix_attempts` per gate run (persisted `0` selects Watch Mode; authoring controls require 1 or more when Watch Mode is off); a pipeline id already fixed is never re-fixed (supersession guard).
- Config is validated at stage start and before chat reruns; recovery returns `manual` with a reason when the stored config is invalid.
- Logs are capped (3 failed jobs, last 8000 chars of each trace); a failed fix-agent run is not retried inside the loop — the next poll cycle decides.
- Fix-push visibility: if the post-fix grace ends while the MR head is still a pipeline already in `fixedIds` (head sha unchanged — the push never landed), the loop emits `fix run N did not move the MR head — its push may have failed`, one-shot per attempt.
- Host-API lookup failures classify as `error`: the gate keeps waiting without triggering duplicates (`shouldDeferPipelineTrigger`).

## Future

- Flows with multiple generic branch facts can still exhibit pipeline polling status flips because previous-status tracking is not fully scoped per branch fact. This is independent of built-in Build, which has one flow-level MR.

## Out of scope

- MR creation and the commit-fix chain (build approval side) — see `build-node.md`.
- Webhook verification / ingestion internals and the flow poller loop.
- Review / resolve nodes downstream of the gate.

## Related code index

| Concern                                  | Location                                                                                                                                                              |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gate loop (watch / trigger / play / fix) | `lib/engine/nodes/kinds/pipeline/pipelineNode.ts`                                                                                                                     |
| Watch-mode / MR-state release terminals  | `lib/engine/nodes/kinds/pipeline/utils/watchTerminal.ts`, `lib/engine/nodes/kinds/pipeline/utils/mrStateRelease.ts`                                                   |
| Head-pipeline classification             | `lib/engine/nodes/kinds/pipeline/pipelineHead.ts`                                                                                                                     |
| Input/output schemas                     | `lib/engine/nodes/kinds/pipeline/schema.ts`                                                                                                                           |
| Node-owned fix prompt template           | `lib/engine/nodes/kinds/pipeline/promptTemplate.ts` (registered in `promptDefaults.ts`)                                                                               |
| Chat first-turn guard                    | `lib/engine/nodes/kinds/pipeline/constants/chatHint.ts`                                                                                                               |
| Chain trigger + advance                  | `lib/engine/nodes/chains/sdlcChain.ts` (`triggerPipelineGate`)                                                                                                        |
| Entry-position auto-start at creation    | `lib/engine/runtime/flowFactory.ts` (`create`), `lib/engine/runtime/flowFactory/utils/entryPositionStart.ts`                                                          |
| Poller / webhook gate triggers           | `lib/engine/runtime/flowPoller.ts`, `lib/engine/runtime/commentIngestor.ts`                                                                                           |
| Git host port                            | `lib/engine/ports/gitHost.ts`                                                                                                                                         |
| Panel / config / chat rail               | `components/flows/panels/views/components/pipelineView/PipelineView.tsx`, `modules/pipelineConfig/schemas.ts`, `components/flows/panels/components/node/NodeChat.tsx` |
