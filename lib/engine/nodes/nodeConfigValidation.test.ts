import { describe, expect, it } from 'vitest';

const { nodeRegistry } = await import('./registry');
const { AgentTemplateNode } = await import('./kinds/agent/agentTemplateNode');
const { DecisionTemplateNode } = await import('./kinds/decision/decisionNode');
const { parseDeclarativeConfig } = await import('./declarativeConfigParser');
const { DecisionDefSchema, HTTP_TIMEOUT_MS_MAX } = await import('./schemas/declarativeSchemas');
import type { DecisionDef } from './schemas/declarativeSchemas';

describe('parseRunConfig — built-in nodes', () => {
  it('rejects poll_interval_sec below the schema minimum', async () => {
    const pipeline = await nodeRegistry.resolve('pipeline');
    expect(() =>
      pipeline.parseRunConfig({
        ...pipeline.defaultConfig(),
        poll_interval_sec: 0,
      })
    ).toThrow(/poll_interval_sec/);
  });

  it.each([{ poll_interval_sec: 1.5 }, { gate_timeout_min: 2.5 }, { max_fix_attempts: 0.5 }])(
    'rejects fractional pipeline timing and budget values %j',
    async config => {
      const pipeline = await nodeRegistry.resolve('pipeline');
      expect(() => pipeline.parseRunConfig({ ...pipeline.defaultConfig(), ...config })).toThrow(/invalid config/);
    }
  );
});

/**
 * The run-data selection knob (run-data-selection.md §3.1) on every kind
 * whose template carries data blocks: the schema default is "nothing
 * excluded" (today's behavior), a known id round-trips, and an unknown id is
 * REJECTED at write time (RD13 — the enum is the template's own id list).
 */
describe('excluded_data_blocks — the run-data selection knob', () => {
  it.each(['plan', 'pipeline', 'review', 'resolve'])(
    '%s: absent config parses to the empty default',
    async defKey => {
      const def = await nodeRegistry.resolve(defKey);
      expect(def.parseRunConfig(def.defaultConfig())).toMatchObject({ excluded_data_blocks: [] });
    }
  );

  it.each([
    ['plan', 'planContext'],
    ['pipeline', 'ciLogs'],
    ['review', 'diff'],
    ['resolve', 'mrComments'],
  ] as const)('%s: a known block id round-trips', async (defKey, id) => {
    const def = await nodeRegistry.resolve(defKey);
    expect(def.parseRunConfig({ ...def.defaultConfig(), excluded_data_blocks: [id] })).toMatchObject({
      excluded_data_blocks: [id],
    });
  });

  it.each(['plan', 'pipeline', 'review', 'resolve'])('%s: an unknown id is rejected (RD13)', async defKey => {
    const def = await nodeRegistry.resolve(defKey);
    expect(() =>
      def.parseRunConfig({ ...def.defaultConfig(), excluded_data_blocks: ['definitely-not-a-block-id'] })
    ).toThrow(/invalid config/);
  });
});

describe('declarative run config', () => {
  it('fails loudly when one instance field is invalid (no catalog fallback)', () => {
    const base = { prompt: 'hi', output: 'markdown' as const };
    const agent = new AgentTemplateNode({ id: 'nt_cfg', name: 'Agent', description: null, config: base }, 'agent_cfg');
    expect(() => agent.parseRunConfig({ ...base, output: 'not-a-format' })).toThrow(/invalid config/);
  });

  it('validates manual picks against instance choices, not the catalog row', () => {
    const catalog = {
      source: 'manual' as const,
      choices: [{ label: 'catalog-a' }, { label: 'catalog-b' }],
    };
    const node = new DecisionTemplateNode(
      { id: 'nt_dec', name: 'Decide', description: null, config: catalog },
      'decide_1'
    );
    const instance = {
      ...catalog,
      choices: [{ label: 'instance-x' }, { label: 'instance-y' }],
    };
    const cfg = DecisionDefSchema.parse(instance) as DecisionDef;
    expect(() => node.validateChoice(['catalog-a'], cfg)).toThrow(/not one of this decision's choices/);
    expect(() => node.validateChoice(['instance-x'], cfg)).not.toThrow();
  });

  it('parseDeclarativeConfig surfaces the first invalid field', () => {
    expect(() => parseDeclarativeConfig('http', { timeout_ms: -1 }, 'Call')).toThrow(/timeout_ms/);
  });

  it("caps http timeout_ms at HTTP_TIMEOUT_MS_MAX (T20) and defaults secret_refs to []", () => {
    expect(() => parseDeclarativeConfig('http', { timeout_ms: HTTP_TIMEOUT_MS_MAX + 1 }, 'Call')).toThrow(
      /timeout_ms/
    );
    expect(parseDeclarativeConfig('http', { timeout_ms: HTTP_TIMEOUT_MS_MAX }, 'Call')).toMatchObject({
      timeout_ms: HTTP_TIMEOUT_MS_MAX,
      secret_refs: [],
    });
    expect(parseDeclarativeConfig('http', {}, 'Call')).toMatchObject({ secret_refs: [] });
    expect(parseDeclarativeConfig('http', { secret_refs: ['SLACK_WEBHOOK'] }, 'Call')).toMatchObject({
      secret_refs: ['SLACK_WEBHOOK'],
    });
  });
});
