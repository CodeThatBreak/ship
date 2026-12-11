import { describe, expect, it, vi } from 'vitest';

/**
 * The task-instance PATCH route's `fieldMappings` pass-through (docs/
 * canonical-task-fields-plan.md): the body key only reaches providers with a
 * mapping surface — the generic route stays provider-agnostic — and an
 * invalid config is rejected at the boundary. The registry is mocked; the
 * handler is called directly (no HTTP server).
 */
const jiraUpdate = vi.hoisted(() => vi.fn(async () => undefined));
const plainUpdate = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock('@/lib/engine/tasks/registry', () => {
  const jiraStore = {
    instances: vi.fn(async () => []),
    updateInstance: jiraUpdate,
    getFieldMappings: vi.fn(async () => null),
    putFieldMappings: vi.fn(async () => undefined),
  };
  const plainStore = {
    instances: vi.fn(async () => []),
    updateInstance: plainUpdate,
  };
  return {
    taskRegistry: {
      maybe: (kind: string) => (kind === 'jira' ? { instanceStore: () => jiraStore } : kind === 'plain' ? { instanceStore: () => plainStore } : undefined),
    },
  };
});

const { PATCH } = await import('@/app/api/task-instances/[kind]/[id]/route');

const config = { status: [{ pattern: 'qa', target: 'in_progress' }], priority: [], issueType: [] };

const patch = (kind: string, body: unknown): Promise<Response> =>
  PATCH(
    new Request('http://localhost/api/task-instances/jira/jri_1', { method: 'PATCH', body: JSON.stringify(body) }),
    { params: Promise.resolve({ kind, id: 'jri_1' }) }
  );

describe('PATCH /api/task-instances/[kind]/[id] — fieldMappings', () => {
  it('passes a valid config through to a mapping-capable provider', async () => {
    const res = await patch('jira', { fieldMappings: config });
    expect(res.status).toBe(200);
    expect(jiraUpdate).toHaveBeenCalledWith('jri_1', {
      name: undefined,
      baseUrl: undefined,
      email: undefined,
      token: undefined,
      fieldMappings: config,
    });
  });

  it('passes a null config through (clears the rules back to defaults)', async () => {
    const res = await patch('jira', { fieldMappings: null });
    expect(res.status).toBe(200);
    expect(jiraUpdate).toHaveBeenLastCalledWith(
      'jri_1',
      expect.objectContaining({ fieldMappings: null })
    );
  });

  it('rejects the key for providers without a mapping surface instead of dropping it silently', async () => {
    const res = await patch('plain', { fieldMappings: config });
    expect(res.status).toBe(400);
    expect(plainUpdate).not.toHaveBeenCalled();
  });

  it('rejects a config whose target is outside the canonical set', async () => {
    const res = await patch('jira', { fieldMappings: { status: [{ pattern: 'qa', target: 'weird' }], priority: [], issueType: [] } });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(jiraUpdate).not.toHaveBeenCalledWith('jri_1', expect.objectContaining({ fieldMappings: expect.anything() }));
  });
});
