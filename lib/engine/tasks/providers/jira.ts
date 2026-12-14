import 'server-only';

import { db } from '../../../db/app';
import type { JiraInstance, Task } from '../../../db/rows';
import { jsonInput } from '@/lib/db/ormRowHelpers';
import { NotFoundError, UpstreamError, ValidationError } from '../../../errors';
import { baseUrlOverrideRequiresToken } from '../../../integrations/instanceCredentialPolicy';
import { truncateUpstreamBody } from '../../ports/utils/upstreamErrorText';
import { AdfRenderer } from '../../../integrations/jira/adfRenderer';
import {
  jiraAuthHeaders,
  jiraMyselfPath,
  jiraSearchPath,
  type JiraAuthMode,
} from '../../../integrations/jira/apiProfile';
import { fetchJiraWithRetry } from '../../../integrations/jira/fetchWithRetry';
import {
  JIRA_HTTP_TIMEOUT_MS,
  JIRA_MAX_SEARCH_PAGES,
  JIRA_SEARCH_PAGE_SIZE,
} from '../../../integrations/jira/constants';
import { jira } from '../../../integrations/jira/singleton';
import { maskToken } from '../../../integrations/jira/service';
import { TaskFieldMapping } from '../mapping/taskFieldMapping';
import { TaskProvider } from '../taskProvider';
import type {
  LiveTask,
  LiveTaskFetchResult,
  LiveTaskFilters,
  ProviderInstance,
  TaskField,
  TaskInstanceStore,
} from '../types/taskProvider';
import { isCanonicalTaskBucket } from '@/constants/taskCanonical';
import type { TaskFieldMappingConfig } from '@/modules/taskMapping/types';
import type { JiraIssue } from './jira/types/jiraIssue';

/**
 * The Jira task provider — moved verbatim from lib/integrations/jira.ts
 * (Phase 2): the transport (Basic auth + REST calls), ADF→text, and the
 * upsert-into-`tasks` materialization live in one class so there is a single
 * source of truth for jira task logic.
 *
 * Credentials come from the registered Jira instances (Settings →
 * Integrations → Task; DB-backed, no env fallback). Storage: tasks are NOT
 * synced into the DB for browsing — the tasks table fetches them live
 * (`liveFetch`, cached by /api/tasks/live). A row is only upserted via
 * `upsertLive` when a build starts (the flow engine needs the row for FK +
 * context hydration). Common columns carry the shared task contract;
 * jira currently keeps no provider-specific payload in the `fields` JSON
 * column — the agent context hydrates from the common columns (summary,
 * full description, …) through the `Task` transform.
 */
export class JiraTaskProvider extends TaskProvider implements TaskInstanceStore {
  readonly kind = 'jira';
  readonly label = 'Jira';

  /**
   * The verbatim → canonical mapper (docs/canonical-task-fields-plan.md).
   * Stateless and dependency-free, so it is constructed here rather than
   * threaded through a composition root — the provider already holds the
   * active instance row on every fetch, and the mapping service's API takes
   * the parsed rules straight through (see its wiring note).
   */
  private readonly fieldMapping = new TaskFieldMapping();

  /** The {{task.*}} vocabulary this type exposes (Phase-3 lint vocabulary). */
  readonly contextFields: TaskField[] = [
    { key: 'key', label: 'Key', type: 'string', required: true },
    { key: 'summary', label: 'Summary', type: 'string', required: true },
    { key: 'description', label: 'Description', type: 'string' },
    { key: 'status', label: 'Status', type: 'string' },
    { key: 'priority', label: 'Priority', type: 'string' },
    { key: 'issue_type', label: 'Issue type', type: 'string' },
    { key: 'canonical_status', label: 'Canonical status', type: 'string' },
    { key: 'canonical_priority', label: 'Canonical priority', type: 'string' },
    { key: 'canonical_issue_type', label: 'Canonical issue type', type: 'string' },
    { key: 'repo_url', label: 'Repo URL', type: 'string' },
  ];

  override async configured(): Promise<boolean> {
    return jira.configured();
  }

  /** The issue's external deep link (stored link wins; instance baseUrl as fallback). */
  override async externalUrl(task: Task): Promise<string> {
    const inst = await jira.active();
    return task.externalUrl || `${inst?.baseUrl ?? ''}/browse/${task.key}`;
  }

  /** ── instance registry (Settings → Integrations → Task) ────────────────── */

  override instanceStore(): TaskInstanceStore {
    return this;
  }

  async instances(): Promise<ProviderInstance[]> {
    const list = await jira.listInstances();
    return list.map(({ id, name, baseUrl, email }) => ({
      id,
      name,
      baseUrl,
      email,
      tokenMasked: '••••',
    }));
  }

