# Prompt mechanism — target design

Status: P1 + P2 + P3 implemented. P1 = registry + rename + builders + migration + dead-API
removal + docs. P2 = strict render (`PromptVarError`, assembly `warnings`), the registry arch
test, D2 re-attach, and single assembly. P3 = the editor UI (registry popover + lint, Variables
section, run-data visibility, reset-to-default, composer warning banner). Remaining: P4
(optional renderer unification). Variable names are lowerCamelCase after the family dot.
Source material: a full audit of the prompt system (`lib/engine/prompts/**`,
`lib/engine/nodes/kinds/**`, `components/templateEditor/**`, `app/api/flows/[id]/prompt*`).
Every claim below is verified against code anchors in this checkout.
Design decisions locked with the product owner:

- **Full variable rename** to a canonical dotted namespace (no half measures).
- **Stored user prompt bodies are migrated**, not aliased (AGENTS §4.6: no shims for legacy shapes).
- Implementation happens **phase by phase** after this doc is reviewed (§9).

---

## 1. What exists today (verified)

The good bones — keep them:

- **Three-part template split** (`promptDefaults.ts:11-39`): editable `userTemplate` body,
  locked `rules` blocks, locked `contract` blocks (schema-generated via
  `AgentOutputError.directive` — advertised schema can never drift from the validator),
  plus `data` blocks carrying live run data.
- **One assembly path**: `PromptLibrary.assemblePrompt` (`promptLibrary/promptLibrary.ts:86-105`)
  with `normalizeBlock` applied to body and blocks on both the preview and run paths —
  the "I7" byte-parity invariant.
- **Node-owned templates**: `resolve` and `pipeline_fix` live in their own kind folders and
  register into `DEFAULT_PROMPT_TEMPLATES`; `promptDefaults` is the registry, not the author.
- **Editing surface**: builder drawer Prompt tab (`PromptTab` → `PromptSectionField` →
  Tiptap `PromptEditor`) with locked rules rows, locked contract block, `@` variable popover.
- **Preview API**: `PromptPreview` (`lib/engine/prompts/promptPreview/promptPreview.ts`) serves
  both the per-node prefill and the last-run overlay with a `diverges` flag.

The problem is not the bones. It is everything bolted around them.

---

## 2. Findings

### F1 — Two incompatible variable universes

| Universe          | Renderer                                                                                        | Variable shape                                                                                               | Used by                             |
| ----------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| Library vars      | `PromptLibrary.render` (`promptLibrary.ts:50-52`) — flat `\{\{\w+\}\}`, missing → `""` silently | `ticket`, `ticket_key`, `dev_instructions`, `guidance`, …                                                    | the 7 built-in templates            |
| Flow-context vars | `TemplateRenderer` (`nodes/shared/templateRenderer.ts`) — dot paths + `{{secrets.*}}`           | `{{input.*}}`, `{{task.*}}`, `{{nodes.<key>.output.*}}`, `{{trigger.payload.*}}`, `{{flow.*}}`, `{{repo.*}}` | declarative agent / decision / http |

Same `{{...}}` syntax, different resolution semantics, different vocabularies — and both are
shown in the same editor (`PromptSectionField` renders both the built-in body and declarative
prompts). A user learns one grammar and it silently fails on the other surface.

### F2 — Same concept, different names (the headline inconsistency)

| Concept                 | Names in use                                                                                                                                     | Anchors                                                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Developer chat guidance | `instructions` (build, review) · `dev_instructions` (resolve) · `guidance` (pipeline schema + template) · `feedback` (plan_refine, build_refine) | `buildPromptAssembler.ts:64-67`, `reviewNode.ts:187-192`, `resolveNode.ts:232`, `gateFixRunner.ts:72-74`, `pipeline/schema.ts:14`, `planPrompt.ts:25`, `buildNode.ts:223` |
| The task                | opaque `ticket` block (plan, build) vs split `ticket_key` / `ticket_summary` / `ticket_prd` / `ticket_type` (review)                             | `flowContextHelper.ts:69-84`, `reviewNode.ts:196-201` — review's own comment calls them "legacy names, kept verbatim"                                                     |
| Wrap-up prefix copy     | `"Extra review focus from the developer: …"` / `"Developer guidance: …"` / `"Developer instructions: …"`                                         | three hand-written prefixes for the same idea                                                                                                                             |

### F3 — Correctness bugs the inconsistency already caused

