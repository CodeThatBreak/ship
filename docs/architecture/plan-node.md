---
node_key: plan
kind: builtin
status: current
owner: engine+flows
last_reviewed: 2026-11-30
---

# Plan node

## Summary

The plan node produces an **implementation plan**: a versioned markdown document and a flat, ordered checklist (`plan_steps`). It is the flow's primary planning step and the only node that uses **`chatMode: 'plan'`**: the chat composer is the manual input surface, prefilled with the plan template before v1, and an auto-started plan runs its first turn from the trigger-materialized prompt. A step has the shape `{id?, title, detail, files}`; plans do not carry branches or decompose work into per-branch sub-plans.

**Manual agent turns** (first plan and whole-plan changes) go through **`POST /api/flows/:id/chat`**. The engine's **`PlanNode.turn()`** routes by artifact presence only. The auto-start path feeds the same pre-publish turn executor with a materialized prompt. Output uses one envelope: **`PlanTurnOutput`** (`reply` + optional `plan`).

See **`docs/architecture/plan-unified-turns.md`** for the full contract.

## Capabilities contract

| Field        | Value                 | UI / engine effect                                                              |
| ------------ | --------------------- | ------------------------------------------------------------------------------- |
| `refinable`  | `true`                | Chat rail is shown; messages invoke `PlanNode.turn()`.                          |
| `chatMode`   | `'plan'`              | `resolveNodePanel` mounts **`PlanNodeChat`** instead of generic **`NodeChat`**. |
| `promptNode` | `plan`                | Prompt preview/read targets the plan template (`GET /prompt?node=plan`).        |
| `panelTitle` | `Implementation plan` | Chat rail heading.                                                              |

Engine-only (not serialized to UI):

