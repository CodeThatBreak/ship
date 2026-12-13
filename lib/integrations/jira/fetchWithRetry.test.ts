import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchJiraWithRetry } from './fetchWithRetry';

const response = (status: number, retryAfter?: string) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? (retryAfter ?? null) : null) },
    json: async () => ({}),
    text: async () => 'body',
  });

const recorder = () => {
  const sleeps: number[] = [];
  const sleep = async (ms: number) => {
    sleeps.push(ms);
  };
  return { sleeps, sleep };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('fetchJiraWithRetry', () => {
  it('retries a 429 honoring Retry-After, then returns the ok response', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(async () => response(429, '2'))
      .mockImplementation(async () => response(200));
    vi.stubGlobal('fetch', fetchMock);
    const { sleeps, sleep } = recorder();

    const res = await fetchJiraWithRetry('https://jira.example.com/search', {}, sleep);
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([2000]);
  });

  it('backs off exponentially on 503 when no Retry-After is given', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(async () => response(503))
      .mockImplementationOnce(async () => response(503))
      .mockImplementation(async () => response(200));
    vi.stubGlobal('fetch', fetchMock);
    const { sleeps, sleep } = recorder();

    const res = await fetchJiraWithRetry('https://jira.example.com/search', {}, sleep);
    expect(res.ok).toBe(true);
    expect(sleeps).toEqual([2000, 4000]);
  });

  it('gives up after the bounded retries and returns the final response', async () => {
    const fetchMock = vi.fn(async () => response(429));
    vi.stubGlobal('fetch', fetchMock);
    const { sleeps, sleep } = recorder();

    const res = await fetchJiraWithRetry('https://jira.example.com/search', {}, sleep);
    expect(res.status).toBe(429);
    // initial attempt + JIRA_MAX_GET_RETRIES (3) retries
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(sleeps).toHaveLength(3);
  });

  it('does not retry non-retryable statuses', async () => {
    const fetchMock = vi.fn(async () => response(401));
    vi.stubGlobal('fetch', fetchMock);
    const { sleeps, sleep } = recorder();

    const res = await fetchJiraWithRetry('https://jira.example.com/search', {}, sleep);
    expect(res.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
  });
});