1. **Review drops the developer's focus on body-edit runs.** Review's body is `{{instructions}}`
   (`promptDefaults.ts:168`); the internal blocks do not reference it. On the custom-body path
   (`reviewNode.ts:208`, `{ body: input.prompt }`) the body is replaced and `instructions`
   renders nowhere — silently lost.
2. **`@`-popover refs are dead in built-in bodies.** `assemblePrompt` renders only the default
   body (`promptLibrary.ts:98`); a saved `prompt_body` override is used verbatim, and the
   default render only matches `\w+`. `{{task.summary}}` typed into build's Prompt tab reaches
   the model as literal braces. The fallback tooltip promises the opposite
   (`PromptSectionField.tsx:97`: "refs resolve at run time"), and the live ref linter skips
   built-ins entirely (`useTemplateValidation.ts:138`).
3. **Double setup-advisory.** `BuildRunSupport.setupAdvisory` (`buildRunSupport.ts:65-69`) and
   `harness/agentRunner.ts:88-91` append the same sentence; the build path can receive it twice.
4. **Post-assembly concatenation bypasses the library.** Agent tools block
   (`agentRunNode.ts:187-194`), build-refine advisory (`buildNode.ts:232`). Result: for agent
   prompts the preview `final` (`agentPrompt.ts:191`) ≠ the run prompt; appended text skips
   normalization.
5. **Filled-but-unused / declared-but-unfilled.** Build passes `branch` and `mode` on every
   assembly (`buildPromptAssembler.ts:96/104/120`) but no template references them;
   `feedback` is declared on `plan` (`promptDefaults.ts:99`) but only `plan_refine` uses it;
   run-data slots (`diff`, `comments`, `logs`, …) render empty in preview by design but are
   indistinguishable from genuinely-missing vars.

### F4 — Dead code and stale docs

- `PromptLibrary.renderUserTemplate` (`promptLibrary.ts:60`), `internalSuffix` (`:114`) and
  `topLevelKeys` (`:24-28`) have zero call sites.
- The chat `PromptModal` was deleted (commit `acb664c6`), but `docs/architecture/resolve-node.md:159`
  and `docs/architecture/review-node.md:52,78` still instruct users to "Edit prompt opens
  PromptModal" and point at the deleted file.
- The per-template `variables: string[]` arrays ship to the UI through `/api/contracts`
  (`contractService.ts:27`) and are **never rendered** anywhere (`PromptSectionField` consumes
  only `body` / `engineRules` / `outputContract`). Same for the shipped `label` / `description`.
- `VarField.description` is computed in `components/templateEditor/variables/groupBuilders.ts`
  (collision and mapping provenance) and dropped by both `VariablePopup.tsx` and
  `VariablesPicker.tsx`.

### F5 — UX gaps

- No reset-to-default affordance on prompt bodies: any keystroke converts the prefilled
  built-in body into a full override (`PromptSectionField.tsx:72-78`); the only reset is
  select-all + delete (which writes `undefined` and drops the config key,
  `configFieldLogic.ts:99-106`) — undocumented.
- Run-data blocks (`Diff: {{diff}}`, `{{context}}`, `Open merge-request comments: …`) are not
  shown in the template editor (`templateParts` returns body/rules/contract only,
  `promptLibrary.ts:162-170`) — the user cannot see the full assembled prompt they are editing
  the top of.
- The same knob is labeled four ways: "Prompt" (agent), "Prompt body" (built-ins),
  `fix_prompt_body` (pipeline), "Prompt (how to make the decision)" (decision).

---

## 3. Target mechanism

One idea carries the design: **every prompt variable is a first-class declared object in a
canonical registry; templates reference them, nodes provide them, the UI renders them, and
arch tests enforce all three relationships.**

### 3.1 The variable registry — `lib/engine/prompts/vars/`

```ts
// lib/engine/prompts/vars/promptVarDef.ts
export interface PromptVarDef {
  /** Canonical dotted name, e.g. "task.context", "mr.diff", "dev.message". */
  name: string;
  /** Popover row title. */
  label: string;
  /** Popover row subtitle + hover: where the value comes from. */
  description: string;
  group: 'task' | 'mr' | 'run' | 'dev' | 'engine';
  /** Template assembly fails loudly (typed PromptVarError) when unresolvable. */
  required: boolean;
  /** Rendered only inside locked blocks (e.g. {{contract}}) — never offered in the popover. */
  internal: boolean;
  /** ONE provider per variable — every node reuses it; no per-node re-derivations. */
  resolve(ctx: PromptResolveCtx): string;
}
```

