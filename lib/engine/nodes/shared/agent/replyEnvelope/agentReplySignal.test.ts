/**
 * The agent reply signal (§ shared/agent/reply-envelope): the sibling of the
 * error envelope — the agent is speaking, not failing. These are the pinned
 * tests from the design doc §7: the schema, the envelope recognition, and
 * the signal construction.
 */
import { describe, expect, it } from 'vitest';
import { AgentReplySignal, AgentReplySchema, REPLY_ENVELOPE_KEY } from './replyEnvelopeExports';

describe('AgentReplySchema — free text only in v1', () => {
  it('message is required and must be non-empty', () => {
    expect(AgentReplySchema.safeParse({ message: 'which invoice do you mean?' }).success).toBe(true);
    // missing message
    expect(AgentReplySchema.safeParse({}).success).toBe(false);
    // empty message
    expect(AgentReplySchema.safeParse({ message: '' }).success).toBe(false);
  });

  it('is a loose object — extra keys pass through (the backward-compat hook for a later options list)', () => {
    const result = AgentReplySchema.safeParse({
      message: 'which invoice do you mean?',
      options: ['A', 'B'],
    });
    if (!result.success) throw new Error(`expected the extras to pass, got ${JSON.stringify(result.error.issues)}`);
    expect(result.data).toEqual({ message: 'which invoice do you mean?', options: ['A', 'B'] });
  });
});

describe('AgentReplySignal.reported — recognize the reply envelope and nothing else', () => {
  it('recognizes the envelope and tolerates stray agent keys around it', () => {
    const reply = { message: 'which invoice do you mean?' };
    expect(AgentReplySignal.reported({ [REPLY_ENVELOPE_KEY]: reply, extra: 'stray agent keys pass through' })).toEqual(
      reply
    );
  });

  it('a root-level message is not a reply', () => {
    expect(AgentReplySignal.reported({ message: 'root-level message' })).toBeNull();
  });

  it('an envelope with a missing or empty message is not a reply', () => {
    expect(AgentReplySignal.reported({ [REPLY_ENVELOPE_KEY]: {} })).toBeNull();
    expect(AgentReplySignal.reported({ [REPLY_ENVELOPE_KEY]: { message: '' } })).toBeNull();
  });

  it('a non-object is not a reply', () => {
    expect(AgentReplySignal.reported('reply?')).toBeNull();
    expect(AgentReplySignal.reported(42)).toBeNull();
    expect(AgentReplySignal.reported(null)).toBeNull();
  });
});

describe('AgentReplySignal — the signal itself', () => {
  it('carries the reply verbatim under a signal name', () => {
    const response = `{"${REPLY_ENVELOPE_KEY}": {"message": "which invoice do you mean?"}}`;
    const signal = new AgentReplySignal({
      reply: { message: 'which invoice do you mean?' },
      response,
    });
    expect(signal).toBeInstanceOf(Error);
    expect(signal.name).toBe('AgentReplySignal');
    expect(signal.reply).toEqual({ message: 'which invoice do you mean?' });
    expect(signal.message).toBe('which invoice do you mean?');
  });

  it('validates the reply at construction — an invalid reply never becomes a signal', () => {
    const response = `{"${REPLY_ENVELOPE_KEY}": {}}`;
    expect(() =>
      new AgentReplySignal({
        reply: {} as { message: string },
        response,
      })
    ).toThrow();
  });
});
