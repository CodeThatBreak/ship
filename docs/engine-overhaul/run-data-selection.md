# Run-data selection — per-node delivery of run-data blocks

Status: **implemented (PR 1)** — the `mr.baseRef` var, the per-kind id constants, the
`PromptBlock.id/notice/gate` markers, the config-aware `assemblePrompt` (exclusion drop +
notices→warnings + gate eval), the `excluded_data_blocks` config knob on plan/pipeline/review/
resolve, the UI id/omitted rendering and the §7 arch/snapshot tests landed in this checkout.
The anchors were re-verified against this checkout; the generic opt-out shape (D1), the
notice-not-copy posture (D4), the all-kinds scope (D6) and the base-ref var (D8) are settled by
review. PR 2 items (the `summary` delivery, new-family adoption) remain optional/deferred.

Design decisions (§9):

- **A generic opt-out mechanism on every registry-template kind**: one config key per kind
  (`excluded_data_blocks`) lists the data-block ids to omit; **every data block of every
  registry template is marked excludable** with a stable `id` and a mandatory `notice`.
  Absent/empty list = today's behavior (modulo one documented review-contract reword, §3.3).
- **No engine-authored replacement copy.** Excluding a block is pure removal as far as the
  model is concerned; the guidance is a **UI alert colocated with the data** — each data-block
  row in the Prompt tab carries the checkbox (include/omit) and, when omitted, the block's
  authored `notice` right beneath it; the notice also rides the existing preview-warnings
  channel. What the excluded state looks like to the model is the developer's to author in the
  body (D4).
- **The gate is declarative on the block**, evaluated at assembly time from node config (plus
  a derived per-block state) passed into `assemblePrompt` — the prompt-mechanism §3.4 block
  factory idea in its UI-renderable form. No v1 family authors gated copy; the mechanism stays
  available for one that later wants authored replacement instructions.
- **The host fetches do not change.** The engine fetches what it fetches today — `changes`,
  CI logs, MR comments — in every exclusion state; only the prompt's delivery changes. The
  finalize/posting paths depend on it, and the excluded block's var must still resolve for
  body relocation (§3.4).

Source material: the prompt-mechanism overhaul as implemented
(`docs/engine-overhaul/prompt-mechanism.md` P1–P3), the registry templates
(`lib/engine/prompts/promptDefaults.ts`, `lib/engine/nodes/kinds/pipeline/promptTemplate.ts`,
`lib/engine/nodes/kinds/resolve/promptTemplate.ts`), the assembly path
(`lib/engine/prompts/promptLibrary/promptLibrary.ts`) and the run-block seam
(`lib/engine/nodes/shared/promptBlocks.ts`). Every claim below is verified against code anchors
in this checkout.

---

## 1. Problem

Run-data blocks are authored statically in each template's `internalBlocks` and are
**unconditionally re-appended** on every assembly path — default body, custom `prompt_body`
(Path 2), and refine turns alike. The user can edit the body but cannot choose *which* live run
data reaches the model, or *how* it reaches it.

The motivating case is review. Today the review node fetches the full MR diff at run time and
injects it wholesale into the prompt:

```193:194:lib/engine/prompts/promptDefaults.ts
      { kind: 'data', text: `{{task.context}}` },
      { kind: 'data', text: `Diff:\n{{mr.diff}}` },
```

That is one legitimate review style: deterministic, capped (`REVIEW_DIFF_CAP`), fenced as
untrusted data, cheap in tool spend. But it is not the only legitimate style. The review agent
runs in agent mode against the MR branch (`startingRef: mrBranch`, `reviewNode.ts:198-200`) with
repo access — it is capable of deriving the diff itself from the repository, and for some
users/tasks that is preferable (it can inspect surrounding context, decide which files deserve
deep reads, and is not bounded by the diff cap — at the cost of nondeterministic coverage and
more tool spend).

The problem is kind-agnostic: pipeline_fix re-appends `Failed job logs:\n{{ci.logs}}`
(`pipeline/promptTemplate.ts:46`), resolve re-appends
`Open merge-request comments:\n{{mr.comments}}` and `{{run.setupNote}}`
(`resolve/promptTemplate.ts:55-59`), plan re-appends `{{plan.context}}`
(`promptDefaults.ts:81`) — all unconditional, all invisible to configuration.

There is no way to choose today:

- A custom `prompt_body` does not help — Path 2 re-attaches the internal blocks *including* the
  data blocks (prompt-mechanism.md §10-D2 only re-attaches `dev.message` additively; it never
  removes blocks).
- The verbatim path (`promptIsBody: false`, `reviewNode.ts:187-193`) drops *all* blocks — including
  the output contract the engine must parse. Flagged as ⚠ R7 in prompt-mechanism §11.4; it is
  an escape hatch, not a selection mechanism.

