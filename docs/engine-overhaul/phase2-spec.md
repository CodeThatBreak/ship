# Phase 2 build spec — the standing listener (entry-position arming + `rearmWait`)

Source of truth: `docs/architecture/resolve-external-branch.md` — design decisions
"Listener arming", "Re-arm after a cycle", "Re-arm scope", "Re-arm on failure", "Manual claims";
case rows B1–B11 and E-R3; the rollout row "2 — the listener"; the testing-matrix rows
"Listener" and "SDLC pins". Scope is ONLY Phase 2 — no Phase 3 (worktree fallback), no Phase 4
(UI/docs), no adoption work (Phase 0 landed).

## Current code (verified anchors)

- `lib/engine/flowEngine/flowEngine.ts` `start` (lines 374–385): walks the graph and starts
  only `auto`/`approval` triggered nodes whose joins are satisfied; **debounced nodes are
  skipped entirely** (the doc's motivation §2 — a resolve-only flow never arms). The file is at
  393/450 arch lines (`tests/architecture/engineClassSize.test.ts` — hard, append-frozen
  ceiling): keep the addition ~2–3 lines by putting the arming logic in `WaitStore`.
  - The flow is created via `FlowFactory` (`lib/engine/runtime/flowFactory.ts`,
    `create(..., { autoStart: true })` → `host.start(flowId)`), so ONE change in `start`
    covers the auto-start path (B1's "create the flow and it listens").
- `lib/engine/runtime/waits/waitStore.ts`: owns arm/bounce/defer/fire.
  - `armNodeWait(flowId, nodeKey, wait, minutes)` (line 99): status guard `pending` only;
    `armWait` transition stamps `wait_until` in the same statement via the
    `patch` mechanism (lines 103–117); comments default 10 min.
  - `bounceCommentWaits` (126): defers every `waiting` debounced-comments node.
  - `sweepDueWaits` (144): fires due waits; comments-debounce gate defers while
    `open === 0` OR `chainBusy` (B2/B11 are current behavior once armed — no change).
  - `debounceMinutesForNode(flowId, nodeKey, spec)` (248): spec.trigger.minutes ?? config
    `quiet_minutes` ?? 10.
  - `WaitStoreHost` (`lib/engine/runtime/flowEngineHost.ts:26`): `nodeStatus`, `setNodeStatus`
    (keyed, carries `patch`), `claimNode`, `bg`, `nodeConfigFor`, `chainBusy`, `startNodeStage`.
- `lib/engine/runtime/transitions/constants/transitionTable.ts` (134 lines): the declared
  transition set — `armWait: { from: [PENDING], to: [WAITING], actor: "effect" }` (line 60) is
  the shape precedent for the new row. `transitionMessages.ts` (19 lines) announces keyed
  messages (`armWait: "{nodeKey} {detail}"`).
- `lib/engine/nodes/chains/sdlcEffects.ts` (52 lines): the resolve registration
  `loopReentry: async (ctx) => { await host.advanceFrom(ctx.flowId, ctx.nodeKey); }` —
  the doc's designated re-arm hook. Wired via `engineBoot.registerRuntimeEffects(effects,
host, chain)` (called in the FlowEngine constructor, `flowEngine.ts:97`; the engine exposes
  `get waitsStore()` at line 225 — `this.parts` is initialized before that call, the subagent
  must verify constructor order before passing the store through).
  - ORDER MATTERS (the B6/B7 composition): inside the registration, `advanceFrom` runs the
    loop edge — a truthy condition (`pushed = true`) activates LoopJoin, which resets the
    resolve itself to `pending` (`loopJoin.ts:41` — resolve is downstream of the loop target
    pipeline). A falsy loop or no edges at all leaves the node `done`. So the re-arm step
    runs AFTER `advanceFrom` and guards on status `=== done`.
- `stageRunner.postTerminal` (219–235): runs the registered `loopReentry` effect only on a
  success terminal — a FAILED resolve never reaches the registration (B8 holds for free).
- Manual claims: `manualResolve`/`chatRefine` from-sets already include `WAITING`
  (transitionTable lines 24–28, 40–44) — B9 needs NO table change, only a pin.
- Graph shape (`lib/engine/types/template.ts:69–88`): `TemplateEdgeSpec { from, to, kind:
"next" | "loop", ... }`; `TemplateNodeSpec.trigger` = `{ type: "debounced", minutes?,
waitFor: "comments" | ... }` (waitStore reads exactly these fields).
- Existing test anchors: `lib/engine/runtime/waits/waitStore.test.ts` (arm/bounce/sweep
  patterns), `tests/engine-overhaul/waitResume.test.ts` (sweep firing end-to-end),
  `tests/engine-overhaul/loopReentryReset.test.ts` (LoopJoin resets),
  `tests/engine-overhaul/effectRegistrySnapshot.test.ts` + `lib/engine/runtime/effects/
effectRegistry.test.ts` (the registration snapshot + the `inert<ChainHost>()` call that
  must be updated when `registerSdlcEffects` gains a parameter),
  `tests/helpers/flowHarness.ts` (`seedInlineFlow` — how inline flows with node defs are
  seeded in engine tests).

## Changes

### 1. `WaitStore.armEntryCommentWaits(flowId)` — new method

Iterate `templateStore.graphForFlow(flowId).nodes`; for each spec where
`trigger.type === "debounced" && trigger.waitFor === "comments"`:

- **Entry-position guard**: no `edges` entry with `kind === "next"` and `to === spec.key`
  (loop edges into the node do NOT disqualify — the doc says "no incoming `next` edges").
- **Status guard**: `nodeStatus === "pending"` only (an already-running/waiting/done node is
  never touched; the pending guard inside `armNodeWait` backs this up).
- Arm with `armNodeWait(flowId, spec.key, "comments", await this.debounceMinutesForNode(flowId,
spec.key, spec))` — the per-node config's `quiet_minutes` wins over the 10-min default.

### 2. `flowEngine.start` — the flow-start walk arms entry listeners

After the existing auto/approval loop (inside the same `bg` callback):
`await this.parts.<waitsStore>.armEntryCommentWaits(flowId);` — ~2 lines; `flowEngine.ts`
stays under the 450 ceiling. The doc-comment line 374 gains the listener sentence
("debounced nodes wait for their scheduler" → entry-position debounced-comment nodes arm
their quiet window here).

### 3. `rearmWait` — the declared transition

- `transitionTable.ts`: `rearmWait: { from: [NODE_STATUS.DONE], to: [NODE_STATUS.WAITING],
actor: "effect" }` — placed beside the waits/reset rows with a doc comment
  ("a finished debounced-comments listener re-arms its quiet window; the fresh `wait_until`
  rides the same statement as the status write").
- `transitionMessages.ts`: `rearmWait: "{nodeKey} {detail}"` (the armWait pattern; the
  call site's detail carries the window copy).

### 4. `WaitStore.rearmAfterCycle(flowId, nodeKey)` — new method

- Guard 1: `nodeStatus === "done"` (B6: a loop-reset resolve is `pending` — skip; B8: a
  failed resolve never reaches this path via postTerminal anyway).
- Guard 2: the node's template spec is `debounced` + `waitFor: "comments"` (a non-listener
  resolve — e.g. a manual trigger — never re-arms).
- Apply `host.setNodeStatus(flowId, nodeKey, "rearmWait", { patch: { wait_until: new
Date(Date.now() + minutes*60_000) }, detail: <the window copy> })` where minutes comes from
  `debounceMinutesForNode`. Detail copy, consistent with armWait's comments line:
  `re-armed for new comments (quiet period ${minutes} min — new comments restart it; the poller
fires it when the gate is clear)`.
- App-clock stamping matches `armNodeWait` (only the sweep compares, and it compares on DB
  time — the existing rule, stated in the class doc).

### 5. The re-arm hook — `sdlcEffects` resolve `loopReentry` registration

- `registerSdlcEffects(registry, host, chain, waits)` gains a 4th parameter typed narrowly:
  `waits: Pick<WaitStore, "rearmAfterCycle">` (import the type only — no runtime cycle).
- The resolve registration becomes:
  ```ts
  loopReentry: async (ctx) => {
    await host.advanceFrom(ctx.flowId, ctx.nodeKey);
    // the re-arm AFTER the advance: a loop-fired cycle reset the node to
    // pending (LoopJoin owns it — B6 skip); a falsy loop or a gateless graph
    // left it done — the listener re-arms (B5/B7)
    await waits.rearmAfterCycle(ctx.flowId, ctx.nodeKey);
  },
  ```
- `engineBoot.registerRuntimeEffects(effects, host, chain, waits)` passes the engine's
  waitStore through; the FlowEngine constructor call site passes it (verify `this.parts` is
  initialized before line 97; if not, construct the WaitStore reference from the part
  directly).
- Update the two call sites that construct `registerSdlcEffects` with a stub:
  `lib/engine/runtime/effects/effectRegistry.test.ts` (the `inert()` chain) and
  `tests/engine-overhaul/effectRegistrySnapshot.test.ts` if it calls the registrar directly
  (the snapshot of registered KEYS is unchanged — no new registration, only a body change).

### 6. Do NOT

- Do not change `manualResolve`/`chatRefine` from-sets (B9 is already current).
- Do not touch the sweep/bounce/defer logic, the seeded SDLC template, or `LoopJoin`.
- Do not add the `branch` panel input, prompt-preview changes, or doc updates (Phase 4).
- Do not touch Phase-0/1 behavior (resolver adoption, push taxonomy, MR-state gate).
- No new npm dependencies; no new raw SQL (the re-arm stamps `wait_until` through the
  authority's patch mechanism — the sanctioned `deferDebounceWait` raw statement stays as is);
  class files stay pure; domain copy in `transitionMessages`/call-site detail.

### 7. Tests

Anchor new cases beside the existing harnesses (`waitStore.test.ts` for unit-level,
`waitResume.test.ts` / `loopReentryReset.test.ts` style for end-to-end):

- **B1**: a resolve-only (gateless) inline flow, resolve trigger `{ type: "debounced",
minutes: 10, wait_for: "comments" }`, created with autoStart → the resolve node holds
  `waiting` with `wait_until` stamped; no run started.
- **B2**: armed + zero open comments → `sweepDueWaits` defers (re-stamps `wait_until`,
  status stays `waiting`, no run).
- **B4**: armed → seed an open comment → bounce → sweep fires when quiet and the chain is
  idle → the resolve run starts (the waitResume precedent).
- **B5**: resolve `done`, no loop edge (gateless) → postTerminal → `rearmWait` → `waiting`
  with a fresh window.
- **B7 (the deliberate behavior change — assert it)**: SDLC-shaped flow where the loop edge's
  condition is falsy (answered-only cycle, `pushed = false`) → the node stays `done` →
  re-armed.
- **B6**: loop edge truthy (`pushed = true`) → LoopJoin resets the resolve to `pending` →
  the re-arm skips (status guard) — the loopReentryReset precedent extended to assert
  `wait_until` stays null on the reset node.
- **B8**: a failed resolve → no re-arm (node stays `failed`).
- **B9**: `manualResolve` claim from `waiting` works (transition-table pin).
- **B10 (SDLC regression pin)**: the seeded SDLC template (or an equivalent chain with
  `review → resolve` next edges) at flow start → resolve NOT armed (stays `pending`,
  `wait_until` null); review/resolve sequencing unchanged.
- **B11**: armed + chain busy → sweep defers (current behavior, pinned once).
- **E-R3**: post-done re-arm in a gateless flow → the flow re-opens `active` via the lifecycle authority (flow-lifecycle plan §1.2; completion is quiescence — a listening flow with an armed `waiting` node is never quiescent, so no auto-completion)
  event/status change.
- **B3**: a resolve-only flow with NO MR attached is not polled for comments (comment
  ingestion is MR-scoped — assert the unattached flow receives no ingest/bounce).

### Definition of done

`npm run typecheck`, `npm run lint`, targeted vitest files, full `npm test`, `npm run build`;
`flowEngine.ts` stays under the 450-line arch ceiling; the diff touches only the files the
spec names (+ tests).
