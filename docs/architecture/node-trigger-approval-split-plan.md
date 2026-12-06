# Generic Node Start Mode and Approval Gate Plan

- **Status:** Implemented (2026-11-30)
- **Created:** 2026-11-29
- **Revision:** 3 — generic approval for every node kind; vetted against the codebase 2026-11-29 (all file paths and current-behavior claims verified; Start required-values semantics, migration totality, and run attribution gaps closed)
- **Scope:** Template editor UI, node trigger contract, flow engine, Plan/Build finalization, runtime panels, data migration, tests, and documentation

## Outcome (what shipped)

All twelve delivery steps landed. The canonical trigger contract (`type: auto|manual|debounced` + the independent
`wait_for_approval` gate, parsed by `lib/engine/templates/nodeTrigger.ts`) replaced the `type: "approval"` start mode
(one Prisma data migration `20261129120000_node_trigger_approval_gate`, mapping spec pinned by
`lib/db/migrateLegacyNodeTrigger.ts`). Approval is now ONE central policy — `NodeDefinition.applyOutcome` consults
`NodeApprovalPolicy` (`GraphNodeApprovalPolicy` over the frozen graph) — and ONE action (`approve_node`); the per-kind
approval logic (`holdsForApproval`, `builtinApproval`, `supportsApprovalTrigger`, `approve_plan` / `approve_build`,
`SdlcChain.approveBuild`) and the Start approval-before-execution rule are gone. Plan and Build finalize on both
lifecycles (`PlanFinalizer`, `SdlcChain.mrCreateSequence` on `afterSuccess` AND `afterApproval`), commit-fix handles the
gate-off terminals (`mrFail` transition, `DoneHandler` reconciler revert), and the plan auto-start path
(`PlanTriggerPlanner` materializing the chat first-turn prompt) enables the zero-touch SDLC scenario.

Known follow-ups:

1. The manual UI verification checklist (§11 "Manual verification") has not been executed end to end by QA — the
   automated suites cover the engine paths, but the interactive editor/runtime flows still need a human pass.
2. The §11 manual verification list itself remains as the QA script for that pass.

Everything below is the original proposal text, kept as the design record.

## 1. Goal

Make node behavior consistent across every kind, including Start, Plan, Build, Pipeline, Review, Resolve, and declarative nodes.

Every node has two independent controls:

1. **Start mode:** `auto`, `manual`, or `debounced`
2. **Approval gate:** on or off

There are no node-kind-specific approval rules in the engine.

- Approval **on**: successful output enters `awaiting_approval`; downstream waits for `approve_node`.
- Approval **off**: successful output is accepted automatically; finalization runs and downstream advances without human approval.

This enables fully automated flows while keeping the same engine semantics for every node.

## 2. Canonical Trigger Contract

### Stored/editor/YAML shape

```ts
trigger: {
  type: "auto" | "manual" | "debounced";
  wait_for_approval?: boolean;
  wait_for?: "pipeline" | "comments" | "webhook" | "timer";
  minutes?: number;
}
```

### Runtime shape

```ts
trigger: {
  type: "auto" | "manual" | "debounced";
  waitForApproval: boolean;
  waitFor?: string;
  minutes?: number;
}
```

### Behavior matrix

| Start mode | Approval | Behavior                                                        |
| ---------- | -------: | --------------------------------------------------------------- |
| Auto       |      Off | Runs when eligible, finalizes, then continues                   |
| Auto       |       On | Runs when eligible, holds output, then continues after approval |
| Manual     |      Off | Waits for Run, finalizes, then continues                        |
| Manual     |       On | Waits for Run, holds output, then continues after Approve       |
| Debounced  |      Off | Runs after the quiet period, finalizes, then continues          |
| Debounced  |       On | Unsupported initially; reject with a clear validation error     |

Approval off removes the human acceptance gate. It does not make a Manual node automatic; fully unattended execution still requires Auto start mode.

**Ordering with `wait_for`:** when both are set, the node first holds for approval (its output is gated), then arms/resumes its `wait_for` event as today — the approval gate wraps the node's own success, the event wait wraps what comes after. Pin this with a test for the migrated `approval` + `wait_for: comments` declarative shape.

## 3. Generic Approval Architecture

### 3.1 Central outcome policy

Implement one approval policy used by every node outcome:

```text
lib/engine/runtime/triggers/nodeApprovalPolicy.ts
```

