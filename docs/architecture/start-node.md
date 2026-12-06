---
node_key: start
kind: builtin
status: current
owner: engine+flows
last_reviewed: 2026-11-30
---

# Start node

## Summary

The start node is a template's entry point — the branch trigger with no incoming edge. It carries the template's **start contract**: the declared fields a flow starts with, one list serving as both input and output. Whatever the trigger provides is validated against the contract and published as the node's output, so downstream nodes map from those variables (`{{nodes.start.output.*}}`). Without a declared contract it finishes immediately and publishes nothing.

## Capabilities contract

| Field        | Value        | UI / engine effect                         |
| ------------ | ------------ | ------------------------------------------ |
| `refinable`  | —            | No chat rail; the start node has no agent. |
| `chatMode`   | —            | —                                          |
| `promptNode` | —            | —                                          |
| `panelTitle` | `Flow start` | Panel header title.                        |

Engine-only:

- `isEntry: true` — the engine keys flow-start behavior off this flag, never the literal key (`NodeRegistry.entryKey()`).
- `order: 5` — ahead of plan (10) so graphs display flow entry first.
- `retryable: false` — nothing to recover; a start run completes synchronously in one stage.
- Contract knobs are edited through the configurator's dedicated `StartContractEditor`, not the generic config form (`configFields` stays empty).

## User-visible phases

### Phase 1 — Pending (manual start mode)

- **Entry:** Flow created from a template whose start trigger is `manual`, with a declared contract.
- **Surface:** `StartView` — a centered node-action state with an icon, heading, description, and actions. `Edit values` opens the focused form; missing or invalid values open it from the primary CTA. There is no panel footer.
- **Action:** manual Starts use `Start flow` without a contract, `Start with values` when saved values are valid, or `Provide values & start` / `Review values & start` when attention is needed. Every submit dispatches `run_node` with the form values as `input`.
- **Outcome:** Values validated against the contract; the node publishes them and finishes `done` — or holds at `awaiting_approval` first when the flow's approval gate is on (Phase 2). A contract violation fails the node loudly with the validation message.

### Phase 2 — Awaiting approval (gate on)

- **Entry:** The Start ran and published its values, but the flow's `wait_for_approval` flag is on — the same generic gate every node kind gets (`NodeDefinition.applyOutcome` + the central approval policy); Start runs FIRST, then holds its published values for review. Required start-contract values gate the start itself, independent of approval: a manual Start still collects them in the values dialog before Run, and an Auto Start takes them from the flow-creation trigger payload — a missing required value fails the Start loudly with the start-contract violation, never a silent empty publication.
- **Surface:** `StartView` — the published-values list plus a single `Approve` action (the generic `approve_node`).
- **Action:** `Approve` → `approve_node` with the start node's key.
- **Outcome:** Node `approved`; the outgoing edges activate and the rest of the template runs.

### Phase 3 — Auto / webhook / schedule trigger

- **Entry:** Auto flows (the node runs itself on flow start with authored defaults), a webhook delivery, or a schedule fire (`startFromTemplate`).
- **Surface:** No pending CTA — automatic and debounced Starts do not expose manual start/edit actions. The panel shows the published values afterwards.
- **Action:** None while pending. A failed Start can be retried from the form. A webhook payload that violates the contract is rejected outright at the route boundary.
- **Outcome:** Same as Phase 1 — validated values published, node `done` (or `awaiting_approval` when the gate is on).

### Phase 4 — Done

- **Surface:** `StartView` lists the published variables — the contract keys and their values, which downstream nodes address through the flow context. When no values were published, it uses the same centered icon/heading/description treatment with a terminal success message.
- **Outcome:** Terminal; nothing further to do.

## UI architecture

### Workspace routing

`components/flows/panels/panelFactory.tsx`: `node.type === 'start'` → `StartView`. Chat rail: none (no `refinable` capability).

### Panel (`StartView`)

- Parses the contract from `node.config` via `parseStartContract` in the client-safe `modules/startContract/` domain module. The engine imports the same concrete schema/util modules directly; client code never imports `lib/engine`.
- The task picker's Build modal captures the same contract values before flow creation. They persist as the flow start payload, feed automatic Starts, and prefill this panel for manual Starts.
- `components/startViewDialog/` owns the Start values dialog. `StartViewPanel` calls `useStartValuesDialog` directly; that hook composes the reusable `useFormState` infrastructure with Start contract parsing, validation, submission, and dialog behavior. Submit dispatches `FLOW_ACTION.RUN_NODE` through the panel context's `actionAsync`. The panel derives the single `StartViewPhase` status key (`getStartViewPhase`) — including the `awaitingApproval` phase for the generic gate — assembles CTA actions (`buildStartViewActions`), and maps each phase to a content variant. `StartValuesDialog` and `StartViewContent` own presentation and receive explicit props. The flow read model includes each node's trigger snapshot (`waitForApproval` included, `NodeTriggerSnapshot`) so the panel can distinguish manual from auto Starts and know whether a hold is configured.
- Contract authoring lives in the template editor: `components/templateEditor/components/configurator/components/contract/components/StartContractEditor.tsx`.

