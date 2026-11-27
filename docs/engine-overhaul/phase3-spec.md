# Phase 3 build spec — origin-only worktree fallback (D-R1/D-R2)

Source of truth: `docs/architecture/resolve-external-branch.md` — design decision
"Origin-only worktree"; case rows D-R1, D-R2, D-R3; rollout row "3 — origin-only worktree";
the testing-matrix row "Worktree". Scope is ONLY Phase 3 — no Phase 4 (UI/docs).

## The bug (verified anchors)

`lib/git/worktrees.ts` resolves a branch for checkout via `refs/heads/<branch>` ONLY:

- `createWorktreeUnlocked` (lines 316–354): `refExists(repoPath, "refs/heads/" + branch)` false
  → falls to the create-new path `worktree add --no-track -b <branch> <dir> <base>` — for an
  origin-only external branch this fabricates a FRESH branch with the external branch's name
  and NONE of its commits (motivation §7: silent wrong work, the worst failure class).
- `switchWorktreeBranch` (lines 508–535): same — `refExists(dir, "refs/heads/" + branch)`
  false → `checkout -b <branch> <baseRef>`, the same fabrication on the reuse/switch path.

The engine-side caller (`worktreeManager.ensureFlowWorktree`, lines 119–126) passes
`base: ctx.repo?.defaultBranch ?? "main"` and does NOT fetch first — so the fallback needs its
own fetch inside the pure layer, or `refs/remotes/origin/<branch>` may not exist at all.

## Changes

### 1. `createWorktreeUnlocked` — the tracked fallback

After the `refs/heads/<branch>` check fails, BEFORE the create-new path:

1. **Best-effort fetch**: `git -C repoPath fetch origin --end-of-options <branch>` bounded by
   `GIT_FETCH_TIMEOUT_MS` (import from `./gitRunner` — `local.ts` already uses it), `.catch(() => {})`
   (the user's hub remote + their credentials — the same trust model as `pushBranch`'s first
   origin attempt; a failed fetch just means the probe below misses).
2. **Remote-ref probe**: `refExists(repoPath, "refs/remotes/origin/" + branch)`:
   - present → `gitWorktreeAdd(repoPath, ["--track", "-b", branch, dir, "origin/" + branch],
     input.addTimeoutMs)` — a LOCAL branch with the external branch's NAME, tracking the
     remote, carrying its commits. Return
     `{ dir, branch, headBranch: branch, base: "origin/<branch>", reused: false }`.
   - absent → the existing create-new path, byte-unchanged (a genuinely new branch still
     fabricates off base — that is its job; a fetch-failure on an external branch keeps
     today's behavior, since the pure layer cannot distinguish "not on origin" from
     "unreachable").
3. `setBranchBaseConfig` (the `branch.<branch>.base` provenance) runs ONLY on the create-new
   path — an adopted external branch has no fabricated lineage. `setPushAutoSetupRemote`
   stays where it is (harmless, warn-only; the tracked branch already has its upstream).
4. `verifyCreated` works unchanged (`-b <branch>` + `--track` yields HEAD abbrev-ref
   `branch`).
5. The `base` field honestly reports `origin/<branch>` — the manager's existing event copy
   ("worktree created at X (branch b off <base>)") then reads truthfully with no manager
   change. Document the tracked-path meaning on the `WorktreeCreateResult.base` comment.

### 2. `switchWorktreeBranch` — the same fallback on the reuse path

After the `refs/heads/<branch>` checkout attempt fails:

1. Best-effort fetch from the worktree dir (`git -C dir fetch origin --end-of-options
   <branch>`, bounded, catch — the worktree shares the hub's object database and remote
   config).
2. `refExists(dir, "refs/remotes/origin/" + branch)` → `checkout --track -b <branch>
   --end-of-options origin/<branch>` (options before the rev; the `--end-of-options` guard
   matches the file's existing checkout shape). Return `{ headBranch: branch, switched: true }`.
3. absent → the existing create-new switch path, byte-unchanged.

### 3. Structure / purity constraints

- `lib/git/worktrees.ts` stays PURE (no db/engine imports; the fetch is a plain bounded git
  op like the file's other git calls). File is ~703 lines but `tests/architecture/
  engineClassSize.test.ts` only gates `lib/engine/**` — no ceiling applies here; keep the
  addition tight anyway (~25 lines).
- No new npm dependencies, no raw SQL, no behavior change for existing paths (branch-exists
  checkout and create-new-off-base are byte-identical).

### 4. Do NOT

- Do not touch `worktreeManager` (the engine binding, events, dep-setup are unchanged — the
  honest `base` rides the existing copy), `local.ts`, or the removal/cleanup paths.
- Do not implement Phase 4 (ResolveView branch input, doc flips).

### 5. Tests — `lib/git/worktrees.test.ts` (the fake-GitRunner dispatch-table convention;
no real repos in this layer — `local.test.ts`'s `fakeGit`/`failingFakeGit` pattern)

- **D-R1 create**: `refs/heads/<branch>` missing + fetch succeeds + `refs/remotes/origin/
  <branch>` resolves → the `worktree add` call carries `["--track", "-b", branch, dir,
  "origin/" + branch]` and NOT `--no-track`/`<base>` — the checkout targets the remote
  branch's commits, never a fresh branch off base; result `{ base: "origin/<branch>",
  headBranch: branch, reused: false }`; no `branch.<branch>.base` config write.
- **fetch failure degrades to today's behavior**: fetch throws + no remote ref → the
  create-new path (`--no-track -b ... <base>`) runs, unchanged.
- **genuinely new branch unchanged**: no remote ref either → create-new path, `base`
  recorded via `branch.<branch>.base` (the existing provenance write still fires there).
- **existing local branch unchanged**: `refs/heads/<branch>` present → the plain
  `worktree add <dir> <branch>` checkout (no fetch issued — assert the fetch is NOT called
  when the local branch exists).
- **D-R2 switch**: local branch missing + remote ref present → `checkout` carries
  `["--track", "-b", branch, ..., "origin/" + branch]`; `{ headBranch: branch,
  switched: true }`.
- **switch fetch failure**: remote ref absent → the create-new switch path unchanged.
- **D-R3 pin (no spurious flush on an adopted branch)**: at the `localBranchState` level
  (`lib/git/local.test.ts` conventions), a branch whose `origin/<branch>` exists with 0
  unpushed commits reports `pushed: true, unpushedAhead: 0` — if an equivalent pin already
  exists in `local.test.ts`, extend/point to it rather than duplicating.

### Definition of done

`npm run typecheck`, `npm run lint`, `npx vitest run lib/git`, full `npm test`, `npm run
build`; the diff touches only `lib/git/worktrees.ts` (+ its test) and possibly one
`local.test.ts` pin.
