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
 * Decomposed per AGENTS.md §2.2: the output-contract block lives in
 * `components/fields/`.
 */
import { useState } from 'react';
import { ChevronDown, Info, Lock, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FieldTitle } from '../../../../../ui/field';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../../../ui/tooltip';
import { PromptEditor } from './components/PromptEditor';
import { LockedBlock } from '../fields/components/LockedBlock';
import type { VarGroup } from '../../../../variables';

/** One template's shipped variable def — the client-safe projection of the
 *  registry's `PromptVarInfo` (lib/engine/prompts/vars/promptVarDef.ts).
 *  Defined here, local to the client, so the surface stays decoupled from
 *  the engine module's import graph. */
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
  /** the unrendered run-data blocks (placeholders intact) — empty for
   *  body-only templates (build) */
  dataBlocks: string[];
}

const VARIABLES_TITLE = 'Variables · appended at run time';
const RUN_DATA_TITLE = 'Run data · re-fetched every run';
const VARIABLES_EMPTY_COPY = 'This prompt uses flow-context variables — type @ to see them.';

const DECLARATIVE_HELP = 'Type @ to insert an upstream variable — refs resolve at run time.';
const BUILTIN_HELP =
  'Type @ to insert a prompt variable — the engine appends the locked rules and run data at run time.';

/** The fallback help copy, per surface (§3.7): built-in bodies take the
 *  registry vocabulary, declarative prompts keep the flow-context wording. */
export function promptFieldHelp(section?: PromptTemplateSection): string {
  return section?.variableDefs?.length ? BUILTIN_HELP : DECLARATIVE_HELP;
}

/** A local Set-toggle idiom for the collapsible sections (AGENTS.md §2.6:
 *  derived during render, no effect-synced state). */
function useOpenSections(): [Set<string>, (id: string) => void] {
  const [openSections, setOpenSections] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setOpenSections(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return [openSections, toggle];
}

/** One collapsible reference block — the LockedBlock header idiom, with the
 *  Variables section's row list instead of a read-only pre. */
function VariablesSection({ open, onToggle, vars }: { open: boolean; onToggle: () => void; vars: PromptVarInfo[] }) {
  return (
    <div className="border border-border rounded-lg px-3 py-2 grid gap-1.5">
      <button
        type="button"
        className="flex items-center gap-2 text-left cursor-pointer select-none"
        onClick={onToggle}
        aria-expanded={open}
      >
        <ChevronDown
          size={13}
          className={cn('text-muted-foreground transition-transform shrink-0', open && 'rotate-180')}
        />
        <span className="text-[11.5px] font-medium text-muted-foreground">{VARIABLES_TITLE}</span>
        <span className="ml-auto text-[11px] text-muted-foreground">{vars.length} vars</span>
      </button>
      {open && (
        <div className="grid gap-1">
          {vars.length === 0 ? (
            <span className="text-[11px] text-muted-foreground">{VARIABLES_EMPTY_COPY}</span>
          ) : (
            vars.map(def => <VariablesRow key={def.name} def={def} />)
          )}
        </div>
      )}
    </div>
  );
}

/** One variable row — mono ref + label + where the value comes from. */
function VariablesRow({ def }: { def: PromptVarInfo }) {
  return (
    <div className="grid gap-0.5 rounded-lg px-2.5 py-1.5 bg-muted/40">
      <div className="flex items-baseline gap-2">
        <code className="text-[11.5px] font-mono text-foreground/80">{`{{${def.name}}}`}</code>
        <span className="text-[11.5px] text-foreground/80">{def.label}</span>
      </div>
      <span className="text-[11px] text-muted-foreground">{def.description}</span>
    </div>
  );
}

export function PromptSectionField({
  field,
  value,
  section,
  varGroups,
  invalidRefs,
  onBodyChange,
}: {
  /** the prompt config field (prompt_body / fix_prompt_body / prompt / question) */
  field: { key: string; label: string; help?: string };
  /** the config value of the field (undefined = the built-in default runs) */
  value: unknown;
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
  // set, otherwise the built-in body fills the editor itself (editing it
  // writes the whole thing back as the override); the engine's locked rules
  // ride along as non-deletable rows of the same input
  const editorValue = hasOverride ? bodyText : (section?.body ?? '');
  // locked-block-only refs ({{engine.contract}}) never surface here
  const visibleVars = (section?.variableDefs ?? []).filter(def => !def.internal);
  const dataBlocks = (section?.dataBlocks ?? []).filter(block => block.trim().length > 0);

  return (
    <div className="grid gap-2.5">
      <div className="flex items-center gap-1.5">
        <FieldTitle>{field.label}</FieldTitle>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={`About ${field.label}`}
                className="inline-flex shrink-0 cursor-help text-muted-foreground hover:text-foreground transition-colors"
              />
            }
          >
            <Info size={12} />
          </TooltipTrigger>
          <TooltipContent className="max-w-[300px] whitespace-normal text-left leading-relaxed">
            {field.help ?? promptFieldHelp(section)}
          </TooltipContent>
        </Tooltip>
        {hasOverride && (
          <div className="ml-auto flex items-center gap-1.5">
            <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10.5px] text-muted-foreground">Modified</span>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label={`Reset ${field.label} to the default`}
                    onClick={() => onBodyChange(undefined)}
                    className="inline-flex shrink-0 cursor-pointer text-muted-foreground hover:text-foreground transition-colors"
                  />
                }
              >
                <RotateCcw size={12} />
              </TooltipTrigger>
              <TooltipContent className="max-w-[240px] whitespace-normal text-left leading-relaxed">
                Drop the override — the built-in prompt runs again.
              </TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>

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
