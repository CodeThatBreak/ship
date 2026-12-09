import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiDelete, apiFetchRaw, apiGet, apiPost } from '@/hooks/api/utils/apiClient';
import { HttpError } from '@/hooks/api/helpers/apiError';
import { errorCodeOf, errorMessageOf, throwIfNotOk } from '@/hooks/api/helpers/apiHelpers';
import { setClientLocalApiToken } from '@/hooks/localApiToken';
import { LOCAL_API } from '@/constants/localApi';

const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  fetchMock.mockReset();
  setClientLocalApiToken('test-token');
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  setClientLocalApiToken('');
});

const lastInit = (): RequestInit => {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error('expected a fetch call');
  return call[1] ?? {};
};

const lastUrl = (): string => {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error('expected a fetch call');
  return call[0];
};

const headersOf = (init: RequestInit): Headers => new Headers(init.headers);

describe('apiClient transport', () => {
  it('sends auth on every path, including GET and exempt-style paths', async () => {
    fetchMock.mockImplementation(async () => new Response('{"ok":true}', { status: 200 }));
    await apiGet('/api/flows');
    await apiGet('/api/hooks/hook_1/secret');
    for (const call of fetchMock.mock.calls) {
      expect(new Headers(call[1]?.headers).get(LOCAL_API.TOKEN_HEADER)).toBe('test-token');
    }
  });

  it('encodes params: nullish skipped, arrays repeat, existing query preserved', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    await apiGet('/api/tasks/live?fresh=1', {
      params: { status: 'open', q: 'two words', skip: null, alsoSkip: undefined, tag: ['a', 'b'], n: 3 },
    });
    expect(lastUrl()).toBe('/api/tasks/live?fresh=1&status=open&q=two+words&tag=a&tag=b&n=3');
  });

  it('JSON-encodes object bodies once with a JSON content-type', async () => {
    fetchMock.mockResolvedValue(new Response('{"id":"x"}', { status: 201 }));
    const data = await apiPost<{ id: string }>('/api/repos', { name: 'devflow' });
    expect(data).toEqual({ id: 'x' });
    expect(lastInit().method).toBe('POST');
    expect(lastInit().body).toBe('{"name":"devflow"}');
    expect(headersOf(lastInit()).get('Content-Type')).toBe('application/json');
  });

  it('passes string and FormData bodies through untouched, no forced content-type', async () => {
    fetchMock.mockImplementation(async () => new Response('{}', { status: 200 }));
    await apiPost('/api/x', 'raw-text');
    expect(lastInit().body).toBe('raw-text');
    expect(headersOf(lastInit()).has('Content-Type')).toBe(false);

    const form = new FormData();
    form.set('k', 'v');
    await apiPost('/api/x', form);
    expect(lastInit().body).toBe(form);
    expect(headersOf(lastInit()).has('Content-Type')).toBe(false);
  });

  it('sends no body and no content-type when body is undefined', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    await apiPost('/api/flows/flw_1/action');
    expect(lastInit().body).toBeUndefined();
    expect(headersOf(lastInit()).has('Content-Type')).toBe(false);
  });

  it('forwards the abort signal', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    const controller = new AbortController();
    await apiGet('/api/x', { signal: controller.signal });
    expect(lastInit().signal).toBe(controller.signal);
  });

  it('returns undefined for 204 and empty bodies', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(apiDelete('/api/repos/r1')).resolves.toBeUndefined();
    expect(lastInit().method).toBe('DELETE');

    fetchMock.mockResolvedValueOnce(new Response('', { status: 200 }));
    await expect(apiGet('/api/x')).resolves.toBeUndefined();
  });

  it('propagates network failures unwrapped', async () => {
    fetchMock.mockRejectedValue(new TypeError('boom'));
    await expect(apiGet('/api/x')).rejects.toThrow('boom');
  });
});

describe('standard error schema', () => {
  it('uses server error + code when sent', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: 'taken', code: 'skipped_duplicate_trigger' }), { status: 409 })
    );
    const error = await apiPost('/api/flows/f/action', { action: 'run' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    if (!(error instanceof HttpError)) throw new Error('expected HttpError');
    expect(error.status).toBe(409);
    expect(error.code).toBe('skipped_duplicate_trigger');
    expect(error.message).toBe('taken');
    expect(errorCodeOf(error)).toBe('skipped_duplicate_trigger');
    expect(errorMessageOf(error)).toBe('taken');
  });

  it('falls back to the status message for empty and non-JSON error bodies', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 404 }));
    const notFound = await apiGet('/api/x').catch((e: unknown) => e);
    if (!(notFound instanceof HttpError)) throw new Error('expected HttpError');
    expect(notFound.message).toBe('Not found');
    expect(notFound.code).toBeUndefined();

    fetchMock.mockResolvedValueOnce(new Response('<html>nope</html>', { status: 500 }));
    const serverError = await apiGet('/api/x').catch((e: unknown) => e);
    if (!(serverError instanceof HttpError)) throw new Error('expected HttpError');
    expect(serverError.message).toBe('Internal server error');
  });

  it('falls back to Request failed (<status>) for unmapped statuses', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 418 }));
    const error = await apiGet('/api/x').catch((e: unknown) => e);
    if (!(error instanceof HttpError)) throw new Error('expected HttpError');
    expect(error.message).toBe('Request failed (418)');
    expect(error.status).toBe(418);
  });

  it('throwIfNotOk throws the identical schema on raw responses and leaves ok bodies readable', async () => {
    await expect(throwIfNotOk(new Response('hello', { status: 200 }))).resolves.toBeUndefined();
    const ok = new Response('payload', { status: 200 });
    await throwIfNotOk(ok);
    await expect(ok.text()).resolves.toBe('payload');

    const error = await throwIfNotOk(
      new Response(JSON.stringify({ code: 'skipped_duplicate_trigger' }), { status: 409 })
    ).catch((e: unknown) => e);
    if (!(error instanceof HttpError)) throw new Error('expected HttpError');
    expect(error.status).toBe(409);
    expect(error.code).toBe('skipped_duplicate_trigger');
    expect(error.message).toBe('Conflict');
  });

  it('apiFetchRaw applies auth like every other verb', async () => {
    fetchMock.mockResolvedValue(new Response('streamed', { status: 200 }));
    const res = await apiFetchRaw('/api/repos/test-setup', { method: 'POST' });
    await expect(res.text()).resolves.toBe('streamed');
    expect(headersOf(lastInit()).get(LOCAL_API.TOKEN_HEADER)).toBe('test-token');
  });
});
