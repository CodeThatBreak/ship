# Phase 1 Pass B build spec — MR-state gate, attribution, deleted-remote skip, chat guard, gate guards, action branch

Source of truth: `docs/architecture/resolve-external-branch.md` — case rows F-R11..F-R14,
C-R1, C-R2, E-R1..E-R3; design decisions "MR-state gate", "Concurrent-push attribution",
"Chat guard", "Branch entry point"; the doc's related-code-index locations; the testing-matrix
rows "Attribution", "MR state", "Chat", "Gateless containment", "Action". Scope is ONLY
Pass B — Pass A (push taxonomy) is already landed; build on it, do not rework it.

## Current code (verified anchors)

- `lib/engine/nodes/kinds/resolve/types/resolveFinish.ts`: `CapturedState` = `{ mrSha, localRef }`;
  `FinishParams` has no flush-push knowledge.
- `lib/engine/nodes/kinds/resolve/resolveFinisher.ts`:
  - `captureState` (lines ~224–239): one `getChangeRequest` call for `mrSha` — the CR `state`
    is already fetched but discarded (F-R13's "the check is free").
  - `verifyPushState` (~368–414): MR-head read(s) → `afterSha !== before.mrSha` ⇒ `PUSHED`
    (movement-only — F-R11's blind spot; cloud stays movement-only by design). Local branch
    state read afterwards (no fetch — `localBranchState` reads existing local refs only).
- `lib/engine/nodes/kinds/resolve/resolveNode.ts` `run`: pre-run flush ignores
  `pushLocalBranch`'s return (Pass A added `repair: false`); `finish` params built inline.
- `lib/engine/nodes/kinds/resolve/utils/planResolveEffects.ts`: `resolveAuthority` gates
  closures on `pushState`; no MR-state input.
- `lib/engine/nodes/kinds/resolve/resolveEffects.ts` `apply(input: ResolveEffectInput)`
  (types in `types/resolveEffects.ts`).
- `lib/git/local.ts`: `localBranchState` (reads refs, does NOT fetch — `unpushedAhead`,
  `pushed`, `headSha` available); `fetchBranch`/`ensureClone` show the fetch-probe style
  (`['-C', dir, 'fetch', 'origin', '--end-of-options', branch]` with
  `GIT_FETCH_TIMEOUT_MS`, env/redaction via `GitRemoteContext`).
- `lib/engine/nodes/kinds/resolve/resolveNode.ts` `chat` (line ~256): first turn runs the
  resolve straight into `run()` — the resolver throw IS the wall (C-R2).
- Chat-guard precedent: `pipelineNode.ts` `chat` line 193 — `if (!ctx.flow.mrIid) return
  "No merge request yet — …"` (probe then hint, no claim, no run).
- Gate guards: `flowPoller.ts` `checkPipeline` line ~278 (`if (pipe.status === "failed")` →
  `triggerPipelineGate`) and `commentIngestor.ts` `handleHostEvent` line ~97 — both ALREADY
  read `gateKey = await templateStore.waitNodeKey(f.id, "pipeline")` for the status-event
  scoping; the failure trigger ignores it, so `sdlcChain.triggerPipelineGate` throws
  `"this flow template has no pipeline gate node"` on gateless flows (E-R1/E-R2 noise).
- Action: `lib/schemas/flowActionBody.ts` RESOLVE object = `{ action, model? }`;
  `app/api/flows/[id]/action/route.ts` line 29 → `flowEngine.chain.triggerResolve(flowId, body.model)`;
  `sdlcChain.triggerResolve` (line 211) runs with `branchName: null`. The `create_change_request`
  action already carries an optional `branch` (line 79) — the schema precedent. The pipeline
  action does NOT have `branch` yet (that is pipeline-external-watch.md's H1, NOT this pass).
- `ChangeRequest.state`: raw host string; gitlab normalizes `opened`; merged MRs are
  `"merged"`, closed `"closed"`; `FakeGitHost.mergeMr` flips to `"merged"`.

## Changes

### 1. MR-state constants — `lib/engine/nodes/kinds/resolve/constants/mrStates.ts` (new)

`MERGED_MR_STATES = ["merged", "closed"] as const` + `isMrClosed(state: string | null): boolean`.
Consumed via the helper/constant, never raw strings.

### 2. F-R13 — merged/closed before the run: no agent

- `CapturedState` gains `mrState: string | null`; `captureState` captures
  `cr?.state ?? null` from the SAME `getChangeRequest` call (no extra host I/O).
- `resolveNode.run`: after `captureState`, when `isMrClosed(before.mrState)` → return
  `applyOutcome(ctx, { status: "done", output: zero counts, event: "MR merged/closed —
  nothing to resolve", reply: "The MR is merged/closed — nothing to resolve." })` — no
  worktree, no flush, no agent (the zero-comments early exit stays where it is; this gate
  sits right after the capture, before the local-mode block).

### 3. F-R14 — merged/closed mid-run: replies only, closes skipped

- `verifyPushState` also returns `mrState` (from its existing `getChangeRequest` reads).
- `planResolveEffects` input gains `mrClosed: boolean`; when true, closure effects are never
  planned (the `resolveAuthority`/slat closure branches are skipped entirely — replies still
  plan) and ONE warning line explains it once: `the MR is merged/closed — thread closes are
  skipped; replies still post` (append to `warnings`, not per-thread).
- `effects.apply` passes `mrClosed` through to the planner (add to `ResolveEffectInput`).
- `finishEvent` gains a `mergedMidRun` note: `— MR merged/closed mid-run; closes skipped`
  appended when set. `finish` derives it from the verify result and passes it through.
- Precedence with Pass A: a closed MR and a terminal push failure can co-occur — the failed
  outcome keeps its Pass A shape; the event carries both facts (compose, do not drop).

### 4. F-R11 — concurrent-push attribution (local mode only)

- `FinishParams` gains `flushedPush: boolean` — `run()` now reads the flush's
  `pushLocalBranch` result (`pushed`) and passes it (restart recovery passes `false`).
- `localGit` gains the containment read (local.ts, next to the diff-attribution reads):
  `localHeadInRemoteBranch(localPath: string, branch: string, repoUrl: string, resolveRemote?: GitRemoteContextResolver): Promise<boolean>`
  — fetch `origin <branch>` (bounded `GIT_FETCH_TIMEOUT_MS`, env/redaction, `.catch(() => {})`),
  then `git merge-base --is-ancestor <branch> origin/<branch>`; false when either step fails.
  (The doc's "the local head contained in the **fetched** `origin/<branch>`".)
- `verifyPushState` head-movement branch (local mode ONLY — `flowCtxHelper.execMode(ctx)`):
  - head moved AND `p.flushedPush` → `PUSHED` (our cycle's flush is the verified pusher —
    the existing comment's "its MR-head movement lands inside this run's verified delta").
  - head moved AND no own push → containment: `localHeadInRemoteBranch` true → `PUSHED`
    (codeChanged true); false → `PUSH_STATE.NONE` + ONE explicit event: `the MR head moved
    during the run but the movement is not this run's commits — a concurrent push on the
    branch; threads stay open` (put the copy in `finishNotes.ts`, emit `EVENT_KIND.ERROR`
    from the finisher — it already has `support`).
  - cloud mode: unchanged movement-only (pin as the documented limitation).

### 5. F-R12 — deleted remote branch: skip the push, never re-create the ref

- `localGit` gains the fetch-probe: `remoteBranchExists(localPath, branch, repoUrl, resolveRemote?):
  Promise<boolean>` — fetch `origin --end-of-options <branch>` (catch → false), then
  `rev-parse --verify --quiet origin/<branch>`.
- `BranchPusher.pushLocalBranch`: probe before the first push AND before the post-repair
  re-push (both are plain pushes that would silently re-create a deleted ref). When the
  probe says missing → emit the explicit event (`the remote branch <branch> is gone from
  origin — the push is skipped so a ref the MR no longer tracks is not re-created; threads
  stay open`, copy in `finishNotes.ts`), return
  `{ pushed: false, reason: <the skip note>, terminalReason: null }` — a degrade (replies
  post, threads stay open), never a repair turn.
- The probe runs in LOCAL mode only (cloud has no local push path); when `repoUrl` is empty
  the probe still runs against the local remote config (the fetch fails → skip), matching
  `pushBranch`'s fallback-free first attempt.

### 6. C-R2 — resolve chat guard (first turn)

- `resolveNode.chat`: on the first turn, probe the resolver BEFORE running:
  `try { await mrTargetResolver.resolve(ctx, null) } catch { return <hint> }`. The unnamed
  fallback is DB-only, so the probe never contacts the host (consistent with trade-off 3 —
  chat stays branchless).
- Hint copy (constant `RESOLVE_CHAT_HINT` in a new `lib/engine/nodes/kinds/resolve/constants/chatHint.ts`,
  or beside the node's other constants): `No merge request to resolve yet — name a branch with an
  open MR (the resolve panel's branch input), or run a build to create one first.` — neutral,
  names the levers, no sermon.
- Resolvable first turns run exactly as today (C-R3 — no behavior change; the probe succeeds
  and the run proceeds).

### 7. E-R1/E-R2 — gateless containment at the two trigger sites

- `flowPoller.ts` `checkPipeline`: `if (pipe.status === "failed" && gateKey)` — the status
  event stays emitted above (it is already gated on `gateStatus !== "running"`, unchanged);
  a gateless flow gets the useful status event and NO trigger, so no `poll:` error spam.
- `commentIngestor.ts` `handleHostEvent`: same — `if (event.pipeline.status === "failed" && gateKey)`.
- Do not touch `sdlcChain.triggerPipelineGate` itself (UI/API triggers on a gateless flow
  still fail loudly — only the automated paths stop spamming).

### 8. C-R1 — `branch` on the `resolve` action

- `flowActionBodySchema` RESOLVE object: `branch: z.string().min(1).optional()`
  (the `create_change_request` precedent, line 79).
- Route: pass it through. `sdlcChain.triggerResolve(flowId, model?, source?, branch?)` →
  `runNode` input gains `branchName: branch ?? null` (replacing the hardcoded `null`).
- Poller/chat/retry callers keep passing no branch — unchanged behavior.

### 9. Do NOT

- Do not touch Pass A code paths (classifier, BranchPusher internals, rebaseFix, hookFix) —
  Pass B composes on top; only `pushLocalBranch`'s probe insertion and `run()`'s flush
  return-value read are new edits in those files.
- Do not implement Phase 2 (listener arming, `rearmWait`, entry-position walk) or Phase 3
  (worktree remote-ref fallback) or Phase 4 (UI).
- Do not add `branch` to the `pipeline` action (pipeline-external-watch.md's H1, not this pass).
- No new npm dependencies; no raw SQL; no schema/output changes (`ResolveInput.branchName` and
  `ResolveOutput` keep their shapes); class files stay pure; copy in `finishNotes.ts`/`constants/`.

### 10. Tests

- F-R13: merged-before-run → `done`, zero counts, skip event, agent never starts
  (`startAgentInputs` empty); closed state via the fake host's `mergeMr`.
- F-R14: merged mid-run → replies post, `resolveCalls` empty, the
  `MR merged/closed mid-run; closes skipped` event, counts carry the skipped closures.
- F-R11 local: head moved + flush pushed → `pushed: true`; head moved + no own push +
  local head IS contained (stub `localHeadInRemoteBranch` true) → `pushed: true`;
  head moved + NOT contained → `none`, threads stay open, the explicit event; cloud mode
  stays movement-only (pin as documented limitation).
- F-R12: `remoteBranchExists` false → push skipped (spy shows NO push call), skip event,
  degrade; the probe also guards the post-repair re-push (first push hook-fails, repair
  lands, remote deleted → re-push skipped, degrade — compose with Pass A tests as needed).
- C-R2: unresolvable first turn → hint reply, no claim/run; resolvable first turn still runs
  (existing chatFirstTurn tests stay green — the probe succeeds on `ctx.flow.mrIid = 7`).
- E-R1/E-R2: a failed pipeline on a flow with no gate node → the `pipeline` status event is
  emitted, no trigger attempted, no thrown error surfaces as a repeating `poll:` event
  (follow the existing poller/webhook test harness).
- C-R1: `resolve` + `branch` end-to-end through the action route (assert the run input
  carries `branchName`); the duplicate-claim 409 pin stays green.

### Definition of done

`npm run typecheck`, `npm run lint`, targeted vitest files, full `npm test`, `npm run build`;
the diff touches only the files the spec names (+ tests); no Phase-2/3/4 behavior.
