import { describe, expect, it } from 'vitest';
import { DecisionDefSchema } from '../../schemas/declarativeSchemas';
import { decisionOutputContract } from './schema';

describe('DecisionDefSchema', () => {
  it('does not retain the legacy single global expression field', () => {
    const parsed = DecisionDefSchema.parse({
      source: 'expression',
      expression: 'true',
      choices: [{ label: 'a', condition: 'true' }],
    });
    expect('expression' in parsed).toBe(false);
  });

  it('rejects duplicate choice labels at save time (T21)', () => {
    expect(() =>
      DecisionDefSchema.parse({
        source: 'manual',
        choices: [{ label: 'ship' }, { label: 'hold' }, { label: 'ship' }],
      })
    ).toThrow(/duplicate choice label/);
  });

  it('rejects reserved pass keys at save time (T21)', () => {
    for (const key of ['chosen', 'rationale', ' chosen ']) {
      expect(() =>
        DecisionDefSchema.parse({
          source: 'manual',
          choices: [{ label: 'ship' }],
          pass: { [key]: 'task.key' },
        })
      ).toThrow(/reserved by the decision output contract/);
    }
  });

  it('accepts distinct labels and ordinary pass keys', () => {
    const parsed = DecisionDefSchema.parse({
      source: 'manual',
      choices: [{ label: 'ship' }, { label: 'hold' }],
      pass: { ticket: 'task.key' },
    });
    expect(parsed.pass).toEqual({ ticket: 'task.key' });
  });

  it('the run contract compiled from an instance config publishes its pass fields (T21)', () => {
    const instance = DecisionDefSchema.parse({
      source: 'manual',
      choices: [{ label: 'ship' }],
      pass: { ticket: 'task.key' },
    });
    const contract = decisionOutputContract(instance);
    expect(contract.parse({ chosen: ['ship'], rationale: 'ok', ticket: 'DEC-1' })).toEqual({
      chosen: ['ship'],
      rationale: 'ok',
      ticket: 'DEC-1',
    });
  });
});