  async addInstance(input: {
    name?: string | null;
    baseUrl: string;
    email?: string;
    token: string;
  }): Promise<ProviderInstance> {
    const inst = await jira.addInstance({
      name: input.name ?? undefined,
      baseUrl: input.baseUrl,
      email: input.email ?? '',
      token: input.token,
    });
    return {
      id: inst.id,
      name: inst.name,
      baseUrl: inst.baseUrl,
      email: inst.email,
      tokenMasked: maskToken(inst.token),
    };
  }

  async updateInstance(
    id: string,
    input: {
      name?: string | null;
      baseUrl?: string;
      email?: string;
      token?: string;
      fieldMappings?: TaskFieldMappingConfig | null;
    }
  ): Promise<void> {
    const existing = await jira.getInstance(id);
    if (!existing) throw new NotFoundError('task instance', id);
    if (baseUrlOverrideRequiresToken(existing.baseUrl, input.baseUrl, input.token)) {
      throw new ValidationError('token is required when overriding baseUrl');
    }
    await jira.updateInstance(id, {
      name: input.name,
      baseUrl: input.baseUrl,
      email: input.email,
      token: input.token,
      fieldMappings: input.fieldMappings,
    });
  }

  async removeInstance(id: string): Promise<void> {
    await jira.deleteInstance(id);
  }

  /** The instance's parsed field-mapping rules (null = defaults only). */
  async getFieldMappings(id: string): Promise<TaskFieldMappingConfig | null> {
    const existing = await jira.getInstance(id);
    return existing?.fieldMappings ?? null;
  }

  /** Replace the instance's field-mapping rules. */
  async putFieldMappings(id: string, config: TaskFieldMappingConfig): Promise<void> {
    await jira.updateInstance(id, { fieldMappings: config });
  }

  async testInstance(
    id: string,
    input: { baseUrl?: string; email?: string; token?: string } = {}
  ): Promise<{ ok: boolean; detail: string }> {
    const existing = await jira.getInstance(id);
    if (!existing) throw new NotFoundError('task instance', id);
    if (baseUrlOverrideRequiresToken(existing.baseUrl, input.baseUrl, input.token)) {
      throw new ValidationError('token is required when overriding baseUrl');
    }
    return jira.testInstance(
      input.baseUrl ?? existing.baseUrl,
      input.email ?? existing.email,
      input.token?.trim() || existing.token
    );
  }

  /**
   * Runtime fetch for the tasks table: composes the structured filters into
   * JQL. With no filters set this is the configured default ("assigned to
   * me, not done"). Nothing is written to the DB here.
   */
  async liveFetch(filters: LiveTaskFilters = {}): Promise<LiveTaskFetchResult> {
    const jql = this.jqlFor(filters);
    const search = await this.fetchByJql(jql);
    const withParents = await this.expandParents(search.issues);
    return {
      tasks: withParents.issues.map(issue => this.toLive(issue)),
      truncated: search.truncated || withParents.truncated,
    };
  }

  /**
   * Sub-task hierarchy: parents (stories/epics) are usually not assigned to
   * the current user, so they rarely match the filter themselves — without
   * them the table can't nest sub-tasks and stays flat. Fetch any missing
   * parents (and their ancestors, for sub-sub-task chains) by key and return
   * them alongside the matched issues as top-level container rows.
   */
  private async expandParents(
    issues: JiraIssue[]
  ): Promise<{ issues: JiraIssue[]; truncated: boolean }> {
    const byKey = new Map(issues.map(i => [i.key, i]));
    let truncated = false;
    let frontier = issues.map(i => i.parentKey).filter(k => k && !byKey.has(k));
    for (let depth = 0; depth < 5 && frontier.length; depth++) {
      const batch = [...new Set(frontier)].filter(k => !byKey.has(k)).slice(0, JIRA_SEARCH_PAGE_SIZE);
      if (!batch.length) break;
      const parents = await this.fetchByJql(
        `key in (${batch.map(k => JSON.stringify(k)).join(',')})`
      );
      if (parents.truncated) truncated = true;
      if (!parents.issues.length) break;
      for (const p of parents.issues) byKey.set(p.key, p);
      frontier = parents.issues.map(p => p.parentKey);
    }
    return { issues: [...byKey.values()], truncated };
  }