Suggested interface:

```ts
interface NodeApprovalPolicy {
  requiresApproval(flowId: string, nodeKey: string): Promise<boolean>;
}
```

The production implementation reads the normalized flow graph. Inject it into `NodeSupport` from `lib/composition/container.ts`.

In `NodeDefinition.applyOutcome`:

- If the node returns `done` and `waitForApproval` is true, persist `awaiting_approval` instead.
- If the flag is false, persist `done`.
- Leave `failed` unchanged.
- Leave explicit domain waits unchanged, such as a Decision with `source: manual` waiting for a branch choice.
- Return the normalized outcome to the caller.
- Append a generic lifecycle note when a successful outcome is held for approval.

**Invariant this design depends on:** `awaiting_approval` is NOT in `NODE_TERMINAL_SUCCESS_STATUSES` (`lib/engine/runtime/transitions/constants/statusSets.ts`), which is why a held node neither fires `afterSuccess` effects nor advances via `postTerminal`. Add a pinned engine test for this — if `awaiting_approval` ever joins the terminal-success set, `postTerminal` would advance past every approval hold silently.

This removes per-kind approval checks from Agent, HTTP, Script, Decision, Start, Plan, Build, Pipeline, Review, and Resolve.

Delete:

- `lib/engine/nodes/shared/utils/declarativeHoldsForApproval.ts`
- Per-kind `holdsForApproval()` implementations
- Hardcoded successful `awaiting_approval` outcomes in Plan and Build

### 3.2 Generic approval action

Every node uses the same action:

```text
approve_node
```

Changes:

- `FlowApprovalService.approveNode` accepts every node kind.
- Remove the `builtinApproval` rejection.
- Remove `approve_plan` and `approve_build` actions.
- Remove `SdlcChain.approveBuild`.
- Remove the `buildApprove` transition; use the generic `approve` transition.
- Remove `builtinApproval` and `supportsApprovalTrigger` metadata.
- Keep domain-specific UI labels such as “Approve plan” and “Accept & create MR,” but dispatch `approve_node` with `nodeKey`.

Node-specific work after acceptance belongs in effects, not in special approval actions.

**Run attribution must be reworked, not ported.** `FlowApprovalService.releaseDownstream` picks the attribution node as "the first downstream node whose trigger is `auto` or `approval`" (`flowApprovalService.ts:151-157`), and `flowEngine.ts:380` filters startable types the same way. Both predicates die with the `approval` type. New rule: attribution is "the first downstream node the engine will actually start" — `auto`, and debounced-comments listeners, mirroring `entryPositionStart.ts`. Cover it with a test (approved Plan → attribution lands on the auto Build, not on the approving node).

## 4. Plan and Build Finalization

Turning approval off must not skip required side effects.

### 4.1 Plan

Current behavior:

- Plan publication always returns `awaiting_approval`.
- `approve_plan` marks the latest plan artifact approved and advances downstream.

New behavior:

- `planOutcome` returns `done`.
- The central policy maps it to `awaiting_approval` only when the flag is on.
- Add a Plan finalization effect that:
  1. Marks the latest plan artifact `approved`.
  2. Advances the template edges.
- Register the same finalizer for:
  - `afterSuccess` — approval off
  - `afterApproval` — approval on

Update `FlowChatService` to call `postTerminal` instead of directly calling `advanceFrom` when a chat turn reaches a new success terminal. This preserves the existing no-readvance rule for refinements of already-successful nodes.

### 4.2 Build

Current behavior:

- Build finalization always returns `awaiting_approval`.
- `approve_build` transitions the node and dispatches MR creation.
- MR creation includes bounded commit-fix retries.
- MR failure hands the node back to `awaiting_approval`.

New behavior:

- `BuildFinalizer`, refine, and recovery return `done`.
- The central policy maps to `awaiting_approval` only when the flag is on.
- Register `mrCreateSequence` for both:
  - `afterSuccess` — approval off
  - `afterApproval` — approval on
- `BuildView` dispatches generic `approve_node`; its label remains “Accept & create MR.”
- When approval is off, MR creation starts automatically after the build succeeds.

### 4.3 Automatic Build failure and recovery

The Build state machine must work without an approval step:

- Extend `commitFix` so it can claim from `done` as well as `approved`.
- Make commit-fix handback restore the correct terminal:
  - `approved` when approval is required
  - `done` when approval is off
