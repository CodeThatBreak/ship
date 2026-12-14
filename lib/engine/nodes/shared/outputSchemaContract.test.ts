import { describe, expect, it } from 'vitest';
import { outputSchemaContract } from './outputSchemaContract';

const LABEL = 'Test Node';

/** A representative template-authored output_schema (the script-node shape). */
const schema = {
  type: 'object',
  required: ['severity'],
  properties: {
    severity: { type: 'string', enum: ['low', 'med', 'high'] },
    count: { type: 'integer', minimum: 1 },
    summary: { type: 'string' },
  },
};

describe('outputSchemaContract — the shared output-schema → Zod contract boundary', () => {
  it('no declared schema: the contract is still "must be a JSON object"', () => {
    const contract = outputSchemaContract(null, LABEL);
    expect(contract.safeParse({ anything: 'passes' }).success).toBe(true);
  });

  it('a declared schema converts: a valid payload passes the contract', () => {
    const contract = outputSchemaContract(schema, LABEL);
    expect(contract.safeParse({ severity: 'high', count: 2, summary: 'ok' }).success).toBe(true);
  });

  it('a declared schema converts: a missing required field fails', () => {
    const contract = outputSchemaContract(schema, LABEL);
    expect(contract.safeParse({ summary: 'no severity' }).success).toBe(false);
  });

  it('a declared schema converts: an enum violation fails', () => {
    const contract = outputSchemaContract(schema, LABEL);
    expect(contract.safeParse({ severity: 'catastrophic' }).success).toBe(false);
  });

  it('a declared schema converts: a non-integer number fails the integer field', () => {
    const contract = outputSchemaContract(schema, LABEL);
    expect(contract.safeParse({ severity: 'low', count: 1.5 }).success).toBe(false);
  });

  it('a malformed (array) schema is a loud authoring error, not a silent pass', () => {
    expect(() => outputSchemaContract([schema], LABEL)).toThrow(`${LABEL}: invalid output schema`);
  });

  it('a non-object declared value is not a schema: the loose object contract applies', () => {
    const contract = outputSchemaContract('type: object', LABEL);
    expect(contract.safeParse({ any: 'shape' }).success).toBe(true);
  });
});
