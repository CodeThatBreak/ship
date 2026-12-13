# Plan: Event codes + start/finish tracking

## Goal

Every event the engine emits carries a machine-readable **code** (e.g.
`agent_run.started`) alongside the coarse `type` (`lifecycle`), and
start/finish activity is tracked as **append-only paired events sharing a
correlation id**, so durations are derivable from the log without anyone
regex-parsing human-readable message text. Two scoping identifiers ride the
same rows: `attemptId` (which node attempt emitted this) and `activityGroup`
(which UI activity section this renders in) — grouping and freshness become
typed columns, not JSONB keys.

The immediate pain: the UI today classifies and extracts facts from events by
running regexes over the free-text `message` column
([`verifyRun.ts`](../../components/flows/panels/views/components/verifyView/utils/verifyRun.ts),
[`verifyTimeline.ts`](../../components/flows/panels/views/components/verifyView/utils/verifyTimeline.ts),
and the feed grouper itself,
[`groupEvents.ts`](../../lib/groupEvents.ts)). A copy change in an engine
message silently breaks the feed. Codes make the discriminator a first-class,
queryable column; the message stays purely human-facing.

## Decisions locked (do not re-decide these)

| Decision | Value |
| --- | --- |
| Start/finish representation | **Paired events + nullable `correlationId` column** — never mutable rows. The events table is append-only (`eventStore.ts` docstring) and drives the live feed via the incremental id cursor (`id: { gt: after }`); an in-place `finishedAt` update would be invisible to the poll and violate the invariant |
| `code` column type | Nullable **validated string**, not a PG enum, not a new `type` — enum values are sticky (AGENTS §1); `type` stays the coarse kind the feed renders/filters by |
| Nullability | All four new columns are **nullable, no backfill** — `EventRow.safeParse` failures are skipped silently ([`eventStore.ts:20`](../../lib/db/stores/eventStore.ts)), so a required column would make every pre-migration event vanish from the feed. The UI keeps a regex fallback only for `code == null` rows |
| Code vocabulary location | One **client-safe shared module `constants/eventCodes.ts`** consumed by both engine emitters and UI (single source, no mirror drift — the `canonical-task-fields` precedent; `FLOW_EVENT_TYPE` mirrors `EVENT_KIND` only because the latter lives in server-only `lib/engine/constants/`) |
| Correlation id source | Reuse an id the emitter already has when one exists (`runId` for agent runs) — no synthetic id unless the activity has none |
| Attempt scope | Nullable **`attemptId` column reusing the claim-minted per-node attempt id** — the id emitters already have (`agentRunner` reads it off the node row); groups everything one attempt produced (worktree → sandbox → runs → fix loop). Flow-level events (`nodeId` null) stay null |
| Activity grouping | **`activityGroup` column promoted from today's `data.activityGroup` stamp** — the UI's activity sections read a typed column instead of a JSONB key; vocabulary stays `ACTIVITY_GROUP` ([`constants/events.ts`](../../constants/events.ts)). Emitters stamp the column only (current flow, no dual-write); `data.activityGroup` stays the pre-migration fallback read |
| Duration authority | A finish event's `data.durationMs` (where the emitter already knows it, e.g. `agentRunner.ts:265`) remains authoritative; pairing + `createdAt` subtraction is the fallback for emitters that don't |
| Naming convention | Dot-namespaced `<domain>.<fact>`; start/finish pairs suffix `.started` / `.finished` / `.errored` — the code itself encodes the phase, no extra column |

## Current state (evidence)

