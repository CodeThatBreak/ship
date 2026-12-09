/**
 * The standard client error type — the only error shape UI code ever sees
 * for an HTTP failure (see helpers/apiHelpers.ts for construction).
 *
 * Wire shape (what the server sends, tolerant-parsed): `{ error?, code? }`.
 * Message resolution: server `error` → HTTP_STATUS_MESSAGE[status] →
 * `Request failed (<status>)`. See docs/query-mutation-infra-plan.md.
 */

/** An HTTP failure carrying the body's typed `code` when the API answers with
 *  one (a skipped duplicate trigger answers 409 `{ code }` with no `error`
 *  field) — UI layers branch on the code, not the message text. */
export class HttpError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, options: { status: number; code?: string }) {
    super(message);
    this.name = 'HttpError';
    this.status = options.status;
    this.code = options.code;
  }
}
