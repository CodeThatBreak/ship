# Agent converse — the reply envelope + the durable input wait

Status: **PR 1 and PR 2 implemented**. Design decisions locked with the product owner:

- **Reuse `waiting`** (null deadline) + an `input_request` artifact as the mid-run hold — no new
  node status, no `prisma/schema.prisma` change.
- The reply envelope is a **signal, not an error**, **free text only** (`message`, no `options`
  in v1), and **bidirectional**: `output_error` narrows to genuine cannot-comply; both "I need
  something from the developer first" and "the developer is asking me something" become their
  own legal outcome.

Source material: a full audit of the agent-output pipeline, the chat turn lifecycle, the wait
store, the transition table, the reconciler, and the agent tools
(`lib/engine/nodes/shared/agentOutput/**`, `lib/engine/nodes/shared/agentRunNode.ts`,
`lib/engine/flow/flowChatService.ts`, `lib/engine/runtime/waits/waitStore.ts`,
`lib/engine/runtime/transitions/constants/transitionTable.ts`,
`lib/engine/runtime/reconcile/**`). Every claim below is verified against code anchors in this
checkout. (`docs/engine-overhaul/target-architecture.md` is referenced by code comments but does
not exist in this checkout — invariant names below are the ones cited in the code.)

---

## 1. Problem

Every contract-bound agent run has only two legal outcomes today: schema-conforming output, or
the `output_error` envelope (`AGENT_ERROR_ENVELOPE_KEY`, `agent/outputError/schema.ts`). The
response-format directive folds the *common* case — the agent needs a missing detail, a
clarification, or a decision it should not make alone — into the *error* case:

The directive as it read before this feature (the implemented form is §3.6):

```61:73:lib/engine/nodes/shared/agent/outputError/agentOutputError.ts
static directive(outputSchema: unknown, shape: 'object' | 'array' = 'object'): string {
  const noun = shape === 'array' ? 'array' : 'object';
  const schemaBlock =
    outputSchema == null
      ? ''
      : `\n  2. It must satisfy this JSON Schema:\n${JSON.stringify(outputSchema, null, 2).replace(/^/gm, '     ')}\n`;
  return (
    `RESPONSE FORMAT\n` +
    `  1. Your entire response must be exactly one JSON ${noun} — no prose before or after.\n` +
    schemaBlock +
    `  3. If you cannot produce JSON that satisfies the contract — the request is missing input, ambiguous, or impossible — respond instead with this error envelope, exactly:\n` +
    `     ${AGENT_ERROR_ENVELOPE_EXAMPLE}\n`
  );
```

So an agent that merely wants to ask something must either fabricate output or "fail itself".
During a run, `agent_reported` fails the node; the interaction only recovers afterward through
chat. There is no mid-run hold: the status vocabulary has no awaiting-input state, and the wait
machinery (`waitStore.ts`) arms only template-declared event sources from `pending`.

