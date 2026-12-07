/**
 * The standard agent-output validation's envelope handling (step 05): the
 * reply envelope is recognized BEFORE the error envelope — reply-first
 * precedence (locked decision D4, agent-converse-input-wait §7) — and throws
 * the sibling {@link AgentReplySignal}, never an error-code AgentOutputError.
 *
 * Pure unit tests: the validation is a pure function over the response text,
 * so every case is a `StandardOutputValidation` literal with a small zod
 * schema — no database, no pipeline. The shape mirrors how real call sites
 * build it (e.g. `agentOutcome.ts`: label, text, schema, `mustBeObject`,
 * the two message tails).
 */
import { describe, expect, it } from 'vitest';

import {
  AGENT_OUTPUT_ERROR,
  AgentOutputError,
} from '../../agent/outputError/outputErrorExports';
import {
  AgentReplySignal,
} from '../../agent/replyEnvelope/replyEnvelopeExports';
import { validateStandardAgentOutput, type StandardOutputValidation } from './standardOutput';
import { z } from 'zod';

const schema = z.object({ answer: z.string() });

/** A validation shaped the way kinds build it (mirrors `agentOutcome.ts`). */
const validation = (text: string, overrides: Partial<StandardOutputValidation<{ answer: string }>> = {}): StandardOutputValidation<{ answer: string }> => ({
  label: 'agent',
  text,
  schema,
  mustBeObject: true,
  noJsonNote: "the node's output format is configured as json",
  mismatchNote: 'agent: the agent response violated its output schema',
  ...overrides,
});

const caught = (text: string): unknown => {
  try {
    return validateStandardAgentOutput(validation(text));
  } catch (e: unknown) {
    return e;
  }
};

describe('validateStandardAgentOutput — the reply envelope (D4: reply-first precedence)', () => {
  it('a reply envelope throws AgentReplySignal with the reply carried verbatim', async () => {
    const thrown = caught('{"reply": {"message": "which environment should I deploy to?"}}');

    expect(thrown).toBeInstanceOf(AgentReplySignal);
    expect((thrown as AgentReplySignal).reply.message).toBe('which environment should I deploy to?');
  });

  it('reply WINS precedence when BOTH the reply and the error envelope keys are present (pinned: D4)', async () => {
    // a degenerate both-keys response reads as a question, not a failure
    const thrown = caught(
      '{"reply": {"message": "which environment should I deploy to?"}, "output_error": {"reason": "cannot comply"}}'
    );

    expect(thrown).toBeInstanceOf(AgentReplySignal);
    expect((thrown as AgentReplySignal).reply.message).toBe('which environment should I deploy to?');
  });

  it('a genuine error envelope still yields agent_reported (AgentOutputError, not the reply signal)', async () => {
    const thrown = caught('{"output_error": {"reason": "the task input is missing"}}');

    expect(thrown).toBeInstanceOf(AgentOutputError);
    expect((thrown as AgentOutputError).code).toBe(AGENT_OUTPUT_ERROR.AGENT_REPORTED);
    expect((thrown as AgentOutputError).detail.message).toContain('the task input is missing');
  });

  it('a schema-valid response is untouched by the reply branch (the parsed value is returned)', () => {
    const value = validateStandardAgentOutput(validation('{"answer": "deployed to staging"}'));

    expect(value).toEqual({ answer: 'deployed to staging' });
  });

  it('a no_json response is unchanged (no reply envelope, no JSON — the standard no_json error)', async () => {
    const thrown = caught('prose, not json');

    expect(thrown).toBeInstanceOf(AgentOutputError);
    expect((thrown as AgentOutputError).code).toBe(AGENT_OUTPUT_ERROR.NO_JSON);
  });
});
