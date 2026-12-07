import type { TemplateDataBlock } from '../../../../../types';

/** One template's shipped variable def — the client-safe projection of the
 *  registry's `PromptVarInfo` (lib/engine/prompts/vars/promptVarDef.ts).
 *  Defined local to the client, so the surface stays decoupled from the
 *  engine module's import graph. */
export interface PromptVarInfo {
  name: string;
  label: string;
  description: string;
  group: string;
  /** locked-block-only refs (e.g. {{engine.contract}}) — never shown */
  internal: boolean;
}

/** One contract `prompt` section (built-ins only — unrendered template parts). */
export interface PromptTemplateSection {
  key: string;
  label: string;
  description: string;
  variables: string[];
  /** the registry metadata the Variables section renders (§3.7) */
  variableDefs: PromptVarInfo[];
  body: string;
  engineRules: string;
  outputContract: string;
  /** the unrendered run-data blocks (placeholders intact, with the
   *  excludable block's id and exclusion notice) — empty for body-only
   *  templates (build) */
  dataBlocks: TemplateDataBlock[];
}