The same gap exists in reverse. A developer question in a refine turn ("why did you skip the
tests?") has no legal answer either: the contract has no field for an explanation, so the agent
must either re-produce output (the question goes unanswered) or drift off-contract and fail —
today the only workaround is an `output_error` whose reason is really an answer. The plan node
already models the escape: its turn contract is `{reply, plan?}` (`planContract.ts`), so a
reply-only turn is legal there. Every other kind lacks it.

The target: a third legal outcome — a **standard reply envelope**, free text, covering **both
directions**: the agent needs something before it can proceed, or the developer's message is a
question the agent should answer without producing output. The message shows in the node's
chat; during a run the node **holds**, and the developer's next chat message **resumes the same
agent session**, continuing the run exactly where it left off.

---

## 2. What exists today (verified)

### 2.1 The escape hatch is an error, and it is already well-shaped

- All five pipeline call sites (plan contract, resolve finisher, decision, declarative agent,
  pipeline fix) validate through one seam — `validateStandardAgentOutput`
  (`agentOutput/utils/standardOutput.ts`) — which checks the error envelope **before** schema
  parsing and throws `AgentOutputError` with `code: agent_reported`, carrying the agent's reason
  verbatim.
- `AgentOutputPipeline.run` (`agentOutput/agentOutputPipeline.ts:44-52`) recognizes it, emits the
  typed `agent_reported` event, and **never retries** — `RETRYABLE_OUTPUT_ERRORS` contains only
  `no_json` and `schema_mismatch` (`agentOutput/constants/agentOutput.ts`). Feeding "I can't
  comply" back to the same agent would loop; the same is true of a question.
- The live `report_failure` tool (`agentTools/tools/reportFailureTool.ts`) fails the agent's own
  node through the declared `agentReportedFailure` row, bounded once per attempt.

### 2.2 Chat is the actual back-and-forth

- `AgentRunNode.turn()` (`nodes/shared/agentRunNode.ts:107-119`) is the special case: a chat turn
  that hits `agent_reported` reverts the node to its pre-claim status (`revertUnlandedTurn`, the
  `chatRevert` row) and returns the agent's reason as the assistant reply. `PlanNode` has the same
  branch in its bespoke turn (`kinds/plan/planNode.ts:318`).
- Every agent kind's `chat()` re-runs the node with the message mapped onto its guidance field,
  **on the same agent session** (`followUpOn: lastAgentId` — `agentTemplateNode.ts:305`,
  `resolveFinisher.ts:325`, `planNode.ts:269`). `converse()` is the read-only "just chat" mode
  that never changes node state (`agentRunNode.ts:174-199`).
- `FlowChatService.sendChat` (`flow/flowChatService.ts:29-77`) records both sides of the
  conversation, claims through `chatRefine`, dispatches to the def's `turn()`, and re-dispatches
  post-terminal effects only when a turn lands a **new** success terminal.

### 2.3 The existing doors are the wrong doors for a question

- `awaiting_approval` is "a human must approve a finished outcome" (`FlowApprovalService`, the
  `approve` / `chooseBranch` rows). A question is not a decision on a published output.
- `waiting` + `wait_for` is for template-declared event sources (webhook / timer / debounced
  comments), armed by `WaitStore.armNodeWait` from `pending` only. An agent's question is
  run-emergent, not declared.

### 2.4 The resume machinery already exists — this is the load-bearing finding

- **`chatRefine` already claims from `waiting`** (`transitionTable.ts:24-29`), the claim clears
  `wait_until`, and `chatRevert`'s to-set already includes `waiting` — a follow-up turn that
  lands nothing hands the node back to `waiting`, so it stays conversable.
- **The reconciler already leaves null-deadline waits alone.** Both the sweep
  (`waitStore.ts:269`, `wait_until <= now()` on DB time) and the reconcile matrix
  (`waitingHandler.ts:29-43`) skip `wait_until = null`; the only failure path is a **failed**
  upstream (`deadUpstream.ts`), which cannot be the case for a mid-run hold (the node's upstream
  completed). A null-deadline input wait is restart-safe with **zero reconciler changes**.
- **The stage orchestrator is hold-safe**: after `runNode` returns, `postTerminal`
  (`staging/stageRunner.ts:219-233`) acts only on success/failed — a `waiting` outcome advances
  no edges, and the failing-node containment comment (line 128) already treats a non-terminal
  outcome as "the advance stops here".
- **`isFirstTurn` is false for a `waiting` node** (`agentRunNode.ts:154-157`: output == null &&
  status `pending`/`failed`) — so the answer to a first-run question rides as `feedback` /
  `dev.message` next to the original prompt instead of replacing the prompt body. The correct
  resume semantics, for free.
- `cancel` already covers `waiting` (`transitionTable.ts:125-129`); retry re-runs from the
  recorded input.

### 2.5 What is missing

1. Any `running → waiting` transition row (`armWait` is `pending → waiting`; the run outcomes
   door `outcome` is `running → awaiting_approval|done|failed`).
2. Any engine path that writes an **assistant chat message** during a run — `sendChat`'s bg
   callback is today the only `addMessage('assistant', …)` writer.
3. A reply-shaped envelope, its recognition, its event, and its directive copy.

---

## 3. Target design

One idea carries the design: **a question is a first-class run outcome that parks the node in
the existing `waiting` status, resumes through the existing chat claim, and is answered on the
same agent session** — implemented through the transition authority and the one persistence
path, never a status write in the node.

### 3.1 The reply envelope

Sibling of the error envelope, mirroring its folder layout:

```
lib/engine/nodes/shared/agent/replyEnvelope/
  constants.ts        // REPLY_ENVELOPE_KEY = 'reply', AGENT_REPLY_ENVELOPE_EXAMPLE
  schema.ts          // AgentReplySchema = z.looseObject({ message: z.string().min(1) })
  agentReplySignal.ts // class AgentReplySignal extends Error { readonly reply: AgentReply } + static reported(parsed)
  types.ts, replyEnvelopeExports.ts, agentReplySignal.test.ts
```

- **A signal, not an error code.** `AgentReplySignal` is a sibling of `AgentOutputError`, not a
  new `AGENT_OUTPUT_ERROR` value — the error vocabulary stays exactly "cannot comply". The
  pipeline's control flow is throw-based today; the signal rides it without contaminating the
  error taxonomy.
- **Free text only in v1** (D2): `message` is the entire payload. A structured `options` list
  was considered and deliberately deferred — a fixed option list invites multi-question asks it
  cannot represent, and single- vs multi-select semantics pull the schema and the UI apart.
  `z.looseObject` keeps a later addition backward-compatible; nothing in v1 parses or renders
  it.
- The envelope example the directive carries:

  ```
  {"reply": {"message": "<what you want to say or ask — free text>"}}
  ```

### 3.2 Recognition — the one pipeline

- `validateStandardAgentOutput` gains one branch, after the object gate and **before** the
  error-envelope check (D4: reply-first precedence — asking is the recoverable, common case; a
  degenerate both-keys response reads as a question): parse the reply envelope, throw
  `AgentReplySignal`.
- `AgentOutputPipeline.run` gains the matching catch: emit the new typed
  `EVENT_KIND.AGENT_REPLIED` (`agent_replied`, data `{ message }`), then rethrow —
  **never retried**, for the same loop reason as `agent_reported`. Its docblock's "must never"
  list gains the signal.

### 3.3 Run semantics — the durable input wait

**Reuse `waiting`; do not add a new status** (D1/D7). The node parks in `waiting` with
`wait_until = null` (indefinite, never swept — verified in §2.4), and the pending question is the
durable record:

- One new transition row — the only state-machine addition:

  ```ts
  // transitionTable.ts — waits section
  /** The running agent asked the developer something (the reply envelope):
   *  the run holds at `waiting` with no deadline until a chat answer
   *  re-claims it through chatRefine on the same agent session. */
  agentInputWait: { from: [NODE_STATUS.RUNNING], to: [NODE_STATUS.WAITING], actor: 'agent' },
  ```

  The `TransitionKey` union derives from the table. The row carries `actor: 'agent'` — the same
  actor as `agentReportedFailure` (Invariant 1: every status write resolves a declared row).

- One new artifact kind — `ARTIFACT_KIND.INPUT_REQUEST` (`input_request`, content = the reply
  JSON, meta = attempt id). **`status === 'waiting'` + this artifact** is how the UI and
  diagnostics distinguish "waiting for you" from "waiting on a webhook". **No schema.prisma
  change anywhere in this design.**

- The hold batch goes through the **one persistence path**: `NODE_RUN_STATUS` gains `WAITING`
  (typed as the single non-terminal run status), and `NodeDefinition.applyOutcome`
  (`nodeDefinition.ts:321-415`) gains a `waiting` branch that skips the approval gate and the
  output validation (no output exists yet) and batches, in one `support.transaction` (Invariant
  7 / F2 — a crash leaves no partial state):
  1. the `input_request` artifact,
  2. the `agentInputWait` transition, attempt-fenced, `patch: { wait_until: null }`,
  3. the **assistant chat message** (the question — a new `NodeSupport.addNodeMessage` seam so
     the write rides the injected support like every other node write; `thread` stays null),
  4. the lifecycle event.
  The run's `usage` / `transcript` side-channels ride the same batch as on every other outcome.

- `AgentRunNode.execute()` wraps `opts.finalize(result)` with the catch: `AgentReplySignal` →
  **gated on `def.capabilities.refinable === true`** (D5 — the same gate `chatRefinerOf` uses
  (`nodeRoleRouter.ts:24-30`); only kinds chat can resume may hold) → return the `waiting`
  `RunOutcome`; non-conversable kinds (decision) keep the failure mapping (case R6).

The full loop, end to end:

```
run → agent replies {"reply": …}
  pipeline: emit agent_replied, no retry, throw signal
  execute(): batch = [input_request artifact, agentInputWait: running→waiting (no deadline),
                       assistant chat message, lifecycle event]
  node waits (restart-safe: null deadline, alive upstream, reconciler no-ops)
developer answers in chat
  sendChat → chatRefine claim (waiting→running, clears wait_until) → turn() → chat()
  → followUpOn the SAME agent session with the answer as feedback
  → contract output → applyOutcome → done/awaiting_approval → postTerminal advances edges
  (or the agent asks again → chatRevert back to waiting → the loop repeats)
```

No new resume machinery: the claim, the revert target, the cancel coverage, and the same-session
follow-up are all existing behavior this design makes load-bearing (pinned by tests, §7).

### 3.4 Chat-turn semantics

`AgentRunNode.turn()` and `PlanNode`'s bespoke catch gain one branch each: `AgentReplySignal` →
identical to the existing `agent_reported` handling — revert the claim to the pre-claim status,
return the message as the assistant reply. In a turn, a question never holds anything; the node
was already conversable, the claim simply landed no outcome.

The turn branch is half the design, not a side effect: the envelope is deliberately
**bidirectional** (D10). A refine message may be a question about the agent's work rather than
a change request — "why did you skip the tests?" — and the agent's correct move is to answer
it, not to re-produce output the contract has no explanation field for. The plan node already
legalizes exactly this shape with its `{reply, plan?}` turn contract (`planContract.ts`); the
envelope generalizes it to every contract kind. The read-only `converse()` role stays the
separate just-chat channel — the envelope covers the developer who asks in refine mode, where
a re-run is the default expectation.

**As built (the R7/R10 split).** The implementation had to make the turn/run split explicit,
because a chat-claimed run looks exactly like an auto run by the time `execute()`'s catch
fires. The turn marks its per-turn ctx with `turnClaim` before dispatching
(`AgentRunNode.turn` — a fresh ctx per `sendChat` turn, so the marker never leaks), and
`execute()`'s reply catch reads it: a REFINE turn's signal (a claim on a node with published
output, or a failed node WITH output — `isFirstTurn` false against the **pre-claim** status)
is rethrown to `turn()`'s revert branch, which reverts the claim and answers with the message.
A prompt-as-body FIRST turn (R10 — the answer must ride as `feedback` NEXT TO the recorded
prompt, never replace it) and the auto run proceed to the hold instead. The integration suite
caught this split (`tests/engine-overhaul/inputWaitLoop.test.ts`).

### 3.5 Recovery, restart, cancel

- Each kind's `recover()` gains a shared helper branch (one implementation, used by the kinds
  whose recorded result may be a reply envelope): a recorded result that parses as the reply
  envelope replays the **hold** (`recovered`), not `manual` — the restart window between
  agent-finish and the transition stays safe, mirroring the plan turn replay precedent.
