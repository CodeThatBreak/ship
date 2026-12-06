---
node_key: review
kind: builtin
status: current
owner: engine+flows
last_reviewed: 2026-12-05
---

# Review node — standalone review flows, the branch lever, and the MR-state gate

## Summary

The review node is the last SDLC stage that never got the isolation treatment. The resolve plan
([`resolve-external-branch.md`](./resolve-external-branch.md)), the pipeline plan
([`pipeline-external-watch.md`](./pipeline-external-watch.md)), and the build plan
([`build-standalone-flows.md`](./build-standalone-flows.md)) each made their node work when named
first and standalone, but the review still assumes the chain around it in five places: the
`review` flow action cannot name a branch (its trigger hardcodes `branchName: null`), the chat
first turn throws instead of hinting, nothing stops the agent from reviewing a **merged** MR, the
panel's entire affordance surface (footer, run button, comment inbox) is gated on `flow.mrIid`,
and an entry-position auto review burns a failed node at every flow creation. The engine-side
adoption seam is already inherited — `ReviewNode.resolveMr` delegates to the shared
`MrTargetResolver`, so "name a branch and it works" is one schema field and one passthrough away.

This design closes the cycle: a standalone review (review-only, or review → resolve custom
template) resolves its MR through the shared resolver (adopting an external branch on the first
named run), gains the `branch` attach lever on the action and the panel, answers its first chat
turn with a hint instead of a 500, refuses merged/closed MRs with zero agent spend, and gets the
same authoring-time lint its siblings delivered. UX refinement rides the shapes the siblings
delivered: the shared run-input dialog in `ReviewView`, a chat hint, and the entry-shape lint.

**Implemented.** All three phases landed: the MR-state gate (a merged/closed CR is a terminal
`done` with `comments: 0`, artifact `posted: 0`, and the explicit event — the CR is now fetched
before the diff so the check is free), the `REVIEW_CHAT_HINT` first-turn probe (no claim, no
run, no 500), the typed `NotFoundError` for a missing review node, and the node-neutral bounce
copy (`<node> queued for HH:MM — N min quiet`; no event fires when no debounced-comments listener
holds a wait — no phantom announces, a deliberate honesty change flagged in the roll); the
`branch` lever on the `review` action through schema → route → `triggerReview` (C2 pin: no
branch stays byte-identical), the `ReviewView` run dialog (the panels' shared
`BranchInputDialog` — the modal convention; originally a footer input, migrated for
cross-node consistency) + coverage-driven comment inbox
(client-side `hasMrCoverage` — the panel payload already ships branch-fact rows, so no server
flag was needed) + the `hasResolveNode` footer guard, the entry-review structure lint
(`ENTRY_REVIEW_BRANCH_MESSAGE`, debounced/webhook/timer shapes exempt), and
[`review-node.md`](./review-node.md) updated in the same PR. The case matrix keeps its
design-time status column as the record of what changed.

## Motivation

Gaps found by evaluating `ReviewNode` outside the SDLC chain, with code anchors:

1. **The `review` action has no attach lever.** `FLOW_ACTION.REVIEW` is `{ model }` only
   (`lib/schemas/flowActionBody.ts`), and `SdlcChain.triggerReview` runs the node with
   `branchName: null` hardcoded (`lib/engine/nodes/chains/sdlcChain.ts` — compare
   `triggerResolve`'s delivered `branch` passthrough, C-R1, and `triggerPipelineGate`'s `branch`,
   H1). `ReviewInput.branchName` exists and the resolver adopts external branches on the first
   named run — the engine path is complete; **no caller can name one**. The route dispatch
   (`app/api/flows/[id]/action/route.ts`) passes only `model`.
2. **The chat first turn throws instead of hinting.** `ReviewNode.chat` maps the message onto the
   run input and runs (`lib/engine/nodes/kinds/review/reviewNode.ts`); on an MR-less flow the
   resolver throws `NO_MERGE_REQUEST_YET` and the chat route answers 500. The C5 hint pattern
   (pipeline's resolver probe → `PIPELINE_CHAT_HINT`, resolve's `RESOLVE_CHAT_HINT`, build's
   `BUILD_CHAT_HINT`) never reached review — no `REVIEW_CHAT_HINT` constant exists.
