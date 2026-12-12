import 'server-only';

/**
 * The config knobs whose text renders through the prompt library's registry
 * vocabulary (prompt-mechanism.md §3.5): the built-in prompt bodies. The
 * declarative prompts (`agent`'s `prompt`, `decision`'s `question`) render
 * flow-context refs through the template renderer and stay on the graph
 * roots (`lintRefs`) — a different knob, a different variable universe.
 */
export const PROMPT_BODY_KEYS: ReadonlySet<string> = new Set(['prompt_body', 'fix_prompt_body', 'verify_prompt_body']);
