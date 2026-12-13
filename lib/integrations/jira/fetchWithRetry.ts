import 'server-only';

import { parseRetryAfterMs } from '../../engine/ports/utils/upstreamErrorText';
import {
  JIRA_MAX_GET_RETRIES,
  JIRA_RETRYABLE_STATUSES,
  JIRA_RETRY_BASE_DELAY_MS,
  JIRA_RETRY_MAX_DELAY_MS,
} from './constants';

export type JiraRetrySleep = (ms: number) => Promise<void>;

export const defaultJiraSleep: JiraRetrySleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Bounded retry for idempotent Jira GETs (mirrors the GitLab client's
 * `request` retry): 429/5xx responses retry up to {@link JIRA_MAX_GET_RETRIES}
 * times, honoring a `Retry-After` hint when present, else exponential
 * backoff min(1s·2ⁿ, 8s). The final response is returned unread so the
 * caller sees its status/body exactly as before.
 */
export const fetchJiraWithRetry = async (
  url: string,
  init: RequestInit,
  sleep: JiraRetrySleep = defaultJiraSleep
): Promise<Response> => {
  let attempt = 0;
  for (;;) {
    const res = await fetch(url, init);
    if (res.ok) return res;
    if (!JIRA_RETRYABLE_STATUSES.has(res.status) || attempt >= JIRA_MAX_GET_RETRIES) return res;
    const retryAfterMs = parseRetryAfterMs(res.headers?.get('retry-after') ?? null);
    await res.text().catch(() => '');
    attempt += 1;
    await sleep(retryAfterMs ?? Math.min(JIRA_RETRY_BASE_DELAY_MS * 2 ** attempt, JIRA_RETRY_MAX_DELAY_MS));
  }
};
