/**
 * Error-schema construction/access helpers plus the mutation option
 * resolvers. Pure with respect to transport: nothing here calls fetch.
 */
import { HTTP_STATUS_MESSAGE } from '@/constants/api';
import { HttpError } from '@/hooks/api/helpers/apiError';
import { DEFAULT_MUTATION_METHOD } from '@/hooks/api/constants/apiConstants';
import type { ApiErrorBody, ApiHttpMethod, ApiMutationOptions } from '@/hooks/api/types/apiTypes';

/** Build the standard HttpError for a failed response. Non-JSON or
 *  misshapen bodies degrade to the status message; the body is read once. */
export async function httpErrorOf(res: Response): Promise<HttpError> {
  const body = parseErrorBody(await res.json().catch(() => null));
  return new HttpError(body.error ?? statusMessageOf(res.status), {
    status: res.status,
    code: body.code,
  });
}

/** Throw the standard HttpError when a raw response is not ok — the one
 *  sanctioned check for apiFetchRaw (stream/text) callers, before reading
 *  the body. Ok responses pass through untouched. */
export async function throwIfNotOk(res: Response): Promise<void> {
  if (!res.ok) throw await httpErrorOf(res);
}

/** A mutation/query failure's message for an `error`-slot UI prop — null when
 *  there is no failure at all. Guard clauses, so callers stay single-level. */
export function errorMessageOf(error: unknown): string | null {
  if (error instanceof Error) return error.message;
  if (error != null) return String(error);
  return null;
}

/** A mutation/query failure's typed `code` from the response body — null when
 *  the failure carried none (transport error, or a body with only `error`). */
export function errorCodeOf(error: unknown): string | null {
  if (error instanceof HttpError) return error.code ?? null;
  return null;
}

/** Resolve a mutation's verb: call the resolver, take the fixed verb, or
 *  fall back to the default (POST). */
export function resolveMethod<TVars>(method: ApiMutationOptions<TVars, unknown>['method'], vars: TVars): ApiHttpMethod {
  if (typeof method === 'function') return method(vars);
  if (method !== undefined) return method;
  return DEFAULT_MUTATION_METHOD;
}

/** Resolve a mutation's body: the `body` mapper when given, else the
 *  variables as-is. */
export function resolveBody<TVars>(body: ApiMutationOptions<TVars, unknown>['body'], vars: TVars): unknown {
  if (body === undefined) return vars;
  return body(vars);
}

function statusMessageOf(status: number): string {
  return HTTP_STATUS_MESSAGE[status] ?? `Request failed (${status})`;
}

function parseErrorBody(raw: unknown): ApiErrorBody {
  if (typeof raw !== 'object' || raw === null) return {};
  const body: ApiErrorBody = {};
  if ('error' in raw && typeof raw.error === 'string' && raw.error.length > 0) body.error = raw.error;
  if ('code' in raw && typeof raw.code === 'string' && raw.code.length > 0) body.code = raw.code;
  return body;
}
