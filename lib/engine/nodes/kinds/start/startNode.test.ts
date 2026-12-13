import { describe, expect, it } from 'vitest';

import { InvalidStartContractError } from '@/modules/startContract/utils';
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import { StartNode } from './startNode';

const ctx = {} as unknown as FlowCtx;

describe('StartNode — contract hardening (T28)', () => {
  it('a malformed declared contract fails the run loudly (typed throw, no silent publish)', async () => {
    const node = new StartNode();
    await expect(node.run(ctx, {}, { contract: 'nope' })).rejects.toThrow(InvalidStartContractError);
    await expect(node.run(ctx, {}, { contract: [{ key: 'repo', type: 'bogus' }] })).rejects.toThrow(
      /invalid start contract/
    );
  });

  it('recover() never reports recovered without a terminal — it is manual', async () => {
    const node = new StartNode();
    const result = await node.recover();
    expect(result.kind).toBe('manual');
    expect(result).not.toEqual({ kind: 'recovered' });
    if (result.kind !== 'manual') throw new Error('expected a manual recovery result');
    expect(result.reason).toMatch(/no persisted run/);
  });
});