- Include `approvalRequired` in the `mr_create` job payload.
- **Default `approvalRequired` to `true` in `MrCreateHandler`** (`p.approvalRequired ?? true`): jobs persisted before the cutover parse without the field and must behave the old way, not fail payload validation.
- On exhausted commit-fix retries:
  - Approval on: hand back to `awaiting_approval`.
  - Approval off: transition the Build node to `failed` with a typed event; do not show an approval prompt.
- Extend reconciliation so an automatically finalized Build with no MR and no live job becomes a **visible failure** (decided): a typed event + the declared revert, mirroring today's `ApprovedHandler` behavior but from `done`. While an `mr_create` job could still re-claim, the journal owns the outcome — only a truly job-less, MR-less, approval-off Build reverts. Scope guard unchanged: only `chainRole: build` nodes.
- Keep MR creation journaled and idempotent in both paths.

This is the largest backend part of the change because it removes the assumption that every Build passes through `approved`.

### 4.4 Agent Node

Agent nodes are fully covered by the generic policy; they do not need a separate approval implementation.

Current behavior:

- `shapeAgentOutcome` receives a `hold` boolean and returns `awaiting_approval` or `done`.
- Both normal runs and chat-first runs use that per-kind decision.

New behavior:

- `shapeAgentOutcome` always returns `done` for a valid agent response.
- Remove the `hold` parameter and the per-kind graph lookup from `AgentTemplateNode`.
- The central outcome policy maps `done` to `awaiting_approval` when the approval flag is on.
- The agent artifact and validated output are persisted before the hold, exactly as today.
- Auto + approval off: the agent runs and downstream advances automatically.
- Auto + approval on: the agent runs, publishes its artifact, and waits for generic approval.
- Manual + approval off: the first chat/run starts the agent, then downstream advances.
- Manual + approval on: the first chat/run starts the agent, then the output waits for approval.
- `FlowChatService.postTerminal` handles first-turn chat runs and any registered `afterSuccess` effects.
- Refining an already-successful node must not re-advance downstream; preserve the existing `wasSuccess` guard.

UI behavior:

- `AgentView` / `AgentFooter` show **Approve** only while the node is `awaiting_approval`.
- Approval off shows no approval button.
- The first-run composer/chat flow remains unchanged; only terminal status handling becomes generic.

## 5. Start Node

Start follows the same generic rule as every other node:

- Auto + approval off: Start runs, publishes values, and continues.
- Auto + approval on: Start runs, publishes values, holds at `awaiting_approval`, then continues after approval.
- Manual + approval off: user starts the flow, then it continues.
- Manual + approval on: user starts the flow, reviews published values, then approves.

Remove the current special rule where approval gates Start before execution.

**Required start-contract values under the new model.** Today `stageRunner.ts:156` blocks an approval-type Start with required contract fields until the user supplies them ("Provide values & approve" as one step). Removing the combined gate must not orphan required values:

- Required start-contract fields now gate the **start itself**, independent of approval. A Manual Start still collects them in the values dialog before Run.
- An Auto Start with required contract fields takes them from the flow-creation trigger payload; if a required field is missing, the node fails loudly with the typed input-contract violation — no silent empty publication.
- Approval (when on) then reviews the _published_ values, exactly like every other node.

The migration should warn (typed event) on Start nodes that carry required contract fields and an Auto trigger, since they previously could not exist in that combination.

UI changes:

- Pending Start labels depend only on Manual versus Auto.
- Remove “Approve & start” wording.
- Add an `awaiting_approval` Start phase that displays published values and a generic **Approve** action.
- Start never needs a node-kind-specific engine branch.

This is an intentional behavior change for existing approval Starts and must be documented.

## 6. UI Implementation

### 6.1 Trigger configuration

Refactor `TriggerTab.tsx` into:

1. **Start this node**
   - Auto
   - Manual
   - Debounced

2. **Wait for approval before continuing**
   - Reuse `components/ui/switch.tsx`
   - Available for every node kind
   - Disabled when Debounced is selected
   - Switching to Debounced clears the approval flag

3. **Existing event settings**
   - Preserve `wait_for`, timer delay, webhook example, and debounce minutes
   - `wait_for` remains Auto-only

Extract `ApprovalGateField.tsx` to keep `TriggerTab.tsx` within the component-size guideline.

