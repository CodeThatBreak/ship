# T30: Network and SSRF hardening

- Priority: P2
- Size: S
- Depends on: T20 (HTTP deadline work touches the same file)
- Findings: R16, R17, R18

## Context

`lib/net/ssrfGuard.ts` performs outbound HTTP with a host allowlist and pinned DNS. `lib/net/readCappedBody.ts` enforces response size caps.

## Problem

- **Redirect limit returns a redirect** (`ssrfGuard.ts:117-131,246`): when `maxRedirects` is exhausted the loop falls through and returns the 3xx response as a normal result; `ok` is `true` because `status < 400`. Callers can treat a redirect body as success.
- **Leaked lookup timer** (`ssrfHelpers.ts:55-66`): the DNS lookup timeout timer is never cleared when the lookup wins; one pending timer + closure per resolution keeps the event loop alive for 5 s.
- **Uncancelled body** (`readCappedBody.ts:35-48`): on cap breach the code throws and only `releaseLock()`s; the body stream is never cancelled, so the unread body stays buffered/connected.

## Required change

1. Throw `SsrfError('too many redirects')` when the hop limit is hit.
2. Clear the timer in a `finally`.
3. `await reader.cancel()` in the oversized path before releasing.

## Acceptance criteria

- [ ] Exceeding the redirect limit is an error, never a 3xx result.
- [ ] No timer survives a successful lookup.
- [ ] An oversized body is cancelled.

## Tests

- Extend `lib/net` tests with a redirect loop, a capped body and timer cleanup (fake timers).
- `npx vitest run lib/net`
