# Plan: Agent-driven verification mode for the verify node

A self-contained implementation plan for a second verification mode on the existing `verify` node kind: instead of the author's `verify_command` script, a **verification agent** exercises the live sandbox app through the sandbox tools and returns the pass/fail verdict as structured output. Written to be executed task by task, in order, by a model with no prior context. Every phase ends with a green `npm run check` + `npm run build`.

The predecessor plan is [`docs/plans/verify-sandbox-node.md`](verify-sandbox-node.md) — its Phases 0–4 are **implemented and merged**: the sandbox runtime (`SandboxManager`/`DockerSandboxHost`/sweeper), the `verify` declarative kind, the three sandbox agent tools, and the bounded fix loop (`VerifyFixRunner`) all exist. This plan adds a mode on top; it changes **no Prisma schema, no migration, no new tables** — everything rides `node_templates.config` JSON.

---

## 0. Context

Today the verify node's only path is script mode: `verify_command` runs inside the sandbox, its exit code decides `passed`, and its `$DEVFLOW_OUTPUT` file is the report. That is deterministic and cheap, but authoring a good verification script is real work, and some verification is inherently judgment work — "does the checkout flow actually work end to end?", "does the error surface read correctly?" — which a shell command expresses poorly.

The fix loop (the sandbox plan's Phase 4) already proved every ingredient agent-mode verification needs: an agent run started on the verify node with the sandbox trio (`sandbox_exec` / `sandbox_logs` / `sandbox_http`) authorized against the live sandbox row. What is missing is the *front half*: an agent that renders the verdict itself.

This plan adds:

1. A **`verify_mode` config switch** on the existing `verify` kind (`'command'` default, `'agent'` new) — the sandbox lifecycle, worktree binding, deadline, progress artifact, output envelope and fix loop are shared between modes.
2. A **verification agent run** (`VerifyAgentRunner`): one agent run whose locked output contract is the engine-fixed verdict envelope `{ passed, summary, findings, report }`, validated through the standard agent-output validation.
3. A **verification prompt template** (`verify_agent`) + a mode-aware **fix template** (`verify_fix_agent`), both authored in the verify kind's folder and registered by `promptDefaults`.
4. **Loop integration**: the bounded fix loop works identically in agent mode — a failed verdict spends a fix run, restarts the sandbox, and re-verifies with another verification agent run.

## 1. Locked design decisions (do not re-decide these)

| Decision | Choice |
|---|---|
| Mode surface | A `verify_mode` field on the **existing** `verify` kind (`'command' \| 'agent'`, default `'command'`) — **not** a new node kind. Provisioning, worktree binding, deadline, progress artifact, output envelope, tool allowlist and the fix loop are all mode-shared; a second kind would duplicate them. |
| Verdict capture | The verification agent's final response text IS the verdict. The contract is **engine-fixed** (`VerifyAgentVerdictSchema`): `{ passed: boolean, summary: string, findings: Finding[], report: object }`. Validated with the standard `validateStandardAgentOutput` (extractJson → object gate → reply envelope → error envelope → schema). No author-defined response schema in v1. |
| The `report` rule is mode-invariant | The declared `output_schema` governs the `report` field in BOTH modes (the def's existing comment stays true). A non-empty `report` with no declared schema is the same typed output-contract violation as command mode; an empty one publishes `{}`. Structured findings belong in `findings`, not `report`. Deliberate asymmetry with command mode on the FAILED path: a failed command exit never resolves a report, but a failed agent verdict carries `verdict.report` through the same contract — stray report content on a failed verdict is the typed violation, never a watch-mode verdict (the locked rules tell the verifier to leave `report` empty when nothing is declared). |
| Output envelope unchanged | The node's persisted output stays `{ passed, sandboxId, baseUrl, report }` in both modes — downstream `{{nodes.<key>.output.*}}` consumers cannot tell the modes apart. The verdict's `summary`/`findings` ride the artifact meta and the reply. |
| Verifier permissions | The verification run is `mode: 'agent'` on the verify node — the fix-run precedent (engine tools authorized, worktree bound). The locked rules forbid code edits (verify, don't fix). Plan-mode (read-only) verification is future work — its engine-tool surface is unproven. |
| Sandbox lifetime | Unchanged: provisioned before the agent run, destroyed in `finally` at terminal. Agent runs are synchronous under the node claim (`executeRun` streams to completion and heartbeats its own leases), so the row stays `running` for the tools the whole time. |
| Fix loop in agent mode | Same budget, same loop. A failed verdict spends one fix run (fix agent), then `restartNode` → `awaitNodeHealthy` → **another verification agent run**. The command fix template's "re-run the verify command" instruction is wrong for agent mode — a separate `verify_fix_agent` template carries the agent-mode discipline ("the verifier re-checks; do not claim the fix verified"). |
| Author's brief | A `verify_prompt_body` config knob (the `prompt_body` / `fix_prompt_body` precedent): when set it **replaces** the default template body via `prompts.assemblePrompt(key, vars, { body })`; `{{task.context}}` in the body carries the acceptance criteria. |
| Model | `verify_model` config field (`null` = the settings/env default resolution, same as fix runs today). Verification is judgment work; authors may want a stronger model than the flow default. |
| Timeout | ONE `timeout_ms` deadline, enforced **at each attempt start** (before provisioning and before each verification/fix cycle). An attempt that starts in-window is honored even if it ends late — agent runs are not killed mid-flight. The help text warns that agent mode usually needs a larger window than the 10-minute default. The per-attempt check is mode-shared on purpose — the one blessed command-mode behavior change (guardrail 15): an elapsed-mid-loop deadline used to run 1ms degenerate execs and burn fix budget; now the loop fails fast and spends nothing. |
| Run labeling | Run name `` `${label} verification ${ctx.task.key}` ``; `executeRun` label `` `${label} verification` `` — events read "… verification started/finished". (The fix run keeps `${label} fix`.) |
| New dependencies | **None.** No Prisma changes. No new event kinds, artifact kinds, or prompt vars (`run.branch` / `sb.baseUrl` / task vars are registered already). |
| Supersede | The verification runner lets `RunSupersededError` propagate — the node's existing catch ends the loop quietly and the superseding claim owns the terminal. (Asymmetric with `VerifyFixRunner`, which swallows it; verification is the loop's verdict source, so a superseded verdict must stop the loop, not feed it.) |

## 2. Guardrails (read before writing any code)

1. **No new npm dependencies.** Everything needed (`zod`, the prompt library, the harness, the output-validation utils) is in the tree.
2. **No `prisma/schema.prisma` changes and no migrations in this plan.** `verify_mode` and friends ride the `node_templates.config` JSON validated by `VerifyDefSchema`. If you find yourself opening the schema file, stop.
3. **Read before write**: for every file you touch, read its reference file first (table in §8). Follow neighboring patterns over personal preference.
4. Every new module under `lib/engine/**` starts with `import 'server-only';`.
5. **Class files are pure**: no module-level constants parked at the top/bottom of a class file. Domain constants go in `constants/verifyVocabulary.ts` (the kind's existing vocabulary file) or `lib/engine/constants/declarative.ts` (kind value sets). (Enforced by the `classFilePurity` architecture test.)
6. **Named exports only.** Never a default export. Module-level exported helpers are arrow functions; classes are class exports with ordinary methods.
7. **No `any`, no non-null `!` on possibly-missing data.** Zod at the boundaries; `z.infer` for types.
8. **No barrel imports** — import the concrete defining module, never an `index.ts` or a directory.
9. **File naming**: camelCase for all non-component modules and folders under `lib/` (`verifyAgentRunner.ts`, `types/verifyAttempt.ts`). One class per file, named after the class.
10. **Every new service class gets tests** (`VerifyAgentRunner`; `VerifyFixRunner` and `VerifyNode` get their tests extended). Unit tests must not require Docker or a live agent — inject fakes through the constructor seams the existing tests use.
11. After every phase: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` all pass. Fix violations in code you touched; flag anything else in the PR description.
12. Keep diffs focused: no drive-by reformatting, no renames of untouched code.
13. **No UI components.** The generic node panel and configurator render `configFields` (including `select`) automatically. Only metadata files change (`boilerplate.ts`, `configFieldGroups.ts`).
14. Do not add author-attribution headers to files.
15. **Command mode must not change behavior — one deliberate exception.** `verify_mode` defaults to `'command'`; every existing verify test passes unmodified. Agent-mode code paths are new branches, never rewrites of the command path. The exception: the per-attempt deadline check (Task 3.2) applies to both modes, so a deadline that elapsed mid-loop now fails fast instead of spending fix budget on 1ms degenerate exec attempts — a behavior improvement, blessed here and called out in the PR description.

## 3. Architecture map

```
lib/engine/constants/declarative.ts                    VERIFY_MODE / VERIFY_MODES (the closed set)
lib/engine/nodes/schemas/declarativeSchemas.ts         VerifyDefSchema: + verify_mode, verify_model, verify_prompt_body
lib/engine/nodes/kinds/verify/
  schema.ts                                            VerifyAgentFinding / VerifyAgentVerdict / VERIFY_AGENT_VERDICT_JSON_SCHEMA
  constants/verifyVocabulary.ts                        VERIFY_AGENT_PROMPT_KEY, VERIFY_FIX_AGENT_PROMPT_KEY
  promptTemplate.ts                                    verifyAgentTemplate + verifyFixAgentTemplate
  verifyAgentRunner.ts                                 VerifyAgentRunner — HOW one verification run happens
  types/verifyAttempt.ts                               the mode-neutral attempt shape the loop consumes
  verifyNode.ts                                        mode dispatch, per-attempt deadline check, artifacts, catch branches
  verifyFixRunner.ts                                   mode-aware prompt key (verify_fix vs verify_fix_agent)
  *.test.ts
lib/engine/prompts/promptDefaults.ts                   registers verify_agent + verify_fix_agent
lib/engine/prompts/vars/promptVars.ts                  sb.report description covers agent mode
lib/engine/templates/constants/promptBodyKeys.ts       + 'verify_prompt_body'
components/templateEditor/boilerplate.ts               verify boilerplate: the three new keys
components/templateEditor/constants/configFieldGroups.ts  VERIFICATION group keys
```

Data flow (agent mode, happy path): verify node run → `worktreeManager.ensureFlowWorktree` → `sandboxManager.ensureNodeSandbox` (row → docker → health → `running`) → `VerifyAgentRunner.verify` → agent run on the verify node (its tool calls hit the live sandbox through the agent-tools endpoint; run row + events + usage automatic) → response text → `validateStandardAgentOutput` (verdict) → `report` through the declared `output_schema` → `passed ? done : fix loop (fix agent → restartNode → awaitNodeHealthy → re-verify)` → `applyOutcome` publishes `{ passed, sandboxId, baseUrl, report }` → `finally` destroys the sandbox.

The command path is untouched: `runVerifyAttempt` dispatches on `cfg.verify_mode`, and the `'command'` branch is today's `runVerifyCommand` with its result repackaged into the shared attempt shape.

---

## Phase 1 — Config surface (no behavior)

### Task 1.1 — `VERIFY_MODE` vocabulary

**Files**: modify `lib/engine/constants/declarative.ts`.

Read the file first — it holds the declarative kinds' closed value sets (`AGENT_MODE`, `AGENT_OUTPUT_FORMAT`, `SCRIPT_RUNTIMES`, …) and its header comment lists the kinds it serves. Add a verify section at the bottom, same style:

```ts
// ── verify kind ───────────────────────────────────────────────────────────────

/** How the verify node reaches its verdict: command = the author's script runs
 *  inside the sandbox; agent = a verification agent run exercises the live app. */
export const VERIFY_MODE = {
  COMMAND: 'command',
  AGENT: 'agent',
} as const;
export type VerifyMode = (typeof VERIFY_MODE)[keyof typeof VERIFY_MODE];
/** The closed set, for zod `z.enum` (VerifyDefSchema.verify_mode). */
export const VERIFY_MODES = Object.values(VERIFY_MODE) as [VerifyMode, ...VerifyMode[]];
```

Also update the file's header comment ("agent / decision / http / script kinds" → add verify).

### Task 1.2 — `VerifyDefSchema` fields

**Files**: modify `lib/engine/nodes/schemas/declarativeSchemas.ts`.

Read `VerifyDefSchema` and the `AgentDefSchema` block first (the `model` field's doc comment is the pattern for `verify_model`). Add **at the top of `VerifyDefSchema`** (it is the mode switch — first field reads best), importing `VERIFY_MODE`, `VERIFY_MODES` from `../../constants/declarative` and adding them to the module's re-export block beside `AGENT_MODE`/`AGENT_MODES`:

```ts
export const VerifyDefSchema = z.looseObject({
  /** how the verdict is produced: command = verify_command inside the sandbox
   *  (exit code + $DEVFLOW_OUTPUT); agent = a verification agent run with the
   *  sandbox tools — verify_command is ignored */
  verify_mode: z.enum(VERIFY_MODES).default(VERIFY_MODE.COMMAND),
  /** agent mode: the verification agent run's model (null = the flow/default
   *  model resolution — the same chain the fix runs use) */
  verify_model: z.string().nullable().default(null),
  /** agent mode: the verification agent's prompt body — the template author's
   *  verification brief (what to verify, how strict). Empty = the default
   *  verify_agent template body. Rendered through the prompt library's
   *  registry vocabulary (PROMPT_BODY_KEYS). */
  verify_prompt_body: z.string().default(''),
  /** docker image the repo runs in, e.g. "node:22" */
  image: z.string().min(1).default('node:22'),
  // …rest unchanged…
```

No other schema changes: `verify_command` stays (required only in command mode — the guard becomes mode-aware in Phase 3), `output_schema`'s comment gains one clause ("validates the `report` output field in both modes"), `max_fix_attempts` applies to both modes as-is.

**Done when**: `npm run typecheck` passes; existing configs parse unchanged (the defaults fill; `z.looseObject` tolerates the new keys' absence in stored rows).

### Task 1.3 — Boilerplate, field groups, prompt-body knob registry

**Files**: modify `components/templateEditor/boilerplate.ts`, `components/templateEditor/constants/configFieldGroups.ts`, `lib/engine/templates/constants/promptBodyKeys.ts`.

- `boilerplate.ts` — read the `verify` entry first; add beside the existing keys (mirroring how the agent entry carries `model: null`):
  ```ts
  verify_mode: 'command',
  verify_model: null,
  verify_prompt_body: '',
  ```
- `configFieldGroups.ts` — read the `[NODE_KIND.VERIFY]` group first; the VERIFICATION group becomes:
  ```ts
  {
    id: CONFIG_FIELD_GROUP.VERIFICATION,
    keys: ['verify_mode', 'verify_command', 'verify_model', 'verify_prompt_body', 'output_schema'],
  },
  ```
- `promptBodyKeys.ts` — add `'verify_prompt_body'` to the set (the knob's text renders through the prompt library's registry vocabulary — the same skip rule template lint applies to `prompt_body`/`fix_prompt_body`). Read `lib/engine/templates/templateLint.ts` and `lib/engine/templates/utils/templateRefs.ts` first to confirm the skip path needs nothing else.

**Done when (Phase 1)**: `npm run check` + `npm run build` pass; the template editor's Config tab shows the three new fields on a verify template (select renders like the script node's `runtime`; the Prompt tab is untouched — declarative kinds have no prompt surfacing today, see Task 3.2's scoping note), and no behavior changed anywhere.

---

## Phase 2 — Verdict contract, template, runner

### Task 2.1 — The verdict contract

**Files**: modify `lib/engine/nodes/kinds/verify/schema.ts`.

Read `lib/engine/nodes/kinds/plan/schema.ts` first — the `z.toJSONSchema` + `AgentOutputError.directive` pattern this mirrors — and the existing verify `schema.ts` in full. Append:

```ts
import { AgentOutputError } from '../../shared/agent/outputError/outputErrorExports';

/** One observed problem the verification agent reports. `evidence` is HOW the
 *  agent knows — the sandbox tool call + result that grounds the claim. */
export const VerifyAgentFindingSchema = z.object({
  severity: z.enum(['blocker', 'major', 'minor', 'note']),
  area: z.string().min(1),
  description: z.string().min(1),
  evidence: z.string().min(1),
});
export type VerifyAgentFinding = z.infer<typeof VerifyAgentFindingSchema>;

/**
 * The agent-mode verification verdict — the verification agent's ENTIRE
 * response contract (engine-fixed; no author-authored response schema in v1).
 * `report` rides out under the same rule as command mode: the declared
 * `output_schema` governs it, the node validates it after extraction.
 */
export const VerifyAgentVerdictSchema = z.object({
  passed: z.boolean(),
  summary: z.string().min(1),
  findings: z.array(VerifyAgentFindingSchema).default([]),
  report: z.record(z.string(), z.unknown()).default({}),
});
export type VerifyAgentVerdict = z.infer<typeof VerifyAgentVerdictSchema>;

/** The schema-generated contract directive the verify_agent template's locked
 *  contract block carries — preview and run render the identical text (the
 *  plan/review precedent). */
export const VERIFY_AGENT_VERDICT_JSON_SCHEMA: unknown = z.toJSONSchema(VerifyAgentVerdictSchema);
```

### Task 2.2 — The verification + agent-fix templates

**Files**: modify `lib/engine/nodes/kinds/verify/promptTemplate.ts`; modify `lib/engine/prompts/promptDefaults.ts`; modify `lib/engine/nodes/kinds/verify/constants/verifyVocabulary.ts`; modify `lib/engine/prompts/vars/promptVars.ts` (one description line — the note after the templates).

Vocabulary — add beside `VERIFY_FIX_PROMPT_KEY`:

```ts
/** Prompt template for agent-mode verification runs (the verdict source). */
export const VERIFY_AGENT_PROMPT_KEY = 'verify_agent';
/** Prompt template for fix runs that follow a failed agent-mode verdict. */
export const VERIFY_FIX_AGENT_PROMPT_KEY = 'verify_fix_agent';
```

`promptTemplate.ts` — read the existing `verifyFixTemplate` in full first (the locked-vs-editable split, the byte-parity note). Add **both** new templates in the same file (they belong to the node def — AGENTS §3.2):

```ts
/**
 * The verify node's agent-mode verification template — the verdict source.
 * The editable body carries the verification brief (what to verify); the
 * locked rules block carries the verifier discipline and the locked contract
 * block is the schema-generated verdict directive — the same text the run
 * path validates against, so it can never drift.
 */
export const verifyAgentTemplate: PromptTemplate = {
  label: 'Verify (agent)',
  description:
    'Sent to the verification agent (verify_mode=agent): exercise the running app through the sandbox tools and return the verdict JSON.',
  userTemplate: [
    `Verify the implementation of {{task.type}} {{task.key}} on branch {{run.branch}} against its acceptance criteria.`,
    ``,
    `The app runs in an isolated sandbox at {{sb.baseUrl}} (the flow's worktree is mounted at /workspace in the sandbox).`,
    ``,
    `{{task.context}}`,
    ``,
    `Exercise the app yourself — drive it with the sandbox tools (sandbox_exec, sandbox_logs, sandbox_http), read the logs, and judge what you observe. Return the verdict JSON.`,
  ].join('\n'),
  internalBlocks: [
    {
      kind: 'rules',
      text: [
        `You are the VERIFIER, not the fixer:`,
        `- observe, never modify — do not edit files, commit or push; code changes belong to the fix run that follows a failed verdict`,
        `- ground every claim in something you observed through sandbox_exec, sandbox_http or sandbox_logs — never claim a result you did not observe`,
        `- judge against the task's acceptance criteria, not against the code's intent`,
        `- report every finding with severity (blocker / major / minor / note), the area it concerns, and the evidence that grounds it`,
        `- the verdict is yours and it is honest: \`passed: true\` only when nothing blocks acceptance; an app you cannot exercise at all is a blocker finding with \`passed: false\``,
        `- put structured machine-readable results in \`report\` only when the node declares an output schema; otherwise leave \`report\` empty and carry everything in \`findings\` + \`summary\``,
      ].join('\n'),
    },
    {
      kind: 'contract',
      text: AgentOutputError.directive(VERIFY_AGENT_VERDICT_JSON_SCHEMA),
    },
  ],
  variables: [...TASK_PROMPT_VAR_NAMES, 'run.branch', 'sb.baseUrl'],
  mode: 'agent',
};
```

```ts
/**
 * The verify node's agent-mode fix template — what a fix run receives after a
 * failed AGENT verdict. Separate from `verify_fix` on purpose: the command
 * template's "re-run the verify command" instruction is wrong here — after
 * the fix, the LOOP re-runs the verification agent, and the fix agent must
 * not claim the fix verified itself.
 */
export const verifyFixAgentTemplate: PromptTemplate = {
  label: 'Verify fix (agent verdict)',
  description:
    'Sent to the fix agent when an agent-mode verification returns passed:false: fix the findings, keep them on the branch, let the verifier re-check.',
  userTemplate: [
    `The verification agent failed {{task.type}} {{task.key}} on branch {{run.branch}}.`,
    ``,
    `Fix the reported findings in the worktree. The app runs in the sandbox at {{sb.baseUrl}} — use the sandbox tools to reproduce each finding before changing anything.`,
    ``,
    `{{dev.message}}`,
  ].join('\n'),
  internalBlocks: [
    {
      kind: 'rules',
      text: [
        `The verification agent returned \`passed: false\` on branch {{run.branch}} — its verdict (summary, findings, report) is attached below.`,
        ``,
        `Fix discipline:`,
        `- reproduce each blocker/major finding yourself with the sandbox tools before changing anything — attribute it to this branch's own changes before fixing`,
        `- the sandbox mounts the flow's worktree at /workspace: edits made through sandbox_exec and in your local checkout of {{run.branch}} land in the same files — keep the fix on that branch`,
        `- the verifier runs again after your fix and judges independently — do not claim the fix verified; make the change well and let it decide`,
        `- a finding you cannot fix is reported as this run's failure, naming what still fails`,
      ].join('\n'),
    },
    {
      kind: 'data',
      text: `Failed verification verdict (summary, findings and report):\n{{sb.report}}`,
    },
  ],
  variables: [...TASK_PROMPT_VAR_NAMES, 'dev.message', 'run.branch', 'sb.baseUrl', 'sb.report'],
  mode: 'agent',
};
```

Imports to add in `promptTemplate.ts`: `AgentOutputError` from `'../../shared/agent/outputError/outputErrorExports'` and `VERIFY_AGENT_VERDICT_JSON_SCHEMA` from `'./schema'`.

`sb.report`'s registry description (`lib/engine/prompts/vars/promptVars.ts`) still reads "The JSON report the failed verify command wrote to $DEVFLOW_OUTPUT inside the sandbox" — in agent mode the var carries the full verdict JSON. Update the one description line to cover both cases (no new var, no key change — `promptVars.test.ts` pins the key set, not the descriptions).

`promptDefaults.ts` — import both templates, register them beside `verify_fix`:

```ts
verify_fix: verifyFixTemplate,
verify_agent: verifyAgentTemplate,
verify_fix_agent: verifyFixAgentTemplate,
```

Update the file's doc-comment list of node-owned templates to include `verify_agent`/`verify_fix_agent`.

**Template tests** — extend or mirror the verify fix template's assertions (find how `verifyFixRunner.test.ts`/`planPrompt.test.ts` assert template shape; check `promptDefaults.test.ts` and `promptSnapshot.test.ts` for template-set enumerations and update them if they pin the registry):

- `verifyAgentTemplate`'s contract block IS `AgentOutputError.directive(VERIFY_AGENT_VERDICT_JSON_SCHEMA)` (the generatedDirectives.test.ts assertion style).
- the verdict JSON schema contains `"passed"` and `"findings"`.
- `verifyFixAgentTemplate` references neither `sb.verifyCommand` nor `$DEVFLOW_OUTPUT` (mode-wrong vocab stays out).

### Task 2.3 — `VerifyAgentRunner`

**Files**: create `lib/engine/nodes/kinds/verify/verifyAgentRunner.ts`. **Reference**: read `lib/engine/nodes/kinds/verify/verifyFixRunner.ts` in full first — this class is its structural analog (same constructor seams, same runner call shape, same usage persistence). Also read `lib/engine/harness/agentRunner/agentRunner.ts` (what `executeRun` already does: run-row persistence, lease heartbeats, supersede guard, started/finished events — none of that is duplicated here) and `lib/engine/nodes/shared/agentOutput/utils/standardOutput.ts` (the validation this reuses).

```ts
import 'server-only';

import type { NodeRow } from '../../../../db/rows';
import type { FlowCtx } from '../../shared/nodeSharedExports';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { AgentRunner } from '../../../harness/harnessExports';
import { agentRunner } from '../../../harness/harnessExports';
import { prompts } from '../../../prompts/promptLibrary';
import { flowCtxHelper } from '../../shared/runContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import { nodeSupport } from '@/lib/composition/container';
import { ARTIFACT_KIND } from '../../../constants/vocabulary';
import { hasRunUsage, runUsagePayload } from '../../../usage/runUsagePayload';
import { validateStandardAgentOutput } from '../../shared/agentOutput/utils/standardOutput';
import { VerifyAgentVerdictSchema, type VerifyAgentVerdict } from './schema';
import { VERIFY_AGENT_PROMPT_KEY } from './constants/verifyVocabulary';

/**
 * VerifyAgentRunner — the verify node's agent-mode verification runs (the
 * VerifyFixRunner analog): assemble the verification prompt, execute one
 * agent run against the live sandbox, and validate the response into the
 * verdict contract. The node's loop owns WHEN to verify and WHAT the verdict
 * means for the chain; this class owns HOW one verification run happens.
 *
 * Contract:
 *  - the response is validated with the standard agent-output validation —
 *    `no_json`, the agent's error envelope, and schema violations are the
 *    standard typed errors, never silent verdicts
 *  - an AgentReplySignal propagates: a verifier that asks a question instead
 *    of judging has not verified (the node fails the run with its message)
 *  - RunSupersededError propagates (asymmetric with VerifyFixRunner, which
 *    swallows it): a superseded verification must end the loop quietly, not
 *    feed it another cycle
 *  - the usage artifact persists here (a single-row write — no transaction;
 *    the fix runner's $transaction exists because FIX + USAGE is a multi-row
 *    write); the report artifact belongs to the node's applyOutcome path
 *
 * Must never: loop, validate the `report` field against the declared
 * `output_schema` (the node owns that contract), or publish anything.
 */
export class VerifyAgentRunner {
  constructor(
    private readonly support: NodeSupport = nodeSupport,
    private readonly runner: AgentRunner = agentRunner,
    private readonly ctxHelper: FlowContextHelper = flowCtxHelper
  ) {}

  /** Run one verification agent against the live sandbox; returns the validated verdict. */
  async verify(args: {
    ctx: FlowCtx;
    node: NodeRow;
    branch: string | null;
    baseUrl: string | null;
    model: string | null;
    promptBody: string | null;
    label: string;
  }): Promise<{ verdict: VerifyAgentVerdict }> {
    const { ctx, node, branch, baseUrl, model, promptBody, label } = args;
    const vars = {
      ...this.ctxHelper.taskPromptVars(ctx),
      'run.branch': branch ?? '',
      'sb.baseUrl': baseUrl ?? '',
    };
    // byte-parity rule (I7): internal-block whitespace is normalized inside
    // PromptLibrary — no per-node collapse, preview and run stay identical
    const prompt = promptBody?.trim()
      ? prompts.assemblePrompt(VERIFY_AGENT_PROMPT_KEY, vars, { body: promptBody }).final
      : prompts.resolve(VERIFY_AGENT_PROMPT_KEY, vars);

    let run: Awaited<ReturnType<typeof this.runner.executeRun>>;
    try {
      run = await this.runner.executeRun(
        ctx,
        node.id,
        () =>
          this.runner.startAgent(ctx, {
            prompt,
            mode: 'agent',
            name: `${label} verification ${ctx.task.key}`,
            model,
            startingRef: branch ?? undefined,
          }),
        `${label} verification`
      );
    } catch (e) {
      if (e instanceof RunSupersededError) throw e; // the node's catch ends the loop quietly
      throw e;
    }

    if (hasRunUsage(run.usage)) {
      // one row — no transaction (the fix runner's tx wraps FIX + USAGE, a
      // multi-row write; the single-write case goes straight through)
      await this.support.saveArtifact(
        node.id,
        ctx.flow.id,
        ARTIFACT_KIND.USAGE,
        JSON.stringify(runUsagePayload(run.usage))
      );
    }

    const verdict = validateStandardAgentOutput({
      label: `${label} verification`,
      text: run.result.result ?? '',
      schema: VerifyAgentVerdictSchema,
      mustBeObject: true,
      noJsonNote: 'the verification agent must return the verdict JSON (the output contract)',
      mismatchNote: `${label}: the verification agent's verdict violated its contract`,
    });
    return { verdict };
  }
}
```

(Notes for the implementer: the try/catch around `executeRun` above is spelled out only to make the supersede contract explicit — collapse it to a bare `await` with the comment; the behavior is the propagation. `executeRun` heartbeats the leases itself — do NOT wrap in `withHeartbeat`. `AgentStartSpec.model` accepts `null` = default resolution. Import `RunSupersededError` from `'../../../errors/runSupersededError'` if you keep the explicit catch.)

**Tests**: `lib/engine/nodes/kinds/verify/verifyAgentRunner.test.ts` — mirror `verifyFixRunner.test.ts` (constructor-injected fake `AgentRunner`/`NodeSupport`; the registry-first import pattern from `verifyNode.test.ts`):

1. assembles the prompt from the vars (`run.branch`, `sb.baseUrl`, task vars) — default body path (`prompts.resolve`).
2. a set `promptBody` switches to `assemblePrompt` with `{ body }` (assert the final prompt contains the knob text and the locked rules still ride).
3. `model` passes through to `startAgent` (null → null).
4. a finished run whose `result.result` is a valid verdict JSON → returns the parsed verdict (defaults filled: `findings: []`, `report: {}`).
5. `no_json` (plain prose response) → throws `AgentOutputError` code `no_json`.
6. a verdict missing `passed` → `AgentOutputError` code `schema_mismatch` carrying the issue paths.
7. the agent's error envelope → code `agent_reported` with the agent's reason as the message.
8. the reply envelope → throws `AgentReplySignal`.
9. usage present → the USAGE artifact saved (a plain single-row write — no transaction).
10. a non-finished run result → the runner's `executeRun` fake rejects (that path is `executeRun`'s own; assert propagation).
11. a superseded rejection → propagates (not swallowed).

**Done when (Phase 2)**: `npm run check` + build pass — including the NEW `promptSnapshot.test.ts` entries for `verify_agent` / `verify_fix_agent` (vitest writes them on the first run; commit the updated `.snap` file or CI fails on the missing snapshot). Nothing calls the runner yet — the node still runs command mode everywhere.

---

## Phase 3 — Loop integration in `VerifyNode` and the agent-mode fix wiring

### Task 3.1 — The mode-neutral attempt shape

**Files**: create `lib/engine/nodes/kinds/verify/types/verifyAttempt.ts`; modify `lib/engine/nodes/kinds/verify/verifyNode.ts`.

The loop's three outcome branches currently read `attempt.result.*` (command-mode `ExecResult`). Generalize so both modes feed the same branches — read the existing `runVerifyCommand` + loop section first:

```ts
/** One verification attempt, mode-neutral — what the bounded loop consumes
 *  regardless of how the verdict was reached. */
export interface VerifyAttempt {
  passed: boolean;
  report: Record<string, unknown>;
  /** the human-readable failure diagnostic (the exhaustion reply's tail) */
  diagnostic: string;
  /** the report artifact's content (command: the report JSON; agent: the verdict JSON) */
  artifactContent: string;
  /** the report artifact's meta (command: { exitCode }; agent: { mode, summary }) */
  artifactMeta: Record<string, unknown>;
  /** the success reply (command: the JSON fence; agent: summary + findings markdown) */
  reply: string;
  /** the fix run's failure context (command: the report — identical to today's
   *  fix-call arg; agent: the FULL verdict object, so the findings reach the
   *  fix prompt's {{sb.report}}) */
  fixContext: Record<string, unknown>;
}
```

Repackage `runVerifyCommand`'s return into this shape (command mode: `diagnostic = headLines(stderr) || firstLines(stdout) || '(no output)'`, `artifactMeta = { exitCode }`, `artifactContent = JSON.stringify(report, null, 2)`, `reply` = today's JSON fence, `fixContext = report` — identical to today's fix-call arg). The loop's branches switch from `attempt.result.exitCode` to `attempt.artifactMeta` / `attempt.diagnostic` — a touched-code refactor, kept inside the lines the mode dispatch already rewrites.

### Task 3.2 — Mode dispatch, agent attempt, deadline check

**Files**: modify `lib/engine/nodes/kinds/verify/verifyNode.ts`.

Constructor: add `verifyAgentRunner?: VerifyAgentRunner` to the services bag; field `private readonly agentVerifier: VerifyAgentRunner;` defaulting to `new VerifyAgentRunner(services.support, undefined, services.ctxHelper)` (the fixRunner pattern).

Mode-aware guard — the `verify_command` requirement:

```ts
if (cfg.verify_mode !== VERIFY_MODE.AGENT && !cfg.verify_command.trim()) {
  // unchanged message — command mode only
}
```

Per-attempt deadline check — inside the `for (;;)` loop, before `runVerifyAttempt` (both modes; the deadline is the overall node deadline, and agent attempts have no exec timeout to enforce it). Mode-shared on purpose: in command mode this replaces the old degenerate tail (an elapsed-mid-loop deadline kept running 1ms execs and spent fix budget on attempts that could never pass) — now the loop ends without spending anything. The one blessed command-mode delta (guardrail 15):

```ts
if (Date.now() > deadlineAt) {
  const msg = `${this.label}: verify timed out (the ${cfg.timeout_ms}ms deadline elapsed). Retry the verify node`;
  return await this.applyOutcome(ctx, { status: NODE_RUN_STATUS.FAILED, output: {}, event: `${this.label} failed`, reply: msg });
}
```

Dispatch — one private method owns the switch:

```ts
private async runVerifyAttempt(
  ctx: FlowCtx,
  node: NodeRow,
  cfg: VerifyDef,
  rawInput: Record<string, unknown>,
  branch: string,
  sandbox: SandboxBinding,
  deadlineAt: number
): Promise<VerifyAttempt> {
  if (cfg.verify_mode === VERIFY_MODE.AGENT) {
    return await this.runVerifyAgentAttempt(ctx, node, cfg, branch, sandbox);
  }
  return await this.runVerifyCommand(ctx, node.id, cfg, rawInput, deadlineAt); // repackaged (Task 3.1)
}
```

`runVerifyAgentAttempt` — the agent path:

1. `const { verdict } = await this.agentVerifier.verify({ ctx, node, branch, baseUrl: sandbox.baseUrl, model: cfg.verify_model, promptBody: cfg.verify_prompt_body, label: this.label });`
2. The report contract (command mode's rule, applied to `verdict.report`):
   - no declared `output_schema` and `Object.keys(verdict.report).length > 0` → `throw new OutputContractError({ nodeKey: this.key, issues: ['the verification agent produced a report but the node declares no output_schema. Declare one to publish'] })`.
   - declared → `this.parseReportThroughContract(cfg, verdict.report)` (the existing private method — reuse verbatim).
   - undeclared and empty → `report = {}`.
   - both verdict polarities — a `passed: false` verdict carries its report through the same contract. Deliberately stricter than command mode (a failed command exit never resolves a report): stray report content on a failed verdict is the typed violation, never a watch-mode verdict (§1's report-rule row; the locked rules tell the verifier to leave `report` empty when nothing is declared).
3. Diagnostic (the exhaustion tail):
   ```ts
   const lines = [
     verdict.summary,
     ...verdict.findings.map(f => `- [${f.severity}] ${f.area}: ${f.description} (${f.evidence})`),
   ];
   const diagnostic = lines.join('\n');
   ```
4. Return:
   ```ts
   return {
     passed: verdict.passed,
     report,
     diagnostic,
     artifactContent: JSON.stringify(verdict, null, 2),
     artifactMeta: { mode: 'agent', summary: verdict.summary },
     reply: diagnostic, // summary + findings markdown — the human-readable verification report
   };
   ```

Loop branches — swap the field reads (behavior-preserving for command mode):

- success: `artifact.content: attempt.artifactContent`, `artifact.meta: attempt.artifactMeta`, `reply: attempt.reply`.
- watch mode: same swaps; message unchanged.
- exhaustion: `const tail = attempt.diagnostic || '(no output)';` replacing the `headLines(...)` line.
- fix call: `report: attempt.fixContext` (command mode's value is identical to today's `attempt.report`; agent mode passes the FULL verdict so the findings reach the fix prompt) plus the new `verifyMode: cfg.verify_mode` arg (Task 3.3).

New catch branches — after the existing `RunSupersededError` branch, before the generic catch:

- `AgentOutputError` (import from `'../../shared/agent/outputError/outputErrorExports'`): typed event + failed outcome, mirroring the `OutputContractError` branch's shape —
  ```ts
  destroyReason = 'verification agent failed to produce a verdict';
  await this.support.emit(ctx.flow.id, node.id, EVENT_KIND.OUTPUT_CONTRACT_VIOLATION, `${this.label}: ${e.detail.message}`, {
    nodeKey: this.key,
    code: e.code,
    issues: e.detail.issues,
  });
  return await this.applyOutcome(ctx, { status: NODE_RUN_STATUS.FAILED, output: {}, event: `${this.label} failed. Output contract violation`, reply: e.detail.message });
  ```
- `AgentReplySignal` (import from `'../../shared/agent/replyEnvelope/replyEnvelopeExports'`): the verifier asked instead of judging —
  ```ts
  destroyReason = 'verification agent asked a question';
  const message = `${this.label}: the verification agent asked a question instead of returning a verdict: ${e.reply.message}`;
  await this.support.emitLifecycle(ctx.flow.id, node.id, message);
  return await this.applyOutcome(ctx, { status: NODE_RUN_STATUS.FAILED, output: {}, event: `${this.label} failed`, reply: message });
  ```

`configFields` — add at the top of the array (before `image`), and adjust two help texts:

```ts
{
  key: 'verify_mode',
  label: 'Verify mode',
  type: 'select' as const,
  options: [
    { value: 'command', label: 'Command', description: 'Your verify_command runs inside the sandbox; its exit code + $DEVFLOW_OUTPUT decide' },
    { value: 'agent', label: 'Agent', description: 'A verification agent exercises the live app with the sandbox tools and returns the verdict' },
  ],
},
{ key: 'verify_model', label: 'Verify model', type: 'text' as const, nullable: true, help: 'Agent mode: the verification agent\'s model (empty = the flow/default model)' },
{
  key: 'verify_prompt_body',
  label: 'Verification brief',
  type: 'text' as const,
  help: 'Agent mode: the verification agent\'s prompt body — what to verify and how strict. Empty = the default template body',
},
```

`verify_command` help gains `Ignored in agent mode.`; `timeout_ms` help gains `Agent mode usually needs more than the default — raise it.`

`promptKeys`/`promptSections` — declare the verification template's keys:

```ts
readonly promptKeys = [VERIFY_AGENT_PROMPT_KEY] as const; // agent-mode verification body (fix keys resolve internally)
override readonly promptSections = [VERIFY_AGENT_PROMPT_KEY] as const;
```

Scoped honestly for v1 — **declarative kinds get no prompt surfacing today.** `contractService` serializes `prompt` sections only on the built-in path (its declarative branch returns no `prompt` key at all), and the Prompt tab wires template parts only for built-ins (`PromptTab` gates `section` on `node.isBuiltin` and filters fields by `promptEditorKeys`, which does not contain `verify_prompt_body`). So the verify node's Prompt tab still reads "This node has no prompt", `verify_prompt_body` edits as a plain Config-tab text field, and the metadata above stays inert until declarative prompt surfacing is wired (§6). Declaring it now is correct and free — the later wiring change touches no engine code. Do NOT add the UI wiring in this plan (guardrail 13).

Class doc comment — update the mode framing: the class doc's first paragraph describes script mode; add the agent-mode paragraph (verdict source, the fixed envelope, the report rule parity, the fix loop's re-verify) and update the `agentTools()` doc comment's "any future agent-mode verification" clause to the present tense.

### Task 3.3 — Mode-aware fix prompt key (the fix half of the loop)

**Files**: modify `lib/engine/nodes/kinds/verify/verifyFixRunner.ts`.

The command fix template's "re-run the verify command" instruction is wrong for agent mode — after the fix, the LOOP re-runs the verification agent, and the fix agent must not claim the fix verified itself. Add `verifyMode: VerifyMode` to the `fix()` args (import `VERIFY_MODE` and `type VerifyMode` from `'../../../constants/declarative'`; import `VERIFY_FIX_AGENT_PROMPT_KEY` beside `VERIFY_FIX_PROMPT_KEY`), and resolve the key:

```ts
const promptKey = verifyMode === VERIFY_MODE.AGENT ? VERIFY_FIX_AGENT_PROMPT_KEY : VERIFY_FIX_PROMPT_KEY;
const prompt = prompts.resolve(promptKey, vars);
```

The loop's fix call (the loop-branches bullet in Task 3.2) passes `verifyMode: cfg.verify_mode` and `report: attempt.fixContext` — in agent mode the fix agent receives the FULL verdict (summary, findings, report) as `{{sb.report}}`, so the findings reach the fix prompt. Command mode's values are identical to today's, so its behavior is unchanged. Nothing else in the runner changes (`'sb.verifyCommand'` stays in the vars — empty in agent mode, harmless; the agent template never references it).

**Tests**: extend `verifyFixRunner.test.ts` — `verifyMode: 'agent'` resolves `verify_fix_agent` (assert the assembled prompt carries the agent-mode discipline line "the verifier runs again after your fix" and the verdict JSON in the data block, and does NOT carry "re-run the verify command"); `verifyMode: 'command'` still resolves `verify_fix` (existing assertions untouched — the fix-call assertions in `verifyNode.test.ts` use `objectContaining`, so the added arg passes them as-is).

### Task 3.4 — Node tests

**Files**: modify `lib/engine/nodes/kinds/verify/verifyNode.test.ts`.

Add a fake `VerifyAgentRunner` to the harness (`makeAgentVerifier` beside `makeFixRunner` — records `verify` calls, returns a configurable verdict or throws). Cases:

1. `verify_mode: 'agent'` with an empty `verify_command` runs — the mode-aware guard passes; `verify` called once; `execInNode` never called with the verify command.
2. Agent success (`passed: true`, one finding) → done outcome `{ passed: true, sandboxId, baseUrl, report }`; artifact content parses as the full verdict; meta `{ mode: 'agent', summary }`; reply contains the summary and the finding line; `destroyNodeSandbox` called.
3. Agent verdict `passed: false` + `max_fix_attempts: 0` → watch mode: done outcome with `passed: false`, no fix run.
4. Agent verdict failed + `max_fix_attempts: 2` → exactly 2 `verify` calls and 2 `fixRunner.fix` calls; each `fix` call carries `verifyMode: 'agent'` and the full verdict as its `report` arg; `restartNode` + `awaitNodeHealthy` between cycles; exhaustion failed outcome's reply carries the diagnostic tail.
5. `report` violating the declared `output_schema` → `output_contract_violation` event + failed outcome.
6. Non-empty `report` with NO declared schema → `output_contract_violation` event + failed outcome (the mode-invariant rule).
7. The runner throws `AgentOutputError` (`no_json`) → typed event + failed outcome; sandbox destroyed.
8. The runner throws `AgentReplySignal` → failed outcome whose reply names the question; sandbox destroyed.
9. Deadline elapsed before the second attempt → timed-out failed outcome; the second `verify` never starts.
10. `model` + `promptBody` reach the runner fake's args from the config.
11. `recover()` still returns `manual`.
12. Command-mode regression: the existing cases pass unmodified (default `verify_mode` fills `'command'`).

**Done when (Phase 3)**: `npm run check` + build pass; a verify template set to `verify_mode: 'agent'` runs a verification agent against the live sandbox end-to-end locally — including the failing path: a forced failure with `max_fix_attempts: 2` runs the full fix (verify_fix_agent, verdict findings in the prompt) → restart → re-verify cycle twice — and the activity feed shows the agent run's events + the verdict reply.

---

## Phase 4 — Definition of Done (global checklist)

- [ ] `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` all pass.
- [ ] No raw SQL added anywhere (`tests/architecture/noRawSqlOutsideContainment.test.ts` passes untouched).
- [ ] No new dependencies in `package.json`; **no `prisma/schema.prisma` change, no migration** (flag in the PR description that this plan is config-JSON only).
- [ ] `VerifyAgentRunner` has tests; `VerifyNode` and `VerifyFixRunner` tests extended; all pre-existing verify tests green unmodified (command mode regression guard).
- [ ] `classFilePurity` arch test passes (no constants parked in class files).
- [ ] `verifyAgentTemplate`'s contract block is byte-identical to `AgentOutputError.directive(VERIFY_AGENT_VERDICT_JSON_SCHEMA)` (asserted in tests).
- [ ] Diff is focused: no unrelated reformatting; untouched files unchanged.
- [ ] PR description flags: the report-failure allowlist nuance (a verifier that calls `report_failure` terminals the node mid-verification — the locked rules forbid it; per-run allowlist narrowing is future work), the cost surface (each agent-mode verification is a billable agent run), the timeout guidance (agent mode usually needs `timeout_ms` above the 10-minute default), the blessed command-mode deadline delta (guardrail 15 / Task 3.2: elapsed-mid-loop deadlines now fail fast instead of spending fix budget), the declarative prompt-surfacing gap (`verify_prompt_body` edits as a plain Config-tab text field; the Contract/Prompt tab surfaces nothing for declarative kinds — wiring is out of scope, §6), and that cloud mode stays unsupported (inherited from the sandbox plan — the worktree guard fails before mode dispatch).
- [ ] Smoke test on the demo DB: a verify template with `verify_mode: 'agent'` against a local repo provisions the sandbox, the verification agent drives it, the verdict publishes, and a forced failure with budget 1 runs the full fix → restart → re-verify cycle.

## 6. Out of scope (do not build)

- A bounded feedback retry for the verdict extraction (`AgentOutputPipeline`): v1 fails loudly on `no_json`/`schema_mismatch` and the user retries the node — the fix loop is the real retry. Wiring the pipeline needs a retry-prompt builder + a second `executeRun` path; follow-up if bad verdicts prove common.
- `previewPrompt` support for the verification template (the pipeline fix preview's analog).
- Plan-mode (read-only) verifier runs; per-run tool-allowlist narrowing (hiding `report_failure` from the verifier); interactive clarification during verification (the reply signal fails the node).
- Verifier confidence scores, auto-approvals keyed on the verdict, cross-node verifier reuse, cloud sandboxes (inherited from the sandbox plan's out-of-scope list).
- Declarative prompt surfacing: serializing `prompt` sections on `contractService`'s declarative path, `verify_prompt_body` in `promptEditorKeys`/`freeTextFields`, and the `PromptTab` built-in-only `section` gate. The plan declares the `promptSections`/`promptKeys` metadata and stops there — v1 authors the verification brief as a plain Config-tab field (Task 3.2's scoping note).
- An `docs/architecture/verify-node.md` page — the two plan docs carry the design; flag in the PR description if the team wants one.

## 7. Risks and known caveats

| Risk | Mitigation in this plan |
|---|---|
| The verifier claims success without exercising the app | Locked rules: every claim grounded in an observed sandbox result; the verdict's `findings[].evidence` field forces the grounding into the contract itself. |
| The verifier edits code (scope bleed into the fix agent's job) | Locked rules forbid edits; v1 accepts the soft guarantee (the run is `mode: 'agent'` — the proven tool-authorized path). Plan-mode hardening is future work. |
| The verifier calls `report_failure` and terminals the node mid-verification | The kind allowlist is kind-wide (fix runs need the tool); the locked rules tell the verifier the verdict is its only channel. Flagged for per-run narrowing later. |
| Agent runs overrun `timeout_ms` | Enforcement is at attempt start; an in-window attempt is honored. The help text advises raising the deadline in agent mode. |
| A verifier that asks a question instead of judging | The reply signal fails the node with the question in the message — loud, retryable, never a silent pass. |
| Cost surprise (a billable run per verification) | The mode is an explicit per-template opt-in (`verify_mode: 'agent'`); usage artifacts persist per run (existing `executeRun` capture + the runner's usage artifact). |

## 8. Read-before-write reference table

| File you will create/modify | Read this first |
|---|---|
| `lib/engine/constants/declarative.ts` | the whole file (it is short) — the closed-set style |
| `lib/engine/nodes/schemas/declarativeSchemas.ts` | the `AgentDefSchema` block (the `model` doc pattern) + the current `VerifyDefSchema` |
| `lib/engine/nodes/kinds/verify/schema.ts` | `lib/engine/nodes/kinds/plan/schema.ts` (`z.toJSONSchema` + directive), `lib/engine/nodes/shared/agentOutput/utils/standardOutput.ts` |
| `lib/engine/nodes/kinds/verify/promptTemplate.ts` | the existing `verifyFixTemplate` in the same file, `lib/engine/nodes/kinds/pipeline/promptTemplate.ts` |
| `lib/engine/nodes/kinds/verify/verifyAgentRunner.ts` | `lib/engine/nodes/kinds/verify/verifyFixRunner.ts` (in full), `lib/engine/harness/agentRunner/agentRunner.ts`, `lib/engine/nodes/shared/agentOutput/utils/standardOutput.ts` |
| `lib/engine/nodes/kinds/verify/verifyNode.ts` | the file in full (the loop + catch branches), `lib/engine/nodes/kinds/agent/agentOutcome.ts` (output shaping), `lib/engine/nodes/shared/agent/outputError/outputErrorExports.ts` |
| `lib/engine/nodes/kinds/verify/verifyFixRunner.ts` | its own current code + `lib/engine/nodes/kinds/pipeline/gateFixRunner.ts` |
| `lib/engine/prompts/promptDefaults.ts` | the whole file (the registry + the node-owned-template list in its header) |
| `lib/engine/prompts/vars/promptVars.ts` | the `sb.*` entries (the one description line to update) + `promptVars.test.ts` (it pins the key set, not descriptions) |
| `lib/engine/templates/constants/promptBodyKeys.ts` | `lib/engine/templates/templateLint.ts` + `lib/engine/templates/utils/templateRefs.ts` (the skip path) |
| `components/templateEditor/boilerplate.ts` | the `verify` + `agent` entries in the same file |
| `components/templateEditor/constants/configFieldGroups.ts` | the `[NODE_KIND.VERIFY]` + `[NODE_KIND.SCRIPT]` groups |
| `lib/engine/nodes/kinds/verify/verifyNode.test.ts` | the file in full (the harness/fake style) + `verifyFixRunner.test.ts` |
