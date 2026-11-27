# Phase 0 build spec — shared external-branch adoption in `MrTargetResolver`

Source of truth: `docs/architecture/resolve-external-branch.md` §A0 + §A case rows,
cross-checked against `docs/architecture/pipeline-external-watch.md` §A/§B/§C (the
co-designed doc). Every item below is verified against current code anchors.

## Current code (verified)

- `lib/engine/nodes/shared/mrTargetResolver/mrTargetResolver.ts` — class `MrTargetResolver`,
  constructor-injected deps: `support: NodeSupport`, `gitBranchOf = branchStore.gitBranch.bind`,
  `latestBranchMrOf = branchStore.latestWithMr.bind`. `resolve(ctx, branchName?)`:
  - named: `support.branchMrIid(flowId, name)`; null → throw
    `no merge request for branch X — create it first`; else `mrBranch = gitBranchOf ?? name`.
  - unnamed: `ctx.flow.mrIid` → `{ mrIid, mrBranch: ctx.flow.mrBranch }`; else
    `latestBranchMrOf` → throw `no merge request yet — approve the build to create one first`.
  - Consumers: `reviewNode.ts:92`, `gateWaitLoop.ts:298`, `resolveFinisher.ts:206`,
    `resolveNode.ts:101,126` (all via the `mrTargetResolver` singleton in
    `lib/engine/nodes/shared/mrTargetResolver.ts`).
- `branchStore` (`lib/engine/nodes/kinds/build/branchStore/branchStore.ts`): `upsert(flowId, name,
  { title, status, mrUrl, mrIid, gitBranch }, tx?)`, `gitBranch(flowId, name)`,
  `latestWithMr(flowId)`.
- Host port: `GitHostService.listChangeRequestsByBranch(repoUrl, sourceBranch)` returns
  `ChangeRequest[]` (`{ id, number, title, state, webUrl, sourceBranch, targetBranch, sha, ... }`).
  `gitHostRegistry.forRepo(repoUrl, executionMode)` — resolves or throws
  `no git host configured for repo "..."`. DRY_RUN mode resolves the fake by mode.
  `GitHostResolver = Pick<GitHostRegistry, "forRepo">` exists as an injected boundary
  (`lib/engine/ports/gitHost/types/gitHostResolver.ts`).
- GitLab client already sends `state=opened`; the FakeGitHost client does NOT filter state
  (its `mergeMr` flips a scripted MR to `"merged"`), so the resolver must filter open states itself.
- Adoption-row precedent (`mergeRequestService.create`): `branchStore.upsert(flowId, branchName,
  { mrUrl: cr.webUrl, mrIid: cr.number, status: "approved" })` — note Phase 0 adoption uses
  status `done` per the doc.
- Event precedent: `db.emitEvent(flow.id, null, "lifecycle", msg, data?)` — `null` nodeId = flow-level.
- Default-branch precedent: `ctx.repo?.defaultBranch ?? "main"` (`mergeRequestService.create`).
- Error-class precedent in this area: plain `Error` throws with message constants; small typed
  classes only where a caller must branch (`CommitError`, `MrCreationFailed`). The resolver's
  throws are consumed by node failure events via message text.
- Existing test pins to update: `lib/engine/nodes/shared/mrTargetResolver.test.ts:111`
  pins `/approve the build to create one first/`. Chat-first-turn test stubs
  `branchMrIid: () => null` (`lib/engine/nodes/chatFirstTurn.test.ts:162`).

## Changes

### 1. `constants/resolveErrors.ts` (new)

`lib/engine/nodes/shared/mrTargetResolver/constants/resolveErrors.ts` — the shared neutral
vocabulary (doc F-R1/F-R2; pipeline doc A4/I2). Message templates, exactly:

- named branch, no open MR on the host:
  `` `no open MR on the git host for branch ${branchName}` ``
- unnamed fallback empty (replaces both current strings — the DB-only fallback uses it too):
  `no merge request yet — name a branch with an open MR or run a build first`

Host API / credential failures are NOT wrapped into these messages — they propagate untouched
(doc A6/A7: "typed error propagates; no adoption, no silent retry"). Plain `Error` throws,
matching the resolver's current throw style (no new error class — nothing consumes one).

### 2. `mrTargetResolver.ts` — the write-through

Constructor gains injected deps (same pattern as the existing three):

- `hostFor: GitHostResolver` (default `gitHostRegistry`) — used as
  `await this.hostFor.forRepo(flow.repoUrl ?? "", flow.executionMode)`.
- `upsert = branchStore.upsert.bind(branchStore)` — the write-through persists via the store.

Named-branch path (doc A0/A1–A5):

1. **DB fast path first:** `support.branchMrIid(flowId, name)` → if non-null, return
   `{ mrIid, mrBranch: (await gitBranchOf) ?? name }`. Never contacts the host (A1).
