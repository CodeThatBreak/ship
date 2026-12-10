import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveTask, RepoSummary } from '@/types/tasks';
import { RUN_MODE } from '@/constants/execution';
import { executeStartBuild } from './executeStartBuild';

const task: LiveTask = {
  type: 'jira',
  id: '1',
  key: 'DEV-1',
  summary: 'Fix feed',
  description: '',
  status: 'Open',
  issueType: 'Task',
  priority: 'Medium',
  canonicalStatus: 'todo',
  canonicalPriority: 'medium',
  canonicalIssueType: 'task',
  externalUrl: 'https://jira.example/DEV-1',
  parentKey: '',
  fields: {},
  raw: {},
};

const repo: RepoSummary = {
  id: 'repo-1',
  name: 'devflow',
  cloudUrl: 'https://gitlab.com/g/devflow',
  localPath: '/Users/me/devflow',
};

describe('executeStartBuild (CR-153)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('throws when repo pin PATCH fails and does not create a flow', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.endsWith('/api/tasks/materialize')) {
        return new Response(JSON.stringify({ id: 'task-db-1' }), { status: 200 });
      }
      if (url.includes('/api/tasks/task-db-1')) {
        return new Response(JSON.stringify({ error: 'pin failed' }), { status: 400 });
      }
      if (url.endsWith('/api/flows')) {
        return new Response(JSON.stringify({ id: 'flow-1' }), { status: 200 });
      }
      return new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(executeStartBuild({ task, repo, executionMode: RUN_MODE.CLOUD, templateId: 'tpl-1' })).rejects.toThrow(
      'pin failed'
    );

    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/api/flows'))).toBe(false);
  });

  it('surfaces server JSON errors from materialize instead of a parse failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'store failed' }), { status: 500 }))
    );

    await expect(executeStartBuild({ task, repo, executionMode: RUN_MODE.CLOUD, templateId: 'tpl-1' })).rejects.toThrow(
      'store failed'
    );
  });

  it('sends validated start values in the create-flow request', async () => {
    const fetchMock = vi.fn<typeof fetch>(async input => {
      const url = String(input);
      if (url.endsWith('/api/tasks/materialize')) {
        return new Response(JSON.stringify({ id: 'task-db-1' }), { status: 200 });
      }
      if (url.includes('/api/tasks/task-db-1')) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      if (url.endsWith('/api/flows')) {
        return new Response(JSON.stringify({ id: 'flow-1' }), { status: 200 });
      }
      return new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const startValues = { hello: 'world', enabled: false, count: 0 };

    await expect(
      executeStartBuild({
        task,
        repo,
        executionMode: RUN_MODE.CLOUD,
        templateId: 'tpl-1',
        startValues,
      })
    ).resolves.toBe('flow-1');

    const flowCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/api/flows'));
    if (!flowCall) throw new Error('expected a create-flow request');
    const body = JSON.parse(String(flowCall[1]?.body)) as Record<string, unknown>;
    expect(body.startValues).toEqual(startValues);
  });
});