The target: the node's config selects the **delivery** of each data block — include it as a
block, or suppress it and own the consequences in the body — the assembly honors it, the UI
alerts the developer to what the exclusion means, and the preview shows exactly what will be
sent. Selection is per data block, scoped to the owning kind, with today's behavior as the
default — never a new global "contract" abstraction.

---

## 2. What exists today (verified)

The prompt-mechanism overhaul (P1–P3) built most of the plumbing this design rides on:

- **First-class run-data vars.** Every run-data slot is a registry entry with exactly one
  provider — `mr.diff`, `mr.comments`, `ci.logs`, … (`vars/promptVars.ts`). Node context
  builders produce one `PromptVars` object keyed by canonical name, shared by run and preview
  (`reviewPromptContext.ts:29-39`, prompt-mechanism §3.3).
- **Run-data visibility in the editor.** `templateParts` ships `dataBlocks` (the unrendered
  run-data texts) and `variableDefs` through `/api/contracts`
  (`promptLibrary.ts:185-211`); the Prompt tab renders them (P3 record, prompt-mechanism §9).
  The user can already *see* `Diff: {{mr.diff}}` — they just cannot turn it off.
- **Empty blocks already drop.** Assembly filters blocks that render empty
  (`promptLibrary.ts:137`: `this.internalBlocks(nodeKey, vars).filter(b => b.text)`). This is a
  natural gate primitive — but implicit and unused: `Diff:\n{{mr.diff}}` with an empty diff
  renders `"Diff:"`, which is non-empty, so the block survives with a dangling header.
- **The run-block seam.** `appendRunBlock` (`nodes/shared/promptBlocks.ts:15-17`,
  normalized through `PromptLibrary.normalizeBlock`) is the one seam run-time blocks ride in
  (agent tools block, build setup advisory). P2's "single assembly" implemented the doc's
  §3.4 dynamic-block idea as this seam rather than in-template factories.
- **The engine already fetches the data regardless of the prompt.** `reviewNode.ts:159` calls
  `host.getChanges` before any prompt work; the result feeds `finalize`'s inline-comment
  context (`reviewNode.ts:294-297`: `diffRefs` + `changes.changes`) and the MR-state gate
  (`reviewNode.ts:148-155`). The prompt injection is a *consumer* of data the run needs anyway.
- **A defensive config-array read already exists.** `mcpSourcesOf` reads the MCP sources knob
  with unknown values bowing out ("never throw a run down", `nodeConfig.ts:32-39`) — the exact
  pattern `excludedDataBlocksOf` reuses. (That knob's `type: 'multi'` checkbox-group field,
  `nodeConfig.ts:14-27`, also exists — this design ends up not needing it; see D9.)
- **The prompt section already writes companion config keys.** `PromptSectionField`'s save
  path carries `extra` config keys alongside the body
  (`PromptSectionField.tsx:67`: `onBodyChange: (v: unknown, extra?: Record<string, unknown>) =>
  void`), its data-block rows already render id/omitted-state/notice from the block shape
  (`PromptSectionField.tsx:115-142`), and `components/ui/checkbox.tsx` is the shadcn
  primitive — the row control is one prop and one primitive away, not a new save path.
- **A user-facing warnings channel already exists.** `assemblePrompt` returns `warnings`
  (unregistered body tokens ride it today), and the P3 UI consumes them: the preview payload
  carries them and the chat composer's "Prompt check" banner renders them non-blockingly
  (prompt-mechanism §9, P3 record). This is the alert surface the exclusion `notice` rides —
  zero new UI machinery.

---

## 3. Target design

One idea carries the design: **a data block marked with a stable id renders only when its
node's config does not exclude it — and exclusion is *loud to the developer, silent to the
model*: the block's authored `notice` alerts through the existing preview-warnings channel,
and what the excluded prompt looks like is the developer's to author in the body. The assembly
owns the drop; the templates own the ids and notices.**

### 3.1 The knob — a generic exclusion list on every kind

One config key, same name on every kind that has data blocks, following the existing config-knob
pattern (`prompt_body`, `max_comments`, `comment_style` — `reviewNode.ts:78-99`):

```ts
excluded_data_blocks: z.array(z.enum(<kind's data-block ids>)).default([]),
```

- Absent or empty (default) — today's behavior: every authored block rides.
- Non-empty — each listed id's data block is suppressed from the assembly, and the block's
  `notice` (§3.2) is emitted to the assembly's `warnings` so the editor surfaces what that
  means.

Why one generic key and not a per-block knob per family (`diff_in_prompt`, `include_ci_logs`,
…): N keys per kind means N configFields, N schema enums, and N chances for the schema and the
template to drift — while one key plus template-authored ids gives a single vocabulary whose
single source of truth is the template itself. Every family reads the same UI widget and the
same alert channel; nothing per-family is invented.

Why **all** data blocks and not a curated subset: with the notice posture, curation moves from
*which blocks may be excluded* to *whether every exclusion is informed*. Two properties make
"all blocks" safe as the default posture:

