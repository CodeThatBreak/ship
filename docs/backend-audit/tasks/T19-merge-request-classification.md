# T19: Merge-request push failure classification

- Priority: P1
- Size: S
- Depends on: none
- Findings: N-07

## Context

When creating an MR, `MergeRequestService.create` pushes the branch and classifies failures: repairable code rejections become `CommitError` (which runs the bounded commit-fix agent), everything else should requeue the `mr_create` job as an infra retry.

## Problem

- `lib/engine/nodes/kinds/mergeRequest/mergeRequestService/mergeRequestService.ts:77-83` uses `isHookRejection` to decide "repairable", but `HOOK_PATTERNS` (`constants/hookPatterns.ts:12-21`) includes `/error: failed to push some refs/i`, which **every** rejected push prints.
- The same file's comment warns that non-fast-forward and permission-denied output both contain that line, and that classification must test denied/rebase first - `classifyPushFailure` (`utils/classifyPushFailure.ts:33-38`) does, but this path does not.
- Consequence: auth/network/non-fast-forward failures run the commit-fix agent on infra failures, and when the budget is exhausted the build is handed back/failed instead of the job being requeued.

## Required change

1. Classify with `classifyPushFailure` (denied -> rebase -> hook -> infra order).
2. Map only HOOK/REBASE to `CommitError`; infra failures requeue the job with backoff.

## Acceptance criteria

- [ ] `failed to push some refs` alone never selects the commit-fix path.
- [ ] Permission denied and non-fast-forward are classified distinctly.
- [ ] Infra failures requeue instead of failing the build.

## Tests

- Extend `lib/engine/nodes/kinds/mergeRequest/errors.test.ts` / add classifier cases for: hook rejection, non-fast-forward, permission denied, network failure.
- `npx vitest run lib/engine/nodes/kinds/mergeRequest`

## Notes

- The MR-create dedup-key transaction is T04.