### Async states

- Pending manual: the centered mode-aware primary CTA plus `Edit values` whenever the contract declares fields (both disabled while submitting). Pending auto/debounced Starts render no CTA.
- Awaiting approval: the published-values list with the single `Approve` action (disabled while submitting).
- Failed: a centered error state with `Start again` and `Edit values`; submitting either keeps the same validation and retry path. Fields are disabled while a submission is in flight.
- Done: the published-values list, with no footer or further action.

### Key files

- `components/flows/panels/views/components/startView/StartView.tsx`
- `components/flows/panels/views/components/startView/components/StartViewContent.tsx`
- `components/flows/panels/views/components/startView/components/startViewDialog/StartValuesDialog.tsx`
- `components/flows/panels/views/components/startView/components/startViewDialog/hooks/useStartValuesDialog.ts`
- `components/flows/panels/views/components/startView/constants/startViewPhases.ts`
- `components/flows/panels/views/components/startView/utils/startViewPhase.ts`
- `components/flows/panels/views/components/startView/utils/getStartActions.ts`
- `components/flows/panels/views/components/startView/utils/getMissingRequiredFields.ts`
- `hooks/useFormState.ts`
- `hooks/useToggleVisibility.ts`
- `modules/nodeStatus/components/NodeActionState.tsx`
- `modules/nodeStatus/components/NodeActionButton.tsx`
- `components/flows/panels/panelFactory.tsx`
- `components/templateEditor/components/configurator/components/contract/components/StartContractEditor.tsx`
- `modules/startContract/types.ts`
- `modules/startContract/schemas.ts`
- `modules/startContract/utils.ts`
- `modules/startContract/components/StartFieldInput.tsx`

## Backend architecture

### Node class

`StartNode` (`lib/engine/nodes/kinds/start/startNode.ts`) extends `NodeDefinition` directly — not `AgentRunNode` (no agent involved).

### Run lifecycle

1. `triggerRuns(ctx)` seeds the input from `ctx.flow.trigger_payload` (webhook delivery body / schedule fire payload / the flow-creation payload for an auto Start; `{}` for manual flows, whose input comes from the form).
2. `run()` parses the contract from config (`parseStartContract`), validates the input (`validateAgainstContract`), and throws on violation — the engine marks the node failed with the validation message, and a webhook-driven `startFromTemplate` rejects the delivery. This is the gate that required start-contract values ride in every start mode: a manual Start collects them in the values dialog before `run_node`, an auto Start fails loudly here when the trigger payload does not carry them.
3. Success publishes the validated values via `applyOutcome` (`event` `Flow started — publishing …`). The status the gate produces follows the generic rule: `done` when the flow's `wait_for_approval` flag is off, `awaiting_approval` when it is on — Start runs first, then holds its published values for the generic approval.

`recover()` returns `true` unconditionally — a start run finishing while the server was down is just done.

### Key files

- `lib/engine/nodes/kinds/start/startNode.ts`
- `modules/startContract/schemas.ts`
- `modules/startContract/utils.ts`

## API surface

### HTTP

| Route                              | Caller           | Purpose                                                                         |
| ---------------------------------- | ---------------- | ------------------------------------------------------------------------------- |
| `POST /api/flows/:id/action`       | `StartView`      | `run_node` with the contract form values                                        |
| `POST /api/hooks/:id`              | External senders | Webhook delivery → `startFromTemplate` (payload validated against the contract) |
| `POST /api/templates/:id/validate` | Template editor  | Contract + trigger binding validation                                           |

### Flow actions

| Action         | When                                                | Engine                                                                                 |
| -------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `run_node`     | User submits the start form                         | `runNodeManual` → `StartNode.run`                                                      |
| `approve_node` | Published values hold for the generic approval gate | `flowEngine.approvals.approveNode` → the `approve` transition + the downstream release |

### Actions not used

- Chat — no `refinable` capability.
- Everything else — the start node has no domain actions of its own.

## Data model

### Input

`z.record(z.string(), z.unknown())` — the trigger payload or form values, validated field-by-field against the contract (`key`, type, required, default).

### Output

The validated contract values — published as `nodes.start.output.*` and consumed downstream via the flow context map (`lib/engine/context/flowVariables.ts`).

### Side effects

None — no artifacts, no agent runs, no worktrees.

## Out of scope

- Task-provider intake that prefills flow creation (Jira) — see `task-providers.md`.
- The template editor's trigger configuration UI — see `templates.md`.

## Related code index

| Concern                    | Location                                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Node class                 | `lib/engine/nodes/kinds/start/startNode.ts`                                                                |
| Contract schema/validation | `modules/startContract/schemas.ts`, `modules/startContract/utils.ts`                                       |
| Contract field renderer    | `modules/startContract/components/StartFieldInput.tsx`                                                     |
| Panel                      | `components/flows/panels/views/components/startView/StartView.tsx`                                         |
| Contract editor            | `components/templateEditor/components/configurator/components/contract/components/StartContractEditor.tsx` |
| Flow context variables     | `lib/engine/context/flowVariables.ts`                                                                      |
