import { beforeEach, describe, expect, it, vi } from 'vitest';

const { defaultModel } = vi.hoisted(() => ({ defaultModel: vi.fn() }));

vi.mock('../settings/settingsService', () => ({
  settingsService: { defaultModel },
}));

const { ModelCatalogService } = await import('./modelCatalogService');
import type { AgentPortRegistry } from '../engine/ports/agentPort/agentPortRegistry';
import type { AgentPort } from '../engine/ports/agentPort';

/** A port whose catalog is unreachable but which carries built-in fallbacks. */
const fallbackPort = {
  kind: 'fake-local',
  label: 'Fake local',
  harness: 'fake',
  execMode: 'local',
  fallbackModels: ['composer-2.5', 'auto'],
  listCatalog: () => Promise.resolve(null),
} as unknown as AgentPort;

const registry = {
  forMode: () => Promise.resolve(fallbackPort),
} as unknown as AgentPortRegistry;

beforeEach(() => {
  defaultModel.mockReset();
});

describe('ModelCatalogService.normalized — catalog unreachable', () => {
  it('synthesizes catalog rows for the fallback models (except "auto")', async () => {
    defaultModel.mockResolvedValue('');
    const service = new ModelCatalogService(registry);

    const payload = await service.normalized();

    expect(payload.source).toBe('fallback');
    expect(payload.catalog.map(m => m.id)).toEqual(['composer-2.5']);
    expect(payload.models).toEqual(['composer-2.5', 'auto']);
  });

  it('still surfaces a stored default (with its params) ahead of the fallback rows', async () => {
    defaultModel.mockResolvedValue('gpt-xyz[effort=high]');
    const service = new ModelCatalogService(registry);

    const payload = await service.normalized();

    expect(payload.defaultChoice).toEqual({ id: 'gpt-xyz', params: { effort: 'high' } });
    expect(payload.catalog.map(m => m.id)).toEqual(['gpt-xyz', 'composer-2.5']);
    expect(payload.catalog[0]?.parameters).toEqual([
      { id: 'effort', values: [{ value: 'high' }, { value: 'true' }] },
    ]);
  });
});