```ts
// lib/engine/prompts/vars/registry.ts
export const PROMPT_VARS: Record<string, PromptVarDef> = { ... };
export type PromptVars = Record<string, string>; // resolved, keyed by canonical name
```

Why a registry and not a naming-convention memo:

- The inconsistency class of bug becomes a **lint/arch-test failure**, not a code review catch
  (AGENTS §5: "prefer failing lint over prose").
- The UI surface (popover, Variables section, preview) renders from the same objects, so
  label/description/group stop being rot-prone parallel copies.
- Adding a node kind = declare its vars + register its template + one context builder. The
  popover, preview, validation and docs light up automatically. That is the scalability ask.

### 3.2 Naming spec — one namespace, aligned with the flow-context universe

The prefixes deliberately mirror the declarative grammar (`task.*`, `nodes.*`, …) so a user
learns **one** namespace across all surfaces. Flat names stay flat where they are single
blocks; the dot groups the family.

| Old                                                                          | New                                 | Notes                                                                                                                           |
| ---------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `ticket` (opaque block)                                                      | `task.context`                      | the fenced task block from `taskContext` — one provider                                                                         |
| `ticket_key`                                                                 | `task.key`                          |                                                                                                                                 |
| `ticket_summary`                                                             | `task.summary`                      |                                                                                                                                 |
| `ticket_prd`                                                                 | `task.context`                      | the PRD split was retired — the full description rides the fenced `task.context` block                                          |
| `ticket_type`                                                                | `task.type`                         |                                                                                                                                 |
| `instructions` (build)                                                       | `run.implementNote`                 | engine-computed (mode instructions + setup advisory) — NOT developer guidance; the developer's build input rides `build_refine` |
| `dev_instructions` (resolve)                                                 | `dev.message`                       |                                                                                                                                 |
| `guidance` (pipeline)                                                        | `dev.message`                       | also unifies the schema field vs template var split (F2)                                                                        |
| `feedback` (plan_refine, build_refine)                                       | `dev.message`                       |                                                                                                                                 |
| `instructions` prefix copy                                                   | owned by the `dev.message` provider | one wrap-up sentence, written once                                                                                              |
| `context` (plan)                                                             | `plan.context`                      | plan-family-specific assembly (task block + hand edits)                                                                         |
| `diff`                                                                       | `mr.diff`                           |                                                                                                                                 |
| `comments`                                                                   | `mr.comments`                       |                                                                                                                                 |
| `branch`                                                                     | `run.branch`                        | declared for `pipeline_fix`; build stops passing it (F3.5)                                                                      |
| `instructions` (pipeline fix rules — engine checkout note, NOT dev guidance) | `run.checkoutNote`                  | engine-computed local-mode checkout instruction from `fixInstructions.ts`                                                       |
| `mode`                                                                       | `run.mode`                          | build stops passing it unless a template references it                                                                          |
| `logs`                                                                       | `ci.logs`                           |                                                                                                                                 |
| `pipelineId`                                                                 | `ci.pipelineId`                     | lowerCamelCase inside a family                                                                                                  |
| `setup_note`                                                                 | `run.setupNote`                     | single author — see §3.4                                                                                                        |
| `contract`                                                                   | `engine.contract`                   | internal-only                                                                                                                   |
| `checklist`                                                                  | `plan.checklist`                    |                                                                                                                                 |
| `plan` (approved plan block)                                                 | `plan.approved`                     |                                                                                                                                 |

Rules:

- Families: `task.*` (from the task row), `mr.*` (from the git host / MR state), `ci.*`
  (pipeline host), `run.*` (engine-computed per run), `dev.*` (human input in this turn),
  `plan.*` (plan-family artifacts), `engine.*` (schema directives — internal).
- Variable names are lowerCamelCase after the family dot, or snake_case for multiword
  parts (`task.issue_type`, `task.repo_url`) — matching the declarative flow-context
  grammar and provider `contextFields`, so there is one namespace to learn; template keys
  stay snake_case. The naming test accepts both forms.
