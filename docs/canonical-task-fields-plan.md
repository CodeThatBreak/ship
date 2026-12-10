# Canonical Task Fields Plan

## Goal

DevFlow owns one canonical vocabulary for a task's `status`, `priority` and
`issueType`. Providers map their native values into it at fetch time; the
provider's verbatim labels stay primary everywhere user- or agent-facing.
Canonical values drive the machine consumers — UI badge tinting, sorting,
filtering, branch naming — while `{{task.*}}` prompt vars keep the actual
provider values, since those are what the user's workflow speaks.

Users can extend the mapping per **provider instance** through pattern rules
("anything matching `qa` → `in_progress`"), so per-site custom workflows
("In QA", "Ready for Dev", "Blocked on review") classify correctly without
code changes.

## Decisions locked

| Decision | Value |
| --- | --- |
| Rule scoping | **Per provider instance** — different hostings have different workflows; `jira.active()` is only the first registered instance today ([`lib/integrations/jira/service.ts:89`](../lib/integrations/jira/service.ts)) |
| Pattern semantics | Case-insensitive **substring**, first-match-wins. A later `/regex/` syntax upgrade is migration-free (stored shape stays a string) |
| Canonical columns | Validated strings (`NOT NULL DEFAULT 'unknown'`), **not** PG enums — enum values are sticky (AGENTS §1); tighten to enums only after vocabularies prove out |
| Provider labels | Never replaced or renamed — `status` / `priority` / `issue_type` keep holding verbatim labels; canonical lands in additive `canonical_*` columns; `raw` payload unchanged (write-back future) |
| `{{task.status}}` / `{{task.priority}}` / `{{task.issue_type}}` | **Unchanged** — keep serving verbatim provider values (templates and agents branch on the real Jira labels); canonical is exposed through new `{{task.canonical_*}}` vars |

## Current state (evidence)

| Fact | Evidence |
| --- | --- |
| `tasks.status` / `issue_type` / `priority` are free `String?`, provider-verbatim | [`prisma/schema.prisma:138-157`](../prisma/schema.prisma) (unlike the PG enums for `FlowStatus`/`NodeStatus`) |
| Jira provider copies `status.name` / `issuetype.name` / `priority.name` verbatim | [`lib/engine/tasks/providers/jira.ts:229-252`](../lib/engine/tasks/providers/jira.ts) |
| UI compensates with duplicated fuzzy regexes | [`components/tasks/constants/tasks.ts:55-113`](../components/tasks/constants/tasks.ts) (`/bug/`, `/done\|closed\|resolved/`, `/highest\|high\|critical/`) |
| Branch naming matches issue type with another regex | [`lib/engine/nodes/shared/branchNamer/branchNamer.ts:13-19`](../lib/engine/nodes/shared/branchNamer/branchNamer.ts) (`/story\|feature\|task\|epic/`) |
| Filters are already half-canonical: `statusCategory` ("To Do" \| "In Progress" \| "Done") → JQL | [`lib/engine/tasks/types/taskProvider.ts:37-38`](../lib/engine/tasks/types/taskProvider.ts), [`lib/engine/tasks/providers/jira.ts:173-182`](../lib/engine/tasks/providers/jira.ts) |
| …but the route passes any ≤40-char string into JQL, unvalidated | [`app/api/tasks/live/route.ts:10-20`](../app/api/tasks/live/route.ts) |
| Prompt vars expose verbatim strings | [`lib/engine/nodes/shared/runContext/flowContextHelper.ts:98-112`](../lib/engine/nodes/shared/runContext/flowContextHelper.ts) |

## Target data shape

`tasks` (and every in-flight shape — `LiveTask`, `TaskRow`, `Task` — gains the
canonical trio alongside the untouched plain fields):

