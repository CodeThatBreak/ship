---
node_key: node-infra
kind: subsystem
status: current
owner: engine+flows
last_reviewed: 2026-11-30
---

# Node infrastructure

## Summary

Every workflow node type — builtin or declarative — is a `NodeDefinition` subclass registered in the `NodeRegistry`, the single source of truth for the workflow graph. Node rows at flow creation, graph edges and layout, retry, chat routing, recovery, prompt templates, and UI labels all derive from the registry. Adding a node type means creating a folder under `lib/engine/nodes/kinds/` and adding one `register()` call (or, for declarative kinds, a `node_templates` row).

## Capabilities contract

The capabilities model splits engine-only behavior from what crosses the server→client boundary (`lib/engine/nodes/shared/capabilities.ts`):

| Field        | Layer                | UI / engine effect                                                |
| ------------ | -------------------- | ----------------------------------------------------------------- |
| `refinable`  | `NodeUiCapabilities` | Chat rail is shown; messages invoke the node's chat handler.      |
| `chatMode`   | `NodeUiCapabilities` | `'plan'` mounts `PlanNodeChat` instead of the generic `NodeChat`. |
| `promptNode` | `NodeUiCapabilities` | Prompt preview/edit targets this node's prompt template.          |
| `panelTitle` | `NodeUiCapabilities` | Panel header title; falls back to the def's `label`.              |

`uiCapabilities()` projects a def's capabilities onto the serializable subset for the flow snapshot — RSC serialization rejects functions and class instances, so engine-only members never leave the server.

## Architecture

### `NodeDefinition` (`nodes/shared/nodeDefinition.ts`)

The abstract root class. Each def declares:

- **Identity and graph** — `key`, `label`, `order`, `edges` (`[target, "next" | "loop"]`), `isEntry` for the flow-opening kind.
- **Contracts** — `inputSchema` (strict run input), `outputSchema` (persisted `output` column), `configSchema` / `configFields` (typed knobs driving the auto-generated configurator form), `outputContract()` for the Contract tab, `choices()` for decision kinds.
- **Engine-dispatch metadata** — call sites key off these flags, never literal def keys: `chainRole` (`plan` | `build` | `review` | `resolve`), `resourceArtifacts`, `waitForKind`, `promptKeys` / `promptSections`. There is no per-kind approval metadata: the approval gate is the one generic `wait_for_approval` trigger flag every def reads through `NodeSupport.requiresApproval` (`GraphNodeApprovalPolicy` over the frozen graph), consulted by `applyOutcome` in the same way for every kind.
- **Lifecycle** — `run(ctx, input, config)` → `RunOutcome`; `triggerInput` / `triggerRuns` for auto-start bundles (the plan trigger materializes the initial chat prompt, the build trigger yields a single run); `recover()` for restart recovery.
- **Persistence** — `applyOutcome` is THE one finish path (artifact, validated output, status, lifecycle event) shared by normal runs, no-run outcomes, and recovery, with optional `attempt_id` fencing via `RunSupersededError`. It is also the ONE approval gate: a successful `done` outcome holds at `awaiting_approval` whenever the flow's `wait_for_approval` flag is on (`NodeSupport.requiresApproval`), for every kind alike — `failed` outcomes and explicit domain waits (a manual decision's branch hold) pass unchanged.

Shared services are constructor-injected with singleton defaults (`NodeSupport`, `FlowContextHelper`) — tests pass their own instances.

### `AgentRunNode` (`nodes/shared/agentRunNode.ts`)

The middle tier for defs whose runs go through the agent runner — membership is behavioral ("does `run()` ever start an agent?"), which picks plan, build, pipeline, review and resolve in and keeps start / http / script out. It owns:

- `execute()` — the full run lifecycle: record input blob, `AgentRunner.executeRun`, finalize to a `RunOutcome`, apply through `applyOutcome` with supersede fencing.
- `chat()` — the default rerun-with-feedback recipe (`chatInput()` maps the message onto `{ feedback, model }`; defs with a different guidance field override `chatInput`, bespoke orchestration overrides `chat` whole).
- `converse()` — read-only follow-up on the existing agent (`followUpOn`); never changes node status, artifacts, or checklists, and declines when no agent exists yet.
- `turn()` — the chat entry the engine's `sendChat` dispatches to. A turn whose agent declined (`agent_reported`) is not a failure: the reason becomes the reply and the `chatRefine` claim is reverted to the pre-claim status, so a question never fails the node. Every other throw still reaches `BgRunner` and fails it through `stageError`.

#### Reply-envelope semantics (`AgentReplySignal`)

The reply envelope (`{"reply": {"message": …}}`, `AgentReplySignal` — the bidirectional sibling of the error envelope) rides all three surfaces. The shared pipeline emits the typed `agent_replied` event, never retries, and rethrows the signal:

