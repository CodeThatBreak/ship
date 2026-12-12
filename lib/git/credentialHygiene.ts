import 'server-only';

/**
 * Credential hygiene for git URLs and git output. Stateless; all members
 * are static (same shape as {@link BranchNameValidator}).
 *
 * This class owns the two distinct ways credentials are removed from git
 * text, and the distinction is load-bearing — the operations must not be
 * conflated:
 *
 * 1. **Redaction** ({@link GitCredentialHygiene.redactUrlUserinfo},
 *    {@link GitCredentialHygiene.redactSecrets}) — for human-facing text
 *    that is about to be logged or persisted as an error message (git
 *    stderr, command lines, exception messages). The output stays
 *    readable for debugging but the credential is masked in place, e.g.
 *    `https://oauth2:TOKEN@host/repo.git` becomes `https://***@host/repo.git`.
 *    Redacted text is never fed back to git.
 *
 * 2. **Stripping** ({@link GitCredentialHygiene.stripCredentialsFromRemoteUrl})
 *    — for a URL that will be persisted and reused (the `origin` remote in
 *    a clone's `.git/config`). The userinfo is removed entirely so the
 *    result is a plain, still-usable remote URL. Auth travels out of band
 *    (see `GitRemoteContext` env headers), never embedded in the remote.
 *    Stripped text must NOT be used for log messages expecting a masked
 *    placeholder — and redacted text must NOT be written as a remote,
 *    because `***` is not a valid credential.
 *
 * Both operations share the userinfo pattern below so the two paths can
 * never drift apart in what they recognise as embedded credentials.
 */
export class GitCredentialHygiene {
  /**
   * Matches `//<userinfo>@` in any URL embedded in free text: scheme-relative
   * (`//user:pass@host`) or after a scheme (`https://user:pass@host`). The
   * character class excludes whitespace, `/` and `@`, so a match stops at
   * the first path separator or authority terminator and cannot swallow a
   * following path segment or a second URL.
   */
  private static readonly URL_USERINFO_PATTERN = /\/\/[^@\s/]+@/g;

  /**
   * Non-global variant of {@link GitCredentialHygiene.URL_USERINFO_PATTERN}
   * for the strip fallback, where only the first (authority) userinfo in a
   * single URL string is removed.
   */
  private static readonly URL_USERINFO_PATTERN_ONCE = /\/\/[^@/]+@/;

  /**
   * Mask URL userinfo in arbitrary text (git stderr, command lines, error
   * messages) as `***`, preserving everything else verbatim so the output
   * stays readable in logs.
   *
   * Example:
   * `'fatal: https://oauth2:TOKEN@gitlab.example.com/g/r.git denied'`
   * → `'fatal: https://***@gitlab.example.com/g/r.git denied'`
   *
   * Use this when the text is display-only. Do NOT use it to produce a URL
   * that will be persisted or executed — `***` would become a literal
   * (invalid) credential; use
   * {@link GitCredentialHygiene.stripCredentialsFromRemoteUrl} instead.
   *
   * @param text free-form text that may contain one or more URLs with
   *   embedded userinfo
   * @returns the text with every `//userinfo@` replaced by `//***@`
   */
  static redactUrlUserinfo(text: string): string {
    return text.replace(GitCredentialHygiene.URL_USERINFO_PATTERN, '//***@');
  }

  /**
   * Fully redact text before it reaches logs or the database: first mask
   * any URL userinfo via
   * {@link GitCredentialHygiene.redactUrlUserinfo}, then replace every
   * occurrence of each known secret value with `••••`.
   *
   * The secret-value pass covers credentials that appear outside a URL —
   * e.g. an auth header value echoed into stderr — which the userinfo
   * pattern alone would miss. Secrets shorter than 4 characters are
   * skipped: replacing a 1–3 character string would mangle unrelated
   * output (common short substrings) while protecting nothing of value.
   *
   * Example:
   * `redactSecrets('denied for oauth2:TOKEN', ['TOKEN'])` →
   * `'denied for oauth2:••••'`
   *
   * @param text free-form text to redact (stderr, command line, message)
   * @param secrets known credential values supplied by the git-host adapter
   *   (`GitRemoteContext.redactSecrets`); empty by default, in which case
   *   only URL userinfo is masked
   * @returns the redacted text, safe to log or persist as an error
   */
  static redactSecrets(text: string, secrets: readonly string[] = []): string {
    let out = GitCredentialHygiene.redactUrlUserinfo(text);
    for (const secret of secrets) {
      if (secret.length < 4) continue;
      out = out.split(secret).join('••••');
    }
    return out;
  }

  /**
   * Remove embedded credentials from a single HTTPS remote URL, returning a
   * plain URL suitable for persisting as a git remote (`git remote set-url
   * origin …`). Unlike redaction, nothing replaces the userinfo — it is
   * deleted — so the result remains a valid, usable remote and git
   * authenticates out of band via env-injected headers instead of the URL.
   *
   * Example:
   * `'https://oauth2:TOKEN@gitlab.example.com/g/r.git'` →
   * `'https://gitlab.example.com/g/r.git'`
   *
   * Implementation: the URL is parsed and `username`/`password` cleared,
   * which handles percent-encoding and ports correctly. Only if parsing
   * fails (e.g. scp-like `git@host:g/r.git` syntax or a malformed string)
   * does it fall back to deleting the first `//userinfo@` match textually.
   * Empty/whitespace input returns trimmed-empty, and a URL without
   * userinfo is returned unchanged (modulo `URL.href` normalisation).
   *
   * @param raw the remote URL as currently stored, possibly with embedded
   *   `user:pass@`
   * @returns the same URL with userinfo removed, safe to persist as a remote
   */
  static stripCredentialsFromRemoteUrl(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) return trimmed;
    try {
      const url = new URL(trimmed);
      url.username = '';
      url.password = '';
      return url.href;
    } catch {
      return trimmed.replace(GitCredentialHygiene.URL_USERINFO_PATTERN_ONCE, '//');
    }
  }
}