(The component lives at `components/templateEditor/components/configurator/components/TriggerTab.tsx`.)

### 6.2 Remove capability special cases

Delete:

- `supportsApprovalTrigger`
- `builtinApproval`
- `availableTriggerTypes`
- Approval capability filtering in the configurator and linter

All node kinds support the same generic approval gate.

This also removes the fields from the client-facing contracts API — `lib/contracts/contractService.ts` exposes `supportsApprovalTrigger` for builtins and declarative node templates (lines 62, 78, 144). Update the contract payloads and their consumers in the same commit.

### 6.3 Defaults

Defaults may vary by node kind, but runtime behavior does not:

- Plan: approval defaults on to preserve current behavior.
- Build: approval defaults on to preserve current behavior.
- Start and declarative nodes: approval defaults off.
- Pipeline/Review/Resolve: approval defaults off.

Fresh Plan/Build instances can default the toggle on through node metadata or seed defaults; there is no intrinsic approval logic.

### 6.4 Builder and drawer labels

Update:

- `components/templateEditor/constants.ts`
- `components/builder/editor/hooks/useEditorQueries.ts`
- `components/templateEditor/components/builder/BuilderNodeView.tsx`
- `components/builder/editor/components/drawers/components/node/components/EditorNodeDrawerHeader.tsx`

Remove Approval from start-mode options.

Render separate badges:

```text
[auto] [approval]
[manual] [approval]
[debounced]
```

The drawer header can display `Auto + approval` or `Manual + approval`.

Fix the existing `wait_for` / `waitFor` mapping drift while touching `mapTrigger()`.

### 6.5 Runtime panels

Update:

- `StartView.tsx`
- `startViewPhase.ts`
- `getStartActions.ts`
- `StartValuesDialog.tsx`
- `PlanView.tsx`
- `usePlanAction.ts`
- `BuildView.tsx`
- `useBuildView.ts`
- `AgentView.tsx`
- `agentView/hooks/useAgentView.ts`
- `agentView/components/AgentFooter.tsx`
- `HttpView.tsx`
- `ScriptView.tsx`
- `DecisionView.tsx`

Rules:

- Every panel uses `trigger.waitForApproval` for configuration and node status for current state.
- Manual-start HTTP/Script/Decision nodes expose **Run**.
- Plan and Build approval buttons dispatch `approve_node`.
- Build footer recognizes automatic MR creation when the node is `done` and no MR exists yet.
- Existing approval buttons remain status-driven.

Prefer a shared `ManualRunButton` under `components/flows/panels/shared/` for HTTP, Script, and Decision.

## 7. Backend File Changes

### Trigger contract and parsing

- `lib/engine/constants/triggers.ts`
- `lib/db/rows.ts`
- `lib/engine/types/template.ts`
- `lib/engine/templates/nodeTrigger.ts` — new canonical parser
- `lib/engine/runtime/triggers/nodeApprovalPolicy.ts` — new policy
- `lib/engine/templates/templateStore/utils/ormRows.ts`
- `lib/engine/templates/templateStore/templateStore.ts`
- `lib/engine/templates/flowGraphSnapshot.ts`
- `lib/engine/templates/templateYaml.ts`
- `lib/engine/templates/lintNodeTrigger.ts`
- `lib/engine/templates/lintContracts.ts`

### Engine and approval flow

- `lib/composition/container.ts`
- `lib/engine/nodes/shared/nodeSupport.ts`
- `lib/engine/nodes/shared/nodeDefinition.ts`
- `lib/engine/runtime/staging/stageRunner.ts`
- `lib/engine/runtime/triggers/triggerGateway.ts` — the approval door's duplicate-fencing loses the `buildApprove` variant
- `lib/engine/flowEngine/flowEngine.ts`
- `lib/engine/runtime/flowFactory/utils/entryPositionStart.ts`
- `lib/engine/flow/flowApprovalService.ts`
- `lib/engine/flow/flowChatService.ts`
- `lib/engine/flow/types/chatHost.ts` — `ChatHost` gains `postTerminal` (the chat service currently calls `advanceFrom` directly)
- `lib/engine/runtime/flowReadModel.ts`
- `types/flow.ts`

### Contracts

- `lib/contracts/contractService.ts` — stop exposing `supportsApprovalTrigger` for builtins and declarative node templates

