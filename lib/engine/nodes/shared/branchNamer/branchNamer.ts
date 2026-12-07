import 'server-only';

import { rejectInvalidBranchNameShape } from '../../../../git/branchName';
import type { FlowCtx } from '../runContext/types/flowContext';

/**
 * Git branch naming for builds — built-in bugfix/feature pattern or a
 * template `branch_pattern` knob.
 */
export class BranchNamer {
  builtInBranch(ctx: FlowCtx): string {
    const slug = String(ctx.task.key ?? 'task')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    const type = String(ctx.task.issueType ?? '').toLowerCase();
    const prefix = /story|feature|task|epic/.test(type) ? 'feature' : 'bugfix';
    return `${prefix}/${slug}-${ctx.flow.id.slice(-6)}`;
  }

  fromPattern(ctx: FlowCtx, pattern: string): string {
    const slug = String(ctx.task.key ?? 'task')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    const type = String(ctx.task.issueType ?? '').toLowerCase();
    const prefix = /story|feature|task|epic/.test(type) ? 'feature' : 'bugfix';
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
}
