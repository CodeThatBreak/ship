import { describe, expect, it, vi } from 'vitest';

import { LiveTaskFeed } from './liveTaskFeed';
import type { TaskProviderRegistry } from '../registry/taskProviderRegistry';

const makeFeed = (truncated: boolean) => {
  const liveFetch = vi.fn(async () => ({ tasks: [], truncated }));
  const provider = {
    kind: 'jira',
    label: 'Jira',
    configured: vi.fn(async () => true),
    liveFetch,
  };
  const registry = {
    maybe: () => provider,
    first: () => provider,
  } as unknown as TaskProviderRegistry;
  return { feed: new LiveTaskFeed(registry), liveFetch };
};

describe('LiveTaskFeed truncated propagation', () => {
  it('surfaces the provider truncated flag in meta (fresh + cached)', async () => {
    const { feed, liveFetch } = makeFeed(true);

    const fresh = await feed.fetch('jira', {}, { fresh: true });
    expect(fresh.ok).toBe(true);
    if (!fresh.ok) throw new Error('expected ok result');
    expect(fresh.meta.truncated).toBe(true);

    const cached = await feed.fetch('jira', {}, { fresh: false });
    expect(cached.ok).toBe(true);
    if (!cached.ok) throw new Error('expected ok result');
    expect(cached.meta.cached).toBe(true);
    expect(cached.meta.truncated).toBe(true);
    expect(liveFetch).toHaveBeenCalledTimes(1);
  });

  it('reports truncated=false when the provider fetched everything', async () => {
    const { feed } = makeFeed(false);
    const result = await feed.fetch('jira', {}, { fresh: true });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok result');
    expect(result.meta.truncated).toBe(false);
  });
});