- Cancel during the hold already works (`cancel: waiting → failed`); retry re-runs from the
  recorded input. Covered by tests only.
- True failures are untouched: `agent_reported`, `report_failure`, `output_exhausted` keep their
  exact current behavior.
- **As built:** build's LIVE run path never throws the reply signal — its finalizer's fence
  parse swallows everything (no `validateStandardAgentOutput` on the build finalize), so build's
  `recover()` replay branch (`replayReplyEnvelope`) covers only the restart window between
  agent-finish and the hold transition. Pipeline's `recover()` was skipped entirely: its ABI
  never reads the agent result (`recover(ctx, node, _result, note)`), so there is nothing to
  replay from — §6's "as their recovery ABIs allow" is the operative clause (the replay branch
  landed in plan, resolve, review, the declarative agent kinds, and build).

### 3.6 The prompt directive

One change, one place — every kind inherits it because all contract blocks render from
`AgentOutputError.directive()` (`promptDefaults.ts:85,129,190`, `agentPrompt.ts:28`,
`decisionPrompt.ts:35,47`, `planContract.ts:156`, `resolveContract.ts:110`):

```
RESPONSE FORMAT
  1. Your entire response must be exactly one JSON object — no prose before or after.
  2. It must satisfy this JSON Schema:
     <the contract's JSON Schema, each line indented>
  3. If you can complete the task but need something from the developer first — a missing detail, a clarification, or a choice you should not make alone — or the developer's latest message is a question about your work rather than a change request, respond instead with this reply envelope, exactly:
     {"reply": {"message": "<what you want to say or ask — free text>"}}
  4. Only if the task itself cannot be achieved — the request is impossible or contradicts itself — respond with the error envelope instead:
     {"output_error": {"code": "<short-tag>", "reason": "<why you cannot comply — one or two sentences>"}}
```

