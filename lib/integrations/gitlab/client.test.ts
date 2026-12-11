import { afterEach, describe, expect, it, vi } from 'vitest';
import { GitHostApiError, GitHostTimeoutError } from '../../engine/ports/gitHostErrors';
import { GITLAB_HTTP_TIMEOUT_MS } from './constants';
import { GitLabClient } from './client';

const instance = {
  id: 'gli_test',
  name: null,
  baseUrl: 'https://gitlab.example.com',
  token: 'secret-token',
  labels: [] as string[],
  createdAt: '2026-01-01T00:00:00.000Z',
};

const jsonResponse = (body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

describe('GitLabClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('paginates list endpoints until x-next-page is empty', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([{ id: 1 }], { 'x-next-page': '2', 'x-page': '1' }))
      .mockResolvedValueOnce(jsonResponse([{ id: 2 }], { 'x-page': '2' }));
    vi.stubGlobal('fetch', fetchMock);

    const client = new GitLabClient(instance);
    const jobs = await client.listPipelineJobs('group%2Frepo', 99);

    expect(jobs).toEqual([{ id: 1 }, { id: 2 }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('per_page=100&page=1');
    expect(String(fetchMock.mock.calls[1][0])).toContain('page=2');
  });

  it('createMR sends labels as a comma-separated string and omits it when empty', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(jsonResponse({ iid: 1 })));
    vi.stubGlobal('fetch', fetchMock);

    const client = new GitLabClient(instance);
    await client.createMR('group%2Frepo', {
      source_branch: 'feat/x',
      target_branch: 'main',
      title: 't',
      labels: ['devflow', 'needs-review'],
    });
    await client.createMR('group%2Frepo', { source_branch: 'feat/x', target_branch: 'main', title: 't' });

    const [withLabels, withoutLabels] = fetchMock.mock.calls as [string, RequestInit][];
    expect(JSON.parse(String(withLabels[1].body))).toMatchObject({ labels: 'devflow,needs-review' });
    expect(JSON.parse(String(withoutLabels[1].body))).not.toHaveProperty('labels');
  });

  it('throws GitHostApiError with HTTP status on failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('nope', { status: 404, statusText: 'Not Found' })));

    const client = new GitLabClient(instance);
    await expect(client.getMR('group%2Frepo', 1)).rejects.toMatchObject({
      httpStatus: 404,
      path: '/projects/group%2Frepo/merge_requests/1',
    } satisfies Partial<GitHostApiError>);
  });

  it('maps AbortSignal timeout to GitHostTimeoutError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Object.assign(new Error('Timeout'), { name: 'TimeoutError' })));

    const client = new GitLabClient(instance);
    await expect(client.getMR('group%2Frepo', 1)).rejects.toBeInstanceOf(GitHostTimeoutError);
    await expect(client.getMR('group%2Frepo', 1)).rejects.toMatchObject({
      path: '/projects/group%2Frepo/merge_requests/1',
    });
    expect(GITLAB_HTTP_TIMEOUT_MS).toBeGreaterThan(0);
  });

  it('posts inline review findings via the discussions API', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ id: 'disc_1' }));
    vi.stubGlobal('fetch', fetchMock);

    const client = new GitLabClient(instance);
    await client.createMRDiscussion('group%2Frepo', 5, '**AI Review**\n\nfix', {
      base_sha: 'b',
      start_sha: 's',
      head_sha: 'h',
      position_type: 'text',
      old_path: 'a.ts',
      new_path: 'a.ts',
      new_line: 4,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/merge_requests/5/discussions');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toMatchObject({
      body: '**AI Review**\n\nfix',
      position: { new_line: 4, new_path: 'a.ts' },
    });
  });

  it('posts a reply note into an existing discussion thread', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 77,
        body: '**AI Resolve**\n\nfixed',
        author: { username: 'ai', name: 'AI Agent' },
        created_at: '2026-11-04T00:00:00.000Z',
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = new GitLabClient(instance);
    const note = await client.createMRDiscussionNote('group%2Frepo', 5, 'disc_1', '**AI Resolve**\n\nfixed');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/merge_requests/5/discussions/disc_1/notes');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toMatchObject({ body: '**AI Resolve**\n\nfixed' });
    expect(note.id).toBe(77);
    expect(note.created_at).toBe('2026-11-04T00:00:00.000Z');
  });

  it('loads MR diffs from the /diffs endpoint', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse([{ old_path: 'a.ts', new_path: 'a.ts', diff: '+line' }]))
    );

    const client = new GitLabClient(instance);
    const { diffs, truncated } = await client.getMRDiffs('group%2Frepo', 3);
    expect(truncated).toBe(false);
    expect(diffs).toEqual([{ old_path: 'a.ts', new_path: 'a.ts', diff: '+line' }]);
    expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain('/merge_requests/3/diffs');
  });
});
