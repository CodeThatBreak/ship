import 'server-only';

import type { PromptTemplate } from '../../../prompts/promptDefaults';
import { TASK_PROMPT_VAR_NAMES } from '../../../prompts/vars/promptVars';

/**
 * The pipeline node's own fix-run prompt template — defined next to the node
 * def (AGENTS §3.2) and registered in `DEFAULT_PROMPT_TEMPLATES` by
 * `promptDefaults.ts`, so `PromptLibrary` stays the one assembly path.
 *
 * The three pre-existing lines compose back to the exact string hardcoded in
 * the pre-refactor `promptDefaults` (byte-identical); the additions below are
 * the fix-push vocabulary (pipeline-external-watch.md F7/F8): the fix agent
 * owns its push — the engine cannot see the push stderr — so the prompt
 * INSTRUCTS (rebase once when the remote is ahead; a DENIED push is reported
 * as the run's failure, never a silent no-head) and the engine OBSERVES (the
 * F9 grace-expiry event in {@link GateWaitLoop}).
 *
 * Note: the push rules are engine-authored behavioral text in the `rules`
 * block — this repo's locked, engine-authored kind (see the three-part split
 * in `promptDefaults.ts`); AGENTS §3.2's "contract/data blocks" naming and
 * this template's historical `rules` kind refer to the same locked layer.
 */
export const pipelineFixTemplate: PromptTemplate = {
  label: 'Pipeline fix',
  description: 'Sent to the agent to diagnose and fix CI/CD pipeline failures on the MR branch.',
  userTemplate: `{{dev.message}}`,
  internalBlocks: [
    {
      kind: 'rules',
      text: [
        `The CI/CD pipeline #{{ci.pipelineId}} failed on branch {{run.branch}}.`,
        `Fix the failures by committing and pushing fixes to the SAME branch ({{run.branch}}).`,
        // engine-computed local-mode checkout instruction
        // (fixCheckoutInstruction) — NOT the developer's message, which is
        // {{dev.message}} in the body
        `{{run.checkoutNote}}`,
        ``,
        `Push rules:`,
        `- if the push is rejected because the remote is ahead (non-fast-forward / "fetch first"): fetch origin, rebase branch {{run.branch}} onto its remote once, resolve any conflicts, commit and push again — repair the push inside this run; nothing retries it for you`,
        `- if the push is DENIED (no push rights / protected branch): report it as this run's failure — end the run unsuccessful naming the rejection reason; never claim success when nothing landed`,
      ].join('\n'),
    },
    { kind: 'data', text: `Failed job logs:\n{{ci.logs}}` },
  ],
  variables: [
    ...TASK_PROMPT_VAR_NAMES,
    'dev.message',
    'run.branch',
    'run.checkoutNote',
    'ci.pipelineId',
    'ci.logs',
  ],
  mode: 'agent',
};
