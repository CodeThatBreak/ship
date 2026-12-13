# T17: Review node integrity

- Priority: P1
- Size: S-M
- Depends on: T05 (fencing)
- Findings: R1, R2, R3, R4, R6

## Context

`ReviewNode` (`lib/engine/nodes/kinds/review/reviewNode.ts`) gates on MR state, fetches the diff, runs the agent, and posts inline comments with a persisted hash ledger so recovery resumes without double-posting.

## Problem

- **Cap before dedupe** (`reviewNode.ts:280-281`): `max_comments` slices the parsed list before the `postedHashes` filter; on a resumed review, already-posted comments consume the cap and later comments are never posted.
- **Poisoned comment** (`reviewNode.ts:319-342`): the first failing inline comment returns `failed` and is never recorded in the ledger; later comments are not attempted, and a retry with similar output hits the same comment again - permanently blocking the rest.
- **Ledger after post** (`reviewNode.ts:286-293,405-408`): the host post and the ledger write are separate; a crash between them double-posts one comment on recovery (acknowledged in a comment).
- **Artifact growth** (`reviewNode.ts:286-293,349`): a full artifact version is written after every posted comment, each carrying the growing hash array (O(N^2) bytes); superseded artifacts are never pruned.
- **Unfenced MR-state terminal** (`reviewNode.ts:159-165`): the merged/closed gate terminal calls `applyOutcome` without `fenceSuperseded` (covered by T05, listed here for context).

## Required change

1. Dedupe first, then cap the pending list.
2. Handle a poisoned comment: mark/skip it with a loud event and continue, or fall back to a general note.
3. Make post + ledger durable as one sequence (a `jobs` journal, or reconcile by listing thread notes before re-posting).
4. Persist deltas (or cap/prune) instead of full growing hash arrays.

## Acceptance criteria

- [ ] Resuming a review posts the remaining comments even if earlier ones were posted.
- [ ] One invalid inline comment does not block all later comments across retries.
- [ ] A crash after posting cannot double-post the same comment.
- [ ] Ledger artifact size is bounded.

## Tests

- Add a `ReviewNode` test for cap/dedupe order and for a failing inline comment followed by retry.
- `npx vitest run lib/engine/nodes/kinds/review`

## Notes

- Merged/closed MR short-circuit and empty-output failure behavior are already correct - keep them.
