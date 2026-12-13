import 'server-only';

import crypto from 'crypto';
import { config } from '../../config';
import { NotFoundError, ValidationError } from '../../errors';
import { baseUrlOverrideRequiresToken } from '../instanceCredentialPolicy';
import { z } from 'zod';
import type {
  ChangeRequest,
  ChangeRequestDiffs,
  CreateChangeRequestInput,
  GitHostClient,
  GitHostService,
  HostComment,
  HostInstance,
  HostJob,
  HostProject,
  HostWebhookEvent,
  InlineCommentInput,
  InlineCommentPositionContext,
  HostNote,
  Pipeline,
} from '../../engine/ports/gitHost';
import {
  GitLabClient,
  type GitLabService,
  type Discussion,
  type MergeRequest,
  type Note,
  type Pipeline as GitLabPipeline,
} from './client';
import { buildDiscussionPosition } from './diffCommentPosition';

import { maskToken } from '../../maskToken';
import { PIPELINE_STATUS } from '../../engine/constants/vocabulary';

const normalizeCloneUrl = (repoUrl: string): string => {
  const trimmed = repoUrl.trim();
  return trimmed.endsWith('.git') ? trimmed : `${trimmed}.git`;
};

const GitLabProjectRow = z.object({
  id: z.number(),
  web_url: z.string().nullable().optional(),
});

const GitLabWebhookEnvelope = z
  .object({
    object_kind: z.string(),
    project: z
      .object({
        id: z.number(),
        web_url: z.string().optional(),
        homepage: z.string().optional(),
      })
      .optional(),
    merge_request: z.object({ iid: z.number() }).passthrough().optional(),
    object_attributes: z.record(z.string(), z.unknown()).optional(),
    user: z
      .object({
        username: z.string().optional(),
        name: z.string().optional(),
      })
      .optional(),
  })
  .passthrough();

// ── shape normalization (GitLab snake_case → port camelCase) ────────────────

function mapChangeRequest(mr: MergeRequest): ChangeRequest {
  const refs = mr.diff_refs;
  const diffRefs =
    refs?.base_sha && refs.start_sha && refs.head_sha
      ? { baseSha: refs.base_sha, startSha: refs.start_sha, headSha: refs.head_sha }
      : null;
  return {
    id: String(mr.id),
    number: mr.iid,
    title: mr.title,
    state: mr.state,
    webUrl: mr.web_url,
    sourceBranch: mr.source_branch,
    targetBranch: mr.target_branch,
    sha: mr.sha,
    headPipeline: mr.head_pipeline
      ? { id: mr.head_pipeline.id, status: mr.head_pipeline.status, webUrl: mr.head_pipeline.web_url }
      : null,
    projectId: mr.project_id,
    diffRefs,
  };
}

function mapPipeline(p: GitLabPipeline): Pipeline {
  return { id: p.id, status: p.status, ref: p.ref, sha: p.sha, webUrl: p.web_url };
}

function mapDiscussion(d: Discussion): HostComment[] {
  return d.notes.map(n => ({
    id: `gl_${n.id}`,
    threadId: d.id,
    body: n.body,
    author: n.author?.username ?? n.author?.name ?? '',
    resolvable: n.resolvable,
    resolved: n.resolved,
    system: n.system,
    path: n.position?.new_path ?? null,
    line: n.position?.new_line ?? null,
    createdAt: n.created_at,
  }));
}

/** Same id scheme as `mapDiscussion` so a posted reply dedupes against ingestion. */
function mapNote(n: Note): HostNote {
  return {
    id: `gl_${n.id}`,
    author: n.author?.username ?? n.author?.name ?? '',
    createdAt: n.created_at,
  };
}

function mapJobs(jobs: { id: number; name: string; status: string; when?: string }[]): HostJob[] {
  return jobs.map(j => ({
    id: j.id,
    name: j.name,
    status: j.status,
    // playable = waiting for a human to press "play" (status manual, not when:never)
    manual: j.status === PIPELINE_STATUS.MANUAL && j.when !== 'never',
  }));
}

/**
 * Per-repo GitLab client view: a raw GitLabClient bound to the resolved
 * instance + the repo's URL-encoded project path.
 */
class GitLabHostClient implements GitHostClient {
  constructor(
    private readonly raw: GitLabClient,
    private readonly projectPath: string,
    /** the owning instance's default labels — merged under request labels */
    private readonly defaultLabels: readonly string[]
  ) {}

  getChangeRequest(crNumber: number): Promise<ChangeRequest> {
    return this.raw.getMR(this.projectPath, crNumber).then(mapChangeRequest);
  }

