import { describe, expect, it } from 'vitest';
import { nodeTypeLabel } from '@/components/builder/editor/utils/nodeTypeLabel';

describe('nodeTypeLabel', () => {
  it('labels built-in nodes when no declarative kind is present', () => {
    expect(nodeTypeLabel({ kind: null })).toBe('Built-in');
  });

  it('uses the declarative kind label when present', () => {
    expect(nodeTypeLabel({ kind: 'agent' })).toBe('Agent node');
  });

  it('labels verify nodes instead of showing the raw kind', () => {
    expect(nodeTypeLabel({ kind: 'verify' })).toBe('Verify node');
  });

  it('falls back to an unknown kind value', () => {
    expect(nodeTypeLabel({ kind: 'custom' })).toBe('custom');
  });
});
