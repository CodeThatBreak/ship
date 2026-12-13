import 'server-only';

import { localGit } from '../../../../git/local/localGit';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import { flowCtxHelper } from '../../shared/runContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { NodeSupport } from '../../shared/nodeSupport';
import { nodeSupport } from '@/lib/composition/container';
import type { AgentRunResult } from '../../../ports/agentPort';
import { BranchNameGenerator } from '../../shared/branchNameGenerator';
import { setupAdvisory } from '../../shared/constants/setupAdvisory';
import { configString } from '../../../templates/nodeConfig';
import { worktreeManager } from '../../../runtime/worktreeLifecycle';

/**
 * The run machinery for the build def: branch assignment, the local worktree
 * lifecycle, result-branch detection and the review diff artifact.
 * Composition, not inheritance — `BuildNode` owns its `run()` end-to-end over
 * this helper and builds it from its own injected services, so a test stub
 * rides the same seam into every method.
 */
export class BuildRunSupport {
  constructor(
    private readonly support: NodeSupport = nodeSupport,
    private readonly ctxHelper: FlowContextHelper = flowCtxHelper
  ) {}

  // ── branch assignment ──────────────────────────────────────────────────────

  /**
   * Branch name from the `branch_pattern` knob (empty = built-in bugfix/feature
   * naming). Tokens: {prefix} {slug} {ticket} {id} — many repos enforce
   * branch-name patterns via pre-receive hooks.
   */
  branchName(ctx: FlowCtx, config: Record<string, unknown>): string {
    const pattern = configString(config, 'branch_pattern');
    return BranchNameGenerator.generate(ctx, pattern);
  }

  /** The flow's existing branch, or the built-in name before the first build. */
  flowBranch(ctx: FlowCtx): string {
    return ctx.flow.mrBranch ?? this.ctxHelper.buildBranch(ctx);
  }

  // ── worktree lifecycle (local mode; `ensureFlowWorktree` is a no-op in cloud) ──

  /**
   * Ensure this run's branch has a local worktree and return the binding:
   * the checkout directory (null in cloud mode) and the non-fatal per-flow
   * dependency-setup note for the agent's run/refine instructions.
   */
  async worktree(
    ctx: FlowCtx,
    branch: string,
    nodeId: string
  ): Promise<{ worktree: string | null; setupNote: string | null }> {
    const binding = await worktreeManager.ensureFlowWorktree(ctx, branch, { nodeId });
    return { worktree: binding.dir, setupNote: binding.setupNote };
  }

  /**
   * The deps-setup advisory appended to run/refine instructions (empty when
   * setup succeeded): the agent self-repairs by running the repo's dependency
   * setup itself before building/testing. Delegates to the ONE author in
   * `shared/constants/setupAdvisory` (prompt-mechanism §3.4) — the harness's
   * worktree-ensure path renders through the same constant.
   */
  setupAdvisory(setupNote: string | null | undefined): string {
    return setupAdvisory(setupNote);
  }

  // ── run-finish facts ────────────────────────────────────────────────────────

  /** The run cwd's actual git HEAD (local mode only — the developer's hub
   *  checkout must never be read as the build branch). */
  async currentBranch(ctx: FlowCtx): Promise<string | null> {
    if (this.ctxHelper.execMode(ctx) !== 'local') return null;
    return (await localGit.currentBranch(this.ctxHelper.requireRunCwd(ctx))) ?? null;
  }

  /** The branch the agent run reported pushing (cloud runs). */
  reportedBranch(result: AgentRunResult): string | null {
    return result.git?.branches?.[0]?.branch ?? null;
  }

  /**
   * The branch a finished build actually pushed: local mode reads the
   * worktree's HEAD; cloud reads the agent's reported branch. `fallback` is
   * the branch the run was assigned at start.
   */
  async resultBranch(ctx: FlowCtx, result: AgentRunResult, fallback: string): Promise<string> {
    const branch =
      this.ctxHelper.execMode(ctx) === 'local'
        ? await localGit.currentBranch(this.ctxHelper.requireRunCwd(ctx))
        : this.reportedBranch(result);
    return branch ?? fallback;
  }

  /**
   * The branch a chat-refine follow-up pushed: the flow's branch wins (a
   * follow-up always runs on it); local mode reads the worktree's HEAD, cloud
   * the agent's report. Null when neither exists — refiners save the agent's
   * reply as the diff content instead.
   */
  async refineBranch(ctx: FlowCtx, result: AgentRunResult): Promise<string | null> {
    return (
      ctx.flow.mrBranch ??
      (this.ctxHelper.execMode(ctx) === 'local' ? await this.currentBranch(ctx) : this.reportedBranch(result))
    );
  }

  /**
   * The per-branch review diff artifact — the "finish" artifact every build
   * terminal shares (fresh build, step build, refine follow-up): the raw diff
   * as content, branch + stat (+ caller extras) as meta. `noDiffContent`
   * overrides the no-diff placeholder.
   *
   * T14 (item 6, honest partial): the diff cannot ride `RunOutcome.artifact`
   * into the terminal batch — `BuildOutput.latestArtifact` must carry the
   * artifact's id, and the batch's `saveArtifact` generates that id inside
   * the transaction (`nodeDefinition.applyOutcome`) without returning it to
   * the outcome. So the save stays pre-terminal, made duplicate-safe
   * instead: when the node's latest diff artifact already carries this
   * branch and identical content (a crash between this save and the
   * terminal write, then a recovery re-entry), the existing row is reused
   * rather than duplicated. A genuinely new diff still saves a new version.
   */
  async diffArtifact(
    ctx: FlowCtx,
    nodeId: string,
    branch: string,
    opts: { noDiffContent?: string; extraMeta?: Record<string, unknown> } = {}
  ): Promise<{ id: string; stat: string | undefined }> {
    const diff = await this.ctxHelper.makeDiff(ctx, branch);
    const content = diff ? diff.raw : (opts.noDiffContent ?? '(diff unavailable)');
    const metaString = (meta: unknown, key: string): string | null => {
      if (meta == null || typeof meta !== 'object' || Array.isArray(meta)) return null;
      const value: unknown = Reflect.get(meta, key);
      return typeof value === 'string' ? value : null;
    };
    const existing = await this.support.latestArtifact(ctx.flow.id, 'diff', { nodeId });
    if (existing && existing.content === content && metaString(existing.meta, 'branch') === branch) {
      return { id: existing.id, stat: metaString(existing.meta, 'stat') ?? diff?.stat };
    }
    const art = await this.support.saveArtifact(nodeId, ctx.flow.id, 'diff', content, {
      branch,
      stat: diff?.stat ?? '',
      ...opts.extraMeta,
    });
    return { id: art.id, stat: diff?.stat };
  }
}
