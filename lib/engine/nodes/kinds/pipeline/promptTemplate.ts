import 'server-only';

import type { PromptTemplate } from '../../../prompts/promptDefaults';
import { TASK_PROMPT_VAR_NAMES } from '../../../prompts/vars/promptVars';
import type { PipelineDataBlockId } from './constants/dataBlocks';

/**
 * The pipeline node's own fix-run prompt template — defined next to the node
 * def (AGENTS §3.2) and registered in `DEFAULT_PROMPT_TEMPLATES` by
 * `promptDefaults.ts`, so `PromptLibrary` stays the one assembly path.
 *
 * The three pre-existing lines compose back to the exact string hardcoded in
 * the pre-refactor `promptDefaults` (byte-identical); the additions below are
 * the fix-push vocabulary (pipeline-external-watch.md F7/F8) plus the
 * failure-attribution rule (attribute before fixing; rebase onto the
 * up-to-date base instead of patching others' breakage): the fix agent
 * owns its push — the engine cannot see the push stderr — so the prompt
 * INSTRUCTS (rebase once when the remote is ahead; a DENIED push is reported
 * as the run's failure, never a silent no-head) and the engine OBSERVES (the
 * F9 grace-expiry event in {@link GateWaitLoop}).
 *
 * Note: the push rules are engine-authored behavioral text in the `rules`
 * block — this repo's locked, engine-authored kind (see the three-part split
 * in `promptDefaults.ts`); AGENTS §3.2's "contract/data blocks" naming and
 * this template's historical `rules` kind refer to the same locked layer.
 *
 * The data block (the failed job logs) is id'd and excludable via the kind's
 * `excluded_data_blocks` config key (run-data-selection.md §3.1/§3.3); the
 * rules make no state-dependent claims (§3.3 claim audit).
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
        `Failure attribution:`,
        `- before fixing, attribute each failure: inspect the failed job logs and the branch's commits to decide whether the failure is caused by branch {{run.branch}}'s own changes or by someone else's commit already present on the branch (e.g. picked up from the base branch)`,
        `- if a failure is caused by someone else's change, do not patch their code on this branch — prefer fetching origin and rebasing branch {{run.branch}} onto its up-to-date base once, so their fixes land here; only fix what this branch's own changes broke`,
        ``,
        `Push rules:`,
        `- if the push is rejected because the remote is ahead (non-fast-forward / "fetch first"): fetch origin, rebase branch {{run.branch}} onto its remote once, resolve any conflicts, commit and push again — repair the push inside this run; nothing retries it for you`,
        `- if the push is DENIED (no push rights / protected branch): report it as this run's failure — end the run unsuccessful naming the rejection reason; never claim success when nothing landed`,
      ].join('\n'),
    },
    {
      kind: 'data',
      id: 'ciLogs' satisfies PipelineDataBlockId,
      text: `Failed job logs:\n{{ci.logs}}`,
      notice: `The failed job logs are omitted — the agent has no CI access and cannot fetch them itself. Provide the logs in the body via {{ci.logs}}, or the agent diagnoses the failure blind.`,
    },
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
