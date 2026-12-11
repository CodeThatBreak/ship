import 'server-only';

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
    const type = String(ctx.task.issueType ?? '').toLowerCase();
    const prefix = /story|feature|task|epic/.test(type) ? 'feature' : 'bugfix';
    return { slug, prefix };
  }
}