As built, those are `directive()`'s literal bytes for a schema-bearing object contract (`agentOutputError.ts`; the schema block is the contract's JSON, each line indented four spaces). When `outputSchema` is null the schema line is dropped and the numbering **compacts**: the reply instruction becomes item 2 and the error item 3. The envelope examples come from `AGENT_REPLY_ENVELOPE_EXAMPLE` / `AGENT_ERROR_ENVELOPE_EXAMPLE` — note the reply placeholder is `"<what you want to say or ask — free text>"`, not a question-or-answer phrasing.

- The reply instruction sits **before** the error instruction (asking and answering are the
  common cases; the error is the narrow one), covers both directions in one clause pair, and
  the error clause is narrowed to genuine impossibility.
- The frozen-bytes tests compare against `directive()` itself
  (`generatedDirectives.test.ts`, `planPrompt.test.ts:82`), so they update with the copy; the
  `toContain('RESPONSE FORMAT')` assertions (`chatFirstTurn.test.ts:625`,
  `agentPrompt.test.ts:39`, `declarativePreviewPrompt.test.ts:90,141`) are stable. The
  intentional byte change was flagged in the PR description.
- Retry prompts restate the directive through the same builders, so a feedback turn knows the
  envelope too — and a retry turn that itself replies simply holds (case R12).
