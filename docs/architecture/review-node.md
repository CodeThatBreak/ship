---
node_key: review
kind: builtin
status: current
owner: engine+flows
last_reviewed: 2026-12-05
---

# Review node

## Summary

The review node runs an AI reviewer over the merge request diff and posts the findings as MR comments (`**AI Review**` notes, inline per file or one summary). It sits after the `pipeline` gate in the SDLC chain — review starts only on a green pipeline — and hands off to `resolve` via a `next` edge. The panel doubles as the flow's comment inbox: it polls the ingested MR discussion threads and is where the developer re-runs the review or sends open threads to `resolve`. Posting is idempotent across reruns, keyed by content hashes stored on the latest `review` artifact.

**Standalone stance** ([`review-standalone-flows.md`](./review-standalone-flows.md)): the review works outside the chain too. MR resolution goes through the shared `MrTargetResolver` — a named branch adopts its open MR from the git host on the first run (the resolve plan's Phase 0 seam; no review-side wiring). The `review` flow action takes `branch`; a merged/closed MR is a zero-spend `done` (the MR-state gate); the chat first turn answers the `REVIEW_CHAT_HINT` hint when nothing is resolvable; the panel's run dialog + comment inbox work on adopted-branch flows; and an entry-position auto review with no MR source is blocked at template save by the structure lint.

## Capabilities contract

| Field        | Value       | UI / engine effect                                                                            |
| ------------ | ----------- | --------------------------------------------------------------------------------------------- |
| `refinable`  | `true`      | Chat rail is shown; a message re-runs the review with the text as extra `instructions` focus. |
| `chatMode`   | —           | Not set; the generic `NodeChat` rail is used.                                                 |
| `promptNode` | —           | Not set; the prompt preview targets the node by key (`node=review`).                          |
| `panelTitle` | `AI review` | Panel header title.                                                                           |

Engine-only (not serialized to UI):

- `chainRole: review` — the SDLC chain resolves the review role by key.
- `edges: [[resolve, "next"]]` — a finished review activates the debounced resolve wait.
- `order: 40` — builtin graph ordering (after `pipeline` at 25, before `resolve` at 50).

## User-visible phases

### Phase 1 — Waiting for a merge request

- **Entry:** No MR is attached yet (`flow.mr_iid` is null and no branch fact carries one), or the chain has not reached review.
- **Surface:** Panel only.
- **Action:** Open the "Run AI review" dialog and name a branch with an open MR (the flow adopts it), or run the `review` action with `branch` from the API.
- **Outcome:** No comments query runs until the flow has MR coverage (`flow.mrIid` or any branch fact carrying an MR).

### Phase 2 — Review run

- **Entry:** Pipeline green (auto trigger on the `pipeline → review` edge), the panel's "Run AI review" button (with or without a branch), a chat message, or `retry` on a failed run.
- **Surface:** Both — the panel shows "Agent is reviewing the merge request…"; the chat rail streams run events.
- **Action:** `POST /api/flows/:id/action` with action `review` (optional `branch` / `prompt` / `promptIsBody` / `model`), or `POST /api/flows/:id/chat` for a focused re-review.
- **Outcome:** A merged/closed MR short-circuits: terminal `done`, `comments: 0`, the `MR !N is merged/closed — nothing to review` event, zero agent spend (the MR-state gate). Otherwise the agent reads the MR diff and posts comments to the MR; a `review` artifact records what was posted. Empty or unparseable output fails the node with a warning event; a valid `[]` (no findings) completes with `comments: 0`.

### Phase 3 — Comments published, awaiting resolution

- **Entry:** Review `done`; the MR has discussion threads (from the AI review or human reviewers, ingested via webhook / poller).
- **Surface:** Panel — thread list grouped by `buildThreads`, open/resolved badges; chat rail for follow-up re-reviews.
- **Action:** "Resolve N open comments" fires the `resolve` action; "Run AI review" re-reviews (already-posted comments are skipped by hash). Prompt surfaces: the chat-rail composer is the first-run prompt surface (the first chat message is sent as the prompt body; the locked blocks re-append after it), and persistent body edits live in the template editor's Prompt tab (`prompt_body` knob).
- **Outcome:** The `review → resolve` edge arms the debounced resolve wait; each new ingested open comment restarts its quiet period.

```mermaid
flowchart LR
  P[pipeline green] -->|next| R[review run]
  R -->|posts MR comments| R
  R -->|next: arm debounced wait| S[resolve waiting]
  S -->|quiet period elapsed| X[resolve run]
  X -->|loop: pushed = true| P
  X -->|pushed = false| E[cycle ends]
```

## UI architecture

### Workspace routing

`components/flows/panels/panelFactory.tsx`:

- Panel: `node.type === 'review'` → `ReviewView`
- Chat: `capabilities.refinable` (no `chatMode`) → `NodeChat`

### Panel (`ReviewView`)

- Reads `useNodePanel()` for `flow`, `node`, `action`, `model`; no props.
- `useFlowComments(flow.id, hasMrCoverage(flow))` polls `GET /api/flows/:id/comments` every 8 s — coverage is the flow-level MR **or** any adopted branch fact carrying one (`components/flows/panels/views/utils/reviewPanelGuards.ts`), so an adopted-branch flow's inbox works. `buildThreads` groups flat comments into discussion threads (root = earliest note; open = root status `open`).
- Prompt surface: no panel prompt editor — the chat-rail composer is the first-run prompt surface (the first chat message is sent as the prompt body, locked blocks re-append automatically), and persistent body edits live in the template editor's Prompt tab (`prompt_body` knob).
- Footer, flow-level MR present: open-thread count, "Resolve N open comments" (`resolve` action — rendered only when the graph contains a resolve node, `hasResolveNode`), "Run AI review" (opens the run dialog).
- Footer, no flow-level MR: "Run AI review" — both states open the shared run-input dialog (`components/flows/panels/components/shared/BranchInputDialog.tsx`, the pipeline modal convention: the footer stays action-only), whose optional branch field dispatches `{ model, branch }` — naming a branch adopts its open MR on the run; the dialog carries its own pending, inline-error (retry by resubmitting), and cancel states.

### Chat rail

Generic `NodeChat` → `ChatPanel` bound to `node.node_key`; sends go to `POST /api/flows/:id/chat`. The first turn probes the resolver before running — an unresolvable MR target answers `REVIEW_CHAT_HINT` (the panel's run dialog, or run a build to create an MR first); no claim, no run. A resolvable first turn runs the review with the message as the prompt body; later turns are the `instructions` refine.

### Async states

| State            | Behavior                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------ |
| Comments loading | `ThreadListSkeleton` rows inside `PanelShell`.                                             |
| Comments error   | Inline destructive message with a retry button (`commentsQuery.refetch()`).                |
| Empty            | `EmptyHint` — "No MR comments yet. Run an AI review, or wait for reviewers / the webhook." |
| Running          | `PanelShell` `runningLabel`; footer review button shows a spinner.                         |

### Key files

- `components/flows/panels/views/components/ReviewView.tsx`
- `components/flows/panels/review/utils/buildThreads.ts` (+ `buildThreads.test.ts`)
- `components/flows/panels/review/components/ThreadCard.tsx`, `NoteHeader.tsx`, `ThreadListSkeleton.tsx`
- `components/flows/hooks/useFlowComments.ts`
- `components/flows/panels/components/node/NodeChat.tsx`, `hooks/useFlowChat.ts` (composer prefill)

## Backend architecture

### Node class

`ReviewNode` (`lib/engine/nodes/kinds/review/reviewNode.ts`) extends `AgentRunNode<ReviewInput, ReviewOutput>`; `key`/`promptKeys` are `review`.

### Collaborators

- `gitHostRegistry` — `getChanges` for the MR diff, `createComment` for posting notes.
- `mrTargetResolver` — resolves `{ mrIid, mrBranch }` from a named branch fact when `branchName` is supplied, otherwise from the flow-level MR or latest branch fact carrying an MR.
- `prompts` (`PromptLibrary`) — assembles the `review` template with the canonical vars (`task.key`, `task.type`, `task.summary`, `task.context`, `dev.message`, `mr.diff` — see `lib/engine/prompts/vars/promptVars.ts`).
- `parseReviewComments` / `reviewCommentPostHash` / `readPostedCommentHashes` (`reviewComments.ts`) — output parsing and idempotency.
- `AgentRunner` via `AgentRunNode.execute` — runs the agent with `startingRef: mrBranch`.

### Run lifecycle (`run`)

1. Folds the `prompt_body` config knob into the prompt override path.
2. Resolves the MR target via `mrTargetResolver` (a named `branchName` adopts an external branch's open MR — the resolve plan's Phase 0 seam) and fetches the change request; a merged/closed state is a terminal `done` with `comments: 0`, artifact `posted: 0`, and the explicit event — zero agent spend. Otherwise fetches the diff via `host.getChanges` (capped at 60 000 chars; a truncation note is prepended when GitLab cut the change set).
3. Assembles the prompt: template key `review`, the canonical task vars (`task.*`), the developer's extra focus (`dev.message`), the diff block (`mr.diff`).
4. `execute` runs the agent; `finalize` parses the output with `parseReviewComments`:
   - Empty output or no parseable JSON array → node `failed`, artifact recorded with `posted: 0`, warning event. A valid `[]` is a clean review: it posts nothing and completes with `comments: 0`.
   - Otherwise posts each comment not already in `postedHashes` (sha256 over `{ mrIid, style, file, line, body }`), honoring `max_comments` and `comment_style` (`summary` posts one combined note). Progress is persisted to the artifact after every post, so a mid-run failure never double-posts on retry.

### Chat lifecycle (`chat` / `converse`)

`chatInput` maps the message onto `{ instructions, model }`; the first turn probes the resolver (the `REVIEW_CHAT_HINT` guard) then runs the review with the message as the prompt body; later turns re-run with the extra focus. `converse` answers a question against the last review agent without a run. A run or turn whose agent answers with the reply envelope holds the node at `waiting` (`agentInputWait`, the `input_request` hold batch) — or, in a refine turn, reverts the claim and returns the message; `recover()` replays a recorded reply as the hold.

### Approval and advance

No approval gate — a `done` review calls `advanceFrom('review')`, which activates the `next` edge to `resolve` (a debounced wait, see the resolve doc). `recover()` returns `false`: posted MR notes are never replayed after a restart.

### Key files

- `lib/engine/nodes/kinds/review/reviewNode.ts`
- `lib/engine/nodes/kinds/review/reviewComments.ts`
- `lib/engine/nodes/kinds/review/schema.ts`
- `lib/engine/nodes/shared/mrTargetResolver.ts`, `lib/engine/nodes/shared/agentRunNode.ts`
- `lib/engine/runtime/commentIngestor.ts`, `lib/engine/runtime/commentStore.ts` (comment ingestion side)

## API surface

### HTTP

| Route                                             | Caller                             | Purpose                                                                                                                                                                                                                                |
| ------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/flows/:id/action` (`review`)           | `ReviewView` footer / prompt modal | Manual review run via `flowEngine.triggerReview` (rejects while the chain is busy; claims the node from `pending`/`failed`; optional `branch` names an external MR — a template with no review node throws the typed `NotFoundError`). |
| `POST /api/flows/:id/action` (`resolve`)          | `ReviewView` footer                | Sends open threads to the resolve node (rendered only when the graph has one).                                                                                                                                                         |
| `POST /api/flows/:id/action` (`retry` / `cancel`) | `PanelShell`                       | Failed-run retry / cancel.                                                                                                                                                                                                             |
| `POST /api/flows/:id/chat`                        | `NodeChat`                         | Focused re-review (`{ nodeKey, content, model? }`).                                                                                                                                                                                    |
| `GET /api/flows/:id/comments`                     | `useFlowComments`                  | Ingested MR comments for the thread list (`CommentService.listForFlow`).                                                                                                                                                               |
| `GET /api/flows/:id/prompt?node=review`           | `useFlowChat` (chat-rail composer) | Live prompt preview (contract + rules + ticket context, empty diff slot), prefilled into the composer.                                                                                                                                 |
| `POST /api/webhooks/gitlab`                       | GitLab                             | MR comment events → `CommentIngestor.handleHostEvent` → `commentStore.ingest`.                                                                                                                                                         |

### Flow actions

| Action   | When                                                                         | Engine                                                 |
| -------- | ---------------------------------------------------------------------------- | ------------------------------------------------------ |
| `review` | Run / re-run the AI review (optional `branch` — the standalone attach lever) | `flowEngine.triggerReview` → `sdlcChain.triggerReview` |
| `retry`  | Failed review run                                                            | `flowEngine.retryNode`                                 |
| `cancel` | Stuck run                                                                    | `flowEngine.cancelNode`                                |

### Actions not used

- `approve_plan` / `approve_build` — deleted; review would use the generic `approve_node` if it ever carried the approval gate (its seeded trigger leaves it off).
- `run_node` — the panel uses the dedicated `review` action, not the generic manual runner.

## Data model

### Input

`ReviewInput` (`schema.ts`): `instructions` (extra focus, also the chat field), `prompt` + `promptIsBody` (verbatim override / edited body), `branchName` (optional named branch fact whose MR is reviewed — the `review` action's `branch` and the panel's run dialog feed it; the resolver adopts an origin-only branch's open MR on the first run), `model`. The built-in chain leaves `branchName` null and reviews the flow-level MR; this field is not a multi-branch plan selector.

### Output / artifacts

- `ReviewOutput`: `{ comments: number, branchName? }` — count of comments posted this run; `branchName` echoes the targeted branch fact's name when one was supplied.
- Artifact kind `review`, content = raw agent output, meta `{ posted, postedHashes, mrIid, branchName }`. `postedHashes` is the idempotency ledger read back on the next run.

### Side effects

- Creates notes on the MR via the git host (`**AI Review**` prefix).
- The `comments` table is written by ingestion (`commentStore.ingest` from webhook + poller), not by this node; the node only reads the previous artifact's hashes.

## Agent contracts

### Prompt keys

`promptKeys: [review]`; template `review` in `lib/engine/prompts/promptDefaults.ts` — variables `task.key`, `task.type`, `task.summary`, `task.context`, `dev.message`, `mr.diff` (canonical registry: `lib/engine/prompts/vars/promptVars.ts`).

### Response shapes

The contract block requires a JSON array only, no prose:

```json
[{ "file": "path", "line": 12, "body": "comment" }]
```

Validated by `reviewCommentItemSchema` (`file` / `line` optional, `body` non-empty). "If none, return `[]`."

### Retries and guards

- Empty output → node `failed` with a warning event (step 05); a valid `[]` → run completes with `comments: 0`.
- Non-empty unparseable output → node `failed`; the developer retries via `retry` or a chat message.
- Reruns skip any comment whose hash is already in `postedHashes` (covers both duplicate AI findings and retry-after-partial-failure).
- Ingestion never re-opens a thread the agent resolved (`resolved_by = 'agent'` guard in `commentStore.ingest`).
- **MR-state gate** (standalone plan D1): a merged/closed MR is a terminal `done` — `comments: 0`, artifact `posted: 0`, the explicit event, zero agent spend; vocabulary from `resolve/constants/mrStates.ts` (`isMrClosed`), outcome shaped by `utils/mrStateGateOutcome.ts`.
- **Chat guard** (B2): the first turn probes the resolver; unresolvable → `REVIEW_CHAT_HINT` (`constants/chatHint.ts`), no claim, no run.
- **Comment-bounce copy** (F4): the poller/webhook bounce events name the waiting node (`review queued for HH:MM — N min quiet`) via the shared `waits/constants/bounceCopy.ts`; the old `then the pipeline gate` tail is gone, and no event is emitted when no debounced-comments listener holds a wait (no phantom announces).
- **Entry-shape lint** (E3): an entry-position review node with a plain `auto` trigger and no `input_map.branchName` mapping is blocked at template save/validate/import (`templates/graphStructure.ts`, `ENTRY_REVIEW_BRANCH_MESSAGE`) — debounced-comments and `wait_for: webhook`/`timer` shapes pass.

## Out of scope

- Human-review approval semantics (approving the MR itself) — the flow treats comments as data, not gates.
- The resolve-side fix loop and its termination condition — see [`resolve-node.md`](./resolve-node.md).
- Pipeline gating and fix pipelines — owned by the pipeline node.

## Related code index

| Concern                                                  | Location                                                                                                                                                                                 |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node class / run lifecycle (incl. the MR-state gate)     | `lib/engine/nodes/kinds/review/reviewNode.ts`                                                                                                                                            |
| MR-state gate outcome + copy                             | `lib/engine/nodes/kinds/review/utils/mrStateGateOutcome.ts`, `lib/engine/nodes/kinds/review/constants/mrStateGate.ts`, vocabulary `lib/engine/nodes/kinds/resolve/constants/mrStates.ts` |
| Chat first-turn hint                                     | `lib/engine/nodes/kinds/review/constants/chatHint.ts` (`REVIEW_CHAT_HINT`)                                                                                                               |
| Comment parsing + post hashes                            | `lib/engine/nodes/kinds/review/reviewComments.ts`                                                                                                                                        |
| Input / output schemas                                   | `lib/engine/nodes/kinds/review/schema.ts`                                                                                                                                                |
| Review prompt template                                   | `lib/engine/prompts/promptDefaults.ts` (`review`)                                                                                                                                        |
| MR target resolution (+ external-branch adoption)        | `lib/engine/nodes/shared/mrTargetResolver/mrTargetResolver.ts`                                                                                                                           |
| Comment ingestion (webhook)                              | `lib/engine/runtime/commentIngestor.ts`                                                                                                                                                  |
| Comment persistence                                      | `lib/engine/runtime/commentStore.ts`                                                                                                                                                     |
| Comment read API                                         | `lib/comments/commentService.ts`, `app/api/flows/[id]/comments/route.ts`                                                                                                                 |
| Manual trigger (+ `branch` lever, typed `NotFoundError`) | `lib/engine/nodes/chains/sdlcChain.ts` (`triggerReview`), schema `lib/schemas/flowActionBody.ts`                                                                                         |
| Panel (run dialog, coverage flag, resolve guard)         | `components/flows/panels/views/components/ReviewView.tsx`, `components/flows/panels/components/shared/BranchInputDialog.tsx`, `components/flows/panels/views/utils/reviewPanelGuards.ts` |
| Entry-shape lint                                         | `lib/engine/templates/graphStructure.ts` (`lintEntryReviewBranchSource`, `ENTRY_REVIEW_BRANCH_MESSAGE`)                                                                                  |
| Neutral bounce copy                                      | `lib/engine/runtime/waits/constants/bounceCopy.ts`, `lib/engine/runtime/flowPoller.ts` (`checkDiscussions`)                                                                              |
| Thread grouping                                          | `components/flows/panels/review/utils/buildThreads.ts`                                                                                                                                   |
| Comments polling hook                                    | `components/flows/hooks/useFlowComments.ts`                                                                                                                                              |
| Standalone plan (design record)                          | [`review-standalone-flows.md`](./review-standalone-flows.md)                                                                                                                             |
