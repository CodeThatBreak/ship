"use client";
/**
 * One prompt config field's full editor — the prompt surface (the Prompt tab
 * in the builder drawer, inline on the Node Templates form):
 *
 *   • Your prompt — the rich PromptEditor ("@" variables, live ref linting).
 *     For built-ins the built-in body fills the input itself (editing it
 *     creates the override — no separate "built-in body" block), and the
 *     engine's rules render under the body as locked, non-deletable rows
 *   • Output contract — the engine's locked block, shown read-only from the
 *     contract's `prompt` sections (built-ins only)
 *
 * Values write straight through to the config object (the template instance
 * override in the drawer, the definition on the Node Templates page).
 * Decomposed per AGENTS.md §2.2: the output-contract block lives in
 * `components/fields/`.
 */
import { useState } from "react";
import { Info, Lock } from "lucide-react";
import { FieldTitle } from '../../../../../ui/field';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../../../ui/tooltip';
import { PromptEditor } from "./components/PromptEditor";
import { LockedBlock } from '../fields/components/LockedBlock';
import type { VarGroup } from '../../../../variables';

/** One contract `prompt` section (built-ins only — unrendered template parts). */
export interface PromptTemplateSection {
  key: string;
  label: string;
  description: string;
  variables: string[];
  body: string;
  engineRules: string;
  outputContract: string;
}

/** A local Set-toggle idiom for the collapsible sections (AGENTS.md §2.6:
 *  derived during render, no effect-synced state). */
function useOpenSections(): [Set<string>, (id: string) => void] {
  const [openSections, setOpenSections] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return [openSections, toggle];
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

  const bodyText = typeof value === "string" ? value : "";
  const hasOverride = bodyText.trim().length > 0;
  // the input always shows the prompt as it'll run: the override when one is
  // set, otherwise the built-in body fills the editor itself (editing it
  // writes the whole thing back as the override); the engine's locked rules
  // ride along as non-deletable rows of the same input
  const editorValue = hasOverride ? bodyText : (section?.body ?? "");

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
            {field.help ?? "Type @ to insert an upstream variable — refs resolve at run time."}
          </TooltipContent>
        </Tooltip>
      </div>

      {/* ── part 1: your prompt (built-in body prefilled, engine rules locked) ─ */}
      <PromptEditor
        value={editorValue}
        groups={varGroups ?? []}
        invalidRefs={invalidRefs}
        lockedText={section?.engineRules}
        ariaLabel={field.label}
        onChange={(text) => onBodyChange(text || undefined)}
      />

      {/* ── part 2: the locked output contract ──────────────────────────────── */}
      {section?.outputContract && (
        <LockedBlock
          title="Output contract"
          badge={<><Lock size={10} /> locked</>}
          open={openSections.has("contract")}
          onToggle={() => toggle("contract")}
          text={section.outputContract}
          note="The engine re-appends this at run time — the code parses this exact format, so it can&apos;t be edited."
        />
      )}
    </div>
  );
}
