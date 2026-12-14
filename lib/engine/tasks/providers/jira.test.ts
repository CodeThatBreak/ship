import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TASK_ISSUE_TYPE, TASK_PRIORITY, TASK_STATUS, TASK_BUCKETS } from '@/constants/taskCanonical';
import { NotFoundError, toErrorResponse } from '../../../errors';
import { JIRA_MAX_SEARCH_PAGES } from '../../../integrations/jira/constants';
import type { TaskFieldMappingConfig } from '@/modules/taskMapping/types';

const taskFindFirst = vi.hoisted(() => vi.fn());
const taskUpdateMany = vi.hoisted(() => vi.fn());
const taskCreateMany = vi.hoisted(() => vi.fn());
const jiraActive = vi.hoisted(() => vi.fn());
const jiraGetInstance = vi.hoisted(() => vi.fn());
const jiraUpdateInstance = vi.hoisted(() => vi.fn());
const jiraAuthMode = vi.hoisted(() => vi.fn(async () => 'cloud_basic'));

vi.mock('../../../db/app', () => ({
  db: {
    prisma: {
      task: { findFirst: taskFindFirst, updateMany: taskUpdateMany, createMany: taskCreateMany },
    },
    now: () => '2026-12-10T00:00:00.000Z',
    uid: (prefix: string) => `${prefix}id`,
  },
}));

vi.mock('../../../integrations/jira/singleton', () => ({
  jira: {
    active: jiraActive,
    getInstance: jiraGetInstance,
    updateInstance: jiraUpdateInstance,
    authMode: jiraAuthMode,
    configured: vi.fn(async () => true),
    listInstances: vi.fn(async () => []),
  },
}));

const { JiraTaskProvider } = await import('./jira');

const instance = (fieldMappings: TaskFieldMappingConfig | null) => ({
  id: 'jri_1',
  name: null,
  baseUrl: 'https://jira.example.com',
  email: 'a@b.c',
  token: 'tok',
  fieldMappings,
  createdAt: '2026-01-01T00:00:00.000Z',
});

const searchResponse = (issues: unknown[], body: Record<string, unknown> = {}) =>
  Promise.resolve({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ issues, ...body }),
    text: async () => '',
  });

const errorResponse = (status: number, retryAfter?: string) =>
  Promise.resolve({
    ok: false,
    status,
    headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? (retryAfter ?? null) : null) },
    json: async () => ({}),
    text: async () => 'upstream error',
  });

const issue = (key: string, fields: Record<string, unknown>) => ({
  id: `10001-${key}`,
  key,
  fields,
});

beforeEach(() => {
  jiraAuthMode.mockResolvedValue('cloud_basic');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => searchResponse([]))
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('JiraTaskProvider — canonical mapping at fetch time', () => {
  it('maps verbatim labels through the default rules when the instance has no rules', async () => {
    jiraActive.mockResolvedValue(instance(null));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        searchResponse([issue('DEM-1', { summary: 's', status: { name: 'In Review' }, issuetype: { name: 'Sub-Task' }, priority: { name: 'Highest' } })])
      )
    );

    const live = await new JiraTaskProvider().liveFetch();
    expect(live.tasks).toHaveLength(1);
    expect(live.truncated).toBe(false);
    const first = live.tasks[0];
    if (!first) throw new Error('fixture feed empty');
    // verbatim labels stay primary
    expect(first.status).toBe('In Review');
    expect(first.issueType).toBe('Sub-Task');
    expect(first.priority).toBe('Highest');
    // canonical values come from the default rules
    expect(first.canonicalStatus).toBe(TASK_STATUS.IN_REVIEW);
    expect(first.canonicalPriority).toBe(TASK_PRIORITY.HIGHEST);
    expect(first.canonicalIssueType).toBe(TASK_ISSUE_TYPE.SUBTASK);
  });

  it('honors the active instance rules over the defaults (zero extra reads)', async () => {
    jiraActive.mockResolvedValue(
      instance({
        status: [{ pattern: 'qa', target: TASK_STATUS.IN_PROGRESS }],
        priority: [],
        issueType: [],
      })
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        searchResponse([issue('DEM-2', { summary: 's', status: { name: 'In QA' }, issuetype: { name: 'Bug' }, priority: { name: 'High' } })])
      )
    );

    const live = await new JiraTaskProvider().liveFetch();
    const first = live.tasks[0];
    if (!first) throw new Error('fixture feed empty');
    expect(first.status).toBe('In QA');
    expect(first.canonicalStatus).toBe(TASK_STATUS.IN_PROGRESS);
    expect(first.canonicalPriority).toBe(TASK_PRIORITY.HIGH);
    expect(first.canonicalIssueType).toBe(TASK_ISSUE_TYPE.BUG);
  });

  it('resolves unknown for labels neither the rules nor the defaults match', async () => {
    jiraActive.mockResolvedValue(instance(null));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        searchResponse([issue('DEM-3', { summary: 's', status: { name: 'Camping' }, issuetype: { name: 'Whimsy' }, priority: { name: 'Cosmic' } })])
      )
    );

    const live = await new JiraTaskProvider().liveFetch();
    const first = live.tasks[0];
    if (!first) throw new Error('fixture feed empty');
    expect(first.canonicalStatus).toBe(TASK_STATUS.UNKNOWN);
    expect(first.canonicalPriority).toBe(TASK_PRIORITY.UNKNOWN);
    expect(first.canonicalIssueType).toBe(TASK_ISSUE_TYPE.UNKNOWN);
  });
});

