import { describe, expect, it } from 'vitest';
import { TRIGGER_TYPES } from '@/components/templateEditor/constants/editorCopy';

describe('TRIGGER_TYPES', () => {
  it('offers the three start modes and no approval type (approval is the independent gate)', () => {
    expect(Object.keys(TRIGGER_TYPES)).toEqual(['auto', 'manual', 'debounced']);
  });
});