2. **Host fallback:** `listChangeRequestsByBranch(repoUrl, (await gitBranchOf) ?? name)` —
   look up the persisted git ref when the fact has one (same precedence
   `mergeRequestService.create` uses), else the fact name.
3. **Open only:** filter results to open states (`"opened"` / `"open"` — the two host
   normalizations in the codebase; `mr.state` is a raw string). None open → throw
   `no open MR on the git host for branch X` (F-R1).
4. **Target preference:** prefer the MR whose `targetBranch === (ctx.repo?.defaultBranch ?? "main")`,
   else the first remaining (A5). The adoption event names the chosen MR.
5. **Write-through:** `upsert(flowId, name, { gitBranch: cr.sourceBranch, mrIid: cr.number,
   mrUrl: cr.webUrl, status: "done" })` — existing row adopts in place, else a new row
   (A2/A3). Host errors from `forRepo`/`listChangeRequestsByBranch` propagate (A6/A7).
6. **One flow-level event:** after the upsert, `db.emitEvent(flowId, null, "lifecycle",
   "Change request adopted for branch X: <cr.webUrl>")` — flow-level (null nodeKey), naming
   the branch and the chosen MR (C1/A4). Fired only on the adoption path (never on the fast
   path), so the second resolve takes the DB fast path and the event fires exactly once (C2).
7. Return `{ mrIid: cr.number, mrBranch: cr.sourceBranch }`.

Unnamed path — **stays DB-only, never contacts the host** (B4 — pinned by test):

1. `ctx.flow.mrIid` → return flow-level MR (unchanged).
2. else `latestBranchMrOf(flowId)` — adopted rows are ordinary branch facts, so they are
   reachable here (A-R2); empty → throw the neutral `no merge request yet — name a branch
   with an open MR or run a build first` (F-R2, replacing the build sermon).

Containment (C3): no changes needed — the built-in `approve_build` path never calls the
resolver; do not add any branch-fact enumeration there.

### 3. Class-file purity (AGENTS §3.2)

Class file stays pure: no module-level constants parked in `mrTargetResolver.ts` — all message
copy lives in `constants/resolveErrors.ts`; the open-state set and default-target preference
live there too (or as local literals inside the method where they are single-use).

### 4. Tests

Extend `lib/engine/nodes/shared/mrTargetResolver.test.ts` (it already wires
`new MrTargetResolver(new NodeSupport(engineParts.transitions))` against a raw test DB and
`branchStore`). Use `registerFakeGitHost()` from `tests/helpers/fakeGitHost.ts` (constructs a
`claimsAllRepos` fake under the `fake-git-host` key). Add a constructor-injected host where the
test needs isolation; follow the file's existing dynamic-import style. Cases (doc testing
matrix "Resolver (Phase 0, fake host)"):

1. DB fast-path precedence: row carries `mrIid` → host is never consulted
   (assert `fake.calls` has no `listChangeRequestsByBranch`, or use a throwing fake host).
2. Row-hijack adoption: existing row, `mrIid` null, open MR scripted on the host → row adopts
   (`mrIid`, `mrUrl`, `gitBranch = cr.sourceBranch`, status `done`), event emitted once.
3. New-row adoption: no row, branch exists only on the host → new row, same shape.
4. Open-only filtering: an MR scripted with `state: "merged"` on the same branch → typed error,
   no row write, no event.
5. Default-target preference: two open MRs (one targeting `main`, one elsewhere) → the `main`
   one is chosen and named in the event.
6. Loud host failure: host lookup throws → the error propagates unchanged, no adoption.
7. DB-only fallback pin: unnamed resolve with nothing in the DB → neutral error, host never
   contacted.
8. Single event (C2): second resolve after adoption takes the fast path — no second host call,
   no second event.
9. Update the pinned old copy at line 111 to the new neutral message.

Fake-host scripting surface: `fake.changeRequests` map + `addChangeRequest({ sourceBranch,
targetBranch, state })`; a "merged" MR is scriptable via `addChangeRequest({ state: "merged" })`.

### 5. Do NOT

- Do not touch `resolveNode`, `gateWaitLoop`, `reviewNode`, `resolveFinisher` call sites —
  the resolver signature is unchanged (`resolve(ctx, branchName?)`).
- Do not change `FlowCtx`, schemas, outputs, or the DB schema.
- Do not add a config flag or an `adopt_external_branches` knob.
- Do not alter `mergeRequestService` (its `create`/`createWithFixes` stays as-is).
- Do not implement any Phase 1–3 behavior (listener, push taxonomy, worktree fallback).

### 6. Definition of done

`npm run typecheck`, `npm run lint`, `npm test`, `npm run build` pass; no new raw SQL; diff
focused on the resolver + constants + tests (+ the one pinned-string update it forces).
