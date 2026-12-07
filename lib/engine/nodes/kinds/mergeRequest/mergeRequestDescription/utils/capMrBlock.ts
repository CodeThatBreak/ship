import "server-only";

import { MR_TRUNCATION_NOTE_PREFIX } from "../constants/mrDescription";

/**
 * The loud cap shared by every block of the MR body: keep the head, mark the
 * cut. Silent `.slice()` truncation of authored content is banned repo-wide
 * (the `untrustedData` precedent) — a reader must be able to tell the body is
 * incomplete from the body itself.
 *
 * The result never exceeds `cap`: the truncation note's own length is
 * reserved, so a capped block is bounded exactly as promised and a caller can
 * budget several blocks without arithmetic of its own.
 */
export const capMrBlock = (text: string, cap: number): string => {
  if (text.length <= cap) return text;
  // The note names the kept count, which depends on the note's length — two
  // passes converge (the count's digit width changes at most once).
  let kept = cap;
  for (let pass = 0; pass < 2; pass++) {
    const note = noteOf(kept, text.length);
    kept = Math.max(0, cap - note.length - 2);
  }
  const body = text.slice(0, kept);
  return `${body}\n\n${noteOf(body.trimEnd().length, text.length)}`;
};

const noteOf = (kept: number, original: number): string =>
  `${MR_TRUNCATION_NOTE_PREFIX}${kept} of ${original} characters]`;

/**
 * Neutralise a git-host closing keyword in the quoted agent summary. The body
 * quotes prose the model wrote; a stray `Closes #123` or `Fixes other/repo#9`
 * would make the host auto-close an unrelated issue on merge. The keyword is
 * escaped with a backslash, which GitLab/GitHub do not treat as a trigger but
 * leave readable.
 */
export const neutraliseClosingKeywords = (text: string): string => {
  return text.replace(
    /\b(closes?|closed|fix(?:es|ed)?|resolves?|resolved)\s+(#\d+|[\w.-]+\/[\w.-]+#\d+)/gi,
    (match) => match.replace(/^(closes?|closed|fix(?:es|ed)?|resolves?|resolved)/i, (kw) => `\\${kw}`),
  );
};

/**
 * Remove the engine's own body markers from quoted content, so a run whose
 * output happens to echo them cannot fake a second summary block (the fence
 * stays unambiguous for the refresh path).
 */
export const stripDescriptionMarkers = (text: string): string => {
  return text.replace(/<!--\s*devflow:summary:(?:begin|end)\s*-->/gi, "");
};
