import { describe, expect, it } from 'vitest';
import { describeDefault, verifyModeHiddenFields } from '@/components/templateEditor/configFieldLogic';

describe('describeDefault', () => {
  it('uses plain language for an absent default', () => {
    expect(describeDefault(undefined)).toBe('Use default');
    expect(describeDefault('')).toBe('Use default');
  });

  it('shows concrete defaults without parenthetical shorthand', () => {
    expect(describeDefault('agent')).toBe('Default: agent');
  });
});

describe('verifyModeHiddenFields', () => {
  it('command mode hides the agent-mode knobs, keeps the command', () => {
    const hidden = verifyModeHiddenFields('command');
    expect(hidden.has('verify_model')).toBe(true);
    expect(hidden.has('verify_prompt_body')).toBe(true);
    expect(hidden.has('verify_command')).toBe(false);
  });

  it('agent mode hides the command (it is ignored), keeps the agent knobs', () => {
    const hidden = verifyModeHiddenFields('agent');
    expect(hidden.has('verify_command')).toBe(true);
    expect(hidden.has('verify_model')).toBe(false);
    expect(hidden.has('verify_prompt_body')).toBe(false);
  });

  it('the report contract is mode-invariant — output_schema never hides', () => {
    for (const mode of ['command', 'agent']) {
      expect(verifyModeHiddenFields(mode).has('output_schema')).toBe(false);
      expect(verifyModeHiddenFields(mode).has('verify_mode')).toBe(false);
    }
  });
});