### Plan, Build, and Agent

- `lib/engine/nodes/kinds/agent/agentOutcome.ts`
- `lib/engine/nodes/kinds/agent/agentTemplateNode.ts`
- `lib/engine/nodes/kinds/plan/utils/planOutcome.ts`
- `lib/engine/nodes/kinds/plan/planRetryRevert.ts`
- `lib/engine/nodes/kinds/build/buildFinalizer.ts`
- `lib/engine/nodes/kinds/build/buildNode.ts`
- `lib/engine/nodes/chains/sdlcEffects.ts`
- `lib/engine/nodes/chains/sdlcChain.ts`
- `lib/engine/runtime/jobs/mrCreateHandler.ts`
- `lib/engine/runtime/jobs/schemas/jobPayloads.ts`
- `lib/engine/runtime/reconcile/approvedHandler.ts`
- `lib/engine/runtime/transitions/constants/transitionTable.ts`
- `lib/engine/runtime/transitions/constants/transitionMessages.ts`

### Action API and UI constants

- `constants/flow.ts`
- `lib/schemas/flowActionBody.ts`
- `app/api/flows/[id]/action/route.ts`
- Plan and Build action constants/hooks

## 8. Data Migration

No `prisma/schema.prisma` change is required because triggers and graph snapshots are JSONB.

Add a Prisma data migration that rewrites:

1. `flow_template_nodes.trigger`
2. `flows.template_graph.nodes[*].trigger`

### Mapping

| Existing trigger             | New trigger                                      |
| ---------------------------- | ------------------------------------------------ |
| `{ type: "auto" }`           | `{ type: "auto" }`                               |
| `{ type: "manual" }`         | `{ type: "manual" }`                             |
| `{ type: "debounced", ... }` | Unchanged                                        |
| `{ type: "approval", ... }`  | `{ type: "auto", wait_for_approval: true, ... }` |

Preserve `minutes` and `wait_for`.

**The migration must be total** — it must never write a trigger the new parser rejects. Two consequences:

