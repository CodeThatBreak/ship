'use client';
/**
 * One prompt config field's full editor — the prompt surface (the Prompt tab
 * in the builder drawer, inline on the Node Templates form):
 *
 *   • Your prompt — the rich PromptEditor ("@" variables, live ref linting).
 *     For built-ins the built-in body fills the input itself (editing it
 *     creates the override — no separate "built-in body" block), and the
 *     engine's rules render under the body as locked, non-deletable rows
 *   • Variables — the template's shipped registry defs (name / label /
 *     description), the refs this prompt understands (§3.7)
 *   • Run data — the engine's locked data blocks, shown unrendered ({{...}}
 *     intact) so the user sees the full assembled prompt shape they're
 *     editing the top of (§3.7)
 *   • Output contract — the engine's locked block, shown read-only from the
 *     contract's `prompt` sections (built-ins only)
 *
 * An existing override shows a "Modified" badge and a "reset to default"
 * affordance (drop-the-key — the built-in body runs again), the affordance
 * the deleted PromptModal never had a replacement for.
 *
 * Values write straight through to the config object (the template instance
 * override in the drawer, the definition on the Node Templates page).
 * Decomposed per AGENTS.md §2.2: the header, the variables block and the
 * collapsible-section state live in colocated `components/` and `hooks/`.
 */
import { Lock } from 'lucide-react';
import { PromptEditor } from './components/PromptEditor';
import { LockedBlock } from '../fields/components/LockedBlock';
import type { VarGroup } from '../../../../variables/types';
import { useOpenSections } from './hooks/useOpenSections';
import { VariablesSection } from './components/VariablesSection';
import { PromptSectionHeader } from './components/PromptSectionHeader';
import { RUN_DATA_TITLE } from './constants/promptSection';
import type { PromptTemplateSection } from './types/promptSection';

export type { PromptVarInfo, PromptTemplateSection } from './types/promptSection';
export { promptFieldHelp } from './utils/promptFieldHelp';

export function PromptSectionField({
  field,
  value,
  defaultValue,
  section,
  varGroups,
  invalidRefs,
  onBodyChange,
}: {
  /** the prompt config field (prompt_body / fix_prompt_body / prompt / question) */
  field: { key: string; label: string; help?: string };
  /** the config value of the field (undefined = the default runs) */
  value: unknown;
  /** the catalog/class default body (declarative kinds) — fills the editor
   *  when no override exists, the way the built-in body does for built-ins */
  defaultValue?: unknown;
  /** the template's unrendered parts (built-ins; absent for free prompts) */
  section?: PromptTemplateSection;
  varGroups?: VarGroup[];
  invalidRefs?: Record<string, string>;
  /** writes the body value (plus companions) into the config */
  onBodyChange: (v: unknown, extra?: Record<string, unknown>) => void;
}) {
  const [openSections, toggle] = useOpenSections();

  const bodyText = typeof value === 'string' ? value : '';
  const hasOverride = bodyText.trim().length > 0;
  // the input always shows the prompt as it'll run: the override when one is
  // set, otherwise the effective default fills the editor itself (the
  // built-in body for built-ins, the catalog definition's prompt for
  // declarative kinds — editing it writes the whole thing back as the
  // override); the engine's locked rules ride along as non-deletable rows
  const defaultBody = typeof defaultValue === 'string' ? defaultValue : '';
  const editorValue = hasOverride ? bodyText : (section?.body || defaultBody);
  // locked-block-only refs ({{engine.contract}}) never surface here
  const visibleVars = (section?.variableDefs ?? []).filter(def => !def.internal);
  const dataBlocks = (section?.dataBlocks ?? []).filter(block => block.trim().length > 0);

  return (
    <div className="grid gap-2.5">
      <PromptSectionHeader
        field={field}
        section={section}
        hasOverride={hasOverride}
        onReset={() => onBodyChange(undefined)}
      />

      {/* ── part 1: your prompt (built-in body prefilled, engine rules locked) ─ */}
      <PromptEditor
        value={editorValue}
        groups={varGroups ?? []}
        registryVars={
          visibleVars.length
            ? visibleVars.map(({ name, label, description }) => ({ name, label, description }))
            : undefined
        }
        invalidRefs={invalidRefs}
        lockedText={section?.engineRules}
        ariaLabel={field.label}
        onChange={text => onBodyChange(text || undefined)}
      />

      {/* ── part 2: the shipped prompt variables ───────────────────────────── */}
      <VariablesSection open={openSections.has('vars')} onToggle={() => toggle('vars')} vars={visibleVars} />

      {/* ── part 3: the locked run-data blocks (unrendered, placeholders intact) */}
      {dataBlocks.map((block, index) => (
        <LockedBlock
          key={index}
          title={dataBlocks.length > 1 ? `${RUN_DATA_TITLE} (${index + 1}/${dataBlocks.length})` : RUN_DATA_TITLE}
          badge={
            <>
              <Lock size={10} /> locked
            </>
          }
          open={openSections.has(`runData:${index}`)}
          onToggle={() => toggle(`runData:${index}`)}
          text={block}
          note="The engine re-fetches this at run time — shown unrendered, {{placeholders}} intact."
        />
      ))}

      {/* ── part 4: the locked output contract ──────────────────────────────── */}
      {section?.outputContract && (
        <LockedBlock
          title="Output contract"
          badge={
            <>
              <Lock size={10} /> locked
            </>
          }
          open={openSections.has('contract')}
          onToggle={() => toggle('contract')}
          text={section.outputContract}
          note="The engine re-appends this at run time — the code parses this exact format, so it can't be edited."
        />
      )}
    </div>
  );
}
