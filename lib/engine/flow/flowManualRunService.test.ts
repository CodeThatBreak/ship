import { describe, expect, it, vi } from 'vitest';
import { NodeDefinition } from '../nodes/shared/nodeDefinition';
import { FlowManualRunService } from './flowManualRunService';
import type { ManualRunHost } from './types/manualRunHost';

// ── db mock (hoisted): teardownPreviewSandbox's T11 node-status guard reads
// the node row directly, mirroring previewNodeSandbox ───────────────────────
const nodeFindFirst = vi.hoisted(() => vi.fn());

vi.mock('../../db/app', () => ({
  db: { prisma: { node: { findFirst: nodeFindFirst } } },
}));

/** A full prisma node row (NodeRow-parseable) in the given status. */
const prismaNodeRow = (status: string) => ({
  id: 'node-1',
  flowId: 'flow-1',
  nodeKey: 'verify_1',
  type: 'verify',
  status,
  attemptId: 'att_1',
  agentId: null,
  agentRef: null,
  sessionId: null,
  label: null,
  config: {},
  joinMode: null,
  input: {},
  output: {},
  startedAt: null,
  finishedAt: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
});

/**
 * The preview door's kind gate (unit): a def that does not override the
 * preview hooks (the base defaults) is rejected before any DB read, claim or
 * background work — the panel only offers Deploy on verify nodes, but the
 * action route is generic `run_node`-adjacent surface and must refuse loudly
 * for every other kind. The joins-skip + detached-bring-up paths share
 * runNodeManual's tested shapes (duplicateTrigger suite) and the runner's
 * own suite (verifyPreviewRunner.test.ts).
 */
describe('FlowManualRunService preview door', () => {
  /** A def-shaped object whose preview hooks are the BASE defaults (no override). */
  const baseDef = (): NodeDefinition =>
    Object.create(NodeDefinition.prototype) as NodeDefinition;

  const hostWith = (def: NodeDefinition): ManualRunHost =>
    ({
      defOf: vi.fn().mockResolvedValue(def),
      graph: vi.fn(),
      joinSatisfied: vi.fn(),
      inheritedInput: vi.fn(),
      nodeConfigFor: vi.fn(),
      ctx: vi.fn(),
      claimTrigger: vi.fn(),
      bg: vi.fn(),
      runNode: vi.fn(),
      postTerminal: vi.fn(),
      nodeStatus: vi.fn(),
    }) as unknown as ManualRunHost;

  it('previewNodeSandbox rejects a kind without preview support before any work', async () => {
    const host = hostWith(baseDef());
    const service = new FlowManualRunService(host);

    await expect(service.previewNodeSandbox('flow-1', 'build')).rejects.toThrowError(
      expect.objectContaining({ message: expect.stringContaining('does not support sandbox preview') })
    );
    expect(host.bg).not.toHaveBeenCalled();
    expect(host.claimTrigger).not.toHaveBeenCalled();
  });

  it('teardownPreviewSandbox rejects a kind without preview support', async () => {
    const host = hostWith(baseDef());
    const service = new FlowManualRunService(host);

    await expect(service.teardownPreviewSandbox('flow-1', 'build')).rejects.toThrowError(
      expect.objectContaining({ message: expect.stringContaining('does not support sandbox preview') })
    );
    expect(host.ctx).not.toHaveBeenCalled();
  });

  /** A def overriding the preview hooks (the preview-support discriminator). */
  const previewDef = (): NodeDefinition => {
    const def = Object.create(NodeDefinition.prototype) as NodeDefinition;
    def.previewSandbox = vi.fn().mockResolvedValue(true);
    def.stopPreviewSandbox = vi.fn().mockResolvedValue(true);
    return def;
  };

  it('teardownPreviewSandbox refuses to destroy the sandbox of a running node (T11 — stop preview cannot kill a verification)', async () => {
    nodeFindFirst.mockResolvedValue(prismaNodeRow('running'));
    const def = previewDef();
    const host = hostWith(def);
    const service = new FlowManualRunService(host);

    await expect(service.teardownPreviewSandbox('flow-1', 'verify_1')).rejects.toThrowError(
      expect.objectContaining({ message: expect.stringContaining('its run owns the sandbox already') })
    );
    expect(def.stopPreviewSandbox).not.toHaveBeenCalled();
    expect(host.ctx).not.toHaveBeenCalled();
  });

  it('teardownPreviewSandbox proceeds for a non-running node', async () => {
    nodeFindFirst.mockResolvedValue(prismaNodeRow('pending'));
    const def = previewDef();
    const host = hostWith(def);
    (host.ctx as ReturnType<typeof vi.fn>).mockResolvedValue({ flow: { id: 'flow-1' } });
    const service = new FlowManualRunService(host);

    await service.teardownPreviewSandbox('flow-1', 'verify_1');

    expect(def.stopPreviewSandbox).toHaveBeenCalledTimes(1);
  });
});