- **Debounced Plan/Build precedence:** an existing debounced Plan or Build node conflicts with "set `wait_for_approval: true` on every Plan/Build" (Debounced + approval is rejected). Precedence rule: Debounced wins; the approval flag is dropped and a migration log line records the template/node. Chat-only Plan and debounced Build are the realistic cases; behavior after migration matches today's debounced semantics (no hold existed for them — `declarativeHoldsForApproval` only held `type: "approval"`).
- **`wait_for` carries over with the approval flag** (see §2's ordering note) so migrated `approval` + `wait_for: comments` declarative nodes keep their event wait.

### Preserve current Plan/Build behavior

Existing Plan and Build nodes currently always hold for approval regardless of trigger type. The migration must set `wait_for_approval: true` on every existing Plan and Build node so behavior is preserved until users explicitly turn the toggle off.

### Start behavior change

Existing approval Starts will adopt the new generic behavior after migration: Start runs first, then holds its published values for approval. This is intentional and must be called out in release notes — including the required-contract-values rule from §5 (Auto Starts with required fields now take values from the trigger payload or fail loudly).

Following the repository's “current flow only” rule, avoid permanent runtime compatibility shims. Old YAML using `type: approval` should fail validation with a clear message.

### Deployment requirement

1. Back up the database.
2. Stop application traffic.
3. Run the migration.
4. Deploy the new application.
5. Verify no persisted `type: "approval"` remains.
6. Verify no queued `mr_create` job is stranded mid-cutover (drain or re-claim; the handler defaults `approvalRequired` to `true` regardless — see §4.3).

## 9. Complete Automation Enablement

Approval off removes acceptance gates, but a fully unattended flow also needs Auto start mode everywhere.

Plan currently only accepts input through chat. To support a zero-touch SDLC flow, add a Plan auto-start path:

- Add a `PlanTriggerPlanner` or equivalent `triggerRuns` implementation.
- Materialize the initial Plan prompt from task/repo context and the configured Plan prompt body.
- Allow `PlanNode.run` to execute that auto-start input while preserving chat refinement behavior.
- Keep Manual Plan starts available.
- Add an end-to-end test for:

```text
Start auto/off
  → Plan auto/off
  → Build auto/off
  → automatic MR creation
  → Pipeline auto/off
  → Review auto/off
  → Resolve debounced/off
```

Without this additional Plan work, approval off still automates Build and all downstream stages after the initial Plan chat turn.

## 10. Fixtures and Documentation

Update:

- `lib/db/templateSeeder.ts`
- `docs/flow-templates/sdlc-loop.yaml`
- `docs/flow-templates/review-notes.yaml`
- `docs/flow-templates/sentry-triage.yaml`
- `docs/architecture/templates.md`
- `docs/architecture/start-node.md`
- `docs/architecture/plan-node.md`
- `docs/architecture/build-node.md`
- `docs/architecture/pipeline-node.md`
- `docs/architecture/declarative-nodes.md`
- `docs/architecture/flow-engine.md`
- `docs/architecture/node-infra.md`
- `docs/architecture/review-node.md` — references `approve_plan` / `approve_build` in its actions table
- `docs/architecture/gitlab-integration.md` — documents the built-in `approve_build` MR semantics
- `docs/architecture/pipeline-external-watch.md` — containment claims keyed to `approve_build`
- `docs/architecture/resolve-external-branch.md` — same
- `docs/architecture/_template.md` — the `builtinApproval` bullet placeholder for node docs

(`docs/child-flow-removal.md` also mentions `approve_build`; it is historical record — leave it.)

Remove documentation for special `approve_plan` / `approve_build` engine paths and intrinsic Plan/Build approval rules.

## 11. Test Plan

### Unit/component tests

- Trigger parser accepts every canonical shape.
- Parser rejects `type: "approval"`.
- Parser rejects Debounced + approval.
- Trigger tab changes start mode and approval independently.
- Switching to Debounced clears approval.
- Every node kind shows the approval toggle.
- Builder shows separate start and approval badges.
- Start view supports pending, running, awaiting approval, done, and failed phases.
- Plan and Build approval buttons dispatch `approve_node`.
- Runtime read model exposes `waitForApproval`.

**Tests to delete or rewrite** (they pin the removed special cases — do not discover them late):

- `lib/engine/nodes/registry.test.ts` — pins `builtinApproval` / `supportsApprovalTrigger` per kind (lines 41-54); replace with a test that the flags no longer exist or a registry snapshot without them.
- `lib/engine/flow/flowApprovalService.test.ts` — pins the `builtinApproval` rejection and the `approve_plan`/`approve_build` paths; rewrite around generic `approve_node`.
- `tests/configuratorTabs.test.ts` — fixture carries `supportsApprovalTrigger: true`.
- `lib/engine/templates/templateLintTriggers.test.ts` — currently asserts `approval` is rejected for non-supporting kinds; now rejected everywhere.

### Generic engine tests

Parameterize across Start, Plan, Build, Pipeline, Review, Resolve, Agent, HTTP, Script, and Decision:

- Approval off: successful outcome persists `done`, finalizes, and advances.
- Approval on: successful outcome persists `awaiting_approval` and does not advance.
- Generic approval transitions to `approved`, runs finalization, and advances.
- Manual + approval requires both Run and Approve.
- Auto + approval runs automatically and then holds.
- Failed outcomes never enter approval.
- **Pinned invariant:** a node held at `awaiting_approval` is not terminal success — `postTerminal` neither dispatches `afterSuccess` effects nor advances (see §3.1).
- **Run attribution:** approving a node attributes the follow-on run to the first downstream `auto`/debounced-comments node, not to the approving node (see §3.2).

### Start tests

- A Manual Start with required contract values still collects them before Run.
- An Auto Start with required contract values and no trigger-payload values fails with the typed input-contract violation (§5).
- A migrated `approval` + `wait_for` Start holds for approval, then arms its event wait (§2 ordering).

### Agent tests

- `shapeAgentOutcome` always returns `done` for valid markdown/JSON output.
- Auto Agent + approval off publishes its artifact and advances.
- Auto Agent + approval on publishes its artifact, holds, then advances after generic approval.
- Manual Agent + approval on supports first-turn chat/run followed by a separate approval.
- First-turn chat dispatch uses `postTerminal` and registered effects.
- Refining an already-successful Agent does not re-advance downstream.
- Invalid or empty Agent output still fails before any approval hold.

### Plan/Build tests

- Plan approval off marks the artifact approved and starts Build automatically.
- Plan approval on holds until generic approval.
- Build approval off creates the MR automatically.
- Build approval on holds until generic approval.
- Automatic commit-fix claims from `done` and returns to `done`.
- Approved commit-fix claims from `approved` and returns to `approved`.
- MR failure with approval off marks Build failed and does not show an approval action.
- MR failure with approval on hands back to `awaiting_approval`.
- A pre-cutover `mr_create` job without `approvalRequired` in its payload behaves as approval-on (handler default).
- Reconciliation handles interrupted automatic MR creation.
- Reconciliation reverts a job-less, MR-less, approval-off `done` Build to a visible failure.
- Chat refinement does not re-advance an already-successful node.
- Migration: a debounced Plan/Build keeps `debounced` and drops the approval flag (§8 precedence rule).

### Regression suites

Run and extend:

- `templateLintTriggers.test.ts`
- `templateYaml.test.ts`
- `flowGraphSnapshot.test.ts`
- `templateGraphSave.test.ts`
- `flowReadModel.test.ts`
- `startView.test.tsx`
- `entryPositionAutoStart.test.ts`
- `createChangeRequest.test.ts`
- `waitResume.test.ts`
- `listenerArming.test.ts`
- `listenerRearm.test.ts`
- `triggerGateway.test.ts`
- Plan/Build/SDLC happy-path and recovery suites

### Manual verification

1. Toggle Plan approval off; confirm Build starts without an approval click.
2. Toggle Build approval off; confirm MR creation and Pipeline start automatically.
3. Toggle Build approval on; confirm the diff holds until generic approval.
4. Create Manual + Approval HTTP/Script/Decision nodes; confirm Run and Approve are separate.
5. Run an Agent with approval on; confirm its artifact is visible before Approve, and approval off advances automatically.
6. Confirm Start publishes values before its generic approval gate.
7. Run the fully automated SDLC scenario.
8. Verify a pre-migration flow retains its behavior, except the documented Start semantics change.

## 12. Delivery Sequence

1. **Canonical trigger contract**
   - Types, parser, policy interface, and unit tests.

2. **Generic outcome and approval path**
   - Inject approval policy, normalize outcomes, remove per-kind approval logic, consolidate on `approve_node`.
   - Rework run attribution and the contracts API payloads (§3.2, §6.2); delete/rewrite the flag-pinning tests (§11).

3. **Plan and Build automatic finalization**
   - Finalization effects, MR job/state-machine changes, reconciliation, chat post-terminal dispatch.

4. **Data migration and backend cutover**
   - Migrate template rows and frozen flow graphs, update seeds.

5. **Editor and runtime UI**
   - Generic toggle, badges, Start approval phase, Plan/Build generic actions, Manual Run affordances.

6. **Plan auto-start for zero-touch automation**
   - Initial Plan prompt materialization and full SDLC automation test.

7. **Regression and release**
   - Docs, full test suite, build, migration rehearsal, deployment.

## 13. Acceptance Criteria

- Every node kind uses the same start-mode and approval controls.
- No engine code treats Plan, Build, or Start as special approval cases.
- Approval off performs required finalization automatically.
- Build MR creation, commit-fix, failure handling, and reconciliation work without approval.
- `approve_node` is the only approval action.
- Manual + Approval works end to end.
- Required start-contract values have a defined supply path in every start mode (§5).
- The migration is total: it never emits a trigger the new parser rejects, including the debounced Plan/Build precedence rule (§8).
- Existing Plan/Build behavior is preserved by migration defaults.
- Existing approval Starts adopt the documented generic behavior.
- Fully automated SDLC works when Plan auto-start is enabled.
- The contracts API no longer exposes approval capability metadata (§6.2).
- `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` pass.
- No new dependencies, UI primitive edits, or Prisma schema changes.

## 14. Estimated Effort

**8–11 engineering days** for the complete generic implementation, including Plan/Build state-machine work, migration, UI, tests, and documentation. (Raised from 6–9 after codebase vetting: contracts-layer cleanup, Start required-values semantics, run-attribution rework, and the reconcile decision are real scope.)

- **5–7 days:** generic trigger split, approval policy, Plan/Build finalization, Start required-values rule, run attribution, UI, and migration.
- **+1–2 days:** automatic Build failure/reconciliation hardening.
- **+1 day:** Plan auto-start and zero-touch SDLC verification.
- **+1 day buffer:** contracts-layer updates, test rewrite churn (registry / approval-service / configurator fixtures), and doc sweep.