  /**
   * Structured filters → JQL. No filters = your assigned, not-done issues.
   * `statusCategory` must be one of the closed canonical bucket values — an
   * invalid value (the live route passes a raw query param through) is
   * ignored rather than interpolated into JQL.
   */
  private jqlFor({ assignee, statusCategory, text }: LiveTaskFilters): string {
    const bucket = statusCategory && isCanonicalTaskBucket(statusCategory) ? statusCategory : null;
    const parts: string[] = [assignee === 'any' ? 'assignee IS NOT EMPTY' : 'assignee = currentUser()'];
    if (!bucket && !text?.trim()) {
      // default view: only open work
      parts.push('statusCategory != Done');
    } else if (bucket) {
      parts.push(`statusCategory = ${JSON.stringify(bucket)}`);
    }
    if (text?.trim()) parts.push(`text ~ ${JSON.stringify(text.trim())}`);
    return `${parts.join(' AND ')} ORDER BY updated DESC`;
  }

  /** Store one live task in the `tasks` table (idempotent on key). */
  override async upsertLive(task: LiveTask): Promise<string> {
    const issue: JiraIssue = {
      id: task.id,
      key: task.key,
      summary: task.summary,
      description: task.description,
      status: task.status,
      issueType: task.issueType,
      priority: task.priority,
      canonicalStatus: task.canonicalStatus,
      canonicalPriority: task.canonicalPriority,
      canonicalIssueType: task.canonicalIssueType,
      externalUrl: task.externalUrl,
      parentKey: task.parentKey,
      raw: task.raw,
    };
    return this.upsert(issue, db.now());
  }

  /** Provider-agnostic view of a normalized issue (no DB write). */
  private toLive(issue: JiraIssue): LiveTask {
    return {
      type: this.kind,
      id: issue.id,
      key: issue.key,
      summary: issue.summary,
      description: issue.description,
      status: issue.status,
      issueType: issue.issueType,
      priority: issue.priority,
      canonicalStatus: issue.canonicalStatus,
      canonicalPriority: issue.canonicalPriority,
      canonicalIssueType: issue.canonicalIssueType,
      externalUrl: issue.externalUrl,
      parentKey: issue.parentKey,
      fields: {},
      raw: issue.raw,
    };
  }

  // ── transport + normalization (single source of truth for jira logic) ────

  private async headers(): Promise<HeadersInit> {
    const inst = await jira.active();
    if (!inst) return { Accept: 'application/json' };
    return jiraAuthHeaders(inst, await jira.authMode(inst));
  }

  private async normalize(issue: {
    id: string | number;
    key: string;
    fields?: Record<string, unknown>;
  }): Promise<JiraIssue> {
    const f = issue.fields ?? {};
    const descText = typeof f.description === 'string' ? f.description : AdfRenderer.toText(f.description);
    const summary = typeof f.summary === 'string' ? f.summary : '';
    const statusObj = f.status as { name?: string } | undefined;
    const typeObj = f.issuetype as { name?: string } | undefined;
    const priorityObj = f.priority as { name?: string } | undefined;
    const parentObj = f.parent as { key?: string } | undefined;
    const status = statusObj?.name ?? '';
    const issueType = typeObj?.name ?? '';
    const priority = priorityObj?.name ?? '';
    const inst = await jira.active();
    // The active instance's user-authored rules feed the canonical mapping —
    // the row is already in hand here, so mapping costs zero extra reads.
    // No rules stored → `null` → the defaults-only chain.
    const rules: TaskFieldMappingConfig | undefined = inst?.fieldMappings ?? undefined;
    return {
      id: String(issue.id),
      key: issue.key,
      summary,
      description: descText,
      status,
      issueType,
      priority,
      canonicalStatus: this.fieldMapping.canonicalStatus(status, rules),
      canonicalPriority: this.fieldMapping.canonicalPriority(priority, rules),
      canonicalIssueType: this.fieldMapping.canonicalIssueType(issueType, rules),
      externalUrl: `${inst?.baseUrl ?? ''}/browse/${issue.key}`,
      parentKey: parentObj?.key ?? '',
      raw: issue,
    };
  }

