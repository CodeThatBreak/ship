# Client Query/Mutation Infra Plan

## Goal

One typed transport + TanStack Query factory layer so feature code never repeats
`method`, `Content-Type` header, `JSON.stringify(body)`, `if (!res.ok) throw …`,
`res.json() as T`, or `apiFetch` plumbing. A new read is one factory returning
`queryOptions(...)`; a new write is one hook returning `useMutation(...)` whose
`mutationFn` is a single `apiPost`/`apiPatch`/`apiDelete` call.

## Scope note

This plan covers **building the infra only** (new modules, their contracts,
tests, and enforcement). Migrating existing call sites onto it is explicitly
out of scope for this plan.

> **Reorganization (post-build):** the infra lives under `hooks/api/` with
> only the hooks at its root — `useQuery.ts` (new) and `useMutation.ts`
> (formerly `useApiMutation`) — and everything else in subfolders:
> `utils/apiClient.ts`, `utils/apiQueryOptions.ts`, `utils/httpUtils.ts`,
> `helpers/apiError.ts`, `helpers/apiHelpers.ts`,
> `constants/apiConstants.ts`, `types/apiTypes.ts`. Path/name references
> below predate that move; `docs/coding-patterns.md` §4.3–4.4 is the live
> recipe.

## Current state (evidence)

TanStack Query is already the substrate — the repetition is in the transport
glue around it, not in caching:

| Fact                                                                                | Evidence                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@tanstack/react-query` ^5.104.5 installed; client provider + shared defaults exist | `package.json:35`, `app/providers.tsx:8`, `constants/queryClient.ts:4` (queries only: `staleTime 30s`, `retry: false`, `refetchOnWindowFocus: false`)                                                                                                                                                             |
| Query keys already centralized                                                      | `constants/queryKeys.ts:6` — keep as-is, do not reinvent                                                                                                                                                                                                                                                          |
| Token store + raw `apiFetch` (adds `x-devflow-local-token`, returns raw `Response`) | `hooks/localApiToken.ts:15`, `hooks/localApiToken.ts:23`; token set by `components/shared/LocalApiProvider.tsx:14`                                                                                                                                                                                                |
| Middleware requires token + `application/json` on mutating non-exempt `/api/*`      | `localApiMiddleware.ts:57`, `localApiMiddleware.ts:84`                                                                                                                                                                                                                                                            |
| A transport helper exists but is stringly-typed                                     | `hooks/fetchJson.ts:28` `fetchJson` (bare `fetch`, no token/signal), `:35` `postJson(url, body: string)`, `:46` `patchJson(url, body: string)` — callers must `JSON.stringify` themselves                                                                                                                         |
| Error contract already exists (partly)                                              | `HttpError{status, code}` + `errorMessageOf`/`errorCodeOf` at `hooks/fetchJson.ts:15`; **duplicated** by `readError` at `components/settings/queries.ts:76` (loses `status`/`code`, re-adds `FAILED_ACTION` fallback text from `constants/api.ts:14`)                                                             |
| Repetition at call sites                                                            | 20 `apiFetch(` calls in 15 files; 16 `'Content-Type': 'application/json'` in 13 files (excl. tests). Canonical example: `components/settings/repos/hooks/useRepoMutations.ts:17`                                                                                                                                  |
| `queryOptions` factories are the minority                                           | 33 `useQuery(` / 27 files and 22 `useMutation(` / 17 files, but only 8 `queryOptions(` / 4 files — most reads inline `queryKey`+`queryFn` in the hook. The good pattern to generalize: `components/flows/queries.ts:22`                                                                                           |
| `mutationOptions` unused; invalidation is hand-rolled                               | 24 `invalidateQueries` sites, some via helpers (`hooks/invalidateFlowQueries.ts`), most inline `onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.… })`                                                                                                                                        |
| Callers forced to pre-stringify even on the good path                               | `components/flows/hooks/useFlowMutation.ts:18`, `components/tasks/utils/executeStartBuild.ts:27`                                                                                                                                                                                                                  |
| Non-JSON traffic has no home, so it goes raw                                        | streaming SSE reader `components/settings/repos/hooks/useTestSetup.ts:56`; text export `components/templates/TemplateGallery.tsx:71`; manual abort-controller `components/templateEditor/hooks/useTemplateValidation.ts:94`; raw `fetch` + manual `res.ok` `components/templateEditor/hooks/useNodeCatalog.ts:42` |
| No containment rule                                                                 | `eslint.config.mjs` has no restriction on `fetch`/`apiFetch`/`fetchJson` imports outside the transport module                                                                                                                                                                                                     |

## Target architecture

Three layers, each with one job. No layer knows about the next one's consumers.

```
feature queries.ts / hooks/useX.ts
        │  queryOptions({ queryKey, queryFn })      useApiMutation({ … })
        ▼                                            ▼
┌───────────────────────────────┐      ┌──────────────────────────────┐
│ 2. Query/mutation factories   │      │ 2. useApiMutation            │
│    apiQueryOptions(...)       │      │    (binds QueryClient,       │
│    (TanStack queryOptions)    │      │     runs invalidations)      │
└──────────────┬────────────────┘      └──────────────┬───────────────┘
               │ queryFn: ({signal}) => apiGet(…)     │ mutationFn: vars => apiPost(…)
               ▼                                      ▼
┌──────────────────────────────────────────────────────────────────────┐
│ 1. Transport — hooks/apiClient.ts                                    │
│    apiGet / apiPost / apiPatch / apiPut / apiDelete                  │
│    = withLocalApiAuth (hooks/localApiToken.ts) + param/body encoding │
│      + !res.ok → HttpError{status,code} + JSON parse                 │
│    escape hatch: apiFetchRaw (unchanged apiFetch) for stream/text    │
└──────────────────────────────────────────────────────────────────────┘
        ▲
        │ token (existing, unchanged)
   hooks/localApiToken.ts  ←  components/shared/LocalApiProvider.tsx
```

**Deliberate non-decision:** no custom `useQuery` wrapper. Reads must produce a
plain TanStack `queryOptions` object so the _same_ object works for `useQuery`,
`fetchQuery`, `prefetchQuery`, and SSR hydration (`loaders/*` →
`makeServerQueryClient`, `constants/queryClient.ts:12`) — this is the rule in
`docs/coding-patterns.md` §4.3 and the reason only factories, not hooks, are
introduced for reads. Writes get a hook (`useApiMutation`) because only writes
need `useQueryClient()` to bind invalidations.

## Layer 1 — Transport (`hooks/apiClient.ts`, new)

Absorbs `hooks/fetchJson.ts` internals. Public surface:

```ts
// params: skipped when null/undefined; arrays repeat the key
apiGet<T>(url: string, opts?: { params?: ApiParams; signal?: AbortSignal; headers?: HeadersInit }): Promise<T>
apiPost<T>(url: string, body?: unknown, opts?: ApiRequestOptions): Promise<T>
apiPatch<T>(url: string, body?: unknown, opts?: ApiRequestOptions): Promise<T>
apiPut<T>(url: string, body?: unknown, opts?: ApiRequestOptions): Promise<T>
apiDelete<T = void>(url: string, opts?: ApiRequestOptions): Promise<T>
// escape hatch — the existing raw helper, re-exported, for SSE/text/blob/FormData:
apiFetchRaw(url: string, init?: RequestInit): Promise<Response>
```

Contract rules:

1. **Auth — sent on every path (decided).** Every `apiClient` and
   `apiFetchRaw` call goes through `withLocalApiAuth`
   (`hooks/localApiToken.ts:15`); there is no per-call opt-out in v1. This is
   safe for GETs and for exempt (`constants/localApi.ts:8`) /
   self-authenticated (`isSelfAuthenticatedApiPath`) routes because the
   middleware stands down on non-mutating and exempt requests
   (`localApiMiddleware.ts:60`, `localApiMiddleware.ts:65`) — the extra header
   is ignored there. It also removes today's GET-bare-`fetch` split
   (`hooks/fetchJson.ts:29`). Scope assumption: all infra traffic is
   same-origin `/api` (true of the whole codebase today); an external-URL
   need would reopen this.
2. **Body encoding:** `unknown` in, encoded once here. Plain objects/arrays →
   `JSON.stringify` + `Content-Type: application/json` header (middleware
   rejects mutations without it, `localApiMiddleware.ts:84`). `undefined` →
   no body, no header (DELETE, empty POST). `string`/`FormData`/`Blob`/
   `URLSearchParams` pass through untouched with no forced content-type.
3. **Params:** `Record<string, string | number | boolean | null | undefined>`
   (arrays allowed) → `URLSearchParams`; caller never hand-builds
   `` `?a=${encodeURIComponent(x)}` `` (today: `useInstances.ts:30` style URLs).
4. **Signal:** forwarded to `fetch`. Query factories pass the TanStack
   `queryFn` context signal, so cancelled queries actually abort (no caller
   today forwards it — `grep signal` over hooks finds only the manual
   controller in `useTemplateValidation.ts:97`).
5. **Response:** `!res.ok` → throw the standard `HttpError` (rule 6).
   `204`/empty body → `undefined as T` (no such handling exists today).
   Success body parsed as JSON → `T`; cast stays localized here, not at call sites.
6. **Errors — one standard schema (decided).** Every HTTP failure, from any
   verb and from the `apiFetchRaw` hatch, surfaces as exactly this shape —
   parsed in `hooks/apiError.ts`, never ad hoc at call sites (kills the
   duplicate `readError` at `components/settings/queries.ts:76`):

   ```ts
   // wire shape the server already sends (tolerant-parsed, fields optional):
   type ApiErrorBody = { error?: string; code?: string };
   // the only client-side shape UI code ever sees:
   class HttpError extends Error {
     readonly status: number; // HTTP status, always present
     readonly code?: string; // server `code` (ApiErrorCode, constants/api.ts:28) when sent
     readonly message: string; // body.error ?? HTTP_STATUS_MESSAGE[status] ?? `Request failed (${status})`
   }
   ```

   - **Message resolution is status-based, no per-call fallback (decided):**
     server `error` text wins; otherwise a central `HTTP_STATUS_MESSAGE`
     map (`constants/api.ts`, next to `API_ERROR_CODE`) keyed by status;
     otherwise `Request failed (<status>)`. The `FAILED_ACTION.*` strings
     (`constants/api.ts:14`) are **not** used by the new infra.
   - `apiError.ts` also exports `throwIfNotOk(res)` — the same standard
     throw for `apiFetchRaw` callers (stream/text), to be called before
     reading the body. One schema for JSON and raw traffic alike.
   - Keep `errorMessageOf` / `errorCodeOf` (`hooks/fetchJson.ts:58`) —
     UI branches on `code` (409 duplicate-trigger copy, `constants/api.ts:37`).
   - Non-JSON error bodies degrade to the status message (body fields ignored).
   - Network/abort failures propagate unwrapped (TanStack owns retry/cancel);
     the standard schema covers HTTP responses.

7. **No timeout/retry logic here — timeouts deferred (decided).** Retry
   policy lives in `QueryClient` defaults (Layer 2). A default request
   timeout is explicitly out of v1; per-call `signal` remains available.

## Layer 2a — Query factory (`hooks/apiQueryOptions.ts`, new)

One helper that stamps out the `queryOptions` object every reader shares:

```ts
export const apiQueryOptions = <T>(opts: {
  key: readonly unknown[];                 // from constants/queryKeys.ts — always
  url: string;
  params?: ApiParams;
  staleTime?: number;                      // default: QueryClient default (30s)
  enabled?: boolean;
  select?: (data: unknown) => T;           // payload-shaping reads (e.g. {repos} unwrap)
  refetchInterval?: number | false;
  placeholderData?: 'keepPreviousData';    // polling/list reads only
}) => queryOptions({ queryKey: opts.key, queryFn: ({ signal }) => apiGet(…)
                     , /* …passed through, nothing invented */ });
