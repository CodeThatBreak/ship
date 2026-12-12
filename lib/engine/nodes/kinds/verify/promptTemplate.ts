import 'server-only';

import type { PromptTemplate } from '../../../prompts/promptDefaults';
import { TASK_PROMPT_VAR_NAMES } from '../../../prompts/vars/promptVars';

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