- **The relocation property.** Every excluded block's data can be re-provided in the body —
  user bodies resolve registry refs (`promptLibrary.ts:80-95`) — so a developer can always
  relocate a block's content into their own framing (exclude `diff`, write
  `Security review only:\n{{mr.diff}}` in the body). "Coverable" is the default state for any
  exclusion; the notice names the var to reference.
- **Informed choice, enforced.** Every id'd block carries a **mandatory `notice`** stating what
  the agent can and cannot self-serve — pinned by arch test (§7). For blocks the agent cannot
  self-serve (`ci.logs` — no CI access; `mr.comments` — no way to read MR discussions), the
  notice says exactly that, so excluding them is a deliberate act, never a silent-garbage
  surprise. The old "hold `ci.logs` back" position is superseded: the guardrail is the notice
  plus the preview, not the absence of the option.

The ids are template-scoped and stable — the `TASK_PROMPT_VAR_NAMES` shape: one named constants
file next to each kind (`nodes/kinds/<kind>/constants/dataBlocks.ts`) exports the list, and both
the template author and the kind's `configSchema` (the enum) import it, so the two sides cannot
drift. Like schema enum values, ids are sticky once stored configs reference them.

The control renders **in the Prompt tab, on the data-block row itself** — the checkbox sits
next to the block it governs, exactly where the data is shown (D9): checked = riding, unchecked
= omitted; an omitted row keeps rendering, flips its badge to "omitted for this node" and shows
its notice beneath. No settings-panel field — the knob is discovered where the block is read.
Toggling writes `excluded_data_blocks` through the prompt section's existing save path, which
already carries companion config keys alongside the body (`PromptSectionField.tsx:67`). Kinds
whose templates carry no data blocks (`build`, and the refine-only templates) declare no key and
render no rows. Because it is an ordinary config key it also rides the existing config plumbing
for flow templates — a template YAML can pre-exclude blocks per node.

### 3.2 The mechanism

`PromptBlock` gains an optional stable id (the excludable marker, data blocks only), an optional
user-facing notice (the exclusion alert), and an optional declarative gate; `assemblePrompt`
gains the config all three are evaluated against:

```ts
// promptDefaults.ts — PromptBlock
export interface PromptBlock {
  kind: 'rules' | 'contract' | 'data';
  text: string;
  /** Stable block id — marks a data block as user-excludable (opts it into `excluded_data_blocks`). */
  id?: string;
  /** Developer-facing alert, emitted to assembly.warnings when this block is excluded — never prompt text. */
  notice?: string;
  /** Render only when config/derived state matches — e.g. 'data.diff=false' (for families that later author replacement copy). */
  gate?: string;
}
```

```ts
// promptLibrary.ts — assemblePrompt signature
assemblePrompt(
  nodeKey: string,
  vars: PromptVars,
  opts?: { body?: string | null; config?: Record<string, unknown> },
): PromptAssembly
```

- The exclusion list is read defensively at run time (`excludedDataBlocksOf(cfg, allowedIds)`,
  the `mcpSourcesOf` precedent — `nodeConfig.ts:32-39`: unknown values bow out, never throw a
  run down) while the config *write* path validates against the kind's `configSchema` enum, so
  a typo is loud at write and harmless at run.
- Assembly derives a per-template block-state view — `data.<id>: boolean` (`true` = the block
  is riding) — and drops excludable data blocks whose id is excluded **before rendering**,
  evaluated in `internalBlocks()` ahead of `renderStrict`, upstream of the existing post-render
  empty filter (`filter(b => b.text)`, `promptLibrary.ts:137`). A dropped block's vars are
  never touched, and its `notice` joins `warnings` — an editor/preview surface only; runs
  record the prompt, not the warnings.
- The gate stays a declarative `key=value` string, not an arbitrary predicate: templates stay
  data-like, `templateParts` can surface gates to the UI, and the arch tests can validate every
  gate key — it must be either a key of the kind's `configSchema` or a `data.<id>` of that
  template's id'd blocks (a gate naming anything else is a build-time failure — AGENTS §5,
  prefer failing lint over prose). No v1 family authors a gate (D4); the mechanism ships so a
  family that later wants engine-authored replacement copy expresses it as an ordinary gated
  block.
- Exclusion, notices and gates apply on **every** assembly path that renders blocks: the
  default body, a custom `prompt_body` (Path 2), and refine/retry re-assemblies. Only the
  verbatim path (Path 1) is untouched — it renders no blocks at all, by definition
  (prompt-mechanism §11.4).

### 3.3 The templates under the design — every registry kind

The verified data-block inventory (`DEFAULT_PROMPT_TEMPLATES`: seven templates, four kinds carry
data blocks — plan, pipeline, review, resolve):

