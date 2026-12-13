# T18: Resolve node integrity

- Priority: P1
- Size: M
- Depends on: T10 (node-scoped artifacts)
- Findings: N-01, N-10, N-17

## Context

`ResolveNode` reads open MR comments, asks the agent for one decision per comment, applies host effects (replies, thread resolution, push) through a ledger, and finalizes. It is the most defensive kind: effects never throw, push classification is ordered, repair is bounded.

## Problem

- **Unsatisfiable contract** (`resolveContract.ts:78-96`, `resolveFinisher.ts:101`, `resolveNode.ts:233`): the prompt caps the presented comments (dropping whole lines above 40 000 chars), but the response contract requires exactly one decision per **all** open comment ids. `presented.ids` is only referenced by tests. Any MR with enough comments to hit the cap can never satisfy the contract; the retry burns an agent turn and the node fails.
- **Non-idempotent retry** (`resolveEffects.ts:85-88,124`, `utils/hostRetry.ts:29-39`): the bounded retry wraps POST effects (`replyToComment`) on timeout/429/5xx. A timed-out POST may already have created the note, and the ledger hash is recorded only after the call returns, so a retry can duplicate the reply.
- **Misdiagnosed missing branch** (`branchPusher.ts:157-168`, `lib/git/local/localGit.ts:343-356`): `remoteBranchExists` returns `false` for a failed fetch (network/auth), not just an absent ref; the pusher reports "the remote branch is gone" and skips the push on transient infra failures.

## Required change

1. Thread `presented.ids` into `finish`/`parseWithRetry` so coverage is required only for the comments actually shown (or stop capping the decision set).
2. Do not retry non-idempotent host writes; on timeout, reconcile by listing thread notes before re-posting.
3. Distinguish "fetch failed" from "ref absent"; classify the former as infra.

## Acceptance criteria

- [ ] A large MR that hits the comment cap can still satisfy the contract.
- [ ] A timed-out reply never produces a duplicate comment.
- [ ] A transient fetch failure does not report the branch as deleted.

## Tests

- Extend `resolveContract.test.ts` with a capped comment list.
- Add a retry-timeout test for `resolveEffects` with a fake host.
- `npx vitest run lib/engine/nodes/kinds/resolve`

## Notes

- The resolve ledger/pushState artifact scoping is T10.
