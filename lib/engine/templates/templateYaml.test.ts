import { describe, expect, it } from 'vitest';
import { exportTemplateYaml, parseTemplateYaml } from './templateYaml';
import { YamlTemplateError } from './yamlTemplateError';

describe('parseTemplateYaml', () => {
  it('parses nodes and edges from the SDLC fixture shape', () => {
    const parsed = parseTemplateYaml(`
name: Mini
trigger:
  type: manual
nodes:
  - key: plan
    type: builtin/plan
edges:
  - [plan, build]
  - [build, pipeline, {"kind": "loop", "condition": "true"}]
`);
    expect(parsed.name).toBe('Mini');
    expect(parsed.nodes).toHaveLength(1);
    expect(parsed.nodes[0]?.key).toBe('plan');
    expect(parsed.edges).toEqual([
      { from: 'plan', to: 'build', kind: undefined, label: undefined, condition: undefined },
      { from: 'build', to: 'pipeline', kind: 'loop', label: undefined, condition: 'true' },
    ]);
  });

  it('throws readable errors for invalid YAML', () => {
    expect(() => parseTemplateYaml('name: [')).toThrow(YamlTemplateError);
    expect(() => parseTemplateYaml('name: x\nnodes: []')).toThrow(/at least one node/);
  });

  it('quotes edge endpoints so YAML boolean/null keys round-trip (CR-191)', () => {
    const yaml = exportTemplateYaml({
      name: 'Bool keys',
      description: null,
      trigger: { type: 'manual' },
      nodes: [
        {
          key: 'true',
          nodeTemplateId: 'nt_a',
          label: 'True node',
          trigger: {},
          joinMode: 'all',
          config: {},
          inputMap: {},
        },
        {
          key: 'null',
          nodeTemplateId: 'nt_b',
          label: 'Null node',
          trigger: {},
          joinMode: 'all',
          config: {},
          inputMap: {},
        },
      ],
      edges: [{ from: 'true', to: 'null', kind: 'next', label: null, condition: null }],
      catalog: {
        nt_a: { key: 'agent_a', name: 'A', kind: 'agent', isBuiltin: false, config: { prompt: 'x' } },
        nt_b: { key: 'agent_b', name: 'B', kind: 'agent', isBuiltin: false, config: { prompt: 'y' } },
      },
    });
    expect(yaml).toContain(`- ["true", "null"]`);
    const parsed = parseTemplateYaml(yaml);
    expect(parsed.edges[0]).toMatchObject({ from: 'true', to: 'null' });
  });
});

describe('pipeline Watch Mode YAML', () => {
  it('exports Watch Mode instead of a zero fix budget and round-trips it', () => {
    const yaml = exportTemplateYaml({
      name: 'Watch CI',
      description: null,
      trigger: { type: 'manual' },
      nodes: [
        {
          key: 'ci',
          nodeTemplateId: 'nt_pipeline',
          label: 'CI',
          trigger: { type: 'auto' },
          joinMode: 'all',
          config: { max_fix_attempts: 0, poll_interval_sec: 20 },
          inputMap: {},
        },
      ],
      edges: [],
      catalog: {
        nt_pipeline: { key: 'pipeline', name: 'Pipeline', kind: 'builtin', isBuiltin: true, config: {} },
      },
    });

    expect(yaml).toContain('watch_mode: true');
    expect(yaml).not.toContain('max_fix_attempts: 0');
    expect(parseTemplateYaml(yaml).nodes[0]?.config).toEqual({
      max_fix_attempts: 0,
      poll_interval_sec: 20,
    });
  });

  it('imports the Watch Mode authoring alias', () => {
    const parsed = parseTemplateYaml(`
name: Watch CI
nodes:
  - key: ci
    type: builtin/pipeline
    config:
      watch_mode: true
      poll_interval_sec: 20
`);
    expect(parsed.nodes[0]?.config).toEqual({ max_fix_attempts: 0, poll_interval_sec: 20 });
  });

  it('uses the default fix budget when Watch Mode is explicitly off', () => {
    const parsed = parseTemplateYaml(`
name: Fix CI
nodes:
  - key: ci
    type: builtin/pipeline
    config:
      watch_mode: false
`);
    expect(parsed.nodes[0]?.config).toEqual({});
  });

  it.each([
    ['watch_mode: true\n      max_fix_attempts: 3', /cannot be combined with a positive/],
    ['watch_mode: false\n      max_fix_attempts: 0', /Disable Watch Mode/],
  ])('rejects contradictory pipeline config %s', (config, message) => {
    expect(() =>
      parseTemplateYaml(`
name: Invalid
nodes:
  - key: ci
    type: builtin/pipeline
    config:
      ${config}
`)
    ).toThrow(message);
  });
});