| kind (template) | data block | id | notice core (what exclusion means) |
| --- | --- | --- | --- |
| plan (`plan`) | `{{plan.context}}` (`promptDefaults.ts:81`) | `planContext` | the planner loses current-checklist visibility (including hand edits); the body's `{{task.context}}` still rides — relocate via `{{plan.context}}` |
| pipeline (`pipeline_fix`) | `Failed job logs:\n{{ci.logs}}` (`pipeline/promptTemplate.ts:46`) | `ciLogs` | the agent has **no CI access** — it cannot fetch the failed logs; provide them in the body (`{{ci.logs}}`) or it diagnoses blind |
| review (`review`) | `{{task.context}}` (`promptDefaults.ts:193`) | `taskContext` | the agent sees only the task key/type from the body — provide the description in the body if the review needs it |
| review (`review`) | `Diff:\n{{mr.diff}}` (`promptDefaults.ts:194`) | `diff` | the full treatment below (§3.3.1) |
| resolve (`resolve`) | `Open merge-request comments:\n{{mr.comments}}` (`resolve/promptTemplate.ts:55`) | `mrComments` | the agent cannot read MR discussions; provide them in the body (`{{mr.comments}}`) or the run is a developer-instruction run |
| resolve (`resolve`) | `{{run.setupNote}}` (`resolve/promptTemplate.ts:59`) | `setupNote` | a run-time warning (worktree deps setup failure + self-repair), present only when it happened — excluding hides a diagnostic from the model; the harness still ensures the worktree |

`plan_refine`, `build` and `build_refine` carry **no data blocks** (`internalBlocks` =
contract-only or empty) — nothing to exclude, no key, no field. The declarative agent kind is
out of scope: its prompts are config-authored (`composeAgentPrompt`), not registry templates.

**State-dependent claim audit** — the rule this design adds for all kinds: *engine-authored
text must stay true in every exclusion state.* Verified per family:

- **review needs one reword** (§3.3.1): its contract opens with `Review the diff below.`
  (`promptDefaults.ts:184`) — false the moment `diff` is excluded.
- **resolve needs zero changes**: its contract already defines the no-comments case —
  `when no comments are listed below (developer-instruction run), return "decisions": []`
  (`resolve/promptTemplate.ts:29`). Excluding `mrComments` makes that documented branch the
  norm, not the exception.
- **plan and pipeline_fix need zero changes**: plan's rules are output-format-only and its
  contract is the schema directive; pipeline_fix's rules reference the failure identity via
  vars inside the rules block itself — `The CI/CD pipeline #{{ci.pipelineId}} failed on branch
  {{run.branch}}` (`pipeline/promptTemplate.ts:31-32`) — true whether or not the logs are
  attached. Neither references "below".

#### 3.3.1 The review template (the motivating case)