  /**
   * Paginated JQL search. The two API profiles paginate differently:
   * Cloud (`cloud_basic`, `/rest/api/3/search/jql`) is cursor-based —
   * `nextPageToken` in, `isLast`/`nextPageToken` out — while Data Center
   * (`dc_bearer`, `/rest/api/2/search`) is offset-based — `startAt` in,
   * `total` out. Both stop at {@link JIRA_MAX_SEARCH_PAGES} pages and
   * report `truncated` when more results remain beyond the cap.
   */
  private async fetchByJql(jql: string): Promise<{ issues: JiraIssue[]; truncated: boolean }> {
    const inst = await jira.active();
    if (!inst) return { issues: [], truncated: false };
    const mode = await jira.authMode(inst);
    const headers = await this.headers();
    const fields = 'summary,description,status,issuetype,priority,parent';
    const issues: JiraIssue[] = [];
    let truncated = false;
    let nextPageToken: string | undefined;
    let startAt = 0;

    for (let page = 0; page < JIRA_MAX_SEARCH_PAGES; page++) {
      const params = new URLSearchParams({
        jql,
        maxResults: String(JIRA_SEARCH_PAGE_SIZE),
        fields,
      });
      if (mode === 'cloud_basic') {
        if (nextPageToken) params.set('nextPageToken', nextPageToken);
      } else {
        params.set('startAt', String(startAt));
      }
      const url = `${inst.baseUrl}${jiraSearchPath(mode)}?${params.toString()}`;
      const res = await fetchJiraWithRetry(url, {
        headers,
        signal: AbortSignal.timeout(JIRA_HTTP_TIMEOUT_MS),
      });
      if (!res.ok) {
        throw new UpstreamError(
          `Jira search failed (${res.status}): ${truncateUpstreamBody(await res.text())}`,
          res.status
        );
      }
      const data = (await res.json()) as {
        issues?: unknown[];
        isLast?: boolean;
        nextPageToken?: string;
        total?: number;
      };
      const rawIssues = data.issues ?? [];
      if (page === 0 && rawIssues.length === 0) {
        await this.assertAuthenticated(inst, mode);
      }
      for (const i of rawIssues) {
        issues.push(
          await this.normalize(i as { id: string | number; key: string; fields?: Record<string, unknown> })
        );
      }
      if (rawIssues.length === 0) break;

      const isCapPage = page === JIRA_MAX_SEARCH_PAGES - 1;
      if (mode === 'cloud_basic') {
        if (data.isLast === true || !data.nextPageToken) break;
        if (isCapPage) {
          truncated = true;
          break;
        }
        nextPageToken = data.nextPageToken;
      } else {
        startAt += rawIssues.length;
        const hasMore =
          typeof data.total === 'number' ? startAt < data.total : rawIssues.length === JIRA_SEARCH_PAGE_SIZE;
        if (!hasMore) break;
        if (isCapPage) {
          truncated = true;
          break;
        }
      }
    }
    return { issues, truncated };
  }

  /** Jira search can return 200 with an empty list when auth is invalid — verify /myself. */
  private async assertAuthenticated(inst: JiraInstance, mode: JiraAuthMode): Promise<void> {
    const myselfRes = await fetchJiraWithRetry(`${inst.baseUrl}${jiraMyselfPath(mode)}`, {
      headers: await this.headers(),
      signal: AbortSignal.timeout(JIRA_HTTP_TIMEOUT_MS),
    });
    if (myselfRes.ok) return;
    throw new UpstreamError(
      `Jira authentication failed (${myselfRes.status}): ${truncateUpstreamBody(await myselfRes.text())}`,
      myselfRes.status
    );
  }

  /** Upsert one issue as a task row (idempotent on key) and return its row id. */
  private async upsert(issue: JiraIssue, ts: string): Promise<string> {
    // JSONB column: bind the payload object directly (no JSON.stringify).
    // Jira keeps no provider-specific payload — the common columns carry
    // everything the engine hydrates.
    const fields = {};
    const existing = await db.prisma.task.findFirst({ where: { key: issue.key }, select: { id: true } });
    if (existing) {
      await db.prisma.task.updateMany({
        where: { key: issue.key },
        data: {
          summary: issue.summary,
          description: issue.description,
          status: issue.status,
          issueType: issue.issueType,
          priority: issue.priority,
          canonicalStatus: issue.canonicalStatus,
          canonicalPriority: issue.canonicalPriority,
          canonicalIssueType: issue.canonicalIssueType,
          externalUrl: issue.externalUrl,
          parentKey: issue.parentKey || null,
          raw: JSON.stringify(issue.raw),
          fields: jsonInput(fields),
          syncedAt: ts,
        },
      });
      return existing.id;
    }
    await db.prisma.task.createMany({
      data: [
        {
          id: db.uid('task_'),
          key: issue.key,
          summary: issue.summary,
          description: issue.description,
          status: issue.status,
          issueType: issue.issueType,
          priority: issue.priority,
          canonicalStatus: issue.canonicalStatus,
          canonicalPriority: issue.canonicalPriority,
          canonicalIssueType: issue.canonicalIssueType,
          repoUrl: null,
          parentKey: issue.parentKey || null,
          externalUrl: issue.externalUrl,
          raw: JSON.stringify(issue.raw),
          fields: jsonInput(fields),
          type: 'jira',
          syncedAt: ts,
        },
      ],
      skipDuplicates: true,
    });
    const row = await db.prisma.task.findFirst({ where: { key: issue.key }, select: { id: true } });
    if (!row) throw new Error(`failed to insert task row for ${issue.key}`);
    return row.id;
  }
}
