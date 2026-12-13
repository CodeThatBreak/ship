# T14: Build node integrity

- Priority: P1
- Size: M
- Depends on: T05 (fencing), T12 (first-turn detection)
- Findings: BUILD-3, BUILD-4, BUILD-5, BUILD-6, BUILD-7, BUILD-10

## Context

`BuildNode` binds a worktree, assembles the prompt, runs the agent, then `BuildFinalizer` applies checklist progress, branch and diff before the terminal write. The commit-fix loop in `sdlcChain` reuses the node with feedback.

## Problem

- **Dropped branch** (`buildNode.ts:252-259`): the no-agent fallback re-runs a build but rebuilds input with only `plan` and `model`, dropping `branchName` (and `prompt`/`promptIsBody`). Reachable from the commit-fix loop (`sdlcChain.ts:187-196`), so a fix can bind a freshly computed branch instead of the MR branch.
- **Empty branch clobber** (`buildNode.ts:291-303`): refine's finalizer always returns `done` and writes `branch: branch ?? ''`; when no branch resolves it overwrites a good `output.branch` and records the agent reply as a "diff" artifact.
- **Checklist fence mismatch** (`buildFinalizer.ts:86`, `buildPromptContext.ts:48`, `claimChecklistProgressTool.ts:29-34`, `planStepStore.ts:196-206`): the prose fence `markDone` matches only `metaId`, while the prompt advertises `metaId ?? row id` and the API accepts both. Manual steps / row-id references are silently ignored.
- **Empty completed list** (`buildFinalizer.ts:55-70`): the failure gate only fires for an unparseable/absent report; an explicit `{ "completed": [] }` leaves pending steps but the node completes.
- **Handback on throw** (`sdlcChain.ts:184-208`): the `finally` handback runs even when `runNode` threw and the node is still `running`; `commitFixHandback` is `running|awaiting_approval -> approved|done`, so a failed fix is recorded as success.
- **Side effects before terminal** (`buildFinalizer.ts:86-112`): checklist marks, flow-branch pointer and diff artifact land before `applyOutcome`; a crash duplicates the diff artifact on recovery.

## Required change

1. Carry `branchName`/prompt fields through the fallback call.
2. Keep the previous output branch (or fail typed) when refine resolves no branch; never record a placeholder diff.
3. Use one id matcher (metaId or row id) in the fence, the tool, and the API; reject unknown ids.
4. Fail (or emit a typed event) when pending steps remain after a well-formed empty/partial report, unless explicitly marked blocked.
5. Only hand back after a published terminal; on a caught error fail through a declared transition.
6. Attach the diff artifact to the outcome so it lands in the terminal batch (or make it idempotent).

## Acceptance criteria

- [x] A commit-fix run pushes to the MR branch, not a recomputed one.
- [x] Refine never clobbers a good branch with `''`.
- [x] Every advertised step id can be checked off; unknown ids are rejected.
- [x] `{ "completed": [] }` with pending steps does not yield a silent success.
- [x] A thrown fix run is never recorded as a successful handback.

## Tests

- There is currently no `buildNode` test for chat/refine/recover/commit-fix: add them.
- Extend `buildFinalizer.test.ts` for the empty-report and branch-fallback cases.
- `npx vitest run lib/engine/nodes/kinds/build lib/engine/nodes/chains`

## Notes

- BUILD-1/BUILD-2 (first turn) are handled in T12; BUILD-8 in T05; BUILD-9 in T10.
- Required change 6 is PARTIAL: full terminal-batch attach of the diff artifact is blocked by the outcome API (`BuildOutput.latestArtifact` needs the artifact id minted inside the batch). `diffArtifact` is duplicate-safe instead (same-branch/same-content reuse on recovery re-entry); see the method comment in `buildRunSupport.ts`.