3. **A merged MR gets a fresh agent run.** `run()` fetches the change request for
   `diffRefs` (`reviewNode.ts`) and never reads its `state`; a re-review (panel button, chat, or
   the poller's comment bounce after a late human comment) spends an agent turn and posts
   `**AI Review**` notes onto a merged MR — where the host may 4xx the post into `hostFailures`
   noise. Resolve (F-R13/R14) and the pipeline gate (G4) both have MR-state gates; review is the
   remaining consumer.
4. **The panel's whole surface is gated on `flow.mrIid`.** `ReviewView` renders the static text
   _"Review runs after the merge request is created."_ with no run affordance when
   `flow.mrIid` is null (`components/flows/panels/views/components/ReviewView.tsx`), and
   `useFlowComments(flow.id, Boolean(flow.mrIid))` never polls the inbox for a flow whose only MR
   is an **adopted branch fact** (the poller ingests those comments — the panel just never
   reads them). The footer also embeds the resolve button unconditionally — a chain assumption:
   in a review-only template the button dispatches an action that throws `no resolve node`.
5. **An entry-position auto review burns a failed node at creation.** The delivered
   entry-position auto-start (`hasAutoEntryPosition`,
   `lib/engine/runtime/flowFactory/utils/entryPositionStart.ts`) starts the walk at flow
   creation for `auto` and debounced-comments nodes. Review's input contract is thin — every
   field optional — so an entry auto review passes validation with an empty input, runs, and
   dies on the resolver throw, contained as a failed node by the generic `stageError` catch
   (`lib/engine/runtime/staging/stageRunner.ts`) — the exact shape the build plan's lint (A4)
   eliminated. A debounced-comments entry review, by contrast, arms and waits — the good shape.
6. **The feed's bounce copy is chain-flavored.** The comment-bounce lifecycle events read
   _"... resolve queued for HH:MM (... quiet, then the pipeline gate)"_ regardless of which node
   holds the wait (`lib/engine/runtime/flowPoller.ts` `checkDiscussions`,
   `lib/engine/runtime/commentIngestor.ts`) — a review-led flow's feed sermonizes about nodes
   it does not have. (`bounceCommentWaits` itself is node-agnostic —
   `lib/engine/runtime/waits/waitStore.ts` loops every debounced-comments node — so the
   mechanics already work for a standalone review; only the copy lies.)
7. **Two throw shapes for the same miss.** `triggerReview` throws a bare
   `this flow template has no review node`; `triggerResolve` throws the typed
   `NotFoundError("node", "resolve")`. Drift class the domain rules target.
8. **The doc is silent on isolation.** `review-node.md` has no standalone mention: nothing about
   adopted branches, the thin contract's meaning at entry position, or any attach lever.

## Design decisions

| Decision             | Choice                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Why                                                                                                                                                                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Attach lever         | The `review` action gains `branch` (`lib/schemas/flowActionBody.ts`, mirroring resolve C-R1); the route passes it through; `triggerReview(flowId, model?, source?, branch?)` feeds the run input's `branchName`; the missing-node throw becomes `NotFoundError` (triggerResolve parity)                                                                                                                                                                                                  | `ReviewInput.branchName` + the shared resolver's adoption already exist end-to-end — the action schema is the only wall between a named external MR and a review; one field, one passthrough                                        |
| Chat first turn      | Probe the resolver (`try mrTargetResolver.resolve(ctx, null)`) before the first run; unresolvable → `REVIEW_CHAT_HINT` reply, **no claim, no run, no 500**                                                                                                                                                                                                                                                                                                                               | The C5 pattern, verbatim (pipeline L168–173 / resolve L284–289 mechanics); the rail's "Run AI review"-flavored first turn stops 500-ing                                                                                             |
| MR-state gate        | At target resolution — where the CR is already fetched for `diffRefs` — a `merged`/`closed` state is a terminal `done`: `comments: 0`, zero agent spend, explicit event `MR !N is merged/closed — nothing to review`; vocabulary reused from `resolve/constants/mrStates.ts` (`MERGED_MR_STATES`, `isMrClosed`)                                                                                                                                                                          | A review must not spend an agent turn on a merged MR; the CR is already in hand — the check is free; symmetric with resolve F-R13 and the pipeline's G4; posting to a merged MR is where host 4xx noise comes from                  |
| Gate scope           | **Before-run only.** Review is single-shot (one `execute`, one diff fetch); no mid-run state check                                                                                                                                                                                                                                                                                                                                                                                       | There is no wait loop to re-check; a merge during the run's own posting window is bounded by the host's idempotent posting semantics, not worth a second fetch                                                                      |
| Entry-shape lint     | An **entry-position** review node (no incoming `next` edges) with a plain `auto` trigger (no `wait_for`) and **no** `input_map.branchName` mapping is blocked at template save/validate/import — mirroring the entry-build lint; `debounced-comments` and `wait_for: webhook`/`timer` shapes are exempt (they defer the run until an MR can exist)                                                                                                                                       | The genuinely broken authoring shape (no MR source at creation-time) must fail at authoring time, not burn a failed node at every flow creation — the build A4 precedent, reusing the delivered `GraphStructureNode.inputMap` field |
| Panel MR coverage    | Comments polling widens from `Boolean(flow.mrIid)` to a server-computed `hasMrCoverage` flag (flow-level MR **or** any branch-fact row carrying an MR) on the panel payload; the footer grows a run affordance opening the shared `BranchInputDialog` (the modal convention — the footer stays action-only, the resolve/review branch input landed with and was migrated by the cross-node consistency pass) and the resolve button renders only when a resolve node exists in the graph | Adopted flows already have ingested comments — the panel is the flow's comment inbox and must read them; the footer's run affordance must exist where the action's lever lands                                                      |
| Bounce copy          | The poller/ingestor comment-bounce copy names the **waiting node** (`review queued for HH:MM — 10 min quiet`) and drops the `then the pipeline gate` tail                                                                                                                                                                                                                                                                                                                                | The copy is shared across every debounced-comments node; node-owned truth over chain-flavored sermon — flagged as a shared-copy change touching the resolve listener too                                                            |
| Error vocabulary     | Review inherits the shared resolver vocabulary (`NO_MERGE_REQUEST_YET`, `noOpenMrMessage`) unchanged — no per-node sermon; the **chat hint** names review's own levers                                                                                                                                                                                                                                                                                                                   | The resolver serves pipeline, review, and resolve (the resolve plan's decision); one line per audience — the hint is review's, the throw stays shared                                                                               |
| Always-review stance | **Documented, unchanged.** A review always intends to post to the resolved MR; MR-less code-observation work belongs to declarative agent nodes; `ReviewOutput` keeps `{ comments, branchName? }`                                                                                                                                                                                                                                                                                        | No schema changes needed — the thin contract is correct; the plan adds levers, not fields                                                                                                                                           |

