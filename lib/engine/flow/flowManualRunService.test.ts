import { describe, expect, it, vi } from 'vitest';
import { NodeDefinition } from '../nodes/shared/nodeDefinition';
import { FlowManualRunService } from './flowManualRunService';
import type { ManualRunHost } from './types/manualRunHost';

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
});
