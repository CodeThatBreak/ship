import 'server-only';

import type { PromptTemplate } from '../../../prompts/promptDefaults';
import { TASK_PROMPT_VAR_NAMES } from '../../../prompts/vars/promptVars';
import type { ResolveDataBlockId } from './constants/dataBlocks';

/**
 * The resolve contract block's locked shell: the per-action semantics the
 * JSON Schema cannot carry (reply required for answered/wontfix, one decision
 * per listed comment id, resolve authority). The `{{engine.contract}}`
 * placeholder renders `AgentOutputError.directive(RESOLVE_RESPONSE_JSON_SCHEMA)`
 * at run time — generated from the Zod schema, so the advertised schema and
 * the validator can never drift. Preview and run pass the identical value, so
 * the rendered block is byte-equal in both (I7).
 *
 * Role framing lives in the editable body (AGENTS §3.2): the user can read,
 * tune or replace it — the locked blocks carry no "who you are" prose that
 * would silently override their edit.
 *
 * The run-data blocks (the open MR comments, the setup note) are id'd and
 * excludable via the kind's `excluded_data_blocks` config key
 * (run-data-selection.md §3.1/§3.3); the contract already documents the
 * no-comments branch, so it stays true in every exclusion state (§3.3).
 */
const RESOLVE_CONTRACT_TEXT = [
  `Contract semantics:`,
  `- return exactly one decision for every comment id listed below — reference the [id] tags; no unknown ids, no duplicates`,
  `- "fixed": commit the fix to branch {{run.branch}}; "reply" is the short what-changed note (optional)`,
  `- "answered": "reply" is REQUIRED — it is posted into the thread as the answer to the reviewer's question`,
  `- "wontfix": "reply" is REQUIRED — it is posted into the thread explaining why the code will not change`,
  `- "skipped": no "reply" and "resolve: false"; put the reason in "note" (internal, never posted)`,
  `- "resolve: true" closes the thread on the MR — the engine honors it only for fixes verified on the remote MR head, or where your posted reply explicitly explains the code's state`,
  `- "codeChanged" is your self-report; the engine verifies code movement and push state itself`,
  `- when no comments are listed below (developer-instruction run), return "decisions": []`,
  ``,
  `{{engine.contract}}`,
].join('\n');

/**
 * The resolve node's own prompt template — defined next to the node def
 * (AGENTS §3.2) and registered in `DEFAULT_PROMPT_TEMPLATES` by
 * `promptDefaults.ts`, so `PromptLibrary` stays the one assembly path.
 *
 * The editable body carries the role framing (visible and tunable in the
 * prompt modal); the internal blocks are the locked output contract only —
 * the semantics the schema can't express, plus the schema-generated directive
 * the code parses.
 */
export const resolveTemplate: PromptTemplate = {
  label: 'Comment resolution',
  description: 'Sent to the agent to address open MR review comments by committing fixes or replying.',
  userTemplate: [
    `You are the comment-resolution agent for the open review comments of merge-request branch {{run.branch}}: commit fixes to branch {{run.branch}} and reply in the comment threads.`,
    ``,
    `{{dev.message}}`,
  ].join('\n'),
  internalBlocks: [
    { kind: 'contract', text: RESOLVE_CONTRACT_TEXT }, // locked: semantics + {{engine.contract}}
    // run data re-appends on every path (default, prompt-body knob, composer
    // first turn — where the user's message replaces the body verbatim):
    {
      kind: 'data',
      id: 'mrComments' satisfies ResolveDataBlockId,
      text: `Open merge-request comments:\n{{mr.comments}}`,
      notice: `The open MR comments are omitted — the agent cannot read MR discussions itself. Provide the comments in the body via {{mr.comments}}, or the run resolves nothing (a developer-instruction run).`,
    },
    // engine-computed per-run note, present only when it happened:
    // "worktree deps setup failed: <err>" ({@link worktreeLifecycle}
    // ensureFlowWorktree, local mode) + the self-repair advisory
    {
      kind: 'data',
      id: 'setupNote' satisfies ResolveDataBlockId,
      text: `{{run.setupNote}}`,
      notice: `The setup note is omitted — a run-time diagnostic (worktree deps setup failure plus the self-repair advisory) is hidden from the model. The harness still ensures the worktree; provide the details in the body if the agent needs them.`,
    },
  ],
  variables: [
    ...TASK_PROMPT_VAR_NAMES,
    'dev.message',
    'run.branch',
    'mr.comments',
    'engine.contract',
    'run.setupNote',
  ],
  mode: 'agent',
};
