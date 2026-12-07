import 'server-only';

import type { PromptBlock, PromptTemplate } from '../../promptDefaults';

/** One rendered internal block — the modal shows these with char counts. */
export interface RenderedBlock {
  kind: PromptBlock['kind'];
  text: string;
}

/**
 * The two-part assembly of one node prompt:
 *   body (user's) → internal blocks (engine rules + locked output contract +
 *   run data). `final` is exactly what the agent receives.
 */
export interface PromptAssembly {
  body: string;
  blocks: RenderedBlock[];
  final: string;
  /**
   * Strictness warnings (§3.5): one per distinct unregistered `{{token}}`
   * found in a user-supplied body — the token stays in the text, so the
   * warning is the only trace. Empty for engine-authored renders (an unknown
   * token there throws instead).
   */
  warnings: string[];
}

/**
 * One unrendered data-block part shipped to the editors (`templateParts`,
 * run-data-selection.md §3.2): `id`/`notice` ride only when the template's
 * block carries them.
 */
export interface DataBlockPart {
  /** stable block id — the `excluded_data_blocks` handle */
  id?: string;
  /** developer-facing exclusion alert (assembly.warnings at run time) */
  notice?: string;
  text: string;
}

/** The prompt modal's display shape: the user's part vs the engine's locked parts. */
export interface PromptSections {
  /** the editable body — modal textarea seed */
  body: string;
  /** engine-authored rules, rendered — shown locked in the modal */
  engineRules: string;
  /** the machine-parsed output contract, rendered — shown locked in the modal */
  outputContract: string;
  /** live run-data blocks (context, diffs, logs, comments) — finalized at run time */
  runData: RenderedBlock[];
  /** exactly what the agent receives */
  final: string;
  /** the assembly's strictness warnings, verbatim (§3.5) */
  warnings: string[];
}

export type { PromptBlock, PromptTemplate };