| Column | Meaning | Writer |
| --- | --- | --- |
| `status` / `priority` / `issue_type` | Verbatim provider label ("In QA", "Highest", "New Feature") — **unchanged**, stays the user/agent-facing truth | Provider, verbatim |
| `canonical_status` / `canonical_priority` / `canonical_issue_type` | Canonical value, validated strings, `NOT NULL DEFAULT 'unknown'` — **new** | Mapper, at fetch/materialize time |

**Naming rule:** plain `status` / `priority` / `issueType` fields are
provider-verbatim in every layer (DB, `LiveTask`, `Task`, prompt vars);
canonical always carries the `canonical` prefix. No consumer ever treats a
plain field as a canonical value — the `CanonicalTask*` union types make that
mistake a compile error, not a silent misclassification.

`fields` and `raw` stay untouched — verbatim payload remains recoverable.

`jira_instances` gains `field_mappings Json?` — the per-instance user rules.

## Canonical vocabulary

New client-safe module `constants/taskCanonical.ts` (root `constants/`, next to
`constants/tasks.ts` — both server and client consume it; follows the
`as const` + derived-union pattern of [`lib/db/constants/rowStatuses.ts`](../lib/db/constants/rowStatuses.ts)):

```ts
export const TASK_STATUS = {
  TODO: 'todo',
  IN_PROGRESS: 'in_progress',
  IN_REVIEW: 'in_review',
  BLOCKED: 'blocked',
  DONE: 'done',
  CANCELLED: 'cancelled',
  UNKNOWN: 'unknown',
} as const;
export type CanonicalTaskStatus = (typeof TASK_STATUS)[keyof typeof TASK_STATUS];

export const TASK_PRIORITY = {
  LOWEST: 'lowest',
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  HIGHEST: 'highest',
  UNKNOWN: 'unknown',
} as const;
// + TASK_PRIORITY_RANK: Record<CanonicalTaskPriority, number> (drives sorting)

export const TASK_ISSUE_TYPE = {
  BUG: 'bug',
  FEATURE: 'feature',
  STORY: 'story',
  TASK: 'task',
  EPIC: 'epic',
  SUBTASK: 'subtask',
  UNKNOWN: 'unknown',
} as const;
```

