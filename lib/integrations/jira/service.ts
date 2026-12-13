import 'server-only';

import { ConflictError, NotFoundError, ValidationError } from '../../errors';
import { baseUrlOverrideRequiresToken } from '../instanceCredentialPolicy';
import { truncateUpstreamBody } from '../../engine/ports/utils/upstreamErrorText';
import type { JiraInstanceStore, JiraInstanceMeta } from '../../db/stores/jiraInstanceStore';
import { type JiraInstance } from '../../db/rows';
import type { TaskFieldMappingConfig } from '@/modules/taskMapping/types';
import { jiraAuthHeaders, jiraAuthModeForInstance, jiraMyselfPath, type JiraAuthMode } from './apiProfile';
import { JIRA_HTTP_TIMEOUT_MS } from './constants';
import { fetchJiraWithRetry } from './fetchWithRetry';

export type { JiraInstance } from '../../db/rows';

export { maskToken } from '../../maskToken';

const tryMyself = async (
  baseUrl: string,
  mode: JiraAuthMode,
  headers: HeadersInit
): Promise<{ ok: boolean; detail: string; mode?: JiraAuthMode }> => {
  const res = await fetchJiraWithRetry(`${baseUrl.replace(/\/+$/, '')}${jiraMyselfPath(mode)}`, {
    headers,
    signal: AbortSignal.timeout(JIRA_HTTP_TIMEOUT_MS),
  });
  if (!res.ok) {
    return {
      ok: false,
      detail: `HTTP ${res.status}: ${truncateUpstreamBody(await res.text())}`,
    };
  }
  const user = (await res.json()) as { displayName?: string; name?: string };
  return {
    ok: true,
    detail: `Authenticated as ${user.displayName ?? user.name ?? 'user'} (${mode === 'cloud_basic' ? 'Cloud' : 'Data Center'})`,
    mode,
  };
};

/**
 * Jira integration: registry of configured instances (DB-backed, managed from
 * Settings → Integrations → Task) plus the credential checks the task
 * provider and the settings API go through.
 */
export class JiraService {
  constructor(private readonly instances: JiraInstanceStore) {}

  // ── instance registry ────────────────────────────────────────────────────
  async listInstances(): Promise<JiraInstanceMeta[]> {
    return this.instances.listMeta();
  }

  async getInstance(id: string): Promise<JiraInstance | undefined> {
    return this.instances.get(id);
  }

  async addInstance(input: {
    name?: string | null;
    baseUrl: string;
    email: string;
    token: string;
  }): Promise<JiraInstance> {
    if ((await this.listInstances()).length > 0) {
      throw new ConflictError(
        'Only one Jira instance is supported today. Remove the existing instance before adding another.'
      );
    }
    return this.instances.add(input);
  }

  /**
   * Update by id; a blank/absent token or email keeps the stored one.
   * `fieldMappings` rides along when present — absent keeps the stored rules,
   * null clears them (defaults-only mapping).
   */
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
    const existing = await this.getInstance(id);
    if (!existing) throw new NotFoundError('task instance', id);
    if (baseUrlOverrideRequiresToken(existing.baseUrl, input.baseUrl, input.token)) {
      throw new ValidationError('token is required when overriding baseUrl');
    }
    await this.instances.update(id, input, existing);
  }

  async deleteInstance(id: string): Promise<void> {
    await this.instances.delete(id);
  }

  /**
   * The instance the task provider talks to. Only one instance may be registered.
   */
  async active(): Promise<JiraInstance | undefined> {
    const meta = (await this.listInstances())[0];
    if (!meta) return undefined;
    return this.getInstance(meta.id);
  }

  async authMode(inst?: JiraInstance): Promise<JiraAuthMode> {
    const resolved = inst ?? (await this.active());
    if (!resolved) throw new Error('no jira instance configured');
    return jiraAuthModeForInstance(resolved);
  }

  /** True when at least one instance is registered. */
  async configured(): Promise<boolean> {
    const instances = await this.listInstances();
    return instances.length > 0;
  }

  /** Quick reachability/auth check used by the settings UI. */
  async testInstance(baseUrl: string, email: string, token: string): Promise<{ ok: boolean; detail: string }> {
    const trimmedBase = baseUrl.replace(/\/+$/, '');
    const creds = { email: email.trim(), token };
    try {
      const preferred = jiraAuthModeForInstance({ baseUrl: trimmedBase });
      const modes: JiraAuthMode[] =
        preferred === 'cloud_basic' ? ['cloud_basic', 'dc_bearer'] : ['dc_bearer', 'cloud_basic'];
      let lastDetail = '';
      for (const mode of modes) {
        const result = await tryMyself(trimmedBase, mode, jiraAuthHeaders(creds, mode));
        if (result.ok) return { ok: true, detail: result.detail };
        lastDetail = result.detail;
      }
      return { ok: false, detail: lastDetail || 'Authentication failed' };
    } catch (e: unknown) {
      if (e instanceof Error && e.name === 'TimeoutError') {
        return { ok: false, detail: `Timed out after ${JIRA_HTTP_TIMEOUT_MS}ms` };
      }
      return { ok: false, detail: e instanceof Error ? e.message : String(e) };
    }
  }
}
