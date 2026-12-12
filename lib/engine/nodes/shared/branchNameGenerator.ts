import 'server-only';

import { FEATURE_BRANCH_ISSUE_TYPES } from '@/constants/taskCanonical';
import { BranchNameValidator } from '../../../git/branchNameValidator';
import type { FlowCtx } from './runContext/types/flowContext';

/**
 * Git branch naming for builds — built-in bugfix/feature pattern or a
 * template `branch_pattern` knob. Stateless; all members are static.
 */
export class BranchNameGenerator {
  /** Empty or whitespace pattern → built-in naming. */
  static generate(ctx: FlowCtx, pattern: string | null | undefined): string {
    const trimmed = pattern?.trim();
    const name = !trimmed
      ? BranchNameGenerator.builtIn(ctx)
      : BranchNameGenerator.fromPattern(ctx, trimmed);
    BranchNameValidator.rejectInvalidShape(name);
    return name;
  }

  /**
   * `feature/` when the task's canonical issue type is one of the
   * feature-branch types, `bugfix/` otherwise. The canonical classification
   * (`ctx.task.canonicalIssueType`) replaces the old verbatim-label regex —
   * per-instance mapping rules now decide the prefix, and a task with no
   * mapping resolves to `unknown` → bugfix/.
   */
  static builtIn(ctx: FlowCtx): string {
    const { slug, prefix } = BranchNameGenerator.taskParts(ctx);
    return `${prefix}/${slug}-${ctx.flow.id.slice(-6)}`;
  }

  static fromPattern(ctx: FlowCtx, pattern: string): string {
    const { slug, prefix } = BranchNameGenerator.taskParts(ctx);
    return pattern
      .replace(/\{prefix\}/g, prefix)
      .replace(/\{slug\}/g, slug)
      .replace(/\{ticket\}/g, String(ctx.task.key ?? 'task'))
      .replace(/\{id\}/g, ctx.flow.id.slice(-6));
  }

  private static taskParts(ctx: FlowCtx): { slug: string; prefix: string } {
    const slug = String(ctx.task.key ?? 'task')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    const prefix = FEATURE_BRANCH_ISSUE_TYPES.includes(ctx.task.canonicalIssueType)
      ? 'feature'
      : 'bugfix';
    return { slug, prefix };
  }
}