- `execute()` catches it: a refinable kind (`capabilities.refinable === true`) **holds** — the outcome lands through `applyOutcome`'s waiting branch as ONE transaction (`input_request` artifact, the attempt-fenced `agentInputWait` transition `running → waiting` with a null deadline, the assistant chat message, the lifecycle event); a non-refinable kind (decision) keeps the failure mapping with the question as the reason.
- `turn()` reverts: a REFINE turn's reply never holds — the turn marks its per-turn ctx with `turnClaim`, `execute()`'s catch rethrows refine-turn signals to `turn()`'s branch, which reverts the claim and returns the message as the reply. A prompt-as-body FIRST turn (pre-claim status pending/failed) and the auto run hold instead.
- `recover()` replays: a recorded result that parses as the reply envelope replays the hold (`replayReplyEnvelope`), covering the restart window between agent-finish and the hold transition — not a `manual` recovery.

### `NodeRegistry` (`nodes/registry.ts`)

- `registerBuiltins()` registers the six builtin defs: `start`, `plan`, `build`, `pipeline`, `review`, `resolve` (`constants/nodeKeys.ts`).
- `resolve(key, inst?)` falls back to the declarative resolver (wired once by `declarativeBootstrap`) for template-defined kinds — builtins by registry key, declarative kinds by their `node_templates` row id.
- Everything else derives from the registry: `order()` (node-row creation), `edges()` (workflow graph UI), `meta()` (labels), `entryKey()` (flow start).

### Supporting modules (`nodes/shared/`)

| Module                                           | Role                                                                                                                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `nodeSupport.ts`                                 | The node-kind-facing table service: node rows, artifacts, lifecycle events, agent ids, attempt-fenced patches.                                                                 |
| `runContext.ts`                                  | `FlowCtx` + `FlowContextHelper` — flow/task facts and diff building for run implementations.                                                                                   |
| `templateRenderer.ts` / `templateComposer.ts`    | `{{...}}` interpolation and prompt assembly against the flow context map.                                                                                                      |
| `extractJson.ts`                                 | JSON extraction from agent prose (fenced blocks, trailing objects).                                                                                                            |
| `payloadDigest.ts`                               | Stable digests for dedup/idempotency.                                                                                                                                          |
| `branchNameGenerator.ts`                         | Branch name generation (`BranchNameGenerator`, static): built-in `{prefix}/{slug}-{id}`; `branch_pattern` tokens are exactly `{prefix}`, `{slug}`, `{ticket}`, `{id}` (`{id}` = final six flow-id characters). |
| `mrTargetResolver.ts`                            | MR target resolution: a named branch fact when `branchName` is supplied; otherwise `flow.mrIid`, then the latest branch fact carrying an MR.                                   |
| `nodeRoles.ts`                                   | Role interfaces chat/preview dispatch through; `CHAT_DECLINED` sentinel.                                                                                                       |
| `declarativeNode.ts` / `declarativeRunConfig.ts` | Base class and run config for template-defined kinds — see `declarative-nodes.md`.                                                                                             |

`branches` rows back generic `branch` and `change_request` facts for declarative agents. A `branchName` targets one named fact; it does not select a branch decomposed from a built-in build plan. Branch facts also feed the `{{branches.*}}` flow variables and the generic panel's branch rows.

### Constants (`lib/engine/constants/`)

`nodeKeys.ts` (builtin keys, `SDLC_TEMPLATE_ID`), `nodeStatus.ts` (the closed `NODE_STATUS` set and terminal-success test), `flowKind.ts`, `triggers.ts` (`wait_for` kinds), `vocabulary.ts`, `declarative.ts`.

## API surface

The registry is consumed by the engine (`flow-engine.md`) and by `GET /api/graph` (via `GraphService`). Node defs are not directly exposed over HTTP; the UI learns about them through the flow snapshot's projected `NodeUiCapabilities` and the graph payload.

## Data model

Node definitions are code (builtins) or `node_templates` rows (declarative kinds); node _instances_ are `nodes` rows with `input` / `output` JSON blobs validated against the def's schemas, a config snapshot, and an `attempt_id` supersede fence.

## Out of scope

- Per-kind behavior — see `plan-node.md`, `build-node.md`, `pipeline-node.md`, `review-node.md`, `resolve-node.md`, `start-node.md`, `declarative-nodes.md`.
- The agent runner itself — see `agent-harness.md`.

## Related code index

| Concern               | Location                                    |
| --------------------- | ------------------------------------------- |
| Definition contract   | `lib/engine/nodes/shared/nodeDefinition.ts` |
| Agent-tier base       | `lib/engine/nodes/shared/agentRunNode.ts`   |
| Registry              | `lib/engine/nodes/registry.ts`              |
| Capabilities          | `lib/engine/nodes/shared/capabilities.ts`   |
| Persistence service   | `lib/engine/nodes/shared/nodeSupport.ts`    |
| Run context           | `lib/engine/nodes/shared/runContext.ts`     |
| Builtin keys          | `lib/engine/constants/nodeKeys.ts`          |
| Declarative bootstrap | `lib/engine/nodes/declarativeBootstrap.ts`  |
