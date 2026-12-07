'use client';
/**
 * One prompt config field's full editor — the prompt surface (the Prompt tab
 * in the builder drawer, inline on the Node Templates form):
 *
 *   • Your prompt — the rich PromptEditor ("@" variables, live ref linting).
 *     For built-ins the built-in body fills the input itself (editing it
 *     creates the override — no separate "built-in body" block)
 *   • Engine rules — the engine's locked rules, the collapsible LockedBlock
 *     idiom (built-ins only)
 *   • Variables — the template's shipped registry defs (name / label /
 *     description), the refs this prompt understands (§3.7)
 *   • Run data — the engine's locked data blocks, shown unrendered ({{...}}
 *     intact), id-first, with the include checkbox the node's
 *     `excluded_data_blocks` config drives (unchecked = omitted) and that
 *     exclusion's "omitted for this node" badge + notice, so the user sees
 *     the full assembled prompt shape they're editing the top of
 *     (§3.7, run-data-selection.md §3.5)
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
import { Ban, Lock } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { PromptEditor } from './components/PromptEditor';
import { LockedBlock } from '../fields/components/LockedBlock';
import { EXCLUDED_DATA_BLOCKS_KEY } from '../../../../configFieldLogic';
import { nextExcludedDataBlockIds } from './utils/nextExcludedDataBlockIds';
import type { VarGroup } from '../../../../variables/types';
import { useOpenSections } from './hooks/useOpenSections';
import { VariablesSection } from './components/VariablesSection';
import { PromptSectionHeader } from './components/PromptSectionHeader';
import { RUN_DATA_TITLE, ENGINE_RULES_TITLE } from './constants/promptSection';
import type { PromptTemplateSection } from './types/promptSection';

export type { PromptVarInfo, PromptTemplateSection } from './types/promptSection';
export { promptFieldHelp } from './utils/promptFieldHelp';

export const PromptSectionField = ({
  field,
  value,
  defaultValue,
  section,
  varGroups,
  invalidRefs,
  excludedDataBlocks,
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
  /** the node's excluded data-block ids (the effective `excluded_data_blocks`
   *  config) — an id'd block on this list renders its omitted state */
  excludedDataBlocks?: readonly string[];
  /** writes the body value (plus companions) into the config */
  onBodyChange: (v: unknown, extra?: Record<string, unknown>) => void;
}) => {
  const [openSections, toggle] = useOpenSections();

  const bodyText = typeof value === 'string' ? value : '';
  const hasOverride = bodyText.trim().length > 0;
  // the input always shows the prompt as it'll run: the override when one is
  // set, otherwise the effective default fills the editor itself (the
  // built-in body for built-ins, the catalog definition's prompt for
  // declarative kinds — editing it writes the whole thing back as the
  // override); the engine's locked rules render below it as a collapsible
  // block (built-ins only)
  const defaultBody = typeof defaultValue === 'string' ? defaultValue : '';
  const editorValue = hasOverride ? bodyText : (section?.body || defaultBody);
  // locked-block-only refs ({{engine.contract}}) never surface here
  const visibleVars = (section?.variableDefs ?? []).filter(def => !def.internal);
  const dataBlocks = (section?.dataBlocks ?? []).filter(block => block.text.trim().length > 0);
  // the prop is optional — absence (declarative/free prompts) means nothing is excluded
  const excludedIds = excludedDataBlocks ?? [];
  const engineRules = (section?.engineRules ?? '').trim();

  return (
    <div className="grid gap-2.5">
      <PromptSectionHeader
        field={field}
        section={section}
        hasOverride={hasOverride}
        onReset={() => onBodyChange(undefined)}
      />

      {/* ── part 1: your prompt (built-in body prefilled) ───────────────────── */}
      <PromptEditor
        value={editorValue}
        groups={varGroups ?? []}
        registryVars={
          visibleVars.length
            ? visibleVars.map(({ name, label, description }) => ({ name, label, description }))
            : undefined
        }
        invalidRefs={invalidRefs}
        ariaLabel={field.label}
        onChange={text => onBodyChange(text || undefined)}
      />

      {/* ── part 2: the locked engine rules (built-ins only) ─────────────────── */}
      {engineRules.length > 0 && (
        <LockedBlock
          title={ENGINE_RULES_TITLE}
          badge={
            <>
              <Lock size={10} /> locked
            </>
          }
          open={openSections.has('engineRules')}
          onToggle={() => toggle('engineRules')}
          text={engineRules}
          note="The engine appends these rules after the prompt body at run time — they can't be edited."
        />
      )}

      {/* ── part 3: the shipped prompt variables ───────────────────────────── */}
      <VariablesSection open={openSections.has('vars')} onToggle={() => toggle('vars')} vars={visibleVars} />

      {/* ── part 4: the locked run-data blocks (unrendered, placeholders intact,
          id-first, with the omitted state this node's config produces) ────── */}
      {dataBlocks.map((block, index) => {
        // a block without an id is not excludable — it always rides, no checkbox
        const blockId = block.id;
        const omitted = blockId != null && excludedIds.includes(blockId);
        // the row reads "[checkbox] Include <id>" — the checkbox leads (D9),
        // the visible label is the control's own text
        const blockTitle = blockId != null ? `Include ${blockId}` : RUN_DATA_TITLE;
        // the include control: checked = the block rides, unchecked = omitted —
        // the same source the omitted badge and notice render from (D9). The
        // body value passes through unchanged; the new id list rides the
        // companion-key merge in `writeConfig` (extra keys spread over the
        // config, then the body key overwrites — full next list, plain strings).
        const includeControl =
          blockId == null ? undefined : (
            <Checkbox
              checked={!omitted}
              onCheckedChange={checked =>
                onBodyChange(value, {
                  [EXCLUDED_DATA_BLOCKS_KEY]: nextExcludedDataBlockIds(excludedIds, blockId, checked === true),
                })
              }
              aria-label={`Include ${blockId} in the prompt`}
            />
          );
        return (
          <div key={blockId ?? index} className="grid gap-1">
            <LockedBlock
              title={
                dataBlocks.length > 1 ? `${blockTitle} (${index + 1}/${dataBlocks.length})` : blockTitle
              }
              badge={
                omitted ? (
                  <>
                    <Ban size={10} /> omitted for this node
                  </>
                ) : (
                  <>
                    <Lock size={10} /> locked
                  </>
                )
              }
              action={includeControl}
              open={openSections.has(`runData:${index}`)}
              onToggle={() => toggle(`runData:${index}`)}
              text={block.text}
              note="The engine re-fetches this at run time — shown unrendered, {{placeholders}} intact."
            />
            {omitted && block.notice != null && block.notice.trim().length > 0 && (
              <span className="text-[11px] text-muted-foreground">{block.notice}</span>
            )}
          </div>
        );
      })}

      {/* ── part 5: the locked output contract ──────────────────────────────── */}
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