## The flow

Dashed nodes are new in this design.

```mermaid
flowchart TB
  subgraph ENTRY["Who starts a standalone review"]
    E1["Pipeline green → review edge<br/>(SDLC, the chain path)"]
    E2["review action with branch — new<br/>(panel / API, adopts an external MR)"]
    E3["Comment bounce — debounced entry review<br/>(armed at creation, delivered)"]
    E4["Chat rail — first turn = prompt body"]
    E5["run_node with input.branchName<br/>(power-user path — current)"]
  end

  subgraph RES["MR target resolution — shared MrTargetResolver (inherited)"]
    R0{"branchName?"}
    R1["Branch-fact row: DB fast path"]
    R4["Host lookup + adoption<br/>(open MRs only — delivered Phase 0)"]
    R5["flow.mrIid → latest branch fact with MR"]
    RERR["Typed, neutral error<br/>(shared vocabulary — unchanged)"]
    R0 -->|yes| R1
    R1 -->|MR| TGT
    R1 -->|no MR| R4
    R4 -->|open MR| TGT
    R4 -->|none| RERR
    R0 -->|no| R5
    R5 -->|present| TGT
    R5 -->|none| RERR
  end
  E2 --> R0
  E5 --> R0
  E1 --> STATE
  E3 --> STATE
  E4 --> PROBE

  subgraph PROBE["Chat first turn — new"]
    PROBE{"resolver probe"}
    HINT["REVIEW_CHAT_HINT — new<br/>no claim · no run · no 500"]
    RUN0["first turn runs (current)"]
    PROBE -->|resolvable| RUN0
    PROBE -->|unresolvable| HINT
  end

  subgraph GATE["MR-state gate — new"]
    STATE{"CR state?"}
    CLOSED["done — comments: 0<br/>event: MR !N is merged/closed<br/>zero agent spend — new"]
    OPEN["Proceed to the run"]
    STATE -->|"merged / closed"| CLOSED
    STATE -->|"open / null"| OPEN
  end

  TGT --> STATE
  RUN0 --> STATE

  RUN["Review run — diff fetch (60k cap) · prompt · agent execute<br/>post through postedHashes (idempotent — current)"]
  OPEN --> RUN

  DONE["done — ReviewOutput { comments, branchName? }"]
  RUN --> DONE
  CLOSED --> DONE

  ADV["afterSuccess → advanceFrom(review)<br/>review → resolve edge where the template draws it"]
  DONE --> ADV
  ADV -->|"no edge — standalone"| IDLE["Standing flow — MR polled,<br/>comments ingested, the panel inbox covers them — new (UI)"]

  subgraph LINT["Authoring lint — new"]
    L0["Entry-position review · plain auto trigger · no input_map.branchName"]
    L1["Blocked at template save / validate / import"]
    L0 --> L1
  end

  classDef new stroke-dasharray: 6 4
  class E2,PROBE,HINT,CLOSED,IDLE,L0,L1 new
```