describe('JiraTaskProvider — jqlFor filter validation', () => {
  it('passes a valid statusCategory bucket into JQL', async () => {
    jiraActive.mockResolvedValue(instance(null));
    const fetchCalls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        fetchCalls.push(String(url));
        return searchResponse([]);
      })
    );

    await new JiraTaskProvider().liveFetch({ statusCategory: TASK_BUCKETS.DONE });
    const url = new URL(fetchCalls[0] ?? 'http://localhost/no-call');
    const jql = decodeURIComponent(url.searchParams.get('jql') ?? '');
    expect(jql).toContain(`statusCategory = ${JSON.stringify(TASK_BUCKETS.DONE)}`);
  });

  it('ignores an invalid statusCategory value instead of interpolating it', async () => {
    jiraActive.mockResolvedValue(instance(null));
    const fetchCalls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        fetchCalls.push(String(url));
        return searchResponse([]);
      })
    );

    await new JiraTaskProvider().liveFetch({ statusCategory: 'Done OR rawJqlInjection' });
    const url = new URL(fetchCalls[0] ?? 'http://localhost/no-call');
    const jql = decodeURIComponent(url.searchParams.get('jql') ?? '');
    // the invalid bucket never reaches JQL — the default not-done query stands
    expect(jql).toContain('statusCategory != Done');
    expect(jql).not.toContain('rawJqlInjection');
  });
});

describe('JiraTaskProvider — upsertLive writes both vocabularies', () => {
  it('writes verbatim and canonical columns in the create path', async () => {
    taskFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'task_row_1' });
    taskCreateMany.mockResolvedValue({ count: 1 });

    const id = await new JiraTaskProvider().upsertLive({
      type: 'jira',
      id: '10001',
      key: 'DEM-9',
      summary: 's',
      description: '',
      status: 'In QA',
      issueType: 'Bug',
      priority: 'High',
      canonicalStatus: TASK_STATUS.IN_PROGRESS,
      canonicalPriority: TASK_PRIORITY.HIGH,
      canonicalIssueType: TASK_ISSUE_TYPE.BUG,
      externalUrl: 'https://jira.example.com/browse/DEM-9',
      parentKey: '',
      fields: {},
      raw: { demo: true },
    });

    expect(id).toBe('task_row_1');
    const createArgs = taskCreateMany.mock.calls[0] as unknown as [{ data: Record<string, unknown>[] }] | undefined;
    const created = createArgs?.[0]?.data?.[0];
    if (!created) throw new Error('createMany not called');
    expect(created.status).toBe('In QA');
    expect(created.canonicalStatus).toBe(TASK_STATUS.IN_PROGRESS);
    expect(created.canonicalPriority).toBe(TASK_PRIORITY.HIGH);
    expect(created.canonicalIssueType).toBe(TASK_ISSUE_TYPE.BUG);
  });

  it('writes both vocabularies in the update path too', async () => {
    taskFindFirst.mockResolvedValueOnce({ id: 'task_row_1' });
    taskUpdateMany.mockResolvedValue({ count: 1 });

    await new JiraTaskProvider().upsertLive({
      type: 'jira',
      id: '10001',
      key: 'DEM-9',
      summary: 's',
      description: '',
      status: 'Done',
      issueType: 'Story',
      priority: 'Low',
      canonicalStatus: TASK_STATUS.DONE,
      canonicalPriority: TASK_PRIORITY.LOW,
      canonicalIssueType: TASK_ISSUE_TYPE.STORY,
      externalUrl: '',
      parentKey: '',
      fields: {},
      raw: {},
    });

    const updateArgs = taskUpdateMany.mock.calls[0] as unknown as [{ data: Record<string, unknown> }] | undefined;
    const updated = updateArgs?.[0]?.data;
    if (!updated) throw new Error('updateMany not called');
    expect(updated.status).toBe('Done');
    expect(updated.canonicalStatus).toBe(TASK_STATUS.DONE);
    expect(updated.canonicalPriority).toBe(TASK_PRIORITY.LOW);
    expect(updated.canonicalIssueType).toBe(TASK_ISSUE_TYPE.STORY);
  });
});

