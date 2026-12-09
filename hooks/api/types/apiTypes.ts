/**
 * Shared types for the client API infra (transport, query factory, hooks).
 * Pure type declarations — no runtime code lives here.
 */

export type ApiParamValue = string | number | boolean | null | undefined | readonly (string | number | boolean)[];

/** Query-string params: nullish values are skipped, arrays repeat the key. */
export type ApiParams = Record<string, ApiParamValue>;

export type ApiRequestOptions = {
  params?: ApiParams;
  signal?: AbortSignal;
  headers?: HeadersInit;
};

/** Wire shape the server sends on failure (tolerant-parsed, fields optional). */
export type ApiErrorBody = { error?: string; code?: string };

export type ApiHttpMethod = 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export type ApiQueryOptionsInput<TData, TSelect> = {
  /** From constants/queryKeys.ts — always; never hand-write keys. */
  key: readonly unknown[];
  /** Colocated literal URL, e.g. `/api/flows/${flowId}`. */
  url: string;
  params?: ApiParams;
  /** Defaults to the QueryClient default (30s); pass Infinity for immutable rows. */
  staleTime?: number;
  enabled?: boolean;
  select?: (data: TData) => TSelect;
  /** Polling reads only; pair with placeholderData 'keepPreviousData'. */
  refetchInterval?: number | false;
  placeholderData?: 'keepPreviousData';
};

export type ApiMutationOptions<TVars, TData> = {
  /** Fixed verb, or derived from variables (POST-or-PATCH saves). Default POST. */
  method?: ApiHttpMethod | ((vars: TVars) => ApiHttpMethod);
  url: (vars: TVars) => string;
  /** Defaults to the variables as-is. */
  body?: (vars: TVars) => unknown;
  /** Query keys (from constants/queryKeys.ts) to invalidate on settle;
   *  `data` is undefined when the mutation failed. */
  invalidates?: (vars: TVars, data: TData | undefined) => readonly (readonly unknown[])[];
  onSuccess?: (data: TData, vars: TVars) => void;
  onError?: (error: Error, vars: TVars) => void;
  onSettled?: (data: TData | undefined, error: Error | null, vars: TVars) => void;
  onMutate?: (vars: TVars) => unknown;
};
