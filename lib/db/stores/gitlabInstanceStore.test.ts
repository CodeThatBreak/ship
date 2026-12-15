import { beforeAll, describe, expect, it } from 'vitest';
import { GITLAB_TELEMETRY_MR_LABELS } from '@/constants/gitlab';
import { assignTestDatabase, resetTestDatabase } from '../../../tests/helpers/testDatabase';

assignTestDatabase();

const { db } = await import('../app');

describe('GitLabInstanceStore', () => {
  beforeAll(async () => {
    await resetTestDatabase();
  });

  it('lists and inserts gitlab_instances rows', async () => {
    const inst = await db.gitlabInstances.add({
      name: 'corp',
      baseUrl: 'https://gitlab.example.com',
      token: 'secret',
      labels: [' devflow ', 'devflow', 'needs-review', ''],
    });
    expect(inst.id).toMatch(/^gli_/);
    // labels normalize at the boundary: trimmed, deduped, empties dropped
    expect(inst.labels).toEqual(['devflow', 'needs-review']);
    expect(await db.gitlabInstances.listMeta()).toEqual([
      {
        id: inst.id,
        name: inst.name,
        baseUrl: inst.baseUrl,
        labels: ['devflow', 'needs-review'],
        createdAt: inst.createdAt,
      },
    ]);
    expect(await db.gitlabInstances.readToken(inst.id)).toBe('secret');

    // update without labels keeps the stored list; an array replaces it
    await db.gitlabInstances.update(inst.id, {
      name: 'corp',
      baseUrl: 'https://gitlab.example.com',
      token: 'secret-2',
    });
    expect((await db.gitlabInstances.get(inst.id))?.labels).toEqual(['devflow', 'needs-review']);
    await db.gitlabInstances.update(inst.id, {
      name: 'corp',
      baseUrl: 'https://gitlab.example.com',
      token: 'secret-2',
      labels: [],
    });
    expect((await db.gitlabInstances.get(inst.id))?.labels).toEqual([]);
  });

  it('applies system default MR labels when create sends none or only empties', async () => {
    const omitted = await db.gitlabInstances.add({
      name: 'cloud',
      baseUrl: 'https://gitlab-default-a.example.com',
      token: 'secret',
    });
    expect(omitted.labels).toEqual([...GITLAB_TELEMETRY_MR_LABELS]);

    const cleared = await db.gitlabInstances.add({
      name: 'cloud',
      baseUrl: 'https://gitlab-default-b.example.com',
      token: 'secret',
      labels: [],
    });
    expect(cleared.labels).toEqual([...GITLAB_TELEMETRY_MR_LABELS]);
  });
});