describe('JiraTaskProvider — the per-instance mapping surface', () => {
  it('reads the parsed rules off the instance row (null = defaults only)', async () => {
    jiraGetInstance.mockResolvedValue(instance({ status: [], priority: [], issueType: [] }));
    const provider = new JiraTaskProvider();
    expect(await provider.getFieldMappings('jri_1')).toEqual({ status: [], priority: [], issueType: [] });

    jiraGetInstance.mockResolvedValue(instance(null));
    expect(await provider.getFieldMappings('jri_1')).toBeNull();
    expect(await provider.getFieldMappings('missing')).toBeNull();
  });

  it('putFieldMappings persists through the instance update path', async () => {
    const config = { status: [], priority: [], issueType: [] };
    await new JiraTaskProvider().putFieldMappings('jri_1', config);
    expect(jiraUpdateInstance).toHaveBeenCalledWith('jri_1', { fieldMappings: config });
  });

  it('updateInstance passes fieldMappings through (null clears the rules)', async () => {
    jiraGetInstance.mockResolvedValue(instance(null));
    await new JiraTaskProvider().updateInstance('jri_1', { fieldMappings: null });
    expect(jiraUpdateInstance).toHaveBeenCalledWith('jri_1', { fieldMappings: null });
  });
});

describe('JiraTaskProvider — search pagination', () => {
  const fields = { summary: 's', status: { name: 'To Do' }, issuetype: { name: 'Bug' }, priority: { name: 'Low' } };

  it('follows the Cloud cursor (nextPageToken/isLast) across two pages', async () => {
    jiraActive.mockResolvedValue(instance(null));
    jiraAuthMode.mockResolvedValue('cloud_basic');
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        const u = new URL(String(url));
        urls.push(u.toString());
        if (!u.searchParams.get('nextPageToken')) {
          return searchResponse([issue('DEM-1', fields)], { isLast: false, nextPageToken: 'tok2' });
        }
        return searchResponse([issue('DEM-2', fields)], { isLast: true });
      })
    );

    const live = await new JiraTaskProvider().liveFetch();
    expect(live.tasks.map(t => t.key)).toEqual(['DEM-1', 'DEM-2']);
    expect(live.truncated).toBe(false);
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain('/rest/api/3/search/jql');
    expect(urls[0]).toContain('maxResults=50');
    expect(new URL(urls[1] ?? '').searchParams.get('nextPageToken')).toBe('tok2');
  });

  it('follows Data Center offset pagination (startAt/total) across two pages', async () => {
    jiraActive.mockResolvedValue(instance(null));
    jiraAuthMode.mockResolvedValue('dc_bearer');
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        const u = new URL(String(url));
        urls.push(u.toString());
        return u.searchParams.get('startAt') === '1'
          ? searchResponse([issue('DEM-2', fields)], { total: 2 })
          : searchResponse([issue('DEM-1', fields)], { total: 2 });
      })
    );

    const live = await new JiraTaskProvider().liveFetch();
    expect(live.tasks.map(t => t.key)).toEqual(['DEM-1', 'DEM-2']);
    expect(live.truncated).toBe(false);
    expect(urls[0]).toContain('/rest/api/2/search');
    expect(new URL(urls[1] ?? '').searchParams.get('startAt')).toBe('1');
  });

  it('flags truncated when the page cap is hit with more pages remaining', async () => {
    jiraActive.mockResolvedValue(instance(null));
    let page = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        page += 1;
        return searchResponse([issue(`DEM-${page}`, fields)], {
          isLast: false,
          nextPageToken: `tok${page + 1}`,
        });
      })
    );

    const live = await new JiraTaskProvider().liveFetch();
    expect(live.tasks).toHaveLength(JIRA_MAX_SEARCH_PAGES);
    expect(live.truncated).toBe(true);
  });

  it('retries a 429 (Retry-After: 0) and then returns the page', async () => {
    jiraActive.mockResolvedValue(instance(null));
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(async () => errorResponse(429, '0'))
      .mockImplementation(async () => searchResponse([issue('DEM-7', fields)], { isLast: true }));
    vi.stubGlobal('fetch', fetchMock);

    const live = await new JiraTaskProvider().liveFetch();
    expect(live.tasks.map(t => t.key)).toEqual(['DEM-7']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('JiraTaskProvider — typed not-found', () => {
  it('updateInstance on a missing instance throws NotFoundError mapped to 404', async () => {
    jiraGetInstance.mockResolvedValue(undefined);
    const provider = new JiraTaskProvider();
    await expect(provider.updateInstance('missing', {})).rejects.toThrow(NotFoundError);
    const err = await provider.updateInstance('missing', {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NotFoundError);
    expect(toErrorResponse(err).status).toBe(404);
  });

  it('testInstance on a missing instance throws NotFoundError', async () => {
    jiraGetInstance.mockResolvedValue(undefined);
    await expect(new JiraTaskProvider().testInstance('missing')).rejects.toThrow(NotFoundError);
  });
});