Plus: label maps for display, and the canonical → coarse-bucket projection for
the filter bar (`todo` → "To Do", `in_progress|in_review|blocked` → "In
Progress", `done|cancelled` → "Done") so the three-bucket JQL filter derives
from the same source of truth.

## Mapping chain

Per label, evaluated at fetch/materialize time:

```
instance rules (ordered, first match wins)  →  provider-kind defaults  →  'unknown'
```

Three layers:

- **`modules/taskMapping/`** (new client-safe domain module — the
  `pipelineConfig`/`startContract` pattern):
  - `types.ts` — `TaskFieldKind = 'status' | 'priority' | 'issueType'`,
    `TaskMappingRule = { pattern: string; target: string }`,
    `TaskFieldMappingConfig` (rules per field kind)
  - `schemas.ts` — Zod: pattern 1–64 chars, target ∈ closed set, ≤50 rules
    per field kind
  - `utils.ts` — pure `resolveCanonical(rules, label)` and
    `unmappedLabels(tasks, rules)`. The settings UI preview imports these
    directly, so preview and server can never drift.
- **`lib/engine/tasks/mapping/constants/jiraDefaultRules.ts`** — the UI regexes
  from [`components/tasks/constants/tasks.ts:55-113`](../components/tasks/constants/tasks.ts)
  transcribed as ordered rule data (server-only).
- **`lib/engine/tasks/mapping/taskFieldMapping.ts`** — `TaskFieldMapping`
  service (constructor-injected DB):
  `canonicalStatus / canonicalPriority / canonicalIssueType(instance, label)`.
  The provider already holds the instance row on every fetch
  ([`jira.ts:223,240,256`](../lib/engine/tasks/providers/jira.ts)) — zero extra
  reads at mapping time.

## Per-instance rule storage

- `JiraInstance` gains `fieldMappings Json? @map("field_mappings")` — rules
  share the instance's lifecycle (delete instance → rules go; no dangling keys).
- The row's JSONB is narrowed through `modules/taskMapping/schemas.ts` at the
  boundary (`lib/db/rows.ts`), per the JSONB-validator coordination rule.
- `TaskInstanceStore` ([`lib/engine/tasks/types/taskProvider.ts:79-101`](../lib/engine/tasks/types/taskProvider.ts))
  gains optional `getFieldMappings(id)` / `putFieldMappings(id, config)` so
  future providers (Linear, …) implement the same contract and the settings UI
  stays provider-agnostic.
- API rides the existing instance routes
  ([`app/api/task-instances/[kind]/[id]/route.ts`](../app/api/task-instances/[kind]/[id]/route.ts)):
  a `fieldMappings` key on the instance PATCH, validated with the shared Zod
  schema. The generic `/api/settings` route is not involved.
- Materialized `tasks` rows don't record which instance they came from;
  mapping happens at fetch time against the then-active instance. That is
  fine for reads; revisit when write-back lands.

## Schema & persistence (approval-gated — AGENTS §1)

One coordinated PR:

1. `Task` in `prisma/schema.prisma`: add `canonicalStatus` /
   `canonicalPriority` / `canonicalIssueType`
   (`@map("canonical_status")`, …) with `@default("unknown")`. The existing
   `status` / `priority` / `issueType` columns are untouched.
2. `JiraInstance`: add `field_mappings` JSONB (nullable — no rules means
   defaults only).
3. `prisma migrate dev`: purely additive — three `ADD COLUMN`s with defaults,
   the instance column, then a bounded `CASE` backfill over the standard Jira
   vocabulary, `ELSE 'unknown'`. No renames, no hand-edited migration. Rows
   are few (materialized only at build start) and each new build re-upserts
   with live mapping, so the SQL snapshot only bridges old rows.
4. `lib/db/rows.ts` — `TaskRow`: the new canonical fields are
   `z.enum(...)`; the existing fields stay free nullable strings.
5. `scripts/seed-demo-flow.mjs` / `seed-custom-flow.mjs` keep working
   (canonical columns default to `'unknown'`), but are updated in the same PR
   to write canonical values for the demo rows.

## Consumer switch

- **Provider** ([`jira.ts`](../lib/engine/tasks/providers/jira.ts)): `toLive`
  keeps the verbatim fields and adds the canonical trio; `upsert` writes both
  sets; `contextFields` gains `canonical_status` / `canonical_priority` /
  `canonical_issue_type`. `jqlFor` translates validated filter buckets → Jira
  `statusCategory` (closing the unvalidated-string gap).
- **Prompt vars** ([`flowContextHelper.ts:98-112`](../lib/engine/nodes/shared/runContext/flowContextHelper.ts)):
  `{{task.status}}` / `{{task.priority}}` / `{{task.issue_type}}` are
  **unchanged** — they keep serving the verbatim provider values, since those
  are what the user's workflow speaks. New keys expose the classification for
  template authors who want it: `{{task.canonical_status}}` /
  `{{task.canonical_priority}}` / `{{task.canonical_issue_type}}`. The
  `taskContext` header line stays verbatim-only
  (`Status: In QA · Type: Bug · Priority: Highest`).
- **BranchNamer** ([`branchNamer.ts:13-19`](../lib/engine/nodes/shared/branchNamer/branchNamer.ts)):
  regex → canonical set membership (`[STORY, FEATURE, TASK, EPIC].includes(type)`).
- **UI badges**: the regex tables are deleted; style lookups become
  `Record<CanonicalTaskStatus, TaskTone>`-style maps (design below). The live
  route validates `statusCategory` against the closed bucket set
  ([`route.ts:10-20`](../app/api/tasks/live/route.ts)).

## Advanced mapping editor (Settings → Integrations → Task)

Per instance card, a "Field mapping" editor (dialog or expandable panel):

- Three ordered rule lists: `[pattern input] → [canonical SelectField]`,
  add/remove/reorder, first-match-wins order.
- **Live preview**: paste any provider label → the resolved bucket and which
  rule matched (pure `resolveCanonical`, shared with the server).
- **"Unmapped labels" quick-add**: distinct labels currently resolving to
  `unknown`, derived client-side from the live feed — with one-click "add
  rule". Reflects the *active* instance only (the feed browses
  `active()` = first instance); for other instances the paste-preview still
  works. Shown as such in the UI.
