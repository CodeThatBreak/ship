import { describe, expect, it } from 'vitest';
import { FLOW_ACTION } from '@/constants/flow';
import { flowActionBodySchema } from './flowActionBody';

describe('flowActionBodySchema', () => {
  it('rejects update_plan_steps without steps (CR-042)', () => {
    const result = flowActionBodySchema.safeParse({
      action: FLOW_ACTION.UPDATE_PLAN_STEPS,
    });
    expect(result.success).toBe(false);
  });

  it('accepts update_plan_steps with an explicit steps array', () => {
    const result = flowActionBodySchema.safeParse({
      action: FLOW_ACTION.UPDATE_PLAN_STEPS,
      steps: [{ title: 'Ship it' }],
    });
    expect(result.success).toBe(true);
  });

  it('rejects the retired approve_plan / approve_build actions (generic approve_node only)', () => {
    for (const action of ['approve_plan', 'approve_build']) {
      const result = flowActionBodySchema.safeParse({ action, nodeKey: 'build' });
      expect(result.success).toBe(false);
    }
  });

  it('preserves named branch facts on create_change_request', () => {
    const result = flowActionBodySchema.parse({
      action: FLOW_ACTION.CREATE_CHANGE_REQUEST,
      nodeKey: 'agent',
      branch: 'feat/active',
    });
    expect(result).toHaveProperty('branch', 'feat/active');
  });

  it('preserves the branch lever on the pipeline action (H1)', () => {
    const result = flowActionBodySchema.parse({
      action: FLOW_ACTION.PIPELINE,
      branch: 'feat/external',
    });
    expect(result).toHaveProperty('branch', 'feat/external');
  });

  it("preserves the branch lever on the review action (C1 — the resolve row's shape)", () => {
    const result = flowActionBodySchema.parse({
      action: FLOW_ACTION.REVIEW,
      model: 'claude-sonnet',
      branch: 'feat/external',
    });
    expect(result).toHaveProperty('branch', 'feat/external');
    expect(result).toHaveProperty('model', 'claude-sonnet');
  });

  it("rejects an empty branch on the review action (same shape as resolve's)", () => {
    const result = flowActionBodySchema.safeParse({
      action: FLOW_ACTION.REVIEW,
      branch: '',
    });
    expect(result.success).toBe(false);
  });

  it('preserves an explicitly selected pipeline node and rejects an empty key', () => {
    const result = flowActionBodySchema.parse({
      action: FLOW_ACTION.PIPELINE,
      nodeKey: 'pipeline_secondary',
    });
    expect(result).toHaveProperty('nodeKey', 'pipeline_secondary');

    const empty = flowActionBodySchema.safeParse({
      action: FLOW_ACTION.PIPELINE,
      nodeKey: '',
    });
    expect(empty.success).toBe(false);
  });

  it("rejects an empty branch on the pipeline action (same shape as resolve's)", () => {
    const result = flowActionBodySchema.safeParse({
      action: FLOW_ACTION.PIPELINE,
      branch: '',
    });
    expect(result.success).toBe(false);
  });

  it('requires config for set_node_config', () => {
    const missing = flowActionBodySchema.safeParse({
      action: FLOW_ACTION.SET_NODE_CONFIG,
      nodeKey: 'plan',
    });
    expect(missing.success).toBe(false);

    const ok = flowActionBodySchema.safeParse({
      action: FLOW_ACTION.SET_NODE_CONFIG,
      nodeKey: 'plan',
      config: { foo: 'bar' },
    });
    expect(ok.success).toBe(true);
  });

  it('requires chosen for choose_node', () => {
    const missing = flowActionBodySchema.safeParse({
      action: FLOW_ACTION.CHOOSE_NODE,
      nodeKey: 'decision',
    });
    expect(missing.success).toBe(false);
  });

  it('drops the retired modal prompt override from review/resolve/pipeline actions', () => {
    const actions = [FLOW_ACTION.REVIEW, FLOW_ACTION.RESOLVE, FLOW_ACTION.PIPELINE] as const;
    for (const action of actions) {
      const result = flowActionBodySchema.parse({
        action,
        prompt: 'body text',
        promptIsBody: true,
        model: 'claude-sonnet',
      });
      expect(result).not.toHaveProperty('prompt');
      expect(result).not.toHaveProperty('promptIsBody');
      // The model selection stays: the footer re-run buttons still send it.
      expect(result).toHaveProperty('model', 'claude-sonnet');
    }
  });

  it('still accepts prompt/model on run_node for the chat first-turn path', () => {
    const result = flowActionBodySchema.safeParse({
      action: FLOW_ACTION.RUN_NODE,
      nodeKey: 'build',
      prompt: 'body text',
      model: 'claude-sonnet',
    });
    expect(result.success).toBe(true);
  });
});
