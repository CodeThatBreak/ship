import { describe, expect, it } from 'vitest';
import { defaultNodeTrigger, nextDraftName, uniqueKey, type Draft } from './draft';
import type { EditorNode } from './types';

const node = (key: string): EditorNode => ({
  key,
  nodeTemplateId: 'nt_x',
  label: key,
  overrideLabel: null,
  trigger: { type: 'auto' },
  joinMode: 'all',
  config: {},
  inputMap: {},
  kind: 'agent',
  icon: 'bot',
  catalogName: key,
  catalogKey: null,
  isBuiltin: false,
});

describe('uniqueKey', () => {
  it('prefixes slugs that do not start with a letter (CR-032)', () => {
    expect(uniqueKey('2plan', [])).toBe('n_2plan');
    expect(uniqueKey('_foo', [])).toBe('n_foo');
  });

  it('avoids collisions after normalization', () => {
    const nodes = [node('n_plan')];
    expect(uniqueKey('plan', nodes)).toBe('n_plan_2');
  });
});

describe('nextDraftName', () => {
  const draft = (pendingDefs: Draft['pendingDefs']): Draft => ({
    template: { id: 't1', name: 'T', description: null, version: 1, isBuiltin: false, trigger: {} },
    nodes: [],
    edges: [],
    pendingDefs,
  });

  it('labels a verify node instead of falling back to Custom node', () => {
    expect(nextDraftName('verify', draft(undefined))).toBe('Verify node');
  });

  it('suffixes a colliding verify name', () => {
    const def = {
      draftId: 'draft:0',
      kind: 'verify',
      name: 'Verify node',
      icon: 'ShieldCheck',
      description: null,
      config: {},
    };
    expect(nextDraftName('verify', draft({ 'draft:0': def }))).toBe('Verify node 2');
  });

  it('falls back to Custom node for an unknown kind', () => {
    expect(nextDraftName('bogus', draft(undefined))).toBe('Custom node');
  });
});

describe('defaultNodeTrigger — fresh-instance approval defaults (plan §6.3)', () => {
  it('defaults the approval gate ON for plan and build instances', () => {
    expect(defaultNodeTrigger('nt_plan')).toEqual({ type: 'auto', wait_for_approval: true });
    expect(defaultNodeTrigger('nt_build')).toEqual({ type: 'auto', wait_for_approval: true });
  });

  it('defaults the gate OFF for every other kind', () => {
    expect(defaultNodeTrigger('nt_start')).toEqual({ type: 'auto' });
    expect(defaultNodeTrigger('nt_resolve')).toEqual({ type: 'auto' });
    expect(defaultNodeTrigger('draft:0')).toEqual({ type: 'auto' });
  });
});
