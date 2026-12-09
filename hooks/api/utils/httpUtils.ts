/**
 * Pure HTTP shaping helpers: query-string building and body encoding.
 * No fetching, no error construction — see helpers/apiHelpers.ts for those.
 */
import { CONTENT_TYPE_HEADER, JSON_CONTENT_TYPE } from '@/hooks/api/constants/apiConstants';
import type { ApiParams } from '@/hooks/api/types/apiTypes';

/** undefined → no body. string/FormData/Blob/URLSearchParams pass through
 *  with no forced content-type. Anything else is JSON-encoded once. */
export function encodeBody(body: unknown, headers: Headers): BodyInit | undefined {
  if (body === undefined) return undefined;
  if (typeof body === 'string') return body;
  if (body instanceof FormData || body instanceof Blob || body instanceof URLSearchParams) return body;
  if (!headers.has(CONTENT_TYPE_HEADER)) headers.set(CONTENT_TYPE_HEADER, JSON_CONTENT_TYPE);
  return JSON.stringify(body);
}

/** Append params to a URL: nullish values skipped, arrays repeat the key,
 *  an existing query string is preserved. */
export function buildUrl(url: string, params?: ApiParams): string {
  if (!params) return url;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) search.append(key, String(item));
    } else {
      search.set(key, String(value));
    }
  }
  const query = search.toString();
  if (query.length === 0) return url;
  return `${url}${url.includes('?') ? '&' : '?'}${query}`;
}