- The `task.*` family is the full vocabulary every built-in body offers: `task.context`,
  `task.key`, `task.summary`, `task.type` (the provider's UI label, from `taskLabel`),
  `task.description` (untrusted provider content — fenced and capped at
  `TASK_CONTEXT_CAP`), `task.status`, `task.priority`, `task.issue_type` (the ticket
  type from the task row) and `task.repo_url`. `task.parent_key` and `task.external_url`
  are intentionally out of scope.
- `dev.message` is the ONLY name for "what the developer typed this turn" — everywhere,
  including pipeline's chat field: `PipelineInput.guidance` is renamed to `message` in
  `pipeline/schema.ts` (DECIDED, §10-D1), so the chat payload field and the template variable
  share one name end to end.

### 3.3 Per-node context builders — replacing 12 ad-hoc ctx/extra objects

Each node kind gets one builder file next to its prompt assembler
(`docs/coding-patterns.md` §3.11 pattern: one file, shared by run and preview):

```ts
// lib/engine/nodes/kinds/build/buildPromptContext.ts
export function buildBuildPromptContext(ctx: FlowContext, input: BuildInput): PromptVars {
  return {
    'task.context': taskVars.context(ctx),
    'dev.message': devVars.message(input.instructions), // provider owns the prefix copy
    'plan.approved': buildVars.approvedPlan(ctx),
    'plan.checklist': buildVars.checklist(ctx.flow.id),
  };
}
```

Call sites collapse to one shape:

```ts
prompts.assemble(NODE_KEYS.BUILD, buildBuildPromptContext(ctx, input), { body: configBody });
```

The `ctx`/`extra` split disappears — a variable is either a declared var with a provider or it
does not exist. A call site passing an unregistered key is a type error (`PromptVars` keys are
the registry's key union).

### 3.4 Single assembly — no post-assembly mutation

- `PromptLibrary.assemblePrompt` gains **dynamic internal blocks**: a template may declare
  block _factories_ evaluated at assembly time, so the agent tools block
  (`agentToolsBlock`, `toolsPromptBlock.ts:19-46`) and the setup advisory become ordinary
  internal blocks on their templates/run paths instead of `\`${prompt}\n\n${block}\``
concatenation (`agentRunNode.ts:194`, `buildNode.ts:232`). Preview == run for agent prompts.
- The setup advisory gets **one author** (`run.setupNote` provider + the harness keeps only
  its worktree-ensuring role); the `agentRunner.ts:88-91` duplicate append is deleted.
- The review instructions-drop bug (F3.1) disappears structurally: `dev.message` renders in the
  template body by default, and a custom body that omits it gets the developer's typed guidance
  re-attached as a `dev` internal data block (DECIDED, §10-D2 — Path 2 only; the verbatim
  full-prompt override path stays as-is, the message is the body there). The re-attached block
  is an ordinary rendered block, so preview shows it — nothing is silent.

### 3.5 Strict render + validation

- `render` resolves only registered names. **Unknown `{{var}}` in any rendered text → lint
  error in the editor (underline + reason, reusing `invalidRefs`) and a warning line in the
  preview payload; unknown var in engine-authored template text → arch-test failure.**
- Missing _required_ var at run time → typed `PromptVarError` (extends the engine's typed
  error family), mapped to a node failure event — no silent `""`.
- New arch test (mirrors `tests/architecture/noRawSqlOutsideContainment.test.ts`):
  1. every `{{var}}` appearing in any template text is registered;
  2. every registered var is either referenced by some template text, declared in some template's `variables` list, or marked `internal`;
  3. every registered var has non-empty `label` and `description`;
  4. every call-site-provided key is a registry key (type-level: `PromptVars`);
  5. every `required` var has a provider that throws on absence.

### 3.6 Renderer unification (stretch, phase P4)

Long-term, `PromptLibrary.render` and `TemplateRenderer` should be one renderer with two
variable universes flattened into it (registry vars + flow-context paths). This is the largest
single piece of the design and is explicitly a later phase; until then the two renderers keep
their current owners, but **both** validate names against their own declared universe (the
flow-context universe is already validated by `useTemplateValidation` for declarative kinds —
extend it to run for built-ins once their bodies can legally carry flow-context refs, or stop
offering the popover for built-in bodies — see §3.7).

### 3.7 UI to match

- **Popover rows render label + description** (both popovers: `VariablePopup`, `VariablesPicker`,
  and `PathAutocomplete` which also drops descriptions).
- **One menu for all bodies**: the built-in bodies' popover offers the registry vars
  (label + description + insert text `{{task.context}}`) — for every node, including the
  full `task.*` vocabulary (`TASK_PROMPT_VAR_NAMES`) so `@` in any built-in prompt shows
  every task field; the declarative bodies' popover keeps the flow-context groups. Same
  interaction, correctly-scoped contents — and the tooltip text ("refs resolve at run
  time") becomes true per surface or is removed.
- **Variables section** in the Prompt tab renders the shipped variable list (name, label,
  description) — the arrays already travel through `/api/contracts`; they start being used.
- **Run-data blocks visible**: `templateParts` (and the preview payload's existing `runData`)
  surface the `data` blocks in the editor so the user sees the full assembled prompt shape.
- **Reset to default** button + "modified" indicator on the body (the affordance deleted with
  the PromptModal never had a replacement).
- Label normalization for the same knob across kinds: "Prompt body" everywhere the concept is
  "the editable top of the assembled prompt".

---

## 4. Migration of stored prompt bodies

Saved overrides live in JSONB `config.prompt_body` / `config.prompt` / `config.fix_prompt_body`
/ `config.question` on `Node.config`, `FlowTemplateNode.config`, `NodeTemplate.config`
(`prisma/schema.prisma:221,469,511`). A clean rename breaks bodies that reference
`{{dev_instructions}}` etc.

Approach (decided): **one-time migration, no alias map.**

- A migration step (Prisma migration + data pass, or a guarded idempotent script following the
  seed-script safety rules) rewrites `{{old}}` → `{{new}}` occurrences inside those four config
  keys only — string-token rewrite of `\{\{\s*old_name\s*\}\}`, including in template YAML where
  `FlowTemplateNode.config` carries prompts.
- Idempotency: after the engine rename ships, old names are _invalid_ by the strict renderer
  (§3.5) — the migration is verified by a test asserting no stored config contains an
  unregistered `{{var}}`.
- **`{{instructions}}` is context-dependent** (found during P1): on review/resolve/plan bodies
  it was the developer's focus → `dev.message`; on `build` bodies it was the ENGINE-computed
  implementation directive → `run.implementNote` (the script decides by the row's
  `nodeKey`/`kind` — `build` rows get `run.implementNote`, everything else the default).
  Same class of correction as pipeline's rules-block checkout note (`run.checkoutNote`).
- Rollback safety: the migration runs before the strict render ships; between P1 (engine
  rename) and P2 (strict render) old names render empty, so the ordering in §9 matters and is
  called out per phase.
- Built-in defaults carry no stored state — they are renamed in code.

## 5. What we deliberately do NOT do

- No compatibility aliases for old variable names (AGENTS §4.6 — current flow only).
- No new JSONB schema/validators beyond the existing config knob (`prompt_body` stays a config
  key; no `prisma/schema.prisma` change needed for the core mechanism).
- No drive-by rewrite of `TemplateRenderer` consumers (http url/headers/body, `baseRefResolver`)
  — they are templating, not agent prompts; they join only in P4 if at all.
- No restoration of the deleted chat PromptModal; the chat-rail composer + template Prompt tab
  are the surfaces going forward.

## 6. Template-by-template consequences (summary)

| Template            | Body change                                                                                                                                                                                        | Internal blocks change                                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `plan`              | `{{ticket}}` → `{{task.context}}`, `{{ticket_type}}` → `{{task.type}}`; drop `feedback` from `variables`                                                                                           | contract unchanged (schema-generated); `plan.context` data block                                                              |
| `plan_refine`       | `{{feedback}}` → `{{dev.message}}`, `{{context}}` → `{{plan.context}}`                                                                                                                             | unchanged                                                                                                                     |
| `build`             | `{{instructions}}` → `{{dev.message}}`, `{{ticket}}` → `{{task.context}}`, `{{plan}}` → `{{plan.approved}}`, `{{checklist}}` → `{{plan.checklist}}`; stop passing `branch`/`mode` until referenced | checklist block stays; setup advisory becomes a dynamic block                                                                 |
| `build_refine`      | `{{feedback}}` → `{{dev.message}}`                                                                                                                                                                 | setup advisory becomes a dynamic block                                                                                        |
| `review`            | body stays `{{dev.message}}`; role framing ("You are a senior engineer…") moves from the locked contract into the editable body (matching resolve's pattern)                                       | contract references `{{task.type}} {{task.key}}`; data blocks `{{task.context}}`, `Diff: {{mr.diff}}`                         |
| `resolve`           | `{{dev_instructions}}` → `{{dev.message}}`, `{{branch}}` → `{{run.branch}}`                                                                                                                        | `{{contract}}` → `{{engine.contract}}` (internal), `{{comments}}` → `{{mr.comments}}`, `{{setup_note}}` → `{{run.setupNote}}` |
| `pipeline_fix`      | `{{guidance}}` → `{{dev.message}}`, `{{branch}}` → `{{run.branch}}`, `#{{pipelineId}}` → `#{{ci.pipelineId}}`                                                                                      | `{{logs}}` → `{{ci.logs}}`                                                                                                    |
| agent (declarative) | config `prompt` keeps flow-context refs                                                                                                                                                            | tools block becomes a dynamic internal block on the run path                                                                  |

## 7. Test plan

- **Arch test** `tests/architecture/promptVarsRegistered.test.ts` — the five assertions of §3.5.
- **Parity tests** — existing preview==run tests extend to cover: agent prompts with the tools
  block present, build with the setup advisory present, review custom-body runs carrying
  `dev.message`.
- **Migration test** — fixture configs containing each old name (in `prompt_body`,
  `prompt`, `fix_prompt_body`, `question`) rewrite exactly and idempotently; no unregistered
  var remains.
- **Renderer tests** — unknown var → error/warning; required var missing → `PromptVarError`;
  `internal` vars not offered in popover payload (contract-level test on `/api/contracts`).

## 8. Risks

| Risk                                                                            | Mitigation                                                                                                                                |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Stored bodies broken by rename                                                  | §4 migration ships before strict rendering; test 7c gates it                                                                              |
| Prompt-behavior drift from renamed/prefix-copy text (model-facing copy changes) | copy changes are intentionally minimal — same sentences, new tokens; snapshot the assembled default prompts before/after in a review test |
| Scope creep into `TemplateRenderer`                                             | P4 is explicitly optional and separately reviewed                                                                                         |
| Deleted PromptModal docs confusion                                              | stale doc fixes bundled with P1 (F4)                                                                                                      |

## 9. Phased plan (each phase ends with `npm run check` + build green)

- **P1 — Registry + rename + builders.** `lib/engine/prompts/vars/`; canonical names in all 7
  templates; per-node context builders; delete dead API (`renderUserTemplate`, `internalSuffix`,
  `topLevelKeys`); fix stale docs (F4); move review role framing into the editable body.
  Stored-config migration ships here (before strict render).
- **P2 — Single assembly + strict render.** DONE — implementation record:
  - Strict render: engine text (internal blocks + default body) throws `PromptVarError` on
    unknown tokens or missing `required` vars; user bodies keep unknown tokens verbatim and
    report them on `PromptAssembly.warnings` → `PromptPreviewPayload.warnings` (UI consumes in
    P3). Registered refs render in user bodies too (R5 coherence — decided during
    implementation).
  - D2 re-attach: `assemblePrompt` appends a `data` dev block when a custom body is supplied,
    the template's default body carries `{{dev.message}}`, the var is non-empty, and the body
    lacks the ref. Path 1 (verbatim) untouched.
  - Single assembly: `appendRunBlock` (`nodes/shared/promptBlocks.ts`, normalization via
    `PromptLibrary.normalizeBlock`); agent tools block resolves through one
    `agentToolsBlockOf` used by run AND agent preview (byte-parity pinned by test); the
    advisory sentence lives once in `nodes/shared/constants/setupAdvisory.ts`; the harness
    duplicate append is deleted.
  - Arch test `tests/architecture/promptVarsRegistered.test.ts` (tokens registered,
    referenced-or-internal, no old flat names). Call-site keys stay type-enforced.
  - Known gaps (flagged, absorb into a later pass): agent retry (`executeRetry`) and
    `converse()` start agents outside `execute()` so they skip the tools block; non-agent
    kinds' previews omit the tools block; `run.mode` is registered but referenced by no
    template (kept for popover/custom-body use — arch-test exception).
- **P3 — UI.** DONE — implementation record:
  - Server contract: `templateParts` ships `variableDefs` (registry metadata per var,
    client-safe `PromptVarInfo`) and `dataBlocks` (unrendered run-data texts) through
    `/api/contracts`; typed in `components/templateEditor/types.ts`.
  - Prompt tab (`PromptSectionField`): collapsible Variables section (name/label/description,
    internals excluded, declarative empty state), run-data blocks shown unrendered, a
    "Reset to default" button + "Modified" badge, and surface-accurate help copy replacing the
    false "refs resolve at run time" tooltip. Labels normalized to "Prompt body" (decision,
    pipeline fix prompt); declarative agent keeps "Prompt".
  - Popovers render descriptions everywhere (VariablePopup, VariablesPicker, PathAutocomplete);
    built-in bodies get a registry-only `@` menu (insert `{{name}}`) via `PromptEditor`'s
    `registryVars` prop — flow-context refs are no longer offered where they don't resolve.
  - Authoring-time lint: every token in a built-in body is checked against the registry via
    the existing `invalidRefs` underline + tooltip ("not a prompt variable of this node");
    declarative validation unchanged, save-gate untouched.
  - Chat composer (first-run) surfaces the preview payload's `warnings` as a non-blocking
    "Prompt check" banner above the composer.
- **P4 — (optional) renderer unification** with the flow-context universe (§3.6).

## 10. Decisions

| #   | Question                                                                                                 | Decision                                                                                                                  |
| --- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| D1  | Pipeline chat schema field `guidance` (`pipeline/schema.ts:14`) — rename or map?                         | **Rename to `message`.** Consistency wins: the chat payload field and the template variable are `dev.message` end to end. |
| D2  | Custom prompt bodies without a `{{dev.message}}` ref — drop or re-attach the developer's typed guidance? | **Re-attach as a `dev` internal data block** (Path 2 only). See the analysis below.                                       |
| D3  | Dotted names (`task.context`) vs flat snake_case (`task_context`)?                                       | **Dotted.** Matches the declarative flow-context grammar — one namespace to learn.                                        |

### D1 note — rename of `PipelineInput.guidance` → `message`

The input schema field rename changes the chat payload contract. Recorded past inputs store
`guidance`; after the rename, a retry of an old in-flight pipeline-fix run parses the recorded
input under the new schema and the `guidance` value is dropped (Zod default), so the retried
run loses its guidance text. Bounded blast radius (in-flight pipeline-fix retries only,
single release window). Per AGENTS §4.6 we accept the cut rather than keeping a `guidance`
alias; flag the release note.

### D2 analysis — the two override paths (code-verified)

`reviewNode.ts:205-210` (and the same shape on the other kinds) distinguishes:

- **Path 1 — verbatim override** (`promptIsBody: false`, line 209): the chat composer's message
  _is_ the entire prompt. `dev.message` and the body are the same text here — re-attaching
  would duplicate it. Unchanged; already correct.
- **Path 2 — body override** (`promptIsBody: true`, line 208, fed by the `prompt_body` knob or a
  custom first-turn body): the custom text replaces only the editable body; locked blocks
  re-attach. This is where today's bug lives: the default body's `{{instructions}}`
  placeholder is gone, no internal block references it, and the developer's typed guidance
  silently never reaches the model (`reviewNode.ts:187-192` builds it, nothing renders it).

Decision A means: on Path 2, when the rendered body contains no `dev.message` ref, the
developer's guidance is appended as an ordinary `dev`-kind data block after the body. It is
visible in the preview (byte-parity holds by construction), so the behaviour is never silent.
Duplication is not a risk on the default path (the body's own placeholder renders in place,
no extra block), and on custom bodies the block is shown in preview before the run.

---

## 11. Case matrix

Every behaviour the mechanism must handle, with the target shape. "Body" = the editable top
of the assembled prompt; "internal blocks" = rules / contract / data appended after it;
`[dev]` marks the D2 re-attach block. Chat first turn = `promptIsBody: true`
(`chatFirstTurn.test.ts:266`); verbatim = `promptIsBody: false`.

### 11.1 Run-path cases (built-in kinds)

| #   | Scenario                                                         | Inputs                                           | Target prompt shape                                                                                                                              |
| --- | ---------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| R1  | Default run, no developer input                                  | no `prompt`, no `dev.message`                    | default body rendered with empty `dev.message` slot; internal blocks as authored; run-data slots carry real values                               |
| R2  | Default run with guidance typed                                  | `message` set, no `prompt`                       | `dev.message` renders in the body's own placeholder (one provider owns the prefix copy); blocks unchanged                                        |
| R3  | Chat first turn, message sent as-is                              | `prompt = <composer text>`, `promptIsBody: true` | composer text **is** the body; locked blocks re-append after it                                                                                  |
| R4  | Chat first turn + separate guidance field                        | `prompt` + `message` both set                    | composer text is the body; guidance re-attached as `[dev]` when the body has no `{{dev.message}}` ref                                            |
| R5  | `prompt_body` knob, body references `{{dev.message}}`            | config override containing the ref               | ref renders in place; **no** extra `[dev]` block                                                                                                 |
| R6  | `prompt_body` knob, body omits the ref                           | config override without the ref                  | custom body + `[dev]` re-attach (D2) — visible in preview, never silent                                                                          |
| R7  | Verbatim full-prompt override (programmatic / legacy modal path) | `prompt`, `promptIsBody: false`                  | sent as-is, no blocks — **⚠ flagged, see 11.4**                                                                                                  |
| R8  | Refine turn (build_refine, plan_refine)                          | chat feedback                                    | `dev.message` = the feedback; body is the refine framing; contract re-appends (plan family)                                                      |
| R9  | Retry after unparseable output                                   | retry rebuild                                    | recorded prompt fields stripped (`retryPromptRebuild.ts`), prompt re-assembled from templates + retry feedback body + contract                   |
| R10 | Run-data slot empty (no diff / no comments / no logs)            | host returns nothing                             | explicit placeholder per template (`"(logs unavailable)"` precedent); `resolve` with zero comments → `"decisions": []` per contract              |
| R11 | Run-data cap bites                                               | large diff / task description / comment body     | fenced `untrustedData` output + one truncation log event (existing behaviour, unchanged)                                                         |
| R12 | Preview vs run parity                                            | any of R1-R6, R8                                 | `previewFor(...).final` byte-equal to the recorded `nodes.input.prompt` — extends today's I7 to agent-kind prompts (tools block inside assembly) |

### 11.2 Variable-resolution cases

| #   | Scenario                                                                                | Expected                                                                                                                        |
| --- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| V1  | Registered var, value available                                                         | rendered value, normalized (`normalizeBlock`)                                                                                   |
| V2  | Registered var, no value this run                                                       | explicit placeholder or empty — declared per var (`required` vs optional), never a hidden `""`                                  |
| V3  | `required` var unresolvable at run time                                                 | typed `PromptVarError` → node failure event; no silent empty                                                                    |
| V4  | Unregistered `{{var}}` in a **user** body                                               | lint error in the editor (underline + reason) + warning in the preview payload                                                  |
| V5  | Unregistered `{{var}}` in **engine-authored** template text                             | arch-test failure (build-time, §3.5)                                                                                            |
| V6  | `internal` var (`engine.contract`)                                                      | rendered only inside locked blocks; never offered in the popover payload                                                        |
| V7  | Flow-context ref (`{{task.summary}}`, `{{nodes.x.output.y}}`) in a **declarative** body | resolves via `TemplateRenderer` + `buildFlowContext` (unchanged)                                                                |
| V8  | Flow-context ref in a **built-in** body                                                 | not legal (different renderer) — the popover must not offer it and the linter must flag it (fixes F3.2's silent-braces outcome) |

### 11.3 Migration cases (stored config bodies)

| #   | Scenario                                                                                                                                                         | Expected                                                                                             |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| M1  | Each old name in each config key (`prompt_body`, `prompt`, `fix_prompt_body`, `question`) across `Node.config`, `FlowTemplateNode.config`, `NodeTemplate.config` | rewritten to the canonical dotted name                                                               |
| M2  | Whitespace-padded token `{{ dev_instructions }}`                                                                                                                 | rewritten (regex tolerates inner whitespace)                                                         |
| M3  | Old name appearing as prose, not a token (`"fill in dev_instructions below"`)                                                                                    | untouched — only `\{\{...\}\}` tokens rewrite                                                        |
| M4  | Idempotent re-run                                                                                                                                                | second pass is a no-op (no unregistered var remains — test 7c)                                       |
| M5  | Recorded past-run inputs (`nodes.input`)                                                                                                                         | **not** migrated — they are historical records of what was sent; retry strips and rebuilds them (R9) |
| M6  | Body referencing a var that disappears entirely (e.g. build's unused `branch`/`mode`)                                                                            | flagged by V4 lint; engine does not invent a value                                                   |

### 11.4 Flagged finding from the case walkthrough — R7 verbatim path

Verified at `reviewNode.ts:209` (same shape on the other kinds): the verbatim override is sent
with **no internal blocks** — including the output contract the code parses. The chat surface
is unaffected (it sends `promptIsBody: true`, R3), so the exposure is programmatic/legacy
inputs only; an unparseable response fails the node and the retry rebuild re-attaches the
contract (R9). Options for P2: (a) keep as the documented full-ownership escape hatch, or
(b) append the output contract even on verbatim overrides since the engine must parse it.
Leaning (b) — "verbatim body ownership" and "the engine cannot parse without the contract"
are different concerns — but this changes what verbatim means, so it is called out here
rather than decided silently.

> Run-data selection (implemented): the per-block exclusion mechanism inherits this R7 caveat
> untouched — the verbatim path renders no blocks by definition and is deliberately not
> touched by the mechanism (run-data-selection.md §3.4, RD4).