- The `report_failure` descriptor copy draws the line explicitly (implemented copy,
  `agentTools/constants/agentTools.ts`): "Use it (or the output_error envelope) ONLY when the
  work cannot be done at all — never claim success you do not have. To ask the developer
  something (a missing detail, a clarification, a choice you should not make alone) or to
  answer their question, answer with the reply envelope
  `{"reply": {"message": "…"}}` instead."

### 3.7 Vocabulary and constants

| Constant | File | Change |
| --- | --- | --- |
| `REPLY_ENVELOPE_KEY`, `AGENT_REPLY_ENVELOPE_EXAMPLE` | new `agent/replyEnvelope/constants.ts` | added |
| `EVENT_KIND.AGENT_REPLIED` = `agent_replied` | `lib/engine/constants/vocabulary.ts` | added |
| `ARTIFACT_KIND.INPUT_REQUEST` = `input_request` | same | added (PR 2) |
| `NODE_RUN_STATUS.WAITING` | `constants/flow.ts` | added (PR 2, the one non-terminal member) |
| `agentInputWait` | `runtime/transitions/constants/transitionTable.ts` | added (PR 2) |

`statusSets.ts` predicates need no change: `waiting` is already in `NODE_ACTIVE_STATUSES`,
`NODE_IN_FLIGHT_STATUSES`, and `NODE_CANCELABLE_STATUSES`. The client's `FLOW_STATUS` already
has `WAITING`; `STATUS_VARIANT` gains a `waiting` entry (UI, §3.8).

### 3.8 UI

- The question arrives as a normal assistant message, so the chat rail needs no new data path —
  it already polls messages and invalidates on send.
