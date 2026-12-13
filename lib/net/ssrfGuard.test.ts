import { afterEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

// Fake DNS (the ssrfHelpers.test pattern): every host pins to the local test
// server. The allowlist + scheme checks under test still run for real; only
// the public-IP classification is bypassed so the request can reach
// 127.0.0.1 — classification itself is covered by ssrfHelpers.test.ts.
vi.mock('./ssrfHelpers', () => ({
  lookupAll: vi.fn(async () => [{ address: '127.0.0.1', family: 4 }]),
  validateIpLiteral: () => null,
  validateResolvedIps: () => ({ address: '127.0.0.1', family: 4 }),
}));

const { assertUrlPolicy, guardedRequest, SsrfError, stripCrossOriginSensitiveHeaders } = await import('./ssrfGuard');

describe('assertUrlPolicy', () => {
  it('allows http/https hosts on the allowlist', () => {
    const url = assertUrlPolicy('https://api.example.com/v1', ['example.com']);
    expect(url.hostname).toBe('api.example.com');
  });

  it('rejects disallowed schemes', () => {
    expect(() => assertUrlPolicy('file:///etc/passwd', ['example.com'])).toThrow(SsrfError);
  });

  it('rejects hosts outside the allowlist', () => {
    expect(() => assertUrlPolicy('https://evil.test/x', ['example.com'])).toThrow(/allowlist/);
  });
});

describe('stripCrossOriginSensitiveHeaders', () => {
  it('drops credential headers on cross-origin redirects', () => {
    const from = new URL('https://a.example.com/start/startExports');
    const to = new URL('https://b.other.com/next');
    const stripped = stripCrossOriginSensitiveHeaders(from, to, {
      Authorization: 'Bearer secret',
      Cookie: 'session=1',
      'X-Custom': 'keep-me',
    });
    expect(stripped).toEqual({ 'X-Custom': 'keep-me' });
  });

  it('preserves headers on same-origin redirects', () => {
    const from = new URL('https://api.example.com/a');
    const to = new URL('https://api.example.com/b');
    const headers = { Authorization: 'Bearer secret' };
    expect(stripCrossOriginSensitiveHeaders(from, to, headers)).toBe(headers);
  });
});

// ── T20: wall-clock deadline across hops (slow-drip must terminate) ──────

interface TestServer {
  baseUrl: string;
  close: () => Promise<void>;
}

/** A loopback server on an ephemeral port; every socket is tracked so a
 *  dripping handler cannot keep the test process alive. */
async function startServer(handler: http.RequestListener): Promise<TestServer> {
  const server = http.createServer(handler);
  const sockets = new Set<import('node:net').Socket>();
  server.on('connection', socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://example.com:${address.port}`,
    close: () =>
      new Promise<void>(resolve => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}

/** Writes one byte every 20ms and never ends — bytes keep arriving well
 *  inside any idle timeout, so only a wall-clock deadline can stop it. */
function dripHandler(_req: http.IncomingMessage, res: http.ServerResponse): void {
  res.writeHead(200, { 'content-type': 'text/plain' });
  const timer = setInterval(() => res.write('x'), 20);
  res.on('close', () => clearInterval(timer));
}

describe('guardedRequest — overall deadline (T20)', () => {
  let server: TestServer | undefined;
  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it('serves a fast response normally (the deadline signal does not break hops)', async () => {
    server = await startServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('hello');
    });
    const res = await guardedRequest({
      url: `${server.baseUrl}/ok`,
      method: 'GET',
      timeoutMs: 5_000,
      allowlist: ['example.com'],
    });
    expect(res.status).toBe(200);
    expect(res.body).toBe('hello');
  });

  it('a slow-drip response times out at the deadline even though bytes keep arriving', async () => {
    server = await startServer(dripHandler);
    const started = Date.now();
    const pending = guardedRequest({
      url: `${server.baseUrl}/drip`,
      method: 'GET',
      timeoutMs: 150,
      allowlist: ['example.com'],
    });
    await expect(pending).rejects.toThrow(SsrfError);
    await expect(pending).rejects.toThrow(/timed out/);
    // Each call must stop near its 150ms budget — with the old idle-only
    // timeout the 20ms drip would hold the request indefinitely.
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('redirect hops share the one overall deadline instead of each getting a fresh budget', async () => {
    server = await startServer((req, res) => {
      if (req.url === '/redirect') {
        // Burn most of the budget on hop 1, then redirect to the drip.
        setTimeout(() => {
          res.writeHead(302, { location: '/drip' });
          res.end();
        }, 250);
        return;
      }
      dripHandler(req, res);
    });
    const started = Date.now();
    await expect(
      guardedRequest({ url: `${server.baseUrl}/redirect`, method: 'GET', timeoutMs: 400, allowlist: ['example.com'] })
    ).rejects.toThrow(/timed out/);
    const elapsed = Date.now() - started;
    // Overall deadline ≈400ms. A fresh per-hop budget would take >=650ms
    // (250ms hop 1 + 400ms hop 2).
    expect(elapsed).toBeLessThan(600);
  });
});

// ── T30: redirect limit must error, never return a 3xx as success ─────────

describe('guardedRequest — redirect limit (T30)', () => {
  let server: TestServer | undefined;
  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it('throws "too many redirects" when a redirect loop exceeds maxRedirects', async () => {
    let hits = 0;
    server = await startServer((_req, res) => {
      hits += 1;
      res.writeHead(302, { location: '/loop' });
      res.end();
    });
    const pending = guardedRequest({
      url: `${server.baseUrl}/loop`,
      method: 'GET',
      timeoutMs: 5_000,
      allowlist: ['example.com'],
      maxRedirects: 3,
    });
    await expect(pending).rejects.toBeInstanceOf(SsrfError);
    await expect(pending).rejects.toThrow(/too many redirects/);
    // The initial request plus 3 follows; the 4th response is a redirect at
    // the limit and must error instead of being returned as a 3xx result.
    expect(hits).toBe(4);
  });

  it('still follows redirects within the limit', async () => {
    server = await startServer((req, res) => {
      if (req.url === '/start') {
        res.writeHead(302, { location: '/ok' });
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('hello');
    });
    const res = await guardedRequest({
      url: `${server.baseUrl}/start`,
      method: 'GET',
      timeoutMs: 5_000,
      allowlist: ['example.com'],
      maxRedirects: 3,
    });
    expect(res.status).toBe(200);
    expect(res.ok).toBe(true);
    expect(res.body).toBe('hello');
  });
});