```ts
internalBlocks: [
  {
    kind: 'contract',
    text: [
      // reworded from "Review the diff below." — one sentence, state-neutral, the ONLY
      // deliberate byte change in any template (see the note below)
      `Review the merge request's changes.`,
      `Only flag genuine issues (bugs, correctness, security, meaningful maintainability). If none, return [].`,
      ``,
      AgentOutputError.directive(REVIEW_COMMENTS_JSON_SCHEMA, 'array'),
    ].join('\n'),
  },
  {
    kind: 'data',
    id: 'taskContext',
    text: `{{task.context}}`,
    notice: `The task context is omitted — the agent sees only the task key/type from the body. Provide the description in the body if the review needs it.`,
  },
  {
    kind: 'data',
    id: 'diff',
    text: `Diff:\n{{mr.diff}}`,
    notice: [
      `The MR diff is omitted from this prompt.`,
      `The agent can derive the changed files from the repository (it runs on the MR branch) —`,
      `if you want that, say so in the body and tell it to diff against {{mr.baseRef}}.`,
      `Inline comments are validated against the host's diff positions: positions computed`,
      `against a different base fail the node.`,
    ].join(' '),
  },
],
```

Notes:

- **Why the contract reword is not optional.** "Review the diff below." is engine-authored
  locked text; with the diff excluded and no replacement copy, the engine's own contract would
  make a false claim about the prompt — a self-contradiction the model reads as authoritative.
  That is not developer responsibility; the sentence is reworded once to be true in every
  state. It is the single deliberate byte change in the whole design (called out in RD1/§8);
  the rest is byte-additive. Gating or splitting the contract block was rejected: a gate needs
  the sentence in its own block (the block join adds a blank line — a byte change anyway, plus
  duplicated contract text), so the reword is the minimal honest fix. The §3.3 audit extends
  the rule to every family: reword state-dependent claims at curation time, once, state-neutral.
- **The notice is developer-facing, never model-facing.** It rides `assembly.warnings` (the
  P3 "Prompt check" banner + the preview payload) and the checkbox option description. It
  exists to hand the developer the facts they now own: where the data can come from, and what
  the posting pipeline validates.
- **`mr.baseRef` becomes a normal popover var** (`ports/gitHost/types/gitHost.ts:33`:
  `changeRequest.targetBranch`, which the run already fetches at `reviewNode.ts:151`). The
  excluded-state developer cannot take responsibility for base-correct positions without it —
  the agent has no host-metadata tool, and MRs can target non-default branches
  (`mrTargetResolver.ts:62-63`), so "diff against the base" is unguessable. It follows the
  `run.mode` precedent: registered, declared in the review template's `variables`, referenced by
  no template text, offered in the popover for custom bodies (prompt-mechanism §9, P2 known
  gaps — the arch-test exception is the same one).
- **What exclusion no longer carries (accepted, D4):** no engine copy tells the *model* it has
  repo access, which base to diff against, or that it should state coverage. With the default
  body and the diff excluded, the model sees body + contract + task context and nothing else —
  a confused agent asks through the reply envelope (the durable input-wait hold,
  agent-converse-input-wait §3.3) rather than guessing, and the developer's body is the lever
  for shaping it. This is the settled posture: **responsibility for the excluded prompt's
  quality is the developer's; the engine's job is to make the exclusion loud (notice + preview)
  and keep its own text and output contract true (§3.3 audit, D3).**

### 3.4 What does NOT change

- **The fetches — in every kind.** The engine fetches what it fetches today in every exclusion
  state: review's `getChangeRequest`/`getChanges` (finalize's inline positions and the MR-state
  gate depend on them — `reviewNode.ts:148-159`), the pipeline's failed-job logs, resolve's MR
  comments. Two reasons: the finalize paths that need host data get it regardless of prompt
  delivery, and **the relocation property requires the var to resolve** — a developer who
  excludes a block and references its var in the body must get the real data, so skipping the
  fetch on exclusion would silently break body relocation. Exclusion changes prompt delivery
  only, never what the engine fetches or verifies.
- **The caps and fences while included.** `untrustedData` + `REVIEW_DIFF_CAP` + the truncation
  log event (`reviewNode.ts:165-170`) are included-state behavior and stay untouched. Excluded,
  the block's cap/fence ride nothing — tool spend or body-provided data replaces them; that is
  the exclusion's stated trade (§8).
- **The posting contracts and `retryBudget`s.** Output schemas, posting ledgers, the
  `max_comments` / `comment_style` knobs, and recovery are all exclusion-independent. The
  declarative `publish_review_comments` effect verb is equally independent — it re-fetches its
  own posting context (`publishReviewComments.ts`) and never reads prompt delivery.
- **`dev.message` / D2 re-attach.** Orthogonal machinery; untouched.
- **Run-block seam blocks.** The agent tools block and the build setup advisory ride
  `appendRunBlock` outside the template (`agentRunNode.ts:299`, `buildNode.ts:265`) — they are
  engine-operative, not user data, and are not excludable. Inline run vars inside rules text
  (`{{run.checkoutNote}}` in pipeline's rules) are not blocks either.

### 3.5 Preview and the editor

- `previewReviewPrompt` (and the other kinds' preview paths) pass the node config through: with
  blocks included, previews exactly as today (empty run-data slots — run data is fetched at
  run time); with a block excluded, previews with that block absent, its notice in the
  payload's `warnings`, and — for review — the contract's reworded first line. Preview == run
  holds per **identical vars** by construction, because the exclusion is evaluated inside
  `assemblePrompt` on both paths (I7); as today, preview run-data slots render empty
  (`reviewPromptContext.ts:49`), so `final` parity with a live run is byte-equal modulo
  run-data values — the same rule as every other run-data block.
- `templateParts` upgrades `dataBlocks` from `string[]` to the block shape with id + notice
  metadata (`{ id?, notice?, text }`), and the Prompt tab renders it id-first: the block's id
  and its "omitted for this node" state (from the node's config) next to the text. The P3
  "run-data blocks visible" promise becomes opt-out-aware. The shape change touches every
  typed consumer in the same PR: `components/templateEditor/types.ts:116`,
  `promptSection.ts:27`, the `PromptSectionField` renderer, and the `promptTemplateParts.test.ts`
  pins.
- The control and the alert are colocated on the row: each id'd block's header carries the
  checkbox (`components/ui/checkbox.tsx`, the shadcn primitive) writing through the section's
  existing companion-key save (`PromptSectionField.tsx:67`); an omitted block renders its
  "omitted for this node" badge and its notice beneath the block text — the guidance lands
  exactly where the data is shown. The notice additionally rides `assembly.warnings` (the P3
  "Prompt check" composer banner + the preview payload) so first-turn runs alert too. No new
  save path, no new component beyond the primitive.

---

## 4. What we deliberately do NOT do

- **No raw registry-var picker.** The opt-out surface is the template's *authored data blocks*,
  never the whole variable registry: a checkbox over vars would conflate blocks (delivery) with
  vars (data), and offer exclusions with no authored notice behind them. The block is the unit;
  its notice is the contract with the developer.
- **No engine-authored replacement copy (D4).** The excluded state is the developer's to
  shape: the notice and preview make the exclusion loud, the body and the popover vars
  (`{{mr.diff}}`, `{{mr.baseRef}}`, `{{ci.logs}}`, `{{mr.comments}}`, …) carry the data. The
  gate mechanism ships so a family that later wants authored copy can express it — none does in
  v1.
- **(Almost) no registry change.** The registry *mechanism* is untouched — selection is a
  *delivery* concern of blocks, not a property of variables. The one exception is the new
  `mr.baseRef` (§3.3.1): one def, one provider, a normal popover var. "One provider per
  variable" stands.
- **No skip of the fetches when excluded.** See §3.4 — finalize depends on them, and body
  relocation requires the vars to resolve.
- **No declarative-agent coverage.** The agent kind's prompts are config-authored, not
  registry templates — the mechanism has no blocks to gate there. If it ever wants per-section
  opt-out, that is a new design.
- **No third "summary" mode in v1.** A file-list/stats variant is attractive for large MRs but
  muddies the one-provider-per-var invariant (the summary text would need its own var, e.g.
  `mr.diffStats`, with its own provider). Deferred (§6) — it would be a separate excludable
  block or delivery, not a value of this one.
- **No `schema.prisma` change.** The knob is a node-config key validated by each kind's
  `configSchema`; the existing config validators cover it.
- **No migration.** Absent knob = empty list = today's behavior (modulo the documented review
  contract reword); stored configs keep working unchanged.

---

## 5. Case matrix

| # | Scenario | Target behavior |
| --- | --- | --- |
| RD1 | Default run, no config (`excluded_data_blocks` absent/empty) — any kind | byte-identical to today's assembled prompt, modulo review's one documented contract reword — the strongest guarantee the mechanism is additive otherwise (per-template snapshots re-pinned in the same PR) |
| RD2 | review excludes `'diff'`, default body | diff block suppressed, no engine replacement copy; the notice rides the preview/composer warnings; the model-facing shape is body + contract + task context — a confused agent asks via the reply envelope (input-wait) rather than guessing |
| RD3 | review excludes `'diff'` + custom `prompt_body` (Path 2) | same suppression — exclusions apply to custom bodies; D2 `dev.message` re-attach composes unchanged; the body is the developer's lever for the excluded state |
| RD4 | Verbatim override (`promptIsBody: false`) | unchanged — no blocks at all; prompt-mechanism §11.4 caveat inherited |
| RD5 | Preview per state | included: empty run-data slots (as today); excluded: block absent, notice in `warnings`, review's reworded contract line; `final` parity with a live run is same-vars (I7) — run-data values differ by design |
| RD6 | Refine turn (instructions as `dev.message`) | refine turns re-run through `run()` with current config (`agentRunNode.ts:197-203`); the exclusion rides config, suppression identical on the re-assembly |
| RD7 | Retry after unparseable output | review is in the prompt-rebuild set (`retryPromptRebuild.ts:16-21`): the retry strips recorded prompts and re-runs with **current** config (`flowRetryService.ts:79`) — the same exclusions apply |
| RD8 | Included, host diff truncated | unchanged: cap bites, one truncation log event, `truncatedNote` prepended |
| RD9 | review excludes `'diff'`, agent reports file/line | posting path unchanged — positions validated against host `diffRefs`/`changes` fetched independently of the exclusion; a path outside the host diff throws (`integrations/gitlab/gitHost.ts:214-224`) and fails the node; an in-range-but-wrong line posts misplaced (§8) |
| RD10 | Editor, Prompt tab — any kind | each id'd data-block row carries its checkbox (include/omit) writing `excluded_data_blocks` via the section's companion-key save; omitted rows show the "omitted for this node" badge + the notice beneath; the notices also ride the preview warnings — no settings-panel field |
| RD11 | Restart recovery mid-posting | exclusion-independent — recovery replays the posting path from the recorded agent result; the fetches it needs are re-issued (`reviewNode.ts:411-416`) |
| RD12 | Excluded + custom body referencing the block's var (e.g. review `'diff'` + `{{mr.diff}}`) | block suppressed AND the body renders the real data (user bodies resolve registry refs — `promptLibrary.ts:80-95`) — the developer chose to relocate the data, no double-inclusion; this is why the fetches stay (§3.4) |
| RD13 | Stored config carries an id the kind does not know (hand-edited YAML, template drift) | loud at write (the `configSchema` enum rejects it), harmless at run (`excludedDataBlocksOf` filters it, the `mcpSourcesOf` precedent — the block still rides) |
| RD14 | plan excludes `'planContext'` | block dropped; planner loses checklist/hand-edit visibility (notice says so); plan's rules/contract make no state-dependent claims — no reword needed |
| RD15 | pipeline_fix excludes `'ciLogs'` | block dropped; the agent has no CI access — the notice says provide logs in the body or it diagnoses blind; the rules block's failure identity rides vars, stays true — no reword needed |
| RD16 | resolve excludes `'mrComments'` / `'setupNote'` | comments: the contract's documented no-comments branch ("return `decisions: []`", `resolve/promptTemplate.ts:29`) becomes the norm — zero contract changes; setupNote: a run-time diagnostic is hidden from the model, the harness still ensures the worktree (notice says both) |

---

## 6. Phased delivery

### PR 1 — the exclusion mechanism + every registry kind

1. `promptVars.ts` — add the `mr.baseRef` def (§3.3.1, a normal popover var); declare it in the
   review template's `variables` (the `run.mode` precedent); `reviewPromptContext.ts` provides
   it from `changeRequest.targetBranch` (the run passes the fetched value; preview passes `''`,
   like every run-data slot).
2. Per-kind constants — `nodes/kinds/{plan,pipeline,review,resolve}/constants/dataBlocks.ts`
   each export their id list (§3.3's table); the template author and the kind's `configSchema`
   enum both import the same file.
3. `promptDefaults.ts` + the node-owned template files — `PromptBlock.id?` / `.notice?` /
   `.gate?`; mark every data block per §3.3's table with its notice; reword review's contract
   first sentence to the state-neutral form (the one deliberate byte change).
4. `promptLibrary.ts` — `assemblePrompt` accepts `opts.config`; the defensive exclusion read
   (`excludedDataBlocksOf`), derived `data.<id>` state, exclusion drop + notice-to-warnings +
   gate evaluation before rendering; `templateParts` ships `{ id?, notice?, text }` on
   `dataBlocks`.
5. Each kind's node def (`plan`, `pipeline`, `review`, `resolve`) — `excluded_data_blocks` in
   `configSchema` (the shared enum; no `configFields` entry — the Prompt tab row is the
   control's home, D9); run and preview pass config into assembly; the context builders stay
   the single vars sources.
6. UI — each id'd data-block row in the Prompt tab renders the checkbox (include/omit)
   writing through the section's companion-key save, the "omitted for this node" badge, and
   the notice beneath the block; notices also ride the preview warnings; the `dataBlocks`
   shape change lands with its consumers (`types.ts`, `promptSection.ts`, `PromptSectionField`,
   `promptTemplateParts.test.ts`).
7. Tests (§7). Docs: flip this doc's status header; prompt-mechanism §11 gains a pointer.

### PR 2 — optional, on demonstrated demand

- The `summary` delivery (`mr.diffStats` var + provider) for large-MR prompt economy — as its
  own excludable block/delivery.
- New registry-template families adopt with zero mechanism work: give the block an id, export
  the constants list, add the config key + `multi` field, author the notice — and run the
  §3.3 state-dependent claim audit before marking. Families that want engine-authored
  replacement copy author gated blocks on the same derived state.

---

## 7. Test plan

- **Byte-parity snapshots (RD1):** every template's default (empty exclusion) assembled prompt
  is pinned against the pre-change output; review's is the only one with an accepted diff (the
  contract reword — one sentence) — the guarantee that the mechanism itself is additive.
- **Exclusion:** excluding an id drops its block, per kind, on the default body AND a custom
  body (RD2/RD3/RD14-16); excluded + a body referencing the block's var renders the real data
  (RD12); an unknown id is rejected by the config enum at write and defensively filtered at run
  (RD13).
- **Notices:** each excluded block's notice lands in `assembly.warnings` on the preview path
  (and the composer banner payload), never in `final`; the included state emits no notice.
- **Arch tests:** block ids unique within a template; every kind's `excluded_data_blocks` enum
  equals its template's id'd blocks (the shared constants files make this structural, the
  test pins it); **every id'd block carries a non-empty notice** (no silent ids); every `gate:`
  key is a `configSchema` key or a `data.<id>` of that template (no v1 family ships a gate —
  the test exercises synthetic ones).
- **Parity per state (RD5):** preview `final` == run prompt for both states given identical
  vars, default and custom bodies, per kind.
- **Posting independence (RD9):** existing posting/recovery tests pass unchanged with
  `excluded_data_blocks: ['diff']` — the finalize path never reads the exclusion.
- **Base ref:** the run provides `mr.baseRef` from `changeRequest.targetBranch`; preview passes
  it empty like every run-data slot; it is offered in the popover (not internal) and rides the
  declared-variables arch-test exception (`run.mode` precedent).
- **UI contract:** `templateParts` id/notice metadata renders in the Prompt tab; the block-row
  checkbox round-trips `excluded_data_blocks` through the companion-key save; internals
  excluded per the P3 rules.
- **Config:** schema defaults parse; the write path validates ids against each kind's enum.

No new raw SQL anywhere; the knob rides the existing config JSONB validation.

---

## 8. Risks

| Risk | Mitigation |
| --- | --- |
| An excluded run is unguided for the model (no repo-path copy, no base, no coverage ask) — the accepted D4 trade, now on every kind | the developer owns the body and has the levers: every notice states where the data can come from (review's suggests `{{mr.baseRef}}`); the preview shows the exact bytes before the run; a confused agent asks through the reply envelope (input-wait hold) rather than fabricating; included remains the default |
| A developer excludes data the agent cannot self-serve (`ciLogs` — no CI access; `mrComments` — no MR-discussion access) | informed choice, not silent garbage: the mandatory notice and the checkbox option description state the limitation in place; relocation via the block's var is always documented as the alternative |
| Excluded review misses files (nondeterministic coverage) | the user opted in; the notice states the coverage trade; included remains the default |
| Inline comments land on wrong lines (position drift between local diff and host diff refs) | two verified outcomes, neither silent: a path outside the host diff → `createInlineComment` throws (`integrations/gitlab/gitHost.ts:214-224`) → the node FAILS (existing catch, `retryBudget = 0` → manual retry); an in-range-but-wrong line posts silently misplaced. Only comments *missing* file/line degrade to a general note. The review notice tells the developer positions validate against the host diff and points at `{{mr.baseRef}}`; positions validate against host data the engine fetched independently — flagged, not new |
| Prompt-behavior drift from the contract reword | the single deliberate byte change (one review sentence, all states, §3.3.1), called out here and pinned by the RD1 snapshots; the state-dependent claim audit is run per family before marking blocks, so no other template text changes in any state |
| Notice rot — a notice stops matching what the mechanism/exclusion actually does | notices are short factual statements shipped with the template and reviewed per family; the arch test enforces presence (no silent ids), template review enforces accuracy |
| Unbounded tool spend replaces caps/fences when blocks are excluded | accepted trade of the state; the run's usage reporting stays the visibility mechanism |
| `dataBlocks` contract change breaks the editor | the shape change ships with all its UI consumers in the same PR: `components/templateEditor/types.ts:116`, `promptSection.ts:27`, the `PromptSectionField` renderer; `promptTemplateParts.test.ts` re-pinned with them |
| Id stickiness (removing an id referenced by stored configs is a compat break) | same stickiness as schema enum values, called out at authoring time (§3.1); the defensive run-time read keeps old configs running with the block included |

---

## 9. Decisions

| # | Question | Decision |
| --- | --- | --- |
| D1 | Selection granularity | **One generic opt-out per kind** — a single config key (`excluded_data_blocks`, default `[]` = today) holding the ids of data blocks to omit; **every data block of every registry template is excludable** via a stable `id` with a mandatory `notice`. Not a per-block knob vocabulary, not a raw registry-var picker. |
| D2 | Gate mechanism | **Declarative `key=value` gate on `PromptBlock`, evaluated in `assemblePrompt` against node config plus a derived `data.<id>` block state** — the prompt-mechanism §3.4 block-factory idea in its UI-renderable form; gate keys validated against the kind's `configSchema` and the template's own block ids by arch test. Ships from PR 1; no v1 family authors one. |
| D3 | Fetches when excluded | **Unchanged, every kind** — host/CI fetches run in every state: finalize paths need them, and body relocation requires the vars to resolve. Only prompt delivery changes. |
| D4 | Excluded-state guidance | **UI alert, not engine copy** — the block's authored `notice` rides the existing preview-warnings channel (P3 "Prompt check" banner + preview payload) and the checkbox option description; the model sees pure removal. What the excluded prompt looks like is the developer's to author in the body (the block's var is the relocation lever). The engine's own text stays true in every state (the §3.3 audit; review's one-sentence reword). |
| D5 | Third "summary" delivery | **Deferred** — needs its own var (`mr.diffStats`) + provider to respect one-provider-per-variable; it would be its own excludable block, not a value of this mechanism. |
| D6 | Scope of v1 | **All registry-template kinds: plan, pipeline_fix, review, resolve** (six data blocks, §3.3's table). `plan_refine`/`build`/`build_refine` carry no data blocks — no key, no field. The declarative agent kind is out of scope (config-authored prompts). New families adopt per §6 with the id + notice + claim audit, zero mechanism work. |
| D7 | Migration | **None** — absent knob parses to the empty default; stored configs unchanged (the review contract reword is the only byte difference and applies to all states equally). |
| D8 | Base-ref delivery | **`mr.baseRef` as a normal popover var** — one def, one provider (`changeRequest.targetBranch`, already fetched at `reviewNode.ts:151`), declared in the review template's variables, referenced by no template text (the `run.mode` precedent). The excluded-state developer cannot take responsibility for base-correct positions without it: the agent has no host-metadata tool and MRs can target non-default branches. The registry's mechanism is otherwise untouched. |
| D9 | UI surface | **The control lives on the data-block row in the Prompt tab** — a checkbox next to the block it governs (checked = riding), writing `excluded_data_blocks` through the prompt section's existing companion-key save (`PromptSectionField.tsx:67`); the "omitted" badge and notice render on the row, and the notice also rides the preview warnings. No config-panel field — the knob is discovered where the data is shown. |