- **Staleness note**: the live feed's 60 s TTL cache
  ([`liveTaskFeed.ts`](../lib/engine/tasks/liveTaskFeed/liveTaskFeed.ts))
  serves canonical values computed under the old rules until expiry or
  `?fresh=1`. Acceptable; surfaced in the editor's save toast.

## Badge design — "Soft pills"

Reference design: **[`docs/Soft pills.png`](Soft%20pills.png)**

![Soft pills badge design](Soft%20pills.png)

The design specs the visual system **per canonical value** — all three
categories include an `Unknown` state, matching the `unknown` bucket. Pill
recipe stays `TASK_BADGE_BASE`
([`components/tasks/constants/tasks.ts:22`](../components/tasks/constants/tasks.ts));
each family changes only its icon + tone source.

**Reconciliation with provider labels:** the design shows canonical labels
because it specs the *visual identity* (fill, icon family, tone). At runtime
the pill's **text is the provider label** ("In QA"), the **tint and icon come
from the canonical bucket** (`in_progress` → blue, half-filled circle), and
the **tooltip names the canonical bucket**. When a provider label is empty,
the canonical label is the fallback text.

### Status pills — tinted fills, leading circle-family icon

| Canonical | Fill / text | Icon (design intent → lucide candidate) |
| --- | --- | --- |
| `todo` | White bg, light grey border, grey text (outline variant — not tinted) | Grey outline circle → `Circle` |
| `in_progress` | Light blue bg, blue text → `info` tone | Half-filled circle → `CircleDot` |
| `in_review` | Light purple bg, purple text → `accent` tone | ¾-filled circle → closest stock glyph, else tiny custom SVG |
| `blocked` | Light red bg, red text → `danger` tone | Circle with minus → `CircleMinus` |
| `done` | Light green bg, green text → `success` tone | Circle with check → `CircleCheck` |
| `cancelled` | Light grey bg, grey text → `neutral` tone | Circle with X → `CircleX` |
| `unknown` | White bg, **dotted** grey border, grey text | Dotted circle → `CircleDashed` (already used in this repo) |

Today's leading dot (`size-1.5 rounded-full bg-current` in
[`StatusBadge.tsx`](../components/tasks/components/tasksView/components/cellRenderers/StatusBadge.tsx))
is replaced by the icon. The exact glyph for `in_progress`/`in_review` is an
implementation-time pick — the image is authoritative; a small custom SVG is
preferred over a wrong-looking stock icon.

### Priority chips — neutral chip, signal-bar icon

All priority pills: light grey bg (`neutral` tone), dark grey text. The signal
is a **5-bar meter** — a tiny `PriorityBars` presentational component (five
rounded 2-px bars; first *n* colored, rest `bg-zinc-300`), replacing today's
chevron icons. The bar count equals `TASK_PRIORITY_RANK`, so the visual meter
and the sort order can never disagree:

| Canonical | Bars |
| --- | --- |
| `lowest` | 1 blue (`bg-info`), 4 grey |
| `low` | 2 blue, 3 grey |
| `medium` | 3 orange (`bg-warning`), 2 grey |
| `high` | 4 red (`bg-danger`), 1 grey |
| `highest` | 5 red |
| `unknown` | 5 grey |

(Stock lucide `Signal*` icons are single-color — the multi-color meter is why
this is a small custom component rather than an icon import.)

### Issue-type tags — light-tinted chip, solid tone tile

Each tag: light-tinted background + tone-colored text, with a small
**solid-tone rounded-square tile** carrying a white glyph:

