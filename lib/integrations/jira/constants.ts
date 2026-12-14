import 'server-only';

/** Wall-clock limit for outbound Jira HTTP calls. */
export const JIRA_HTTP_TIMEOUT_MS = 15_000;

/** Issues requested per Jira search page. */
export const JIRA_SEARCH_PAGE_SIZE = 50;

/** Cap list pagination so a runaway search cannot loop forever (mirrors GITLAB_MAX_LIST_PAGES). */
export const JIRA_MAX_SEARCH_PAGES = 10;

/** Idempotent GET retries on rate limits and transient errors (mirrors GITLAB_MAX_GET_RETRIES). */
export const JIRA_MAX_GET_RETRIES = 3;

export const JIRA_RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

/** Bounded retry backoff (mirrors the GitLab client): min(base · 2ⁿ, max) unless the host gives Retry-After. */
export const JIRA_RETRY_BASE_DELAY_MS = 1_000;
export const JIRA_RETRY_MAX_DELAY_MS = 8_000;