---

## Case matrix

Status column: **current** = behavior that exists today; **delivered (inherited)** = shipped by a
sibling plan and consumed unchanged; **new** = introduced by this design.

### A. MR resolution and adoption (the shared resolver — inherited)

| #   | Case                                                           | Handling                                                                                              | Status                |
| --- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------- |
| A1  | Named branch, branch-fact row with an MR                       | DB fast path — the resolver's A1; review proceeds on its MR                                           | delivered (inherited) |
| A2  | Named branch, no row or row without an MR, open MR on the host | Write-through adoption + one lifecycle event; review proceeds — no per-node wiring anywhere in review | delivered (inherited) |
| A3  | Named branch, no open MR on the host                           | Typed `no open MR on the git host for branch X` — no adoption, no sermon                              | delivered (inherited) |
| A4  | Unnamed, `flow.mrIid` present                                  | Flow-level MR — the SDLC path, byte-identical                                                         | current               |
| A5  | Unnamed, only adopted branch facts carry MRs                   | `latestWithMr` fallback picks the adopted row — never contacts the host (the resolve plan's B4 pin)   | delivered (inherited) |
| A6  | Nothing resolvable                                             | `NO_MERGE_REQUEST_YET` (shared) — the node fails with the typed event                                 | current (copy shared) |

### B. Chat first turn

| #   | Case                                       | Handling                                                                                                                                                | Status  |
| --- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| B1  | MR resolvable (flow-level or adopted fact) | First turn runs — the message is the prompt body (the existing pins hold)                                                                               | current |
| B2  | Nothing resolvable                         | `REVIEW_CHAT_HINT` reply — no claim, no run, no 500. The hint names the levers: the review panel's run dialog, or running a build to create an MR first | new     |
| B3  | Converse with a prior agent                | The existing graceful converse reply — no state changes                                                                                                 | current |
| B4  | Second turn after a run                    | The instructions refine — the `chatFirstTurn.test.ts` pins hold unchanged                                                                               | current |

### C. The `review` action branch lever

| #   | Case                                        | Handling                                                                                                                                     | Status                     |
| --- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| C1  | `review` action with `branch` (panel / API) | Schema gains `branch`; the route passes it through; `triggerReview` feeds the run input's `branchName`; the resolver adopts on the first run | new (mirrors resolve C-R1) |
| C2  | `review` action without `branch`            | `branchName: null` — the current behavior, byte-identical                                                                                    | current; pinned (new test) |
| C3  | Template with no review node                | `NotFoundError("node", "review")` — the triggerResolve shape, replacing the bare `Error`                                                     | new (consistency)          |
| C4  | Duplicate review triggers while running     | The `manualStage` claim's fence — `started: false` + the typed skip event, in a review-only template's `chainKeys` (the whole graph)         | current; pinned here (F2)  |
| C5  | `run_node` with `input.branchName`          | Already works end-to-end (the resolver path) — pinned so the two levers cannot drift                                                         | current; pinned (new test) |

### D. The MR-state gate

| #   | Case                                                 | Handling                                                                                                                                 | Status                                       |
| --- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| D1  | MR merged/closed before the run                      | Terminal `done`, `comments: 0`, event `MR !N is merged/closed — nothing to review`, **no agent run**, artifact recorded with `posted: 0` | new                                          |
| D2  | MR open (the normal path)                            | Unchanged run — diff, prompt, execute, idempotent posting                                                                                | current                                      |
| D3  | MR merged during the run's own posting window        | Not checked — single-shot run; the posting path handles host rejections as today                                                         | current (documented here for the first time) |
| D4  | Merged MR re-review via chat                         | The first turn probes resolvability, not liveness — a resolvable merged MR runs → D1's terminal (one cheap refusal, not an agent turn)   | new (composed)                               |
| D5  | Human comments arrive on a merged MR (poller bounce) | The bounce fires the debounced entry review → D1 — the gate makes the listener safe against late merged-MR comments                      | new (composition)                            |

### E. Standalone entry shapes (isolation)

| #   | Case                                                                                  | Handling                                                                                                                                                                   | Status                                                     |
| --- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| E1  | Review-only template, `debounced-comments` entry review, flow created                 | The delivered entry-position arming: the node arms at creation → `waiting` — the standing comment listener for the attached MR; nothing runs until a comment arrives       | delivered (inherited); pinned here                         |
| E2  | Entry review, debounced, MR attached later (via the branch lever or `run_node`)       | The bounce covers the armed wait (`bounceCommentWaits` is node-agnostic); the first ingested comment starts the quiet window                                               | current (mechanics); pinned here for the first time        |
| E3  | Entry review, **plain `auto`** trigger, no MR source                                  | Pre-lint: fails at creation with the typed resolver error, contained as the node's `stageError`                                                                            | current (runtime); **blocked at save by the new lint** (H) |
| E4  | Entry review, `auto` + `wait_for: webhook`/`timer`                                    | Exempt from the lint — the run defers until the event; the MR may exist by then                                                                                            | current; lint-exempt (new, documented)                     |
| E5  | Entry review with `input_map.branchName` (e.g. `trigger.payload.branch → branchName`) | Runs at creation with the mapped branch — the build A2 pattern; the resolver adopts                                                                                        | new (composition of delivered parts)                       |
| E6  | Cold flow, nothing attached                                                           | Comment ingestion is MR-scoped — an unattached flow is invisible; the first attach comes from the `review` action's `branch` (C1), `run_node`, or the template `input_map` | pinned (resolve B3's stance)                               |
| E7  | Standalone review `done`, no `review → resolve` edge                                  | `afterSuccess → advanceFrom` finds no edge → the flow stays `active`; the poller keeps ingesting, the panel inbox covers them (H3)                                         | current (null-tolerant); UI half new                       |
| E8  | Restart recovery                                                                      | `recover()` returns `false` (posted notes never replay) — chain-independent machinery, unchanged                                                                           | current                                                    |
| E9  | `chainBusy` with a running review in a review-only template                           | `chainNodeKeys` treats the whole graph as the chain — the running review defers the sweep fire                                                                             | current                                                    |
| E10 | Review → resolve custom template                                                      | The SDLC loop minus the chain: review `done` → `advanceFrom` arms the debounced resolve wait; the resolve plan's re-arm keeps the listener alive                           | new (composition of delivered parts)                       |

