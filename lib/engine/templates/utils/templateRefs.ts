import "server-only";

/**
 * The distinct `{{...}}` refs a node's definition and instance config carry —
 * the union of the template's config refs and the instance-level overrides
 * (deduped: one lint problem per distinct ref, not per occurrence).
 *
 * `skip` (the prompt-body knobs, `constants/promptBodyKeys.ts`) drops those
 * keys from the walk: a prompt body renders the prompt-variable registry, a
 * different universe from the flow-context graph roots, so `templateLint`
 * lints it separately through {@link fieldRefs} instead of here.
 */
export const templateRefs = (
  config: unknown,
  instanceConfig: unknown,
  skip: ReadonlySet<string> = new Set<string>(),
): string[] => {
  const out = new Set<string>();
  for (const ref of refsIn(config, 0, skip)) out.add(ref);
  for (const ref of refsIn(instanceConfig, 0, skip)) out.add(ref);
  return [...out];
};

/** The `{{...}}` refs a config object's prompt-body knobs carry — the
 *  registry vocabulary's surface (linted against `PROMPT_VARS`, not the
 *  graph roots). */
export const fieldRefs = (
  config: unknown,
  instanceConfig: unknown,
  keys: ReadonlySet<string>,
): string[] => {
  const out = new Set<string>();
  for (const src of [config, instanceConfig]) {
    if (src == null || typeof src !== "object") continue;
    for (const key of keys) {
      for (const ref of refsIn((src as Record<string, unknown>)[key])) out.add(ref);
    }
  }
  return [...out];
};

/** Walk a JSON-ish config value collecting {{...}} refs from strings; object
 *  keys in `skip` drop (the prompt-body knobs ride the registry pass). */
const refsIn = (value: unknown, depth = 0, skip: ReadonlySet<string> = new Set<string>()): string[] => {
  const out: string[] = [];
  if (depth > 6 || value == null) return out;
  if (typeof value === "string") {
    return [...value.matchAll(/\{\{([^{}]+)\}\}/g)].map((m) => m[1].trim());
  }
  if (Array.isArray(value)) {
    for (const v of value) out.push(...refsIn(v, depth + 1, skip));
    return out;
  }
  if (typeof value === "object") {
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (skip.has(key)) continue;
      out.push(...refsIn(v, depth + 1, skip));
    }
    return out;
  }
  return out;
};