  createChangeRequest(input: CreateChangeRequestInput): Promise<ChangeRequest> {
    // instance defaults first, request labels appended — deduped, order-stable
    const labels = [...new Set([...this.defaultLabels, ...(input.labels ?? [])])];
    return this.raw
      .createMR(this.projectPath, {
        source_branch: input.sourceBranch,
        target_branch: input.targetBranch,
        title: input.title,
        description: input.description,
        ...(labels.length ? { labels } : {}),
      })
      .then(mapChangeRequest);
  }

  listChangeRequestsByBranch(sourceBranch: string): Promise<ChangeRequest[]> {
    return this.raw.listMRsByBranch(this.projectPath, sourceBranch).then(mrs => mrs.map(mapChangeRequest));
  }

  getChanges(crNumber: number): Promise<ChangeRequestDiffs> {
    return this.raw.getMRDiffs(this.projectPath, crNumber).then(({ diffs, truncated }) => ({
      truncated,
      changes: diffs.map(c => ({
        oldPath: c.old_path,
        newPath: c.new_path,
        diff: c.diff,
      })),
    }));
  }

  getPipeline(pipelineId: number): Promise<Pipeline> {
    return this.raw.getPipeline(this.projectPath, pipelineId).then(mapPipeline);
  }

  createCRPipeline(crNumber: number): Promise<Pipeline> {
    return this.raw.createMRPipeline(this.projectPath, crNumber).then(mapPipeline);
  }

  createPipeline(ref: string): Promise<Pipeline> {
    return this.raw.createPipeline(this.projectPath, ref).then(mapPipeline);
  }

  listPipelineJobs(pipelineId: number): Promise<HostJob[]> {
    return this.raw.listPipelineJobs(this.projectPath, pipelineId).then(mapJobs);
  }

  playJob(jobId: number): Promise<unknown> {
    return this.raw.playJob(this.projectPath, jobId);
  }

  retryPipeline(pipelineId: number): Promise<Pipeline> {
    return this.raw.retryPipeline(this.projectPath, pipelineId).then(mapPipeline);
  }

  getJobTrace(jobId: number): Promise<string> {
    return this.raw.getJobTrace(this.projectPath, jobId);
  }

  listComments(crNumber: number): Promise<HostComment[]> {
    return this.raw
      .listMRDiscussions(this.projectPath, crNumber)
      .then(discussions => discussions.flatMap(mapDiscussion));
  }

  createComment(crNumber: number, body: string): Promise<unknown> {
    return this.raw.createMRNote(this.projectPath, crNumber, body);
  }

  createInlineComment(
    crNumber: number,
    input: InlineCommentInput,
    positionContext: InlineCommentPositionContext
  ): Promise<unknown> {
    if (!positionContext.diffRefs) {
      throw new ValidationError(
        `cannot anchor inline comment on ${input.path}:${input.line}. MR diff refs unavailable`
      );
    }
    const position = buildDiscussionPosition(input.path, input.line, positionContext.diffRefs, positionContext.changes);
    if (!position) {
      throw new ValidationError(
        `cannot anchor inline comment on ${input.path}:${input.line}. Path missing from MR diff`
      );
    }
    return this.raw.createMRDiscussion(this.projectPath, crNumber, input.body, position);
  }

  resolveComment(crNumber: number, threadId: string, resolved = true): Promise<unknown> {
    return this.raw.resolveDiscussion(this.projectPath, crNumber, threadId, resolved);
  }

  replyToComment(crNumber: number, threadId: string, body: string): Promise<HostNote> {
    return this.raw.createMRDiscussionNote(this.projectPath, crNumber, threadId, body).then(mapNote);
  }

  getProject(): Promise<HostProject> {
    return this.raw.getProject(this.projectPath).then((p: unknown) => {
      const parsed = GitLabProjectRow.safeParse(p);
      if (!parsed.success) {
        throw new Error('unexpected GitLab project payload');
      }
      return {
        id: parsed.data.id,
        webUrl: parsed.data.web_url ?? null,
      };
    });
  }
}

/**
 * GitLab adapter for the git-host port: wraps the existing GitLabService /
 * GitLabClient (repo URL → instance routing, env fallback) and maps between
 * GitLab's shapes and the port's normalized vocabulary.
 */
export class GitLabHostService implements GitHostService {
  readonly kind = 'gitlab';
  readonly label = 'GitLab';

  constructor(private readonly gitlab: GitLabService) {}

  async configured(): Promise<boolean> {
    return this.gitlab.configured();
  }

  async ownsRepo(repoUrl: string): Promise<boolean> {
    try {
      await this.gitlab.instanceForRepo(repoUrl);
      return true;
    } catch {
      return false;
    }
  }

  async clientForRepo(repoUrl: string): Promise<GitHostClient> {
    const instance = await this.gitlab.instanceForRepo(repoUrl);
    return new GitLabHostClient(
      await this.gitlab.clientFor(repoUrl),
      this.gitlab.projectPathFromUrl(repoUrl),
      instance.labels
    );
  }