### F. Containment and SDLC pins

| #   | Case                                                     | Handling                                                                                                                                                     | Status                           |
| --- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| F1  | SDLC chain (gate green → review → resolve)               | Byte-identical: unnamed resolution, no branch on the action by default, `gateReset` reset semantics untouched, the `chatFirstTurn`/gateway/recover pins hold | current; pinned (new tests)      |
| F2  | Review is not MR-producing                               | `isMrProducingNode` matches build only — the DoneHandler revert never applies to review (pin)                                                                | current                          |
| F3  | The review artifact's `postedHashes` ledger              | Unchanged — idempotent posting across reruns; the MR-state gate's `done` records `posted: 0` in the same artifact shape                                      | current (D1 reuses it)           |
| F4  | The bounce copy change against the SDLC chain            | The resolve flow's events now read `resolve queued for HH:MM — 10 min quiet` (the `then the pipeline gate` tail is gone)                                     | new (flagged shared-copy change) |
| F5  | Prompt preview (`GET /api/flows/:id/prompt?node=review`) | Unchanged — keeps the documented pre-MR empty-diff-slot behavior                                                                                             | current                          |

### G. Failure modes (typed, levers named)

| #   | Case                                          | Handling                                                                                         |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| G1  | Nothing resolvable (run path)                 | The shared `NO_MERGE_REQUEST_YET` line — neutral, names the levers (name a branch / run a build) |
| G2  | Named branch, no open MR on the host          | `no open MR on the git host for branch X` (shared)                                               |
| G3  | Nothing resolvable (chat path)                | `REVIEW_CHAT_HINT` — no claim, no run, no 500                                                    |
| G4  | Merged/closed MR                              | `MR !N is merged/closed — nothing to review` + the zero-spend `done` (D1)                        |
| G5  | Host API failure during resolution or posting | Typed error propagates; posting failures keep the artifact's progress (partial-post safety)      |
| G6  | Empty / unparseable agent output              | The existing typed failure with the warning event — unchanged                                    |
| G7  | Template with no review node                  | `NotFoundError` — typed, route-mapped (C3)                                                       |

