import { describe, expect, it } from 'vitest';
import { describeDefault } from '@/components/templateEditor/configFieldLogic';

describe('describeDefault', () => {
  it('uses plain language for an absent default', () => {
    expect(describeDefault(undefined)).toBe('Use default');
    expect(describeDefault('')).toBe('Use default');
  });

  it('shows concrete defaults without parenthetical shorthand', () => {
    expect(describeDefault('agent')).toBe('Default: agent');
  });
});