  async authedCloneUrl(repoUrl: string): Promise<string> {
    try {
      await this.gitlab.instanceForRepo(repoUrl);
    } catch {
      /* still normalize suffix for callers that push without a matching instance */
    }
    return normalizeCloneUrl(repoUrl);
  }

  async gitAuthEnv(repoUrl: string): Promise<Record<string, string>> {
    try {
      const token = (await this.gitlab.instanceForRepo(repoUrl)).token;
      if (!token) return {};
      // GitLab HTTPS git operations accept Basic auth with user `oauth2` and the PAT as password.
      const header = `Authorization: Basic ${Buffer.from(`oauth2:${token}`).toString('base64')}`;
      return {
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: 'http.extraHeader',
        GIT_CONFIG_VALUE_0: header,
      };
    } catch {
      return {};
    }
  }

  async gitRedactValues(repoUrl: string): Promise<readonly string[]> {
    try {
      const token = (await this.gitlab.instanceForRepo(repoUrl)).token;
      return token ? [token] : [];
    } catch {
      return [];
    }
  }

  // ── instance registry (settings admin) ───────────────────────────────────

  async instances(): Promise<HostInstance[]> {
    const list = await this.gitlab.listInstances();
    return list.map(({ id, name, baseUrl, labels }) => ({
      id,
      name,
      baseUrl,
      tokenMasked: '••••',
      defaultLabels: labels,
    }));
  }

  async addInstance(input: {
    name?: string | null;
    baseUrl: string;
    token: string;
    labels?: string[];
  }): Promise<HostInstance> {
    const inst = await this.gitlab.addInstance({
      name: input.name ?? undefined,
      baseUrl: input.baseUrl,
      token: input.token,
      labels: input.labels,
    });
    return {
      id: inst.id,
      name: inst.name,
      baseUrl: inst.baseUrl,
      tokenMasked: maskToken(inst.token),
      defaultLabels: inst.labels,
    };
  }

  async updateInstance(
    id: string,
    input: { name?: string | null; baseUrl?: string; token?: string; labels?: string[] }
  ): Promise<void> {
    const existing = await this.gitlab.getInstance(id);
    if (!existing) throw new NotFoundError('host instance', id);
    if (baseUrlOverrideRequiresToken(existing.baseUrl, input.baseUrl, input.token)) {
      throw new ValidationError('token is required when overriding baseUrl');
    }
    await this.gitlab.updateInstance(id, {
      name: input.name ?? existing.name ?? undefined,
      baseUrl: input.baseUrl ?? existing.baseUrl,
      // blank token = keep the stored one
      token: input.token || existing.token,
      labels: input.labels,
    });
  }

  async removeInstance(id: string): Promise<void> {
    await this.gitlab.deleteInstance(id);
  }

  async testInstance(
    id: string,
    input: { baseUrl?: string; token?: string } = {}
  ): Promise<{ ok: boolean; detail: string }> {
    const existing = await this.gitlab.getInstance(id);
    if (!existing) throw new NotFoundError('host instance', id);
    if (baseUrlOverrideRequiresToken(existing.baseUrl, input.baseUrl, input.token)) {
      throw new ValidationError('token is required when overriding baseUrl');
    }
    const baseUrl = input.baseUrl ?? existing.baseUrl;
    const token = input.token?.trim() || existing.token;
    return this.gitlab.testInstance(baseUrl, token);
  }

  // ── webhook ingestion ────────────────────────────────────────────────────

  verifyWebhook(headers: { get(name: string): string | null }): boolean {
    const secret = config.gitlab.webhookSecret();
    if (!secret) {
      return config.gitlab.webhookAllowUnsigned();
    }
    const provided = headers.get('x-gitlab-token') ?? '';
    if (!provided) return false;
    const expected = crypto.createHash('sha256').update(secret).digest();
    const actual = crypto.createHash('sha256').update(provided).digest();
    return crypto.timingSafeEqual(expected, actual);
  }

