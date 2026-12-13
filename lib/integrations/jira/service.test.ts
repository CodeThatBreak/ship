import { describe, expect, it, vi } from 'vitest';
import { NotFoundError, toErrorResponse } from '../../errors';
import type { JiraInstanceMeta } from '../../db/stores/jiraInstanceStore';
import type { JiraInstanceStore } from '../../db/stores/storeExports';

vi.mock('../../db', () => ({
  jiraInstanceStore: {
    listMeta: vi.fn(async () => []),
    add: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));

const { JiraService } = await import('./service');

describe('JiraService', () => {
  const makeStore = (listMeta: JiraInstanceMeta[]) => ({
    listMeta: vi.fn(async () => listMeta),
    get: vi.fn(),
    readToken: vi.fn(),
    add: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  });

  it('rejects registering a second instance', async () => {
    const svc = new JiraService(
      makeStore([
        {
          id: 'jri_1',
          name: null,
          baseUrl: 'https://a.atlassian.net',
          email: 'a@b.c',
          fieldMappings: null,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ]) as unknown as JiraInstanceStore
    );
    await expect(svc.addInstance({ baseUrl: 'https://b.atlassian.net', email: 'x@y.z', token: 'tok' })).rejects.toThrow(
      /Only one Jira instance/
    );
  });

  it('passes fieldMappings through to the store update (absent keeps, null clears)', async () => {
    const store = makeStore([]) as unknown as JiraInstanceStore;
    const existing = {
      id: 'jri_1',
      name: null,
      baseUrl: 'https://a.atlassian.net',
      email: 'a@b.c',
      fieldMappings: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      token: 'tok',
    };
    store.get = vi.fn(async () => existing);
    const svc = new JiraService(store);

    const config = { status: [], priority: [], issueType: [] };
    await svc.updateInstance('jri_1', { fieldMappings: config });
    expect(store.update).toHaveBeenCalledWith('jri_1', { fieldMappings: config }, existing);

    await svc.updateInstance('jri_1', { fieldMappings: null });
    expect(store.update).toHaveBeenLastCalledWith('jri_1', { fieldMappings: null }, existing);

    await svc.updateInstance('jri_1', {});
    expect(store.update).toHaveBeenLastCalledWith('jri_1', {}, existing);
  });

  it('throws NotFoundError (mapped to 404) when updating a deleted instance', async () => {
    const store = makeStore([]);
    const svc = new JiraService(store as unknown as JiraInstanceStore);
    const err = await svc.updateInstance('missing', {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NotFoundError);
    expect(toErrorResponse(err).status).toBe(404);
  });
});
