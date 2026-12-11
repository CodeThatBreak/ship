import { describe, expect, it } from 'vitest';
import { BaseRef } from './baseRef';
import { BaseRefNotFoundError } from './errors/baseRefNotFoundError';

describe('BaseRef.resolve', () => {
  it('does not fall back to HEAD', async () => {
    const tried: string[] = [];
    await expect(
      BaseRef.resolve(async ref => {
        tried.push(ref);
        return ref === 'HEAD';
      }, 'develop')
    ).rejects.toBeInstanceOf(BaseRefNotFoundError);
    expect(tried).not.toContain('HEAD');
    expect(tried).toEqual(BaseRef.candidates('develop').candidates);
  });

  it('returns the first matching candidate', async () => {
    const resolved = await BaseRef.resolve(async ref => ref === 'origin/main', 'main');
    expect(resolved).toBe('origin/main');
  });
});
