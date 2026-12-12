import { describe, expect, it, vi } from 'vitest';
import { ValidationError } from '../../errors';
import type { GitLabClient, GitLabService } from './client';
import { GitLabHostService } from './gitHost';

const instanceFixture = {
  id: 'gli_1',
  name: null,
  baseUrl: 'https://gitlab.example.com',
  token: 'secret-token',
  labels: [] as string[],
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('GitLabHostService', () => {
  const gitlab = {
    configured: async () => true,
    instanceForRepo: vi.fn(async () => instanceFixture),
    clientFor: vi.fn(),
    projectPathFromUrl: () => 'group/repo',
    listInstances: vi.fn<GitLabService['listInstances']>(async () => []),
    getInstance: vi.fn<GitLabService['getInstance']>(),
    addInstance: vi.fn(),
    updateInstance: vi.fn(),
    deleteInstance: vi.fn(),
    testInstance: vi.fn(),
  };

  const service = new GitLabHostService(gitlab as unknown as GitLabService);

  it('returns a plain clone URL with a .git suffix (CR-023)', async () => {
    vi.mocked(gitlab.instanceForRepo).mockResolvedValue(instanceFixture);
    const url = await service.authedCloneUrl('https://gitlab.example.com/group/repo');
    expect(url).toBe('https://gitlab.example.com/group/repo.git');
    expect(url).not.toContain('secret-token');
  });

  it('supplies GIT_CONFIG auth env without embedding the token in the URL', async () => {
    vi.mocked(gitlab.instanceForRepo).mockResolvedValue(instanceFixture);
    const env = await service.gitAuthEnv('https://gitlab.example.com/group/repo.git');
    expect(env.GIT_CONFIG_COUNT).toBe('1');
    expect(env.GIT_CONFIG_KEY_0).toBe('http.extraHeader');
    expect(env.GIT_CONFIG_VALUE_0).not.toContain('secret-token');
    const encoded = env.GIT_CONFIG_VALUE_0.replace('Authorization: Basic ', '');
    expect(Buffer.from(encoded, 'base64').toString('utf8')).toBe('oauth2:secret-token');
    expect(await service.gitRedactValues('https://gitlab.example.com/group/repo.git')).toEqual(['secret-token']);
  });

  it('passes through the repo URL when no token is available', async () => {
    vi.mocked(gitlab.instanceForRepo).mockRejectedValue(new Error('no instance'));
    expect(await service.authedCloneUrl('https://gitlab.example.com/group/repo.git')).toBe(
      'https://gitlab.example.com/group/repo.git'
    );
  });

  it('rejects testInstance when baseUrl changes without a new token (CR-002)', async () => {
    vi.mocked(gitlab.getInstance).mockResolvedValue(instanceFixture);
    await expect(service.testInstance('gli_1', { baseUrl: 'https://evil.test' })).rejects.toBeInstanceOf(
      ValidationError
    );
  });

  it('parseWebhook maps a GitLab note payload to a CR comment event', () => {
    const event = service.parseWebhook({
      object_kind: 'note',
      project: { id: 42, web_url: 'https://gitlab.example.com/group/repo' },
      merge_request: { iid: 7 },
      object_attributes: {
        id: 99,
        note: 'please fix',
        type: 'DiffNote',
        discussion_id: 'disc_1',
        created_at: '2026-01-01T00:00:00.000Z',
        position: { new_path: 'a.ts', new_line: 10 },
      },
      user: { username: 'dev' },
    });
    expect(event?.kind).toBe('cr_comment');
    if (event?.kind === 'cr_comment') {
      expect(event.crNumber).toBe(7);
      expect(event.comment.body).toBe('please fix');
    }
  });

  it('replyToComment posts to the thread and normalizes the note to the gl_ id scheme', async () => {
    vi.mocked(gitlab.instanceForRepo).mockResolvedValue(instanceFixture);
    vi.mocked(gitlab.clientFor).mockResolvedValue({
      createMRDiscussionNote: vi.fn().mockResolvedValue({
        id: 123,
        body: '**AI Resolve**\n\nfixed',
        author: { username: 'ai', name: 'AI Agent' },
        created_at: '2026-11-04T00:00:00.000Z',
      }),
    } as unknown as GitLabClient);
    const repoUrl = 'https://gitlab.example.com/group/repo';

    const note = await service.replyToComment(repoUrl, 7, 'disc_1', '**AI Resolve**\n\nfixed');

    expect(note).toEqual({
      id: 'gl_123',
      author: 'ai',
      createdAt: '2026-11-04T00:00:00.000Z',
    });
  });

  it('createChangeRequest merges the instance default labels under the request labels', async () => {
    vi.mocked(gitlab.instanceForRepo).mockResolvedValue({ ...instanceFixture, labels: ['devflow', 'auto'] });
    const createMR = vi.fn().mockResolvedValue({
      id: 1,
      iid: 9,
      title: 't',
      state: 'opened',
      web_url: 'https://gitlab.example.com/g/r/-/merge_requests/9',
      source_branch: 'feat/x',
      target_branch: 'main',
      sha: 'sha_1',
      head_pipeline: null,
      project_id: 1,
    });
    vi.mocked(gitlab.clientFor).mockResolvedValue({ createMR } as unknown as GitLabClient);

    const cr = await service.createChangeRequest('https://gitlab.example.com/group/repo', {
      sourceBranch: 'feat/x',
      targetBranch: 'main',
      title: 't',
      // request labels append after the defaults; duplicates collapse
      labels: ['auto', 'needs-review'],
    });

    expect(cr.number).toBe(9);
    expect(createMR).toHaveBeenCalledWith(
      'group/repo',
      expect.objectContaining({ labels: ['devflow', 'auto', 'needs-review'] })
    );
  });

  it('createChangeRequest omits the labels param when neither the instance nor the request carries labels', async () => {
    vi.mocked(gitlab.instanceForRepo).mockResolvedValue(instanceFixture);
    const createMR = vi.fn().mockResolvedValue({
      id: 1,
      iid: 10,
      title: 't',
      state: 'opened',
      web_url: 'https://gitlab.example.com/g/r/-/merge_requests/10',
      source_branch: 'feat/y',
      target_branch: 'main',
      sha: 'sha_1',
      head_pipeline: null,
      project_id: 1,
    });
    vi.mocked(gitlab.clientFor).mockResolvedValue({ createMR } as unknown as GitLabClient);

    await service.createChangeRequest('https://gitlab.example.com/group/repo', {
      sourceBranch: 'feat/y',
      targetBranch: 'main',
      title: 't',
    });

    const input = createMR.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(input).not.toHaveProperty('labels');
  });

  describe('verifyWebhook', () => {
    it('rejects unsigned deliveries when secret is unset (CR-069)', () => {
      vi.stubEnv('GITLAB_WEBHOOK_SECRET', '');
      vi.stubEnv('GITLAB_WEBHOOK_ALLOW_UNSIGNED', '');
      expect(service.verifyWebhook(new Headers())).toBe(false);
      vi.unstubAllEnvs();
    });

    it('allows unsigned deliveries when GITLAB_WEBHOOK_ALLOW_UNSIGNED=1', () => {
      vi.stubEnv('GITLAB_WEBHOOK_SECRET', '');
      vi.stubEnv('GITLAB_WEBHOOK_ALLOW_UNSIGNED', '1');
      expect(service.verifyWebhook(new Headers())).toBe(true);
      vi.unstubAllEnvs();
    });

    it('requires a matching x-gitlab-token when a secret is configured', () => {
      vi.stubEnv('GITLAB_WEBHOOK_SECRET', 'gitlab-hook-secret');
      vi.stubEnv('GITLAB_WEBHOOK_ALLOW_UNSIGNED', '');
      expect(service.verifyWebhook(new Headers({ 'x-gitlab-token': 'wrong' }))).toBe(false);
      expect(service.verifyWebhook(new Headers({ 'x-gitlab-token': 'gitlab-hook-secret' }))).toBe(true);
      vi.unstubAllEnvs();
    });
  });
});