- `STATUS_VARIANT` gains `waiting: bg-warning/10 text-warning` (or info), and the node's chip
  renders "waiting for your input" when the `input_request` context is present (vs "waiting on
  <source>" otherwise).
- The chat rail shows a "the agent is waiting for your reply" hint above the composer while the
  node is `waiting` + input-request; the composer is not busy-gated (`busy` is `running`-only,
  `useNodeChatBindings.ts`), so sends are already open.
- The feed already renders events generically; `agent_replied` renders as its own line.

---

## 4. What we deliberately do not do

- **No live `ask_user` tool.** A tool call that parks the agent mid-turn would hold an open
  tool call across restarts — a harness/lease change with real recovery implications. The
  envelope ends the agent turn cleanly; the session resumes via `followUpOn`; restart-safety is
  inherited from the existing wait/claim machinery. (Open for PR 3 only if the hold proves
  insufficient.)
- **No new node status (`awaiting_input`).** The new-status route touches `FLOW_STATUS`,
  `NODE_STATUS`, five status predicate sets, the reconciler matrix (which "fails the walk
  loudly" on a status it does not know, `reconciler.ts:33`), and the whole UI vocabulary — for
  marginal clarity. The artifact marker carries the distinction (D1, locked).
- **No template/trigger vocabulary change.** `WAIT_FOR_SOURCES` is the declared-wait vocabulary;
  the input wait is run-emergent and rides the transition row + artifact. `parseNodeTrigger`
  (`templates/nodeTrigger.ts`) is untouched.
- **No approval-gate routing.** Questions are not approvals; routing them through
  `awaiting_approval` would over-trigger gates and under-carry the message.
- **No change to `output_error` semantics** beyond copy: an agent that truly cannot comply keeps
  today's fail-with-reason behavior (case R8).
- **No schema migration.** Messages, artifacts, and `nodes.wait_until` already exist.

---

## 5. Case matrix

| # | Scenario | Target behavior |
| --- | --- | --- |
| R1 | Auto run; agent replies with the envelope | `agent_replied` event; assistant message in chat; node `running → waiting` (no deadline, `input_request` artifact); downstream never advances |
| R2 | Developer answers in chat | `chatRefine` claim from `waiting`; follow-up on the **same** session with the answer as feedback; contract output → `done`/`awaiting_approval`; `postTerminal` advances edges (the `sendChat` new-success dispatch) |
| R3 | Agent asks again after the answer | The second turn's reply reverts to `waiting` (`chatRevert` to-set already includes it) — the conversation loops until output lands |
| R4 | Developer cancels during the hold | existing `cancel: waiting → failed`; retry re-runs from the recorded input |
| R5 | Process dies between agent finish and the hold transition | lease recovery replays: `recover()` sees the reply-envelope result and re-applies the hold (`recovered`) |
| R6 | Non-refinable kind (decision) replies | no hold (chat cannot resume it): the PR 1 mapping — chat message + `agent_reported`-shaped failure with the question as the reason |
| R7 | Chat turn (refine) replies with the envelope — including a reply that **answers** a developer question rather than asks one | revert claim to pre-claim status; message is the assistant reply — identical to today's `agent_reported` turn handling |
| R8 | Chat turn / run with a genuine `output_error` | unchanged current behavior in both paths |
| R9 | Verbatim full-prompt override (`promptIsBody: false`) | carries the same caveat as prompt-mechanism §11.4 — the contract block (and its envelopes) may be absent; a reply there is impossible by construction, unchanged |
| R10 | First-run question (prompt-as-body) | the run holds; `isFirstTurn` is false for `waiting`, so the answer rides as `feedback`/`dev.message` **next to** the original prompt body (no replacement) |
| R11 | Markdown-output agent (no contract) | no directive → no envelope → unaffected; markdown agents converse via the existing chat paths |
| R12 | Feedback-retry turn replies | the retry prompt restates the directive; a reply from a retry turn holds exactly like R1 (the bounded budget is untouched — replies never consume it) |
| R13 | Concurrent chat answer vs. cancel | the `chatRefine` claim is the duplicate fence (Invariant 11): one wins, the loser gets the typed skip — existing behavior |
| R14 | Sweep/reconciler pass over an input-held node | no-op on both: `wait_until` null is never due; upstream is not failed (pinned by regression test) |

---

## 6. Phased delivery

Each phase ends with `npm run check` + build green, a focused diff, and a PR description that
flags the intentional directive-byte change, the transition-table addition, and the absent
`target-architecture.md`.

### PR 1 — the reply envelope, chat-first (no state-machine change)

The envelope is recognized everywhere, the question reaches chat, and the run path carries it
with today's fail-then-chat semantics (strictly better than an error blob; the state machine is
untouched). Ships value on its own and de-risks PR 2.

1. `lib/engine/nodes/shared/agent/replyEnvelope/` — constants, schema, types,
   `agentReplySignal.ts` (class + `reported()`), exports, unit tests (§7).
2. `agentOutput/utils/standardOutput.ts` — the reply branch, before the error-envelope check.
3. `agentOutput/agentOutputPipeline.ts` — catch: emit `agent_replied`, rethrow, never retry;
   docblock "must never" updated.
4. `lib/engine/constants/vocabulary.ts` — `EVENT_KIND.AGENT_REPLIED`.
5. `agent/outputError/agentOutputError.ts` — directive rewording (§3.6); pinned tests ride
   `directive()` and update with it.
6. `nodes/shared/agentRunNode.ts` — `turn()` signal branch (revert + reply);
   `execute()` interim catch: write the assistant message
   (`NodeSupport.addNodeMessage` — added to the support interface + composition), then rethrow
   mapped to `AgentOutputError(AGENT_REPORTED, reason = message)` so the stage path behaves
   exactly like today's self-report while the question sits in chat.
7. `nodes/kinds/plan/planNode.ts` — the same branch in the bespoke turn catch.
8. `agentTools/constants/agentTools.ts` — `report_failure` descriptor copy.
9. Unit tests per §7 (PR 1 rows).

### PR 2 — the durable input hold

1. `constants/flow.ts` — `NODE_RUN_STATUS.WAITING`.
2. `runtime/transitions/constants/transitionTable.ts` — the `agentInputWait` row.
3. `lib/engine/constants/vocabulary.ts` — `ARTIFACT_KIND.INPUT_REQUEST`.
4. `nodes/shared/nodeDefinition.ts` — `applyOutcome` `waiting` branch (fenced batch: artifact +
   transition + chat message + event; gate and output validation skipped).
5. `nodes/shared/agentRunNode.ts` — `execute()` catch switches to the hold for
   `capabilities.refinable` kinds; decision keeps the PR 1 mapping. Shared
   `replayReplyEnvelope` helper for `recover()`.
6. Kinds' `recover()` — the replay branch where a recorded result can be a reply (agent, plan,
   resolve, build, review, pipeline as their recovery ABIs allow). As built: plan, resolve,
   review, the declarative agent kinds and build carry the branch; pipeline was skipped (its
   `recover()` ABI never reads the agent result), and build's branch covers only the restart
   window — the live build run path never throws the reply signal (§3.5).
