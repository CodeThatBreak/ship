import 'server-only';

import { prompts } from '../../../prompts/promptLibrary';
import { NODE_KEYS } from '../../../constants/nodeKeys';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import { BuildRunSupport } from './buildRunSupport';
import { buildBuildPromptContext } from './buildPromptContext';

/**
 * BuildPromptAssembler — the build kind's ONE prompt assembly path
 * (coding-patterns §3.11, the `<kind>-prompt` slot): the branch name,
 * instruction text, plan/checklist blocks and resolve/assemble route shared
 * by `run` and `previewPrompt`, so the preview cannot drift from the prompt
 * a run actually sends (CR-004).
 *
 * The template variables come from {@link buildBuildPromptContext} (§3.3) —
 * one vars computation for every path below.
 *
 * Invariant: a first-turn body (`promptIsBody`) is resolved as the FULL
 * edited body — the build template is body-only, so plan, checklist and
 * instructions all render inside the body and a light edit keeps them.
 *
 * Must never: grow a second assembly path for run vs preview, or cap/trim
 * the plan silently.
 */
export class BuildPromptAssembler {
  constructor(
    private readonly buildRun: BuildRunSupport,
    private readonly ctxHelper: FlowContextHelper
  ) {}

  /**
   * Shared build prompt assembly for `run` and `previewPrompt` — one branch
   * name, instruction text, checklist block, and resolve/assemble path.
   */
  async assemble(
    ctx: FlowCtx,
    config: Record<string, unknown>,
    args: {
      /** the approved plan content; null renders the "(no plan yet)" placeholder */
      plan: string | null;
      promptOverride: string | null;
      promptIsBody?: boolean;
      setupNote: string | null;
      /** C1 (build-standalone-flows.md): the named branch fact's git ref when
       *  the run builds on one — replaces the knob-derived branch the
       *  assembly would otherwise compute */
      branch?: string;
    }
  ): Promise<{ configBody: string | null; assembly: ReturnType<typeof prompts.assemblePrompt> }> {
    // the caller's named branch wins (C1); otherwise the knob-derived branch.
    // The branch feeds the local-mode instruction wording only — it is NOT a
    // prompt var (prompt-mechanism.md F3.5).
    const branch = args.branch != null ? args.branch : this.buildRun.branchName(ctx, config);
    const vars = await buildBuildPromptContext(ctx, this.ctxHelper, this.buildRun, {
      plan: args.plan,
      setupNote: args.setupNote,
      branch,
    });

    const configBody = args.promptOverride;
    if (configBody) {
      if (args.promptIsBody) {
        // the `prompt_body` config knob and the chat first turn both resolve
        // here: the body is the FULL edited body — the build template is
        // body-only, so plan, checklist and instructions all render inside
        // the body, and a light edit of the prefilled body keeps them.
        // Distinct from review/resolve/pipeline, whose internal blocks
        // carry the contracts and re-append around their body slot.
        return {
          configBody,
          assembly: prompts.assemblePrompt(NODE_KEYS.BUILD, vars, { body: configBody }),
        };
      }
      const final = prompts.resolve(NODE_KEYS.BUILD, vars, configBody);
      return {
        configBody,
        assembly: {
          body: configBody.trim(),
          blocks: [],
          final,
          warnings: [],
        },
      };
    }

    const assembly = prompts.assemblePrompt(NODE_KEYS.BUILD, vars);
    return { configBody: null, assembly };
  }
}
