import 'server-only';

import type { PromptTemplate } from '../../../prompts/promptDefaults';
import { TASK_PROMPT_VAR_NAMES } from '../../../prompts/vars/promptVars';
import { AgentOutputError } from '../../shared/agent/outputError/outputErrorExports';
import { VERIFY_AGENT_VERDICT_JSON_SCHEMA } from './schema';

/**
 * The verify node's own fix-run prompt template — defined next to the node def
 * (AGENTS §3.2) and registered in `DEFAULT_PROMPT_TEMPLATES` by
 * `promptDefaults.ts`, so `PromptLibrary` stays the one assembly path.
 *
 * The editable body carries the fix discipline (reproduce with the sandbox
 * tools, fix in the worktree, restart the app, re-run the verify command) —
 * the template author can read, tune or replace it. The engine-authored
 * behavioral rules live in the locked `rules` block and the failed report
 * rides the locked `data` block — never as a user-style "Rules" list in the
 * body (the pipeline fix template's locked-vs-editable split, mirrored).
 *
 * The report block carries NO excludable id on purpose: the verify kind
 * declares no `excluded_data_blocks` config knob, so an id would be inert
 * weight (the pipeline's `ciLogs` id exists because its configSchema owns
 * the knob). Both channels an agent edits — sandbox_exec inside the sandbox
 * and its local checkout of {{run.branch}} — land in the same worktree the
 * sandbox bind-mounts at /workspace.
 */
export const verifyFixTemplate: PromptTemplate = {
  label: 'Verify fix',
  description: 'Sent to the agent when the verify command fails inside the sandbox: reproduce, fix, restart, re-verify.',
  userTemplate: [
    `The verification failed for {{task.type}} {{task.key}} on branch {{run.branch}}.`,
    ``,
    `Reproduce the failure using the sandbox tools (sandbox_exec, sandbox_logs, sandbox_http) against the app at {{sb.baseUrl}}, fix it in the worktree, then restart the app and re-run the verify command ({{sb.verifyCommand}}) to confirm the fix.`,
    ``,
    `{{dev.message}}`,
  ].join('\n'),
  internalBlocks: [
    {
      kind: 'rules',
      text: [
        `The verify command \`{{sb.verifyCommand}}\` failed on branch {{run.branch}} — the failed verification report is attached below.`,
        ``,
        `Fix discipline:`,
        `- reproduce the failure yourself with the sandbox tools before changing anything — attribute it to this branch's own changes before fixing`,
        `- the sandbox mounts the flow's worktree at /workspace: edits made through sandbox_exec and in your local checkout of {{run.branch}} land in the same files — keep the fix on that branch`,
        `- never claim a fix you did not observe: re-check against the live sandbox before finishing the run`,
        `- a failure you cannot fix is reported as this run's failure, naming what still fails — never claim success while the verification still fails`,
      ].join('\n'),
    },
    {
      kind: 'data',
      text: `Failed verification report (the verify command wrote it to $DEVFLOW_OUTPUT):\n{{sb.report}}`,
    },
  ],
  variables: [
    ...TASK_PROMPT_VAR_NAMES,
    'dev.message',
    'run.branch',
    'sb.baseUrl',
    'sb.report',
    'sb.verifyCommand',
  ],
  mode: 'agent',
};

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
