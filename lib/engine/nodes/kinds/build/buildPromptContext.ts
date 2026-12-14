import 'server-only';

import { untrustedData } from '../../../prompts/untrustedData';
import type { PromptVars } from '../../../prompts/vars/promptVars';
import { planSteps } from '../../../runtime/planStepStore';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { BuildRunSupport } from './buildRunSupport';

/**
 * The build kind's prompt-vars builder (prompt-mechanism.md §3.3): ONE place
 * computes the `build` template's variables, shared by `run` and
 * `previewPrompt` through {@link BuildPromptAssembler} so the preview cannot
 * drift from the prompt a run actually sends (CR-004, coding-patterns §3.11).
 *
 * Invariants: the approved plan is authored by a previous agent run — it is
 * untrusted data and goes through `untrustedData()` fenced (no cap exists
 * today; none added); the checklist block advertises
 * `claim_checklist_progress` as the authoritative progress path with the
 * prose fence as the logged fallback (step 08); `run.implementNote` is
 * ENGINE text — the mode-dependent implementation directive plus the setup
 * advisory — not developer guidance (the developer's message rides
 * `build_refine`'s `dev.message`).
 *
 * The branch feeds only the local-mode instruction wording; it is NOT a
 * prompt var (declared-but-unused, prompt-mechanism.md F3.5 — the `build`
 * template's text never references `{{run.branch}}`/`{{run.mode}}`).
 */
export interface BuildPromptContextArgs {
  /** the approved plan content; null renders the "(no plan yet)" placeholder */
  readonly plan: string | null;
  /** the worktree deps-setup note; empty renders no advisory */
  readonly setupNote: string | null;
  /** the run's branch — the local-mode instruction wording only (never a var) */
  readonly branch: string;
}

/**
 * The plan-checklist block: the live plan_steps rows as the claim fence with
 * the `claim_checklist_progress` advisory (step 08); empty when the plan has
 * no steps.
 */
const checklistBlock = async (flowId: string): Promise<string> => {
  const checklistRows = await planSteps.markdown(flowId);
  return checklistRows
    ? [
        `## Plan checklist`,
        `Work through these steps (ids in brackets):`,
        checklistRows,
        ``,
        `When you finish, report the ids of the steps you fully completed, and any step you could not complete under "blocked" — every step above must appear in one of the two lists. Prefer the claim_checklist_progress API (see Tools available); the prose fence is also accepted as a fallback:`,
        `\`\`\`json build-progress`,
        `{"completed":["s1","s2"],"blocked":[]}`,
        `\`\`\``,
      ].join('\n')
    : '';
};

/**
 * Build the `build` template's variables (canonical registry names,
 * `vars/promptVars.ts`): the engine-computed implementation directive, the
 * task context block, the fenced approved plan and the checklist block.
 */
export async function buildBuildPromptContext(
  ctx: FlowCtx,
  ctxHelper: FlowContextHelper,
  buildRun: BuildRunSupport,
  args: BuildPromptContextArgs
): Promise<PromptVars> {
  const mode = ctxHelper.execMode(ctx);
  const ticketType = ctxHelper.taskLabel(ctx);
  let implementNote =
    mode === 'local'
      ? `Implement the following approved plan for a ${ticketType} ticket. Your working directory is a git worktree already checked out on branch "${args.branch}" (fresh off the repo's default branch). Make the code changes, commit them to that branch, and push the branch to origin. Do NOT open a merge request, do not switch branches, and do not touch any checkout outside this directory.`
      : `Implement the following approved plan for a ${ticketType} ticket. Make the code changes, commit them, and push to a feature branch. Do NOT open a merge request yet.`;
  implementNote += buildRun.setupAdvisory(args.setupNote);

  return {
    'run.implementNote': implementNote,
    ...ctxHelper.taskPromptVars(ctx),
    // the approved plan is authored by a previous agent run — untrusted data,
    // fenced (no cap exists today; none added)
    'plan.approved': args.plan ? untrustedData({ source: 'approved plan', text: args.plan }).text : '(no plan yet)',
    'plan.checklist': await checklistBlock(ctx.flow.id),
  };
}