- `chainRole: plan` — SDLC chain resolves the plan role by key.
- `resourceArtifacts: ['plan']` — plan artifact is the first-class resource for editor/approvals.
- Approval is the generic gate, not a plan capability: the plan holds at `awaiting_approval` when its flow's `wait_for_approval` flag is on (the central outcome policy in `NodeDefinition.applyOutcome`); the seeded SDLC template defaults the flag ON for plan nodes. Finalization — marking the latest plan artifact approved + releasing the edges — is the registered `afterSuccess`/`afterApproval` effect in `planFinalizer.ts`.
- Auto start: `triggerRuns` → `PlanTriggerPlanner` materializes the initial plan prompt (`PlanPromptBuilder.whole` over the flow's task/repo context) — the manual `run_node` boundary still refuses the plan kind.

## User-visible rules (two send modes)

Routing is **only** artifact presence. Same composer and same HTTP route for both.

### Rule 1 — No plan artifact yet (pre-publish)

- **Condition:** Zero plan artifacts; node **`pending`** until a turn publishes **`plan`**.
- **Send:** Composer opens prefilled from `GET /prompts` / the plan template (`promptIsBody`). An auto-started plan runs the same pre-publish turn from the trigger-materialized prompt (`PlanTriggerPlanner`) instead.
- **Outcome:** Reply-only → transcript only, node stays **`pending`**. **`plan`** present → artifact **v1**, checklist sync, and the generic gate decides the terminal: **`awaiting_approval`** when the flow's approval flag is on, **`done`** when it is off (the `PlanFinalizer` effect then marks the artifact approved and starts the build either way).

### Rule 2 — Plan exists (whole-plan refine)

- **Condition:** A plan artifact exists.
- **Send:** **`POST /chat`** on the single conversation.
- **Outcome:** Reply-only → no new version. **`plan`** → new artifact version, **`refinedFrom.source: 'chat'`**, checklist sync, and the approval gate re-applies to the new version (held again when the flow's gate is on).

### Checklist editing

- **`PlanView`** — versions, master plan, **`PlanSteps`** editor over the flat `PlanResponse.steps` list.
- Actions: **`update_plan_steps`**, **`set_plan_step`**, version tab selection (local UI).
- No `PlanStep.branch`, branch-scoped checklist, or branch-scoped refine surface exists.

### Approve

- **`approve_node`** (generic) → **`approved`** → build; the same approval action every node kind dispatches, with the plan node's key. The label stays **Approve plan**.

```mermaid
flowchart LR
  subgraph chat [POST /chat only]
    A[pending no artifact] -->|reply or plan v1| B[awaiting_approval or done]
    B -->|reply or plan| B
  end
  subgraph ship [Approve — gate on]
    B -->|approve_node| C[approved → build]
  end
  subgraph auto [Gate off]
    B -->|done: finalizer effect| D[build starts automatically]
  end
```

## UI architecture

### Workspace routing

`components/flows/panels/panelFactory.tsx`:

- Panel: `node.type === 'plan'` → **`PlanView`**
- Chat: `capabilities.refinable && capabilities.chatMode === 'plan'` → **`PlanNodeChat`**

### Panel (`PlanView`)

- **`usePlanAction`** — approve, retry, cancel, checklist; **`useReducer`** for version UI.

### Chat rail (`PlanNodeChat` + hooks)

| Piece                 | Role                                                                         |
| --------------------- | ---------------------------------------------------------------------------- |
| **`usePlanComposer`** | Prompt prefill source via **`usePlanChatAction`** (one bulk `GET /prompts`). |
| **`ChatPanel`**       | Single feed; **`useChatComposer`** → **`POST /chat`**.                       |

### Async states

| State              | Behavior                                                             |
| ------------------ | -------------------------------------------------------------------- |
| Prompt load        | `isPromptsLoading` from bulk `GET /prompts` before showing the rail. |
| Chat sending       | `useChatComposer` pending + flow `busy` / `current_node`.            |
| Panel plan content | Empty hints when no artifact selected.                               |

### Key files

- `components/flows/components/plan/PlanView.tsx`
- `components/flows/components/plan/PlanNodeChat.tsx`
- `components/flows/components/plan/hooks/usePlanComposer/`
- `components/chat/feed/ChatPanel.tsx`, `hooks/useFlowChat.ts`

## Backend architecture

### Node class

**`PlanNode.turn(ctx, content, { model?, previousStatus? })`** — single entry from **`sendChat`**. Dispatches pre-publish or whole turns; **`PlanOutputContract.applyTurnResult`** parses **`PlanTurnOutput`**. The shared reply envelope is handled in the same turn catch: a `AgentReplySignal` reverts to the pre-claim status with the message as the reply, and `recover()` replays a recorded reply envelope as the hold (`replayReplyEnvelope`).

Collaborators: **`PlanStore`**, **`PlanContextBlocks`**, **`PlanPromptBuilder`**, **`PlanOutputContract`**, **`PlanTriggerPlanner`**, **`PlanFinalizer`**.

### Run lifecycle (`run` / auto start)

`PlanNode.run` accepts ONLY the trigger-materialized auto-start input (`autoStart: true`): `PlanTriggerPlanner.triggerRuns` asserts the flow has task/repo context (a typed `input_contract_violation` + `InputContractError` otherwise), materializes the exact prompt the chat first turn would build (`PlanPromptBuilder.whole` over the shared bootstrap-turn input), and runs it as the pre-publish turn through the same executor `turn` uses. Chat turns ride `turn` (see `plan-unified-turns.md`); the manual `run_node` boundary (`FlowManualRunService`) rejects the plan kind.

### Approval and advance

`planOutcome` returns **`done`** — the central approval policy (`NodeDefinition.applyOutcome` + `NodeApprovalPolicy`) holds the published plan at `awaiting_approval` only when the flow's `wait_for_approval` flag is on. Finalization runs on BOTH lifecycles as the registered effect (`sdlcEffects.ts` → **`PlanFinalizer`**): mark the latest plan artifact `approved`, then release the template edges in the background (fire-and-forget `BgRunner` — never inline). `afterSuccess` fires when the gate is off (the publish finalizes on its own); `afterApproval` fires after the generic `approve_node` (`flowEngine.approvals.approveNode` → the `approve` transition). A missing plan artifact is a loud finalization error, never a silent release.

### Key files

- `lib/engine/nodes/kinds/plan/planNode.ts`
- `lib/engine/nodes/kinds/plan/planContract.ts`
- `lib/engine/nodes/kinds/plan/planTriggerPlanner.ts`, `lib/engine/nodes/kinds/plan/planFinalizer.ts`
- `lib/engine/nodes/kinds/plan/schema.ts` — **`PlanTurnOutput`**
- `lib/engine/flowEngine/flowEngine.ts` — **`sendChat`**; `lib/engine/flow/flowApprovalService.ts` — the generic **`approveNode`**

## API surface

### HTTP

| Route                                 | Purpose                                                        |
| ------------------------------------- | -------------------------------------------------------------- |
| `GET /api/flows/:id/prompt?node=plan` | Plan template body (composer prefill)                          |
| `GET /api/flows/:id/prompts`          | Bulk prompt bodies (`useFetchAllNodePrompt`)                   |
| **`POST /api/flows/:id/chat`**        | **All plan agent turns** — body `{ nodeKey, content, model? }` |
| `POST /api/flows/:id/action`          | Checklist, approve, retry/cancel (not plan generation)         |

### Flow actions (plan-relevant)

| Action                                        | When                                                          |
| --------------------------------------------- | ------------------------------------------------------------- |
| **`approve_node`**                            | User approves the held plan (generic action, plan node's key) |
| **`update_plan_steps`** / **`set_plan_step`** | Checklist editor                                              |
| **`retry`** / **`cancel`**                    | Failed/stuck agent                                            |

**`run_node`** on the plan node is **rejected** (`FlowManualRunService` → use POST /chat or the auto-start path). There is no **`refine_plan`** action.

## Data model (high level)

- **Artifacts:** kind `plan`; meta includes `steps`, **`refinedFrom`**, `feedback`.
- **Plan response:** `markdown` plus a non-empty `steps` array; each `PlanStep` is `{id?, title, detail, files}`. Missing ids are filled as `s1, s2, …`; `detail` and `files` default to `""` and `[]`.
- **Output JSON:** `latestArtifact`, `version`, optional `steps`, `model`.
- **`plan_steps`** synced on each published plan meta; rows are checklist items, not branch records.

## Provenance and review UI

- **`WholeDiffBanner`**: version diffs from the step-list helpers in `branchDiff.ts` over the artifact meta's flat `steps` (the helper filename is historical; it does not imply branch-scoped plans).
- **`refinedFrom.source`**: `start` | `chat`.

## Related docs

- **`docs/architecture/plan-unified-turns.md`** — canonical turn rules and envelope.

## Out of scope

- Template editor / YAML import for plan knobs.