7. Integration tests (§7) under `tests/engine-overhaul/`.
8. UI: `STATUS_VARIANT` `waiting` entry; rail/panel "waiting for your reply" hint keyed on the
   input-request context; composer placeholder. Loading/error/empty per AGENTS §2.8 where new
   async UI is added.
9. Docs: `docs/architecture/node-infra.md` (tier: `turn()`/`converse()`/execute semantics),
   `flow-engine.md` chat table, the per-node chat-lifecycle sections, and this doc's status
   header flips to "PR 1/PR 2 implemented".

### PR 3 — optional affordances (separate reviews)

- Structured choices: optional `options` on the envelope + quick-reply chips in the rail —
  deferred from v1 (D2's multi-question / select-semantics caveats); the loose schema keeps the
  addition backward-compatible.
- A bounded answer path for the decision kind (or keep R6 permanently).
- Informational mid-run notes (a `say`/`note` tool — non-blocking; only if the hold proves
  insufficient).
- Feed grouping polish for `agent_replied` events.

---

## 7. Test plan

Unit (PR 1):

- Envelope schema: `message` required, loose object (extras tolerated — the backward-compat
  hook for a later `options`); `AgentReplySignal.reported`
  recognizes the envelope and nothing else; **precedence: both-keys present → reply wins** (pinned).
- `standardOutput`: reply before error envelope; signal thrown; schema untouched by the branch.
- Pipeline: emits `agent_replied` with `{message}`; never retries; rethrows the signal;
  `RETRYABLE_OUTPUT_ERRORS` untouched.
- Directive: contains the reply example and the narrowed error clause; byte-identity with
  `directive()` output for all shapes (`object`, `array`, schema-less).
- Tier: `turn()` reverts to the pre-claim status and returns the message; plan turn branch the
  same; `execute()` PR 1 interim (message written, mapped failure).
- Tool descriptor copy renders.

Unit + integration (PR 2):

- `applyOutcome` `waiting` branch: one transaction (artifact + transition + message + event);
  attempt-fenced; no output write; approval gate skipped.
- `execute()` hold: conversable kinds hold; non-refinable keeps the mapping.
- Engine loop test (the acceptance test of this design): run → envelope → node `waiting` with
  `wait_until` null and the `input_request` artifact; **downstream did not advance**;
  `sendChat` answer → claim from `waiting` → same-session follow-up (assert the
  `followUpOn` agent id equals the asking run's) → contract output → `done` → edges advance.
- Multi-question loop (R3), cancel (R4), restart replay (R5), decision mapping (R6), chat-turn
  revert (R7), genuine `agent_reported` unchanged (R8), first-turn question → answer-as-feedback
  (R10), retry-turn reply (R12).
- Regressions pinning existing behavior this design makes load-bearing: `chatRefine` claims from
  `waiting`; `chatRevert` to `waiting`; the reconciler leaves null-deadline waits with live
  upstreams alone; `sweepDueWaits` never fires null deadlines.

No new raw SQL; the hold batch rides `support.transaction` (the completion-batch precedent).

---

## 8. Risks

| Risk | Mitigation |
| --- | --- |
| Agents over-ask (hold-happy loops) | directive copy frames the envelope as bidirectional-but-bounded ("need something first" / "answer, don't re-run"); the hold is visible and one message to clear; if it bites, a per-kind `max_holds` knob composes with the existing config layering |
| Free-text asks can bundle several questions in one hold | accepted v1 trade-off (D2): the developer answers all of them in one chat message; structured choices (PR 3) are the mitigation if the pattern shows up in real flows |
| Both-keys degenerate response | reply-first precedence, pinned by test (§7) |
| UI conflates webhook-waiting with input-waiting | the `input_request` artifact is the discriminator; copy and badge key on it |
| Directive byte change shifts model behavior | the change is additive + reordering; the pinned tests compare against `directive()` itself; flag in the PR description |
| Plan's bespoke turn lifecycle drifts from the tier | the plan branch is an explicit task + test, not inherited behavior |
| The engine writing assistant chat messages is a new precedent | confined to the reply outcome, one seam (`NodeSupport.addNodeMessage`), inside the same transaction as the hold; documented here as the deliberate decision (D9) |

---

## 9. Decisions

| # | Question | Decision |
| --- | --- | --- |
| D1 | Mid-run hold representation | **Reuse `waiting`** (null deadline + `input_request` artifact) — no new status. Locked with the product owner. |
| D2 | Envelope shape | `{"reply": {"message": …}}` — **free text only in v1**; structured `options` deliberately deferred (multi-question asks it cannot represent; single- vs multi-select semantics); the loose schema keeps a later addition backward-compatible |
| D3 | Signal vs. error code | a separate `AgentReplySignal`; `output_error` stays exactly "cannot comply" |
| D4 | Reply/error precedence when both keys appear | reply wins (recoverable case), pinned by test |
| D5 | Which kinds may hold | `capabilities.refinable === true` — the same gate `chatRefinerOf` enforces; others keep the failure mapping |
| D6 | Live `ask_user` tool | rejected — the envelope ends the turn cleanly and is restart-safe by construction |
| D7 | New `awaiting_input` status | rejected — full-vocabulary cost for marginal clarity; artifact carries the distinction |
| D8 | Template trigger vocabulary | untouched — the input wait is run-emergent, not a declared `wait_for` source |
| D9 | The engine writing assistant chat messages | accepted, confined to the reply outcome, one support seam, same transaction |
| D10 | Envelope direction | **bidirectional** — agent-initiated asks AND answers to developer questions ride the same envelope; the plan node's `{reply, plan?}` turn contract is the precedent being generalized |