| Fact | Evidence |
| --- | --- |
| `Event` has only coarse `type`, free-text `message`, opaque `data` JSON | [`prisma/schema.prisma:316-329`](../../prisma/schema.prisma) |
| Engine emits `"<label> started (mode)"` / `"<label> finished"` lifecycle pairs, `runId` already in `data` | [`agentRunner.ts:129,263`](../../lib/engine/harness/agentRunner/agentRunner.ts) |
| Tool events already carry `durationMs` and `run_id` in `data` | [`agentRunner.ts:150-160`](../../lib/engine/harness/agentRunner/agentRunner.ts) |
| UI detects sandbox readiness by `/sandbox ready/` regex on `message` | [`verifyRun.ts:83,116`](../../components/flows/panels/views/components/verifyView/utils/verifyRun.ts) |
| UI classifies worktree lifecycle by five message regexes | [`verifyRun.ts:120,150-186`](../../components/flows/panels/views/components/verifyView/utils/verifyRun.ts), [`verifyTimeline.ts:39,259-285`](../../components/flows/panels/views/components/verifyView/utils/verifyTimeline.ts) |
| UI extracts numbers out of messages (attempt exit code, fix-run index) | [`verifyRun.ts:194,198,206-209,271`](../../components/flows/panels/views/components/verifyView/utils/verifyRun.ts) |
| Agent-run start/finish detected by `/verification (started\|finished)/`, `/started \(agent\)\| finished/` | [`verifyRun.ts:197,244,352,360`](../../components/flows/panels/views/components/verifyView/utils/verifyRun.ts) |
| Emitting sites take free-form message + `data`; no code concept exists | [`eventStore.ts:40-59`](../../lib/db/stores/eventStore.ts) |
| Row validation is a permissive Zod over the row shape | [`rows.ts:213-222`](../../lib/db/rows.ts) |
| UI reads events through the `FeedEvent` type — no code/correlationId fields yet; the wire already returns full rows | [`groupEvents.ts:17-26`](../../lib/groupEvents.ts), `app/api/flows/[id]/events/route.ts:23` |
| Grouping precedent already stamps a semantic key into `data` | `ACTIVITY_GROUP` ([`constants/events.ts:43-46`](../../constants/events.ts)) |
| Feed run-section boundaries regex `/started/` / `/finished/` over `message` (plus label surgery at :166) | [`groupEvents.ts:158,166,180`](../../lib/groupEvents.ts) |
| UI + feed read the activity group through `e.data?.activityGroup` (stringly JSONB), three call sites | [`verifyRun.ts:99,145`](../../components/flows/panels/views/components/verifyView/utils/verifyRun.ts), [`verifyTimeline.ts:250`](../../components/flows/panels/views/components/verifyView/utils/verifyTimeline.ts), [`groupEvents.ts:112-117`](../../lib/groupEvents.ts) |
| The client `Node` type does not expose `attemptId` — the verify panel cannot scope events to the current attempt (`hasSandboxReady` matches any attempt's ready event) | [`verifyRun.ts:116`](../../components/flows/panels/views/components/verifyView/utils/verifyRun.ts) |

## Target data shape

`Event` gains four additive columns (writer: the emitting engine site):

| Column | Meaning |
| --- | --- |
| `code String?` | Machine-readable discriminator within `type`. Open vocabulary — new codes are added as named constants, never raw literals at emit sites (§2.7) |
| `correlationId String?` (`@map("correlation_id")`) | Pairs a `.started` event with its `.finished`/`.errored` sibling. Equals an existing id when one exists (`runId`), else a minted `evc_` id |
| `attemptId String?` (`@map("attempt_id")`) | The node attempt that emitted this event — the claim system's per-node id, reused as-is. Scopes events to one execution attempt so the current attempt's activity is distinguishable from a stale retry's |
| `activityGroup String?` (`@map("activity_group")`) | The UI activity section this event renders in (`worktree`, `sandbox`). Promoted from `data.activityGroup`; values come from `ACTIVITY_GROUP` |

No backfill: pre-migration rows keep `null` and ride the UI's regex fallback.

## Code vocabulary (first wave)

New client-safe module **`constants/eventCodes.ts`** — `as const` objects +
derived unions, one file per domain the way `constants/events.ts` is organized.
Only codes with a consumer (engine or UI) get authored; no speculative enums.

| Constant | Code | Emitter | Replaces (UI regex) |
| --- | --- | --- | --- |
| `AGENT_RUN_STARTED` | `agent_run.started` | [`agentRunner.ts:129`](../../lib/engine/harness/agentRunner/agentRunner.ts) | `AGENT_RUN`, `AGENT_RUN_LIFECYCLE`, feed grouper `/started/` (Phase 4) |
| `AGENT_RUN_FINISHED` | `agent_run.finished` | [`agentRunner.ts:263`](../../lib/engine/harness/agentRunner/agentRunner.ts) | same + feed grouper `/finished/` (Phase 4) |
| `AGENT_RUN_ERRORED` | `agent_run.errored` | [`agentRunner.ts:239`](../../lib/engine/harness/agentRunner/agentRunner.ts) (`ended with <status>`, type `error`) | — (currently unparsed; see consumer notes) |
| `WORKTREE_SETUP_STARTED` | `worktree.setup_started` | [`worktreeManager.ts:122-128`](../../lib/engine/runtime/worktreeLifecycle/worktreeManager.ts) | `WORKTREE_SETUP_STARTED` regex |
| `WORKTREE_READY` | `worktree.ready` | [`worktreeManager.ts:150-162`](../../lib/engine/runtime/worktreeLifecycle/worktreeManager.ts) | `WORKTREE_READY` regex — `data.reused` must be stamped (the created/reused polarity is message-only today) |
| `WORKTREE_CHECKOUT` | `worktree.checkout` | [`worktreeManager.ts:106-112`](../../lib/engine/runtime/worktreeLifecycle/worktreeManager.ts) | `WORKTREE_CHECKOUT` regex — `data.dir` must be stamped (the path is message-only today) |
| `WORKTREE_SETUP_FAILED` | `worktree.setup_failed` | [`worktreeManager.ts:173-180`](../../lib/engine/runtime/worktreeLifecycle/worktreeManager.ts) | `WORKTREE_SETUP_FAILED` regex |
| `WORKTREE_DEPS_STARTED` / `_READY` | `worktree.deps_started` / `worktree.deps_ready` | [`worktreeDepSetup.ts:42-51, 77-84`](../../lib/engine/runtime/worktreeLifecycle/worktreeDepSetup.ts) | `WORKTREE_DEPS_STARTED` / `WORKTREE_DEPS_READY` regexes |
| `WORKTREE_DEPS_FAILED` | `worktree.deps_failed` | [`worktreeDepSetup.ts:77-84 + 88-94`](../../lib/engine/runtime/worktreeLifecycle/worktreeDepSetup.ts) — two sites: result-not-ok and the throw catch | `WORKTREE_DEPS_FAILED` regex |
| `SANDBOX_PROVISIONING` | `sandbox.provisioning` | [`sandboxManager.ts:145`](../../lib/engine/runtime/sandboxes/sandboxManager.ts) | `SANDBOX_PROVISIONING` regex — `data.image` must be stamped (image is message-only today) |
| `SANDBOX_READY` | `sandbox.ready` | [`sandboxManager.ts:126 + 184`](../../lib/engine/runtime/sandboxes/sandboxManager.ts) — two sites (cached + fresh) | `SANDBOX_READY`, `SANDBOX_READY_GENERIC` regexes |
| `VERIFY_ATTEMPT_FINISHED` | `verify.attempt_finished` | [`verifyNode.ts:631-642`](../../lib/engine/nodes/kinds/verify/verifyNode.ts) (`emitVerifyLog`, type `log`) | `ATTEMPT_EXIT` / `ATTEMPT_DURATION` / `ATTEMPT_TIMEOUT` regexes — `data.durationMs` + `data.timedOut` must be stamped (both message-only today, both in hand in `ExecResult`) |
| `VERIFY_FIX_STARTED` | `verify_fix.started` | [`verifyFixRunner.ts:70-75`](../../lib/engine/nodes/kinds/verify/verifyFixRunner.ts) | `FIX_MARKER` regex (`data.attempt` already stamped) |
| `SANDBOX_RESTARTED_FOR_FIX` / `SANDBOX_HEALTHY_AFTER_FIX` | `sandbox.restarted_for_fix` / `sandbox.healthy_after_fix` | [`verifyNode.ts:403, 412-414`](../../lib/engine/nodes/kinds/verify/verifyNode.ts) | `FIX_MARKER` regex (`data.attempt` already stamped) |

Data payload rule: whenever the UI currently **extracts a value** from the
message, the emitter must put that value in `data` under a named key. Already
stamped today — the UI just starts preferring them: `exitCode`, fix-run index
(`attempt`), `branch`, `policy`, `worktree`, `baseUrl`, `container`. Still
message-only, stamped in Phase 2: `image` (provisioning), `reused`
(created/reused polarity), `dir` (registered checkout), `durationMs` +
`timedOut` (verify command exit log — both are in hand in `ExecResult`).
Codes classify; `data` carries the numbers. The message text stops being an
interface.

Correlation pairs (first wave):

- Agent run: `correlationId = runId` on started/finished/errored — the id is
  already in `data`; it moves to the column so pairing is queryable. Fix runs
  are covered by the same rule: each fix run is its own `executeRun` with its
  own `runId` ([`verifyFixRunner.ts:79-89`](../../lib/engine/nodes/kinds/verify/verifyFixRunner.ts)).
- Command attempts are **not** pairable today: `emitVerifyLog` emits a single
  finished-style event — no `.started` sibling, no run index in `data`
  ([`verifyNode.ts:631-642`](../../lib/engine/nodes/kinds/verify/verifyNode.ts)).
  Their duration comes from the newly stamped `data.durationMs`, not from
  pairing; minting attempt `.started` events is a follow-up, out of scope.

## Schema & persistence (approval-gated — AGENTS §1)

One coordinated PR:

1. `Event` in `prisma/schema.prisma`: add `code String?`,
   `correlationId String? @map("correlation_id")`,
   `attemptId String? @map("attempt_id")` and
   `activityGroup String? @map("activity_group")`. Nothing renamed, nothing
   removed.
2. `prisma migrate dev`: purely additive — four `ADD COLUMN`s. No backfill, no
   hand-edited migration. No new index initially: pairing happens in memory
   over already-fetched per-node events; revisit only if a server-side
   pairing query appears.
3. [`rows.ts`](../../lib/db/rows.ts) `EventRow`: add
   `code: z.string().nullable()`, `correlationId: z.string().nullable()`,
   `attemptId: z.string().nullable()` and
   `activityGroup: z.string().nullable()` — tolerant of pre-migration rows by
   construction.
4. [`lib/groupEvents.ts`](../../lib/groupEvents.ts) `FeedEvent` (lines 17-26):
   gains `code`, `correlationId`, `attemptId`, `activityGroup` — all
   `string | null` — the UI reads events through this type, and the wire
   already carries them (the events route returns full rows,
   `app/api/flows/[id]/events/route.ts:23`). Type-only; ships in Phase 1
   beside `EventRow`.
5. [`eventStore.ts`](../../lib/db/stores/eventStore.ts) `emitEvent`: gains
   one trailing optional `meta?: EventMeta` param
   (`{ code?, correlationId?, attemptId?, activityGroup? }`) — a single
   options object, not four positionals. Every existing call site keeps
   compiling and emits `null`s until it adopts the fields.
6. Seed scripts (`seed-demo-flow.mjs`, `seed-custom-flow.mjs`) keep working
   unchanged (columns nullable) — no test asserts their event messages
   (`demoSeedPlanFixtures.test.ts` covers plan fixtures only), so the
   "stamp codes if asserted" conditional resolves to: leave them alone.

## Emitter switch (engine)

Sites adopt `code` + `correlationId` per the vocabulary table above. Rules:

- The code constant lives in `constants/eventCodes.ts`; the emitting file
  imports it — no raw string literals, no module-level constants parked in
  class files (§3.2).
- `message` stays human-readable. Scope of "no consumer": after Phase 4 the
  verify utils and the feed grouper no longer **classify** on it for coded
  rows. Two message-text reads remain by design, tracked as follow-ups:
  run-section **label cosmetics** ([`groupEvents.ts:166`](../../lib/groupEvents.ts),
  `.replace(/\s*started.*$/, '')` — display text, not classification) and the
  flow-created filter ([`chat/timeline.ts:113`](../../components/chat/timeline.ts),
  `/^flow created\b/i` — needs a `flow.created` code).
- The code threads through the emit **wrappers**, not only direct
  `db.emitEvent` calls: `sandboxManager.emitLifecycle`
  ([`sandboxManager.ts:448-456`](../../lib/engine/runtime/sandboxes/sandboxManager.ts)),
  the node support `emit`/`emitLifecycle` helpers, and
  `WorktreeActivity.lifecycleData` — one optional param each, existing callers
  unaffected.
- `attemptId`: the emitter reuses the node's current attempt id — zero
  minting. `agentRunner` already holds it (`attemptAtStart`); the activity
  wrappers (`WorktreeActivity`, `SandboxActivity`) resolve it in the same
  node lookup they already do for `nodeKey`
  (`select: { nodeKey: true, attemptId: true }`), once per activity, not per
  event. Flow-level events leave it null.
- `activityGroup`: the wrappers move the group stamp out of `data` into the
  column — `WorktreeActivity.lifecycleData`
  ([`worktreeActivity.ts:32-47`](../../lib/engine/runtime/worktreeLifecycle/worktreeActivity.ts))
  (and its `SandboxActivity` twin) stop merging `activityGroup` into the
  payload (`nodeKey` stays in `data`; it is feed routing, not grouping). No
  dual-write: `data.activityGroup` becomes the pre-migration read-only
  fallback.
- Where a pair starts, mint/pass the correlation id in the same expression
  that emits the start event, and thread it to the finish path (agent runs
  already thread `runId` through the whole scope — zero new state).

## Consumer switch (UI)

[`verifyRun.ts`](../../components/flows/panels/views/components/verifyView/utils/verifyRun.ts)
and
[`verifyTimeline.ts`](../../components/flows/panels/views/components/verifyView/utils/verifyTimeline.ts):

- Each regex branch becomes a code-membership check first, keeping the regex
  branch **only when `e.code == null`** (pre-migration rows):

  ```ts
  const isWorktreeDepsReady = (e: FeedEvent) =>
    e.code === EVENT_CODE.WORKTREE_DEPS_READY ||
    (e.code == null && WORKTREE_DEPS_READY.test(e.message ?? ''));
  ```

- Value extraction (exit codes, fix-run index, branch, image, reused, dir,
  duration, timedOut) reads the named `data` key first, falls back to the old
  regex parse only for `code == null` rows.
- Activity-group reads become column-first: `e.activityGroup` (validated
  against `ACTIVITY_GROUP`), falling back to the validated
  `e.data?.activityGroup` only for pre-migration rows — the three call sites
  ([`verifyRun.ts:99,145`](../../components/flows/panels/views/components/verifyView/utils/verifyRun.ts),
  [`verifyTimeline.ts:250`](../../components/flows/panels/views/components/verifyView/utils/verifyTimeline.ts),
  [`groupEvents.ts:112-117`](../../lib/groupEvents.ts)) stop touching JSONB
  for grouping.
- `attemptId` has no consumer in this plan's UI phases — the client `Node`
  type does not expose it yet. Stamping now makes the data durable; panel
  scoping is a follow-up.
- The regex constants stay in place solely as legacy fallback, flagged
  `// legacy: pre-code rows only`; deletion is per-code, gated on the kind
  being coded — see follow-ups for the honest retention caveat.
- `constants/eventCodes.ts` re-exports nothing from server-only modules —
  same client-safety rule as `FLOW_EVENT_TYPE`.

Known behavior changes (embraced — each gets a test, don't "fix" them back):

- Codes are label-independent; the old `AGENT_RUN` regex
  (`/verification (started|finished)/`) deliberately excluded fix runs
  ("verification fix started" doesn't match). Code-matching includes them:
  `verifyAttemptsOf` gains a row per fix attempt — the attempt timeline
  finally shows fix attempts.
- `agent_run.errored` is type `error`; `agentActivityOf`'s lifecycle-only
  filter excluded it. Code-matching pulls errored runs into agent activity —
  keep the `type` check only in the `code == null` fallback branch.

## Duration derivation

Pure helper in the verify view utils (feature-local until a second consumer
exists, §2.3):

```ts
/** Pairs started/finished events by correlationId; data.durationMs wins when stamped. */
pairDurations(events: FeedEvent[]): Array<{ code: string; startedAt: string; durationMs: number }>
```

- Tested standalone (start without finish → excluded; errored finish →
  included with its status).
- Consumed by the verify timeline where it currently infers "finished" from
  `AGENT_RUN_LIFECYCLE` message matching.

## Phases

### Phase 1 — schema + plumbing + the agent-run pair (engine only)

Migration (all four columns), `EventRow`, `FeedEvent` (type-only — the wire
already carries the fields), `emitEvent`'s `meta` param,
`constants/eventCodes.ts` with the agent-run trio, `agentRunner.ts` stamps
codes + `correlationId = runId` + `attemptId` (it already holds
`attemptAtStart`). UI unaffected (columns nullable, no consumer yet).
Includes a rows test parsing a pre-migration-shaped event row.

### Phase 2 — worktree/sandbox codes + `data` payload values

`worktreeManager`, `worktreeDepSetup`, `sandboxManager`, `verifyNode`,
`verifyFixRunner` stamp the full first-wave vocabulary; the still-message-only
values land in `data` (`image`, `reused`, `dir`, `durationMs`, `timedOut` —
branch, policy, exit code, fix index are already stamped). The activity
wrappers stamp `activityGroup` + `attemptId` onto the column (the same node
lookup they already do). Engine-side, still no UI change.

### Phase 3 — UI consumer switch

`verifyRun.ts` / `verifyTimeline.ts` regex branches → code-first checks with
`code == null` fallback; `data`-key reads replace message parsing;
activity-group reads go column-first (`activityGroup` column, data-key
fallback); fixture tests updated — including the two embraced behavior
changes above. The regexes survive as flagged legacy fallbacks.

### Phase 4 — feed grouper switch

[`groupEvents.ts`](../../lib/groupEvents.ts) run-section boundary + close
detection — `/started/` at line 158, `/finished/` at 180 — becomes code-first
against `agent_run.started` / `agent_run.finished`, with the same
`code == null` regex fallback; `activityGroupOf` (line 112) reads the
`activityGroup` column first, data-key fallback. Label derivation (line 166)
stays cosmetic (follow-up). This module is load-bearing for every feed
surface (chat, build view, cockpit), so it ships alone after Phase 3 soaks.

### Phase 5 — duration helper (optional, pull when the UI wants it)

`pairDurations` + verify-timeline wiring. Ship only if a surface displays
durations; the pairing data is already durable after Phase 3.

## Follow-ups (tracked, not in scope)

- Delete a code's regex fallback only when its kind is coded (no new
  `code == null` rows of that kind can be emitted) — per-code, never
  all-at-once. Honest caveat: there is no event retention or eviction (the
  500 is a fetch cap, not storage), so pre-migration flows keep serving
  `code == null` rows indefinitely; without a data policy the covered codes'
  fallbacks are effectively permanent. That is why the first wave codes every
  kind the verify UI parses.
- `flow.created` code for the flow-created filter
  ([`chat/timeline.ts:113`](../../components/chat/timeline.ts), `/^flow created\b/i`).
- Run-section labels: move [`groupEvents.ts:166`](../../lib/groupEvents.ts)'s
  message surgery (`.replace(/\s*started.*$/, '')`) into `data` or a
  code-derived label table.
- Minted `.started` events for command attempts, if ever needed for pairing
  (durations are already covered by `data.durationMs`).
- Expose `attemptId` on the client node snapshot (flow read model) and scope
  the verify panel to the current attempt — today `hasSandboxReady` matches a
  ready event from ANY attempt, including a stale failed retry's
  ([`verifyRun.ts:116`](../../components/flows/panels/views/components/verifyView/utils/verifyRun.ts)).
- Codes for the remaining kinds where a code adds queryable meaning
  (`skipped_duplicate_trigger` already has a dedicated kind — likely needs
  none; `config_updated`, effect violations likewise).

## Acceptance criteria

- [ ] `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` pass
- [ ] Migration is purely additive; no renames, no backfill, no hand edits
- [ ] `EventRow` parses a pre-migration event row (null code/correlationId/attemptId/activityGroup) — regression test
- [ ] No emit site passes a raw code string literal; every code comes from `constants/eventCodes.ts`
- [ ] No code path updates an existing event row (append-only preserved)
- [ ] A started/finished pair sharing `correlationId` yields a derivable duration — unit test
- [ ] UI regexes run only when `e.code == null`; zero regex-on-message reads for coded rows (verify utils + feed grouper)
- [ ] Values the UI consumes (exit code, fix-run index, branch, policy, image, reused, dir, duration, timedOut) come from named `data` keys on coded rows
- [ ] `FeedEvent` carries all four fields (nullable) — the client type matches the wire
- [ ] Every actively-emitted kind the verify UI parses carries a code — no new `code == null` rows on the regex path
- [ ] Run-section boundaries in `groupEvents.ts` are code-driven for coded rows
- [ ] The embraced behavior changes are asserted: fix attempts in the attempt timeline; errored runs in agent activity
- [ ] `attemptId` is stamped on node-attempt emits — agent runs carry the claim id, the activity wrappers resolve it in their existing node lookup
- [ ] Activity-group reads are column-first everywhere (`activityGroup` column, `data.activityGroup` pre-migration fallback) — no stringly JSONB grouping on new rows
