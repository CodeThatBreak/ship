import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { lookup } from 'node:dns/promises';

vi.mock('node:dns/promises', () => ({
  lookup: vi.fn(() => new Promise(() => {})),
}));

const { lookupAll, RESOLVE_TIMEOUT_MS, validateIpLiteral, ipLiteralHost } = await import('./ssrfHelpers');
const { SsrfError } = await import('./ssrfError');

describe('lookupAll', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('times out slow DNS lookups', async () => {
    vi.useFakeTimers();
    const pending = lookupAll('slow.example.com');
    const rejection = expect(pending).rejects.toBeInstanceOf(SsrfError);
    await vi.advanceTimersByTimeAsync(RESOLVE_TIMEOUT_MS);
    await rejection;
  });

  it('clears the timeout timer when the lookup wins (T30)', async () => {
    vi.useFakeTimers();
    // The `{ all: true }` overload of dns.lookup returns an address array;
    // vi.mocked picks the single-address overload, so narrow to the mock shape.
    const lookupAllMock = lookup as unknown as Mock<
      (hostname: string, options: { all: true; verbatim: true }) => Promise<{ address: string; family: number }[]>
    >;
    lookupAllMock.mockResolvedValueOnce([{ address: '93.184.216.34', family: 4 }]);
    const addrs = await lookupAll('fast.example.com');
    expect(addrs).toEqual([{ address: '93.184.216.34', family: 4 }]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('validateIpLiteral', () => {
  it('parses bracketed IPv6 URL hostnames', () => {
    const host = '[2001:4860:4860::8888]';
    expect(ipLiteralHost(host)).toBe('2001:4860:4860::8888');
    const pinned = validateIpLiteral(host);
    expect(pinned).not.toBeNull();
    if (!pinned) throw new Error('expected pinned address');
    expect(pinned.address).toBe('2001:4860:4860::8888');
  });
});
