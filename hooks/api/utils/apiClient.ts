/**
 * Typed transport for every client /api call — the one place that knows
 * about auth headers, JSON encoding, query params, abort signals, and the
 * standard error schema. Feature code calls apiGet/apiPost/… (or the
 * query/mutation hooks built on them) and never touches fetch init.
 *
 * Auth (the local API token) is sent on every path; the middleware ignores
 * it on GET/exempt routes. See docs/query-mutation-infra-plan.md.
 */
import { throwIfNotOk } from '@/hooks/api/helpers/apiHelpers';
import { apiFetch } from '@/hooks/localApiToken';
import type { ApiRequestOptions } from '@/hooks/api/types/apiTypes';
import { buildUrl, encodeBody } from '@/hooks/api/utils/httpUtils';

/** GET JSON, throwing the standard HttpError on HTTP failure. */
export function apiGet<T>(url: string, opts?: ApiRequestOptions): Promise<T> {
  return request<T>('GET', url, undefined, opts);
}

/** POST a body (objects/arrays are JSON-encoded; string/FormData/Blob pass
 *  through untouched), returning the parsed JSON response. */
export function apiPost<T>(url: string, body?: unknown, opts?: ApiRequestOptions): Promise<T> {
  return request<T>('POST', url, body, opts);
}

/** PATCH a body, same encoding rules as apiPost. */
export function apiPatch<T>(url: string, body?: unknown, opts?: ApiRequestOptions): Promise<T> {
  return request<T>('PATCH', url, body, opts);
}

/** PUT a body, same encoding rules as apiPost. */
export function apiPut<T>(url: string, body?: unknown, opts?: ApiRequestOptions): Promise<T> {
  return request<T>('PUT', url, body, opts);
}

/** DELETE, returning the parsed JSON response (void for bodyless replies). */
export function apiDelete<T = void>(url: string, opts?: ApiRequestOptions): Promise<T> {
  return request<T>('DELETE', url, undefined, opts);
}

/** Escape hatch for non-JSON traffic (streaming, text/blob downloads):
 *  raw fetch with auth applied. Callers must `throwIfNotOk(res)` before
 *  reading the body so failures carry the standard error schema. */
export const apiFetchRaw = (url: string, init?: RequestInit): Promise<Response> => apiFetch(url, init);

async function request<T>(method: string, url: string, body: unknown, opts?: ApiRequestOptions): Promise<T> {
  const headers = new Headers(opts?.headers);
  const init: RequestInit = { method, headers, signal: opts?.signal };
  const encoded = encodeBody(body, headers);
  if (encoded !== undefined) init.body = encoded;
  const res = await apiFetch(buildUrl(url, opts?.params), init);
  await throwIfNotOk(res);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (text.length === 0) return undefined as T;
  return JSON.parse(text) as T;
}
