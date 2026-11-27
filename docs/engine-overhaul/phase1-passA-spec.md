# Phase 1 Pass A build spec — the push-failure taxonomy (F-R5..F-R10, F-R18)

Source of truth: `docs/architecture/resolve-external-branch.md` — design decisions
"Push-failure taxonomy", "Rebase handling", "Push-denied handling", "Terminal push failures
publish outcomes, not throws", "Pre-run flush is best-effort", "Permanent auth failures on host
effects"; case rows F-R5..F-R10, F-R18; "Output and propagation" outcome discipline; testing
matrix "Push taxonomy" + "Host effects". Scope is ONLY Pass A — no MR-state gate, no
containment verification, no chat guard, no gate guards, no action branch (those are Pass B).

## Current code (verified anchors)

- `lib/engine/nodes/kinds/resolve/resolveFinisher.ts`
  - `pushLocalBranch` (lines 247–319): pushes via `localGit.pushBranch`; on failure
    `isHookRejection(msg)` decides: non-hook = infra degrade (emit + return `{pushed:false, reason}`);
    hook = ONE hook-fix agent turn (`hookFixPrompt`, lines 283–297: `runner.executeRun` +
    `startAgent` with `followUpOn: lastAgentId`, `cwd: worktree`, `model`, `settingSources`,
    name `` `${label} hook fix ${ctx.task.key}` ``) then ONE re-push; a second hook rejection
    **throws** (line 310) — the F-R6/R8 bug: the throw unwinds `finish` before
    `persistProgress`/`effects.apply`, losing summary/decisions/replies.
  - `finish` (96–189): contract parse → verifyPushState → engine push when `LOCAL_ONLY`
    (line 121) → `persistProgress` + `effects.apply` → builds `ResolveOutput.parse({...})`
    and returns a `done` RunOutcome.
- `lib/engine/nodes/kinds/resolve/resolveNode.ts` `run` (164–184): the §6A pre-run flush —
  `localBranchState(...).unpushedAhead > 0` → calls the SAME `pushLocalBranch` (so a hook
  rejection burns a fix turn; a non-FF strand runs the hook turn, then throws — F-R10/F-R11 bug).
- `lib/engine/nodes/kinds/mergeRequest/constants/hookPatterns.ts`: `HOOK_PATTERNS` includes
  `/error: failed to push some refs/i` — non-FF and permission-denied output both contain it
  (the misclassification bug, motivation §9).
- `lib/engine/nodes/kinds/mergeRequest/utils/isHookRejection.ts`: consumed by
  `mergeRequestService` AND `resolveFinisher`. Only the finisher switches to the classifier;
  `mergeRequestService` stays untouched.
- `lib/engine/nodes/kinds/resolve/constants/hookFix.ts`: `hookFixPrompt(hookDetail, branch)`
  via `TemplateRenderer` — the repair-prompt precedent for `rebaseFix.ts`.
- `lib/engine/nodes/kinds/resolve/utils/finishNotes.ts`: pure note builders (`artifactContent`,
  `pushNote`, `finishEvent`) — the failure-visibility home per the doc's code index.
- `lib/engine/nodes/kinds/resolve/resolveEffects.ts` `apply` (51–145): per-effect
  `withHostRetry`; a permanently failing effect (401/403/404 included) counts `hostFailures`,
  emits an error event naming the thread, and moves on. `ResolveEffectCounts` +
  `ResolveEffectResult` live in `types/resolveEffects.ts`.
- `lib/engine/ports/gitHostErrors.ts`: `GitHostApiError` (carries `httpStatus`),
  `GitHostAuthError` (401 by construction).
- `lib/engine/nodes/shared/nodeDefinition.ts` `applyOutcome` (325–386): for
  `status: "failed"` outcomes the output is persisted unvalidated-but-carried
  (line 340–341) — a FAILED outcome CAN carry the output; the terminal write
  (`publishOutcome`) carries status + output in one statement. This is the mechanism the doc's
  outcome discipline refers to.
- Existing tests that will need updating:
  - `lib/engine/nodes/kinds/resolve/resolveNode.test.ts` ~lines 380–411: hook-fix test expects
    `rejects.toThrow(/hooks rejected branch feature\/x again after the fix turn/)` and
    `host.resolveCalls` empty "the run failed before any effect" — both flip under F-R8
    (work-preserving FAILED: replies post, no throw).
  - An infra-degrade test (line ~413, `pushed=false`, replies post) — stays green (F-R9 pinned).