### H. UX surface

| #   | Case                                         | Handling                                                                                                                                                                                                                                       | Status          |
| --- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| H1  | Review panel on a flow with no flow-level MR | The footer grows a **Run AI review** affordance opening the shared run-input dialog (the modal convention: the footer stays action-only; the dialog's labeled branch field dispatches the `review` action with `{ model, branch: branch.trim() |                 | undefined }`); loading / error / disabled states per AGENTS §2.8 | new (landed as a footer input; migrated to the dialog by the cross-node consistency pass) |
| H2  | Comments inbox coverage                      | `useFlowComments` polls when the panel payload's `hasMrCoverage` flag is true (flow-level MR **or** any branch-fact row carrying an MR) — adopted flows show their threads                                                                     | new             |
| H3  | `hasMrCoverage` source                       | Server-computed on the panel payload (flow.mrIid + branch rows) — a read-only derived flag, **no schema change**                                                                                                                               | new             |
| H4  | Resolve button in the review footer          | Renders only when a resolve node exists in the flow's graph — the chain affordance stops leaking into review-only templates                                                                                                                    | new             |
| H5  | Chat hint                                    | `REVIEW_CHAT_HINT` — neutral, names the levers (the panel's run dialog, or running a build to create an MR first)                                                                                                                              | new             |
| H6  | Authoring lint                               | The template editor's lint list shows the entry-review message (the build A4 / pipeline H7 surface)                                                                                                                                            | new             |
| H7  | SDLC pending review                          | Unchanged — the `pipeline → review` edge wins; the footer's run button remains the legitimate override                                                                                                                                         | current; pinned |

## Output and propagation

**No schema changes.** `ReviewInput` keeps its shape — `branchName` gains a caller (the action's
`branch`) but not new semantics; `ReviewOutput` keeps `{ comments, branchName? }` (the MR-state
gate's refusal is event + artifact copy, not a new field). Propagation after `done` is unchanged
(`afterSuccess → advanceFrom(review)` → the template's edges; the flow stays `active` where no
edge exists). The panel payload gains the derived `hasMrCoverage` flag (H3) — a view-model
addition computed from existing rows, not a DB schema change.

## Config knobs

**None added.** `prompt_body`, `max_comments`, `comment_style`, `mcp_sources` are untouched; the
MR-source lever is the action's `branch`, `run_node`'s input, and the template's `input_map`.

## Rollout

| Phase               | Content                                                                                                                                                                                                                                                                                                           | Depends on                                                                    | Status    |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | --------- |
| 1 — honesty & gates | The MR-state gate at target resolution (D1) with the `isMrClosed` vocabulary reuse; `REVIEW_CHAT_HINT` + the first-turn resolver probe (B2); `triggerReview`'s missing-node throw → `NotFoundError` (C3); the node-neutral bounce copy (F4 — shared poller/ingestor copy, flagged); SDLC pins (A4, B1, B4, F1/F2) | —                                                                             | delivered |
| 2 — levers & UI     | `branch` on the `review` action through the schema, route, and `triggerReview` (C1/C2); `ReviewView` run dialog + footer states (H1 — the shared `BranchInputDialog`, the cross-node modal convention); the `hasMrCoverage` payload flag + inbox coverage (H2/H3); the resolve-button graph guard (H4)            | Phase 1's constants file exists (the hint ships in the same constants folder) | delivered |
| 3 — lint & docs     | The entry-review structure lint (E3's blocked shape) at save/validate/import; the lint message constant; `review-node.md` updated in the same PR (standalone levers, the MR-state gate, the always-review stance); this doc flips to `current`                                                                    | independent of Phases 1–2                                                     | delivered |

## Testing matrix

- **Resolver (fake host, inherited):** named branch → adoption → review proceeds (A2); the DB
  fast path wins (A1); the unnamed fallback never contacts the host (A5 pin); no open MR → the
  typed error (A3/G2).
- **MR-state gate (fake host):** merged before the run → `done`, `comments: 0`, the event, no
  agent run, artifact `posted: 0` (D1); open MR unchanged (D2); a merged-MR chat rerun hits the
  gate, not the agent (D4); a late merged-MR comment bounces the listener into the gate (D5).
- **Chat:** resolvable first turn runs (B1 — the existing pins hold); unresolvable first turn →
  the hint, no claim, no run, no 500 (B2); converse unchanged (B3); second-turn refine unchanged
  (B4).
- **Action lever:** `review` + `branch` end-to-end through the route → `triggerReview` → the run
  input's `branchName` (C1); no branch → `null`, byte-identical (C2 pin); missing review node →
  404-mapped typed error (C3); duplicate trigger → the claim fence, 409 + skip event (C4);
  `run_node` + `input.branchName` parity (C5).
- **Lint:** entry-position review + plain auto + no mapping rejected at save/validate/import
  (E3); debounced-comments and `wait_for: webhook`/`timer` shapes pass (E1/E4); an
  `input_map.branchName` entry passes (E5); the SDLC seeded template passes (review is not
  entry-position).
- **Standalone shapes:** review-only template, debounced entry → armed at creation (E1); attach
  via the branch lever → comment → quiet → run (E2/E6); done → flow stays `active`, the inbox
  covers the adopted MR's threads (E7/H2/H3); restart recovery unchanged (E8).
- **Containment:** the SDLC happy path byte-parity (F1); review never MR-producing (F2 pin);
  the bounce copy reads `review queued …` / `resolve queued …` with the gate tail gone in both
  flows (F4); prompt preview unchanged (F5).
- **UX:** the run dialog dispatches `{model, branch}` with pending/error states (H1); the
  resolve button hidden without a resolve node (H4); the hint renders in the rail (H5).

## Accepted trade-offs

1. **The shared `NO_MERGE_REQUEST_YET` line still says "run a build first".** It is the
   resolver's shared vocabulary (delivered by the resolve plan) and serves every consumer;
   review's chat hint names review's own levers and the build path is genuinely the way to
   _create_ an MR. Changing the shared line is out of scope here.
2. **D4: a resolvable-but-merged MR costs one cheap run-shaped refusal, not a hint.** The chat
   probe tests resolvability, not liveness — refusing live-state in the probe would duplicate
   the run path's fetch. The gate keeps the refusal zero-spend.
3. **The MR-state gate is before-run only** (D3) — a merge during the run's posting window is
   bounded by the host's posting semantics; a second fetch per run is not worth it.
4. **The bounce copy change touches the resolve listener's feed too** (F4) — the tail
   _"...then the pipeline gate"_ disappears from resolve flows as well. Flagged as a deliberate
   shared-copy unification; no template behavior changes.
5. **The lint checks the mapping's presence, not its value** — a mapped branch that evaluates
   empty still fails at run time with the typed resolver event (the build A7 precedent);
   authoring-time value evaluation would duplicate the runtime's JSONata machinery.
6. **The chat hint does not offer a branch picker** — first turns stay single-source (the same
   call all three siblings made); the panel's run dialog carries explicit targeting.

## Out of scope

- A dedicated review surface for **human** approval semantics (approving the MR itself) — the
  flow treats comments as data (the existing doc's out-of-scope, restated).
- Mid-run MR-state checks (D3) and making MR state a review output field.
- A review-side standing watcher of pipeline status — the gate's Watch Mode owns that stance.
- Chat branch picker (first turns stay branchless).
- Moving the resolve button into a generic "chain actions" slot — the graph guard (H4) is the
  minimal fix; revisit only when a third chain action wants the footer.
- The known multi-branch-fact polling flip — unchanged by this design.

## Related code index

| Concern                                               | Location                                                                                                                                                                                                                                      |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Review def (run / chat / recover)                     | `lib/engine/nodes/kinds/review/reviewNode.ts`                                                                                                                                                                                                 |
| Comment parsing + post hashes (unchanged)             | `lib/engine/nodes/kinds/review/reviewComments.ts`                                                                                                                                                                                             |
| Input/output schemas (unchanged shape)                | `lib/engine/nodes/kinds/review/schema.ts`                                                                                                                                                                                                     |
| MR target resolution + adoption (inherited)           | `lib/engine/nodes/shared/mrTargetResolver/mrTargetResolver.ts`, `constants/resolveErrors.ts`                                                                                                                                                  |
| MR-state vocabulary (reused, D1)                      | `lib/engine/nodes/kinds/resolve/constants/mrStates.ts` (`MERGED_MR_STATES`, `isMrClosed`), precedent `lib/engine/nodes/kinds/resolve/resolveFinisher.ts`, `lib/engine/nodes/kinds/pipeline/utils/mrStateRelease.ts`                           |
| Chat first turn + the new probe/hint                  | `lib/engine/nodes/kinds/review/reviewNode.ts` (`chat`), `lib/engine/nodes/kinds/review/constants/chatHint.ts` (new), mechanics precedent `lib/engine/nodes/kinds/pipeline/pipelineNode.ts`, `lib/engine/nodes/kinds/resolve/resolveNode.ts`   |
| `review` action schema + route dispatch               | `lib/schemas/flowActionBody.ts` (`REVIEW`), `app/api/flows/[id]/action/route.ts`                                                                                                                                                              |
| Chain trigger (+ `branch` passthrough, NotFoundError) | `lib/engine/nodes/chains/sdlcChain.ts` (`triggerReview`; parity refs `triggerResolve`, `triggerPipelineGate`)                                                                                                                                 |
| Entry-position arming (inherited)                     | `lib/engine/runtime/flowFactory/utils/entryPositionStart.ts` (`hasAutoEntryPosition`), `lib/engine/runtime/waits/waitStore.ts` (`bounceCommentWaits`, `sweepDueWaits`)                                                                        |
| Trigger staging + input_map seam                      | `lib/engine/runtime/staging/stageRunner.ts`, `lib/engine/runtime/staging/utils/evalInputMap.ts`                                                                                                                                               |
| Structure lint (the entry-review rule)                | `lib/engine/templates/graphStructure.ts` (mirror `lintEntryBuildPlanSource`, `lintDebouncedWaitFor`)                                                                                                                                          |
| Bounce copy (the neutral wording)                     | `lib/engine/runtime/flowPoller.ts` (`checkDiscussions`), `lib/engine/runtime/commentIngestor.ts`                                                                                                                                              |
| Panel MR coverage + footer levers                     | `components/flows/panels/views/components/ReviewView.tsx`, `components/flows/panels/components/shared/BranchInputDialog.tsx`, `components/flows/hooks/useFlowComments.ts`, pattern `components/flows/panels/views/components/ResolveView.tsx` |
| Comment read API (unchanged)                          | `lib/comments/commentService.ts`, `app/api/flows/[id]/comments/route.ts`                                                                                                                                                                      |
| DoneHandler containment (pin)                         | `lib/engine/runtime/reconcile/utils/mrProducingNode.ts`, `lib/engine/runtime/reconcile/doneHandler.ts`                                                                                                                                        |
| Sibling plans                                         | [`resolve-external-branch.md`](./resolve-external-branch.md), [`pipeline-external-watch.md`](./pipeline-external-watch.md), [`build-standalone-flows.md`](./build-standalone-flows.md)                                                        |
| Current review behavior (baseline)                    | [`review-node.md`](./review-node.md)                                                                                                                                                                                                          |
