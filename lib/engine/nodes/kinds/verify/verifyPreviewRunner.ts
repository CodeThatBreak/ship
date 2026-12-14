import 'server-only';

import type { NodeRow } from '../../../../db/rows';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { NodeSupport } from '../../shared/nodeSupport';
import { nodeSupport } from '@/lib/composition/container';
import { flowCtxHelper } from '../../shared/runContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import { worktreeManager } from '../../../runtime/worktreeLifecycle';
import type { WorktreeManager } from '../../../runtime/worktreeLifecycle/worktreeManager';
import { sandboxManager } from '../../../runtime/sandboxes/sandboxRuntime';
import type { SandboxManager } from '../../../runtime/sandboxes/sandboxManager';
import { withHeartbeat } from '../../../runtime/sandboxes/utils/withHeartbeat';
import { EVENT_CODE } from '@/constants/eventCodes';
import type { VerifyDef } from '../../schemas/declarativeSchemas';
import { buildVerifySandboxSpec } from './verifySandboxSpec';

/**
 * VerifyPreviewRunner — HOW one deploy-to-inspect preview happens (the
 * VerifyFixRunner split: the node loop owns WHEN, this runner owns HOW):
 * ensure the flow worktree, build the same spec a verification run would,
 * and bring the sandbox up — WITHOUT claiming the node or touching its
 * status/output/verdict. Failures are lifecycle events, never throws: the
 * preview door runs detached (bg with no node claim), so a throw could only
 * strand the user with no signal. The preview container lives until the
 * user tears it down, a real verify run adopts + destroys it, or the
 * startup sweeper reconciles it.
 */
export class VerifyPreviewRunner {
  constructor(
    private readonly support: NodeSupport = nodeSupport,
    private readonly ctxHelper: FlowContextHelper = flowCtxHelper,
    private readonly worktrees: WorktreeManager = worktreeManager,
    private readonly sandboxes: SandboxManager = sandboxManager
  ) {}

  /** Bring the preview sandbox up beside `node`. Returns true (handled) —
   *  every failure path is a lifecycle event, never a throw. */
  async preview(args: { ctx: FlowCtx; node: NodeRow; cfg: VerifyDef; label: string }): Promise<boolean> {
    const { ctx, node, cfg, label } = args;
    const recordedBranch = typeof node.input?.branchName === 'string' ? node.input.branchName : null;
    const branch = recordedBranch ?? ctx.flow.mrBranch ?? this.ctxHelper.buildBranch(ctx);
    let worktreeDir: string;
    try {
      const binding = await this.worktrees.ensureFlowWorktree(ctx, branch, { nodeId: node.id });
      if (binding.dir == null) {
        await this.support.emitLifecycle(
          ctx.flow.id,
          node.id,
          `${label}: preview unavailable — verification sandboxes are local-mode only (cloud sandboxes are not supported yet)`,
          undefined,
          undefined,
          { code: EVENT_CODE.VERIFY_PREVIEW_FAILED, attemptId: node.attemptId ?? undefined }
        );
        return true;
      }
      worktreeDir = binding.dir;
    } catch (e: unknown) {
      await this.support.emitLifecycle(
        ctx.flow.id,
        node.id,
        `${label}: preview deploy failed — ${e instanceof Error ? e.message : String(e)}`,
        undefined,
        undefined,
        { code: EVENT_CODE.VERIFY_PREVIEW_FAILED, attemptId: node.attemptId ?? undefined }
      );
      return true;
    }
    try {
      await withHeartbeat(
        this.support,
        node.id,
        this.sandboxes.ensureNodeSandbox({
          ctx,
          nodeId: node.id,
          spec: buildVerifySandboxSpec(cfg, worktreeDir),
          healthPath: cfg.health_path,
          healthTimeoutMs: cfg.health_timeout_ms,
          // T11: preview rows carry the preview marker (no attempt) so a
          // later Stop preview is conditional on it and can never destroy
          // a sandbox a real run has since adopted + re-stamped
          preview: true,
        })
      );
    } catch (e: unknown) {
      await this.support.emitLifecycle(
        ctx.flow.id,
        node.id,
        `${label}: preview deploy failed — ${e instanceof Error ? e.message : String(e)}`,
        undefined,
        undefined,
        { code: EVENT_CODE.VERIFY_PREVIEW_FAILED, attemptId: node.attemptId ?? undefined }
      );
    }
    return true;
  }

  /** Tear the preview sandbox down. Idempotent — an absent row is a no-op
   *  in the manager; the verification record is untouched either way.
   *  `previewOnly` (T11) makes the destroy conditional on the preview
   *  marker: a sandbox a run adopted is no longer preview-marked, so Stop
   *  preview can never kill a running verification's sandbox. */
  async stop(nodeId: string): Promise<void> {
    await this.sandboxes.destroyNodeSandbox(nodeId, { reason: 'preview torn down by user', previewOnly: true });
  }
}