  parseWebhook(body: unknown): HostWebhookEvent | null {
    const parsed = GitLabWebhookEnvelope.safeParse(body);
    if (!parsed.success) return null;
    const p = parsed.data;
    const projectId = p.project?.id;
    const projectUrl = p.project?.web_url ?? p.project?.homepage ?? '';
    const kind = p.object_kind;
    if (kind === 'note' && projectId) {
      const mr = p.merge_request;
      const n = p.object_attributes;
      if (!mr?.iid || !n || typeof n !== 'object' || Array.isArray(n)) return null;
      const attrs = n as Record<string, unknown>;
      const noteId = attrs.id;
      if (noteId == null) return null;
      const position =
        attrs.position && typeof attrs.position === 'object' && !Array.isArray(attrs.position)
          ? (attrs.position as Record<string, unknown>)
          : null;
      return {
        kind: 'cr_comment',
        projectId,
        projectUrl,
        crNumber: mr.iid,
        comment: {
          id: `gl_${String(noteId)}`,
          threadId: typeof attrs.discussionId === 'string' ? attrs.discussionId : `ind_${String(noteId)}`,
          body: typeof attrs.note === 'string' ? attrs.note : '',
          author: p.user?.username ?? p.user?.name ?? '',
          resolvable: attrs.type === 'DiffNote',
          resolved: false,
          system: false,
          path: typeof position?.new_path === 'string' ? position.new_path : null,
          line: typeof position?.new_line === 'number' ? position.new_line : null,
          createdAt: typeof attrs.created_at === 'string' ? attrs.created_at : '',
        },
      };
    }
    if (kind === 'pipeline' && projectId) {
      const attrs = p.object_attributes;
      if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs)) return null;
      const id = attrs.id;
      const status = attrs.status;
      if (typeof id !== 'number' || typeof status !== 'string') return null;
      return {
        kind: 'pipeline',
        projectId,
        projectUrl,
        crNumber: p.merge_request?.iid ?? null,
        pipeline: { id, status },
      };
    }
    return null;
  }

  // ── repo-scoped convenience surface ──────────────────────────────────────

  async getChangeRequest(repoUrl: string, crNumber: number): Promise<ChangeRequest> {
    return (await this.clientForRepo(repoUrl)).getChangeRequest(crNumber);
  }

  async createChangeRequest(repoUrl: string, input: CreateChangeRequestInput): Promise<ChangeRequest> {
    return (await this.clientForRepo(repoUrl)).createChangeRequest(input);
  }

  async listChangeRequestsByBranch(repoUrl: string, sourceBranch: string): Promise<ChangeRequest[]> {
    return (await this.clientForRepo(repoUrl)).listChangeRequestsByBranch(sourceBranch);
  }

  async getChanges(repoUrl: string, crNumber: number): ReturnType<GitHostClient['getChanges']> {
    return (await this.clientForRepo(repoUrl)).getChanges(crNumber);
  }

  async getPipeline(repoUrl: string, pipelineId: number): Promise<Pipeline> {
    return (await this.clientForRepo(repoUrl)).getPipeline(pipelineId);
  }

  async createCRPipeline(repoUrl: string, crNumber: number): Promise<Pipeline> {
    return (await this.clientForRepo(repoUrl)).createCRPipeline(crNumber);
  }

  async createPipeline(repoUrl: string, ref: string): Promise<Pipeline> {
    return (await this.clientForRepo(repoUrl)).createPipeline(ref);
  }

  async listPipelineJobs(repoUrl: string, pipelineId: number): Promise<HostJob[]> {
    return (await this.clientForRepo(repoUrl)).listPipelineJobs(pipelineId);
  }

  async playJob(repoUrl: string, jobId: number): Promise<unknown> {
    return (await this.clientForRepo(repoUrl)).playJob(jobId);
  }

  async retryPipeline(repoUrl: string, pipelineId: number): Promise<Pipeline> {
    return (await this.clientForRepo(repoUrl)).retryPipeline(pipelineId);
  }

  async getJobTrace(repoUrl: string, jobId: number): Promise<string> {
    return (await this.clientForRepo(repoUrl)).getJobTrace(jobId);
  }

  async listComments(repoUrl: string, crNumber: number): Promise<HostComment[]> {
    return (await this.clientForRepo(repoUrl)).listComments(crNumber);
  }

  async createComment(repoUrl: string, crNumber: number, body: string): Promise<unknown> {
    return (await this.clientForRepo(repoUrl)).createComment(crNumber, body);
  }

  async createInlineComment(
    repoUrl: string,
    crNumber: number,
    input: InlineCommentInput,
    positionContext: InlineCommentPositionContext
  ): Promise<unknown> {
    return (await this.clientForRepo(repoUrl)).createInlineComment(crNumber, input, positionContext);
  }

  async resolveComment(repoUrl: string, crNumber: number, threadId: string, resolved?: boolean): Promise<unknown> {
    return (await this.clientForRepo(repoUrl)).resolveComment(crNumber, threadId, resolved ?? true);
  }

  async replyToComment(repoUrl: string, crNumber: number, threadId: string, body: string): Promise<HostNote> {
    return (await this.clientForRepo(repoUrl)).replyToComment(crNumber, threadId, body);
  }

  async getProject(repoUrl: string): Promise<HostProject> {
    return (await this.clientForRepo(repoUrl)).getProject();
  }
}