## Changes

### 1. The classifier — `lib/engine/nodes/kinds/mergeRequest/utils/classifyPushFailure.ts` (new)

- `PUSH_FAILURE_CLASSES = { DENIED: "denied", REBASE: "rebase", HOOK: "hook", INFRA: "infra" } as const`
  + `export type PushFailureClass = (typeof PUSH_FAILURE_CLASSES)[keyof typeof PUSH_FAILURE_CLASSES];`
- `classifyPushFailure(stderr: string): PushFailureClass` — checks groups in FIXED order:
  **denied → rebase → hook → infra (default)**. The order is the fix for motivation §9:
  non-FF and permission-denied output both contain `error: failed to push some refs`, so the
  first two groups must be tested before `HOOK_PATTERNS`. Unrecognized text → `infra`
  (the safe bucket: replies post, threads stay open, next cycle retries).
- Pattern groups live in `constants/hookPatterns.ts` (the doc's "extended vocabulary, one
  place"), added alongside the untouched `HOOK_PATTERNS`:
  - `DENIED_PATTERNS` — server-side rights, pinned against real captured output:
    `/you are not allowed to push code/i`, `/protected branch/i`, `/not allowed to force push/i`,
    `/GH006: protected branch update failed/i` (GitHub). Do NOT include SSH
    `Permission denied (publickey)` — credential-env failures are `infra` (F-R9: next cycle
    retries; F-R7's `denied` is "the host says this account may not push").
  - `REBASE_PATTERNS` — `/non-fast-forward/i`, `/tip of your current branch is behind/i`,
    `/fetch first/i`, `/\(working directory\)/i` must NOT be here.
- `classifyPushFailure` returns a class, never throws, never logs.

### 2. `resolveFinisher.pushLocalBranch` — classified, bounded, never throws

New param `repair: boolean` on the call object; return
`{ pushed: boolean; reason: string | null; terminalReason: string | null }`:

- First push failure → `classifyPushFailure(msg)`:
  - `denied` → **no repair turn even when `repair` is true** (F-R7): emit the denied event
    (naming the permission, e.g. `push of branch X denied by the git host — the flow's
    credentials may not push to this branch; replies will post, threads stay open`), return
    `{ pushed: false, reason, terminalReason: null }` — the run degrades `done` exactly like
    infra, but with the explicit event.
  - `rebase` → when `repair` is false: classified emit (F-R10), return not-pushed. When true:
    ONE bounded rebase agent turn (prompt from new `constants/rebaseFix.ts`, same
    `executeRun`/`startAgent` shape as the hook turn: `followUpOn`, `cwd: worktree`, `model`,
    `settingSources`, name `` `${label} rebase fix ${ctx.task.key}` `` — the rebase prompt tells
    the agent to `git fetch origin`, rebase the branch onto `origin/<branch>`, resolve
    conflicts, commit) then ONE engine re-push.
  - `hook` → when `repair` is false: classified emit, return not-pushed. When true: the
    existing hook-fix turn unchanged → ONE re-push.
  - `infra` → today's degrade exactly (F-R9).
- Re-push failure → re-classify:
  - `hook` → `terminalReason` = today's loud copy, verbatim: `` `the repo's hooks rejected
    branch ${mrBranch} again after the fix turn — fix the code and retry the node:
    ${detail}` `` (F-R8) — **no throw**.
  - `rebase` → `terminalReason` = F-R6 copy: `` `remote moved ahead and the rebase did not
    land — rebase ${mrBranch} manually and retry` ``.
  - `denied` → denied event + degrade (no terminal).
  - `infra` → today's degrade (F-R9).
- Delete the `throw` entirely; the method always returns. The two repair turns share one
  private helper (identical except prompt/name).
- Re-push success → `pushed: true` (existing events kept; the after-fix event copy works for
  both repairs — reword to "after the fix turn" only if it stays truthful; prefer keeping one
  shared line "branch X pushed after the fix turn").

### 3. `finish` — work-preserving FAILED outcomes (F-R6/R8) + F-R18

- `finish` reads `push.terminalReason` at step 3. When set, everything downstream still runs
  (persistProgress, `effects.apply`) — the agent's work is real — and the returned RunOutcome
  becomes `status: "failed"` carrying the SAME output shape (`ResolveOutput.parse` with
  counts, `codeChanged`, `pushed: false`, `hostFailures`), the artifact, and
  `eventData`. `pushed` stays `pushState === PUSH_STATE.PUSHED` (false here).
- F-R18: `resolveEffects.apply` distinguishes auth failures — in the reply/close catch,
  `e instanceof GitHostApiError && (e.httpStatus === 401 || e.httpStatus === 403)` sets an
  `authFailure: true` flag (still counted in `hostFailures`, still an error event naming the
  thread — F-R17 unchanged for 404/locked). Add the flag to `ResolveEffectCounts` /
  the apply result. When `counts.authFailure` is set, `finish` also returns a `failed`
  outcome with explicit token/scope copy (e.g. `host authentication failed (401/403) —
  check the git host token and its scope; effects could not be applied`), remaining effects
  having already run (the flag is set during the loop, so by construction they have).
  Both conditions can co-occur — one failed outcome, one event naming both facts.

### 4. Event copy — `finishNotes.ts`

- Extend the pure builders: `finishEvent` gains the terminal/auth story (compose counts line +
  terminal push copy + auth copy when present). The doc: "`finishEvent`'s copy stays the one
  visibility surface for counts, the push story, and host failures."
- The denied/infra push-failure event copy emitted inside `pushLocalBranch` should come from
  small builders here too (keep messages out of the finisher body).

### 5. Pre-run flush (F-R10) — `resolveNode.run`

- The flush calls `pushLocalBranch(..., { repair: false })` and ignores the return value:
  classified emit happens inside the finisher; the flush never spends a repair turn and never
  throws. No other change to `run`.

### 6. Do NOT

- Do not touch `mergeRequestService` (its `isHookRejection`/`CommitError` flow is MR-creation,
  out of scope), `hookPatterns.ts`'s `HOOK_PATTERNS` array contents, `isHookRejection.ts`,
  schemas, `ResolveInput`/`ResolveOutput`, the transition table, or any Phase-2/3 behavior.
- No new npm dependencies. No raw SQL. Class files stay pure (prompts already live in
  `constants/`); message copy lives in `finishNotes.ts` / `constants/`.

### 7. Tests

Colocate with the existing resolve tests (`resolveNode.test.ts` owns the run/push seam; a
small colocated test file for the classifier follows the repo's utils-test convention). Pin
against captured real git output samples per the testing matrix:

- Classifier: non-FF → `rebase` (and MUST NOT be `hook` — the misclassification pin);
  GitLab protected-branch output → `denied`; `pre-receive hook declined` → `hook`;
  `No route to host` / unknown gibberish → `infra`; ordering pin (a text containing both
  `failed to push some refs` and `non-fast-forward` classifies `rebase`).
- Rebase path: first push fails non-FF → exactly ONE rebase turn (assert the prompt contains
  fetch/rebase wording and NO hook wording) → engine re-push lands → `pushed: true`.
- F-R6: rebase lands but re-push fails again → **failed outcome carrying the output**
  (counts + artifact + replies intact — assert `host.replyCalls` posted), event contains the
  `remote moved ahead and the rebase did not land` copy; exactly 2 agent turns total.
- F-R8: hook → fix turn → re-push hook-rejects → failed outcome, today's loud hook copy in
  the event, replies posted (UPDATE the existing test that expects a throw), zero
  `resolveCalls` (pushState stays local_only — no resolve authority).
- F-R7: denied → ZERO repair turns, `done` outcome, replies post, threads stay open, event
  names the permission.
- F-R9: infra degrade stays exactly as the existing test pins it.
- F-R10: pre-run flush fails non-FF → the run still reaches its own agent (the main
  `startAgent` fires), no repair turn spent, no throw.
- F-R18: reply fails `GitHostApiError` 401 → the OTHER replies still post (remaining effects
  continue), outcome `failed`, event has token/scope copy; a 404 failure keeps the `done`
  outcome with `hostFailures` counted (F-R17 pin).

### Definition of done

`npm run typecheck`, `npm run lint`, targeted tests, then the full `npm test` pass; no new
raw SQL; the diff touches only the classifier (+ vocabulary), `rebaseFix.ts`, the finisher,
`resolveEffects` (+types), `finishNotes`, the flush call in `resolveNode.run`, and tests.