| Canonical | Tile / glyph | Chip tone |
| --- | --- | --- |
| `bug` | Red tile, white bug dot → `Bug` (in repo today) | `danger` |
| `feature` | Green tile, white plus → `Plus` | `success` |
| `story` | Blue tile, white bookmark → `Bookmark` | `info` |
| `task` | Dark grey tile, white check → `SquareCheckBig` (in repo today) | `neutral` |
| `epic` | Purple tile, white lightning → `Zap` | `accent` |
| `subtask` | Teal tile, two white squares → `LayoutGrid` / `Boxes` | **new `teal` tone** |
| `unknown` | Dark grey tile, white question mark → `CircleHelp` | `neutral` |

### Token notes

- Tones map onto the existing `TASK_TONES` palette
  ([`tasks.ts:26-40`](../components/tasks/constants/tasks.ts)) — semantic
  tokens where they exist (`info`, `success`, `warning`, `danger`, `accent`,
  `neutral`).
- The palette gains **one member: `teal`** (`subtask`), e.g.
  `bg-teal-500/10 text-teal-600`. Everything else reuses existing tokens.
- `todo` and `unknown` status pills are **outline** variants (white bg +
  border) rather than tints — distinguishable in the lookup table as a
  `variant: 'outline' | 'dashed'` discriminator alongside the tone.

## Delivery order

Each PR passes the §0 Definition of Done (`npm run check`, focused diff,
tests for new services/mappers, loading/error/empty states for new UI).

| PR | Contents | Schema? |
| --- | --- | --- |
| **1. Foundation** | `constants/taskCanonical.ts`, `modules/taskMapping/*`, default Jira rules, `TaskFieldMapping` service + unit tests | No |
| **2. Schema + provider** | Task canonical columns + `CASE` backfill (additive), `jira_instances.field_mappings`, `rows.ts`, `LiveTask`/`Task` shapes, jira.ts, `{{task.canonical_*}}` vars, BranchNamer, seed scripts, instance mapping API + tests | **Yes — gated on explicit approval** |
| **3. UI switch** | Soft-pill lookups (design above), filter buckets + route validation, delete regex tables, fixture updates | No |
| **4. Mapping editor** | Per-instance editor with preview & unmapped-labels quick-add, mutation hook with loading/error states, tests | No |
| **5. Polish (optional)** | Priority-rank sorting, group-by canonical status, `/regex/` pattern syntax, PG enum tightening once vocabularies stabilize | Later |

## Risks & cautions

- **Migration is purely additive** — no renames; the `status` / `priority` /
  `issue_type` columns and every `{{task.*}}` var keep their exact meaning, so
  there is no template or consumer churn to call out in PR descriptions.
- **Naming discipline is the main regression risk** — plain fields stay
  verbatim in every layer; a consumer accidentally treating `status` as a
  canonical value would misclassify silently. The `CanonicalTask*` union types
  guard this: a plain string doesn't assign where a canonical value is
  expected.
- **User rules don't re-backfill old rows** — the SQL `CASE` bridge covers the
  standard vocabulary; the next build re-materializes with live rules. Rows
  are few; acceptable.
- **60 s feed cache** serves canonical values computed under previous rules
  after an edit — expiry or `?fresh=1` corrects it.
- **Canonical columns are strings, not enums** — the boundary Zod validator
  is the enforcement; converting to PG enums later is additive, the reverse
  is not (AGENTS §1 sticky-value caution).
- **No instance linkage on `tasks` rows** — mapping correctness relies on
  fetch-time resolution; fine for reads, flagged for the write-back future.

## Related

- [`docs/architecture/task-providers.md`](architecture/task-providers.md) —
  the provider port, registry, live feed and instance registry this plan
  builds on.
- [`docs/coding-patterns.md`](coding-patterns.md) — §3.5 persistence recipe
  (schema-change coordination), §3.10 constants table, §4.5
  loading/error/empty.
