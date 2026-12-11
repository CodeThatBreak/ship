import { describe, expect, it, vi } from 'vitest';
import type { TaskFieldMappingConfig } from '@/modules/taskMapping/types';

/**
 * GET /api/task-instances/[kind]/[id]/field-mappings — the settings mapping
 * editor's read: rules pass through for mapping-capable providers, `null`
 * means defaults-only, and providers without a mapping surface (or unknown
 * kinds / missing instances) are rejected instead of answering empty. The
 * registry is mocked; the handler is called directly (no HTTP server).
 */
const jiraGetMappings = vi.hoisted(() =>
  vi.fn<(id: string) => Promise<TaskFieldMappingConfig | null>>(async () => null)
);

vi.mock('@/lib/engine/tasks/registry', () => {
  const jiraStore = {
    instances: vi.fn(async () => [{ id: 'jri_1', name: null, baseUrl: 'https://acme.atlassian.net', tokenMasked: '••••abcd' }]),
    updateInstance: vi.fn(async () => undefined),
    getFieldMappings: jiraGetMappings,
    putFieldMappings: vi.fn(async () => undefined),
  };
  const plainStore = {
    instances: vi.fn(async () => []),
    updateInstance: vi.fn(async () => undefined),
  };
  return {
    taskRegistry: {
      maybe: (kind: string) =>
        kind === 'jira' ? { instanceStore: () => jiraStore } : kind === 'plain' ? { instanceStore: () => plainStore } : undefined,
    },
  };
});

const { GET } = await import('@/app/api/task-instances/[kind]/[id]/field-mappings/route');

const get = (kind: string, id: string): Promise<Response> =>
  GET(new Request(`http://localhost/api/task-instances/${kind}/${id}/field-mappings`), {
    params: Promise.resolve({ kind, id }),
  });

const config = { status: [{ pattern: 'qa', target: 'in_progress' }], priority: [], issueType: [] };

describe('GET /api/task-instances/[kind]/[id]/field-mappings', () => {
  it('returns null for an instance without user rules (defaults only)', async () => {
    const res = await get('jira', 'jri_1');
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ mappings: null });
  });

  it('returns the stored config when the instance has rules', async () => {
    jiraGetMappings.mockResolvedValueOnce(config);
    const res = await get('jira', 'jri_1');
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ mappings: config });
  });

  it('rejects providers without a mapping surface', async () => {
    const res = await get('plain', 'x1');
    expect(res.status).toBe(400);
  });

  it('rejects unknown provider kinds', async () => {
    const res = await get('nope', 'x1');
    expect(res.status).toBe(404);
  });

  it('rejects a missing instance', async () => {
    const res = await get('jira', 'jri_missing');
    expect(res.status).toBe(404);
  });
});