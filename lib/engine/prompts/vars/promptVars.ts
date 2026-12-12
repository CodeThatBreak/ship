import type { PromptVarDef } from './promptVarDef';

/**
 * The canonical prompt-variable registry (`docs/engine-overhaul/
 * prompt-mechanism.md` §3.2/§6), keyed by canonical dotted name. Every
 * `{{var}}` in template text must be a key here, and node context builders
 * pass values keyed by `PromptVarName` — both relationships are type-checked
 * against this one object.
 *
 * No `server-only` on purpose: the prompt surface (popover, variables
 * section) renders from these same defs in client components (§3.7).
 */
export const PROMPT_VARS = {
  'task.context': {
    name: 'task.context',
    label: 'Task context',
    description:
      'The fenced, opaque task block assembled from the task row. Key, title, status and the full description handed to the agent in one block.',
    group: 'task',
    required: false,
    internal: false,
  },
  'task.key': {
    name: 'task.key',
    label: 'Task key',
    description: "The task's tracking key (e.g. DEMO-142) from the task row.",
    group: 'task',
    required: false,
    internal: false,
  },
  'task.summary': {
    name: 'task.summary',
    label: 'Task summary',
    description: "The task's one-line summary from the task row.",
    group: 'task',
    required: false,
    internal: false,
  },
  'task.type': {
    name: 'task.type',
    label: 'Task type',
    description:
      "The task provider's UI label for the task type (e.g. story, bug); the ticket type itself is task.issue_type.",
    group: 'task',
    required: false,
    internal: false,
  },
  'task.description': {
    name: 'task.description',
    label: 'Task description',
    description:
      'The full description from the task row, fenced and capped as untrusted provider content; empty when the task has none.',
    group: 'task',
    required: false,
    internal: false,
  },
  'task.status': {
    name: 'task.status',
    label: 'Task status',
    description: "The task's status from the task row (e.g. open, in progress); empty when unset.",
    group: 'task',
    required: false,
    internal: false,
  },
  'task.priority': {
    name: 'task.priority',
    label: 'Task priority',
    description: "The task's priority from the task row (e.g. P1, P2); empty when unset.",
    group: 'task',
    required: false,
    internal: false,
  },
  'task.issue_type': {
    name: 'task.issue_type',
    label: 'Task issue type',
    description: 'The ticket type from the task row (e.g. bug, feature); empty when unset. Distinct from task.type, the provider label.',
    group: 'task',
    required: false,
    internal: false,
  },
  'task.canonical_status': {
    name: 'task.canonical_status',
    label: 'Canonical status',
    description:
      "The task's status mapped into the canonical vocabulary (todo, in_progress, in_review, blocked, done, cancelled, unknown) — task.status keeps the provider's verbatim label.",
    group: 'task',
    required: false,
    internal: false,
  },
  'task.canonical_priority': {
    name: 'task.canonical_priority',
    label: 'Canonical priority',
    description:
      "The task's priority mapped into the canonical vocabulary (lowest, low, medium, high, highest, unknown) — task.priority keeps the provider's verbatim label.",
    group: 'task',
    required: false,
    internal: false,
  },
  'task.canonical_issue_type': {
    name: 'task.canonical_issue_type',
    label: 'Canonical issue type',
    description:
      "The ticket type mapped into the canonical vocabulary (bug, feature, story, task, epic, subtask, unknown) — task.issue_type keeps the provider's verbatim label.",
    group: 'task',
    required: false,
    internal: false,
  },
  'task.repo_url': {
    name: 'task.repo_url',
    label: 'Task repo URL',
    description: "The repository URL associated with the task row; empty when unset.",
    group: 'task',
    required: false,
    internal: false,
  },
  'dev.message': {
    name: 'dev.message',
    label: 'Developer message',
    description: 'What the developer typed this turn, chat guidance, feedback or instructions, provided by the node.',
    group: 'dev',
    required: false,
    internal: false,
  },
  'plan.context': {
    name: 'plan.context',
    label: 'Plan context',
    description: "The plan-family assembled context: the task block plus the developer's hand edits to the checklist.",
    group: 'plan',
    required: false,
    internal: false,
  },
  'plan.approved': {
    name: 'plan.approved',
    label: 'Approved plan',
    description: "The approved plan document the build implements, taken from the plan node's output.",
    group: 'plan',
    required: false,
    internal: false,
  },
  'plan.checklist': {
    name: 'plan.checklist',
    label: 'Plan checklist',
    description: "The current plan checklist (including developer hand edits) from the plan node's checklist state.",
    group: 'plan',
    required: false,
    internal: false,
  },
  'mr.diff': {
    name: 'mr.diff',
    label: 'MR diff',
    description: 'The merge-request diff fetched from the git host for this run.',
    group: 'mr',
    required: false,
    internal: false,
  },
  'mr.comments': {
    name: 'mr.comments',
    label: 'MR comments',
    description: 'The open merge-request review comments fetched from the git host.',
    group: 'mr',
    required: false,
    internal: false,
  },
  'mr.baseRef': {
    name: 'mr.baseRef',
    label: 'MR base ref',
    description:
      'The base branch the merge request targets (changeRequest.targetBranch). The ref to diff against when the agent derives changes from the repository.',
    group: 'mr',
    required: false,
    internal: false,
  },
  'run.branch': {
    name: 'run.branch',
    label: 'Run branch',
    description: 'The working branch the engine computed for this run.',
    group: 'run',
    required: false,
    internal: false,
  },
  'run.checkoutNote': {
    name: 'run.checkoutNote',
    label: 'Checkout note',
    description:
      'Engine-computed instruction to fetch and check out the fix branch (local-mode fix runs); empty otherwise.',
    group: 'run',
    required: false,
    internal: false,
  },
  'run.implementNote': {
    name: 'run.implementNote',
    label: 'Implement note',
    description:
      'Engine-computed implementation directive for the build run. Mode-dependent working instructions plus the setup advisory.',
    group: 'run',
    required: false,
    internal: false,
  },
  'run.mode': {
    name: 'run.mode',
    label: 'Run mode',
    description: 'The execution mode (local/remote) the engine computed for this run.',
    group: 'run',
    required: false,
    internal: false,
  },
  'run.setupNote': {
    name: 'run.setupNote',
    label: 'Run setup note',
    description: 'An engine-computed per-run advisory (worktree/checkout setup), present only when the event happened.',
    group: 'run',
    required: false,
    internal: false,
  },
  'ci.logs': {
    name: 'ci.logs',
    label: 'CI logs',
    description: 'The failed job logs fetched from the CI/CD pipeline host.',
    group: 'ci',
    required: false,
    internal: false,
  },
  'ci.pipelineId': {
    name: 'ci.pipelineId',
    label: 'Pipeline id',
    description: 'The id of the failed CI/CD pipeline, from the pipeline host.',
    group: 'ci',
    required: false,
    internal: false,
  },
  'sb.baseUrl': {
    name: 'sb.baseUrl',
    label: 'Sandbox base URL',
    description:
      "The verify sandbox's published base URL (http://127.0.0.1:<port>) — where the app under verification answers.",
    group: 'sb',
    required: false,
    internal: false,
  },
  'sb.report': {
    name: 'sb.report',
    label: 'Failed verify report',
    description:
      'The failed verification result: command mode — the JSON report the failed verify command wrote to $DEVFLOW_OUTPUT inside the sandbox; agent mode — the full verification verdict JSON (summary, findings, report).',
    group: 'sb',
    required: false,
    internal: false,
  },
  'sb.verifyCommand': {
    name: 'sb.verifyCommand',
    label: 'Verify command',
    description: "The sandbox's verification command whose failure the fix run addresses.",
    group: 'sb',
    required: false,
    internal: false,
  },
  'engine.contract': {
    name: 'engine.contract',
    label: 'Output contract directive',
    description: 'The schema-generated output-contract directive, rendered only inside locked contract blocks.',
    group: 'engine',
    required: true,
    internal: true,
  },
} as const satisfies Record<string, PromptVarDef>;

export type PromptVarName = keyof typeof PROMPT_VARS;

/**
 * The full `task.*` vocabulary, in registry order. Templates declare it and
 * the shared task-vars builder provides it, so declaration and provision
 * cannot drift (`TASK_PROMPT_VAR_NAMES` is the one list both sides use).
 */
export const TASK_PROMPT_VAR_NAMES = [
  'task.context',
  'task.key',
  'task.summary',
  'task.type',
  'task.description',
  'task.status',
  'task.priority',
  'task.issue_type',
  'task.canonical_status',
  'task.canonical_priority',
  'task.canonical_issue_type',
  'task.repo_url',
] as const satisfies readonly PromptVarName[];

/** The values a node passes into prompt assembly, keyed by canonical name. */
export type PromptVars = { [K in PromptVarName]?: string };
