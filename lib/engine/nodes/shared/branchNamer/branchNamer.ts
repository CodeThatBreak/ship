import 'server-only';

import { FEATURE_BRANCH_ISSUE_TYPES } from '@/constants/taskCanonical';
import { rejectInvalidBranchNameShape } from '../../../../git/branchName';
import type { FlowCtx } from '../runContext/types/flowContext';

/**
 * Git branch naming for builds — built-in bugfix/feature pattern or a
 * template `branch_pattern` knob.
 */
export class BranchNamer {
  /**
   * `feature/` when the task's canonical issue type is one of the
   * feature-branch types, `bugfix/` otherwise. The canonical classification
   * (`ctx.task.canonicalIssueType`) replaces the old verbatim-label regex —
   * per-instance mapping rules now decide the prefix, and a task with no
   * mapping resolves to `unknown` → bugfix/.
   */
  builtInBranch(ctx: FlowCtx): string {
    const slug = String(ctx.task.key ?? 'task')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    const prefix = this.prefixFor(ctx);
    return `${prefix}/${slug}-${ctx.flow.id.slice(-6)}`;
  }

  fromPattern(ctx: FlowCtx, pattern: string): string {
    const slug = String(ctx.task.key ?? 'task')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    const prefix = this.prefixFor(ctx);
    return pattern
      .replace(/\{prefix\}/g, prefix)
      .replace(/\{slug\}/g, slug)
      .replace(/\{ticket\}/g, String(ctx.task.key ?? 'task'))
      .replace(/\{id\}/g, ctx.flow.id.slice(-6));
  }

  /** Empty or whitespace pattern → built-in naming. */
  branchName(ctx: FlowCtx, pattern: string | null | undefined): string {
    const trimmed = pattern?.trim();
    const name = !trimmed ? this.builtInBranch(ctx) : this.fromPattern(ctx, trimmed);
    rejectInvalidBranchNameShape(name);
    return name;
  }

  private prefixFor(ctx: FlowCtx): 'feature' | 'bugfix' {
    return FEATURE_BRANCH_ISSUE_TYPES.includes(ctx.task.canonicalIssueType) ? 'feature' : 'bugfix';
  }
}