```

Rules:

- **One factory per key, in the feature's `queries.ts`** (existing convention,
  `docs/coding-patterns.md` §4.3): `artifactQueryOptions` at
  `components/flows/queries.ts:22` is the template. The factory lives with the
  feature; only the stamp helper is shared in `hooks/`.
- **URLs colocated where used — no URL factory/registry (decided).** The
  `url` is a plain literal (dynamic segments as inline template literals) or
  a feature-local `const` when reused inside that feature, written at the
  factory/hook definition site. No central `API_ROUTES` registry
  (`constants/routes.ts` stays page-routes only) and no URL-builder functions
  (`flowUrl(id)`, `repoPath(id)`, …) anywhere in the infra.
- **Defaults policy** (encoded in the factory, not per-hook improvisation):
  default `staleTime` from `QUERY_CLIENT_DEFAULTS`; immutable rows opt into
  `staleTime: Infinity` (artifacts today); polling reads set `refetchInterval`
  - `placeholderData: keepPreviousData` (today's 6 polling sites:
    `useFlowEvents`, `useAgentStatus`, `useWorktreeStatus`, `useFlowComments`,
    `useFlowsQuery`, `useFlowChat`); per-entity reads do **not** keep previous
    data. `enabled: false` guards empty ids (`id.length > 0` today).
- **SSR parity:** server `loaders/*` must be able to `prefetchQuery` the exact
  same options object — which is why this is a factory returning
  `queryOptions`, not a hook (see non-decision above).

## Layer 2b — Mutation wrapper (`hooks/useApiMutation.ts`, new)

```ts
export const useApiMutation = <TVars, TRes>(opts: {
  method?: 'POST' | 'PATCH' | 'PUT' | 'DELETE';        // default POST
  url: (vars: TVars) => string;
  body?: (vars: TVars) => unknown;                       // default: vars as-is
  invalidates?: (vars: TVars, data: TRes) => readonly (readonly unknown[])[]; // queryKeys… entries
  onSuccess?: (data: TRes, vars: TVars) => void;         // caller callbacks compose…
  onError?: (error: unknown, vars: TVars) => void;       // …with, never replace, invalidation
  onSettled?: (data: TRes | undefined, error: unknown, vars: TVars) => void;
  onMutate?: (vars: TVars) => unknown;                   // optimistic updates stay caller-owned
}) => useMutation(mutationOptions({ mutationFn, onSettled: … }));
```

Rules:

- **Invalidation declared, not imperative.** `invalidates` returns the
  `queryKeys` entries to invalidate; the wrapper runs them in `onSettled`
  (success _and_ error — a failed write may still have changed server state)
  via the bound `useQueryClient()`. This replaces 24 hand-written
  `invalidateQueries` sites and the per-domain helper sprawl
  (`hooks/invalidateFlowQueries.ts` becomes declarative `invalidates` lists).
- **Data-dependent invalidation stays expressible:** because `invalidates`
  receives `(vars, data)`, conditional cases like `useFlowMutation`'s
  `action === 'set_node_config'` (`useFlowMutation.ts:22`) are one ternary
  in the list, not a bespoke hook.
- **Optimistic updates are not hidden.** `onMutate` passes through untouched
  (today: `useNodePositions.ts:87`, `useLiveTasks.ts:49`); the wrapper never
  calls `setQueryData` on the caller's behalf. If a shared optimistic-list
  helper earns a second consumer, it joins later as its own module.
- **Pending = double-submit guard stays at the button** (`disabled={isPending}`,
  `docs/coding-patterns.md` §4.4) — the wrapper returns the plain TanStack
  mutation result so callers keep `isPending`/`isError`/`error`/`reset`.
- Mutation `retry` is pinned explicitly in `QUERY_CLIENT_DEFAULTS`
  (`mutations: { retry: false }`) alongside the existing query defaults, so
  the policy is visible in one constant rather than library-default-dependent.

## Target usage (after infra exists)

```ts
// read — one factory per key, feature-local queries.ts  (was: inline queryKey+queryFn+fetchJson)
export const flowQueryOptions = (flowId: string) =>
  apiQueryOptions({ key: queryKeys.flows.detail(flowId), url: `/api/flows/${flowId}` });
const flow = useQuery(flowQueryOptions(flowId)); // + prefetchQuery(same) on server

// write — method/url/body/invalidation declared once     (was: useRepoMutations.ts:17 block)
export const useSaveRepo = () =>
  useApiMutation<RepoSavePayload, void>({
    method: ({ id }) => (id ? 'PATCH' : 'POST'), // method may derive from vars
    url: ({ id }) => (id ? `/api/repos/${id}` : '/api/repos'),
    body: ({ id: _id, ...form }) => form,
    invalidates: () => [queryKeys.repos],
  });
const del = useDeleteRepo();
del.mutate(id); // button: disabled={del.isPending}; error: errorMessageOf(del.error)

// action-style write                                    (was: useFlowMutation.ts:18)
export const useFlowMutation = ({ flowId }: { flowId: string }) =>
  useApiMutation<FlowActionBody, { ok: true }>({
    url: () => `/api/flows/${flowId}/action`,
    invalidates: _vars => [queryKeys.flows.detail(flowId)],
  });
```

Note `method` accepting `(vars) => HttpMethod` is required by the conditional
POST-or-PATCH save at `useRepoMutations.ts:18` — a fixed-string method field
would force that one hook back to raw transport.

## Escape hatches (sanctioned, not accidental)

Raw access remains available **only** through `apiFetchRaw`, for traffic that
is not JSON-in/JSON-out:

| Case                     | Today                                         | Under this infra                                                                  |
| ------------------------ | --------------------------------------------- | --------------------------------------------------------------------------------- |
| SSE/streaming read       | `useTestSetup.ts:56` (`res.body.getReader()`) | `apiFetchRaw` → `throwIfNotOk(res)` (standard `HttpError`) → caller's reader loop |
| Text/blob download       | `TemplateGallery.tsx:71` (`res.text()`)       | `apiFetchRaw` → `throwIfNotOk(res)` → `res.text()`                                |
| Debounced abortable POST | `useTemplateValidation.ts:94`                 | `apiPost(url, body, { signal })` — no longer needs the hatch                      |

Auth is sent on every path through the hatch too (Decision 1) — no opt-out.

## File inventory

| File                                                                      | Action                                                         | Contents                                                                                                                   |
| ------------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `hooks/apiClient.ts`                                                      | new                                                            | `apiGet/Post/Patch/Put/Delete`, `apiFetchRaw`, `ApiParams`/`ApiRequestOptions`; wraps `withLocalApiAuth`                   |
| `hooks/apiError.ts`                                                       | new (split from `hooks/fetchJson.ts:15`)                       | Standard `HttpError` schema + `ApiErrorBody` parsing, `throwIfNotOk`, `errorMessageOf`, `errorCodeOf`                      |
| `constants/api.ts`                                                        | extend                                                         | Add `HTTP_STATUS_MESSAGE` status→message map (next to `API_ERROR_CODE`); `FAILED_ACTION` untouched and unused by new infra |
| `hooks/apiQueryOptions.ts`                                                | new                                                            | `apiQueryOptions` stamp over TanStack `queryOptions`                                                                       |
| `hooks/useApiMutation.ts`                                                 | new                                                            | `useApiMutation` over TanStack `mutationOptions` + invalidation binding                                                    |
| `hooks/fetchJson.ts`                                                      | superseded by above                                            | infra-internal; removed as part of the build, not migrated call-site-by-call-site in this plan                             |
| `hooks/localApiToken.ts`                                                  | unchanged                                                      | token store + `withLocalApiAuth`; `apiFetch` becomes the impl behind `apiFetchRaw`                                         |
| `constants/queryKeys.ts`, `constants/queryClient.ts`, `app/providers.tsx` | unchanged (except pinning mutation `retry: false` in defaults) | keys remain the single source; provider still constructs the one client                                                    |
| `components/<feature>/queries.ts`, `hooks/useX.ts`                        | unchanged in this plan                                         | target-shape consumers only (see Target usage)                                                                             |

Conventions honored: camelCase filenames, no barrel/index exports (concrete
imports: `@/hooks/apiClient`, `@/hooks/useApiMutation`), cross-feature shared
code in root `hooks/` per `AGENTS.md` §2.3, no `lib/` imports from client code.

## Tests

1. **`hooks/apiClient.test.ts`** (stub global `fetch`, the one seam below infra):
   auth header present on **every** call (GET, POST, DELETE, exempt-style path),
   `Content-Type` set only for JSON bodies, object body stringified once,
   string/`FormData` body untouched, `undefined` body → no body/header, params
   encoding + nullish skipping + array repetition, `signal` forwarded,
   `204` → `undefined`. Error schema cases: `!ok` with `{error, code}` →
   `HttpError{status, code, message: body.error}`; `!ok` with `{}`/non-JSON body →
   `message` from `HTTP_STATUS_MESSAGE[status]`; unknown status →
   `Request failed (<status>)`; `throwIfNotOk` on a raw `Response` throws the
   identical schema; network throw propagates unwrapped.
2. **`hooks/apiQueryOptions.test.ts`**: key passed through verbatim;
   `queryFn` calls `apiGet` with url/params/signal; `enabled: false` blocks fetch;
   same options object works with `queryClient.fetchQuery` (SSR-parity smoke).
3. **`hooks/useApiMutation.test.tsx`** (harness pattern from
   `tests/flowsViewHooks.test.tsx`: real `QueryClientProvider`, `retry: false`):
   vars→url/body/method mapping (incl. function-method POST-or-PATCH case),
   `invalidates` keys invalidated on settle for both success and error,
   caller `onSuccess`/`onError` still fire alongside invalidation,
   `HttpError.code` surfaces via `errorCodeOf(mutation.error)`.
4. **Mock-seam decision:** feature-hook tests mock `@/hooks/apiClient`
   (not `@/hooks/localApiToken` as today, e.g. `tests/waitBanner.test.tsx:10`,
   `tests/flowsViewHooks.test.tsx:27`) — one seam, instead of per-file
   `apiFetch` mocks that assert raw init objects.
5. **Containment test** `tests/architecture/apiClientContainment.test.ts`
   (pattern of `noRawSqlOutsideContainment.test.ts`): `fetch(`, `apiFetch(`,
   `fetchJson`, `postJson`, `patchJson` may appear only in `hooks/apiClient.ts`,
   `hooks/localApiToken.ts`, and an explicit allowlist of escape-hatch sites.
6. **Lint:** `no-restricted-imports` in `eslint.config.mjs` barring
   `@/hooks/localApiToken`'s `apiFetch` and any `fetchJson` outside
   `hooks/apiClient.ts` — per `AGENTS.md` §5, prefer failing lint over prose.

## Build order (new infra only)

1. `hooks/apiError.ts` + `HTTP_STATUS_MESSAGE` in `constants/api.ts` — standard `HttpError` schema, tolerant `ApiErrorBody` parsing, `throwIfNotOk`, `errorMessageOf`/`errorCodeOf` (from `fetchJson.ts:15`, extended to the standard schema); unit-test the schema/status-message resolution.
2. `hooks/apiClient.ts` — `apiGet/Post/Patch/Put/Delete` + `apiFetchRaw` over `withLocalApiAuth`; full transport test suite (item 1 above).
3. `hooks/apiQueryOptions.ts` — factory stamp; test incl. `fetchQuery` parity.
4. `hooks/useApiMutation.ts` — `mutationOptions` wrapper + `invalidates` binding; hook tests.
5. Pin `mutations.retry` in `constants/queryClient.ts`; containment architecture test; ESLint restricted-imports rule.
6. Update `docs/coding-patterns.md` §4.3–4.4 recipes to the new factories (the doc currently prescribes `fetchJson`/`postJson` with manual `JSON.stringify`).

Each step is independently green: `npm run typecheck && npm run lint && npm test`
per `AGENTS.md` §0 (plus `npm run build` at the end).

## Acceptance criteria

- [ ] A read needs only `apiQueryOptions({key, url, …})` in a feature `queries.ts`; no `fetch`/`apiFetch`/`JSON.stringify`/manual `res.ok` at the call site.
- [ ] A write needs only `useApiMutation({url, body?, invalidates, …})`; no `useQueryClient` + hand-listed `invalidateQueries` in feature hooks.
- [ ] Auth header (every path), JSON content-type, param encoding, abort signal, `204`, and the standard error schema (`body.error` → `HTTP_STATUS_MESSAGE[status]` → `Request failed (<status>)`, plus `code`) are handled in exactly one place (`hooks/apiClient.ts` / `hooks/apiError.ts`); no per-call fallback messages.
- [ ] URLs are literals/feature-local consts colocated at their factory/hook site; no `API_ROUTES` registry and no URL-builder factory functions.
- [ ] Streaming/text traffic uses the documented `apiFetchRaw` + `throwIfNotOk` hatch and nothing else uses raw `fetch`; no default timeout in v1 (deferred).
- [ ] Containment test + lint rule fail on any new raw-`fetch` outside the allowlist.
- [ ] `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` pass; no `any`, no new dependencies (TanStack `queryOptions`/`mutationOptions` are already in the installed v5).

## Decisions (resolved)

1. **Auth on every path.** `withLocalApiAuth` applies to every `apiClient` and
   `apiFetchRaw` call — GETs, mutations, exempt and self-authenticated paths
   alike; no opt-out in v1 (see Layer 1, rule 1).
2. **Error message from status.** No per-call `fallbackMessage` and no
   `FAILED_ACTION.*` in the new infra: server `error` text if sent, else
   `HTTP_STATUS_MESSAGE[status]`, else `Request failed (<status>)`
   (Layer 1, rule 6).
3. **Standard error schema.** One tolerant-parsed wire shape
   (`{error?, code?}`) → one client shape (`HttpError{status, code?, message}`),
   thrown by all verbs and by `throwIfNotOk` for the raw hatch
   (Layer 1, rule 6).
4. **Timeouts deferred.** No default request timeout in v1; callers keep
   per-call `signal` (Layer 1, rule 7).
5. **URLs colocated, no factory.** URL literals / feature-local consts live at
   the factory/hook site that uses them; no central `API_ROUTES` registry and
   no URL-builder functions (Layer 2a).
