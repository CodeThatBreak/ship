"use client";
/**
 * The agent prompt's rich text editor (§8) — Tiptap, the editor shadcn
 * recommends. Plain-text documents only (no formatting marks to surprise the
 * runtime interpolation), with three affordances on top:
 *
 *   • typing "@" opens the variable popover (Phase 3) — the vocabulary
 *     depends on the body's variable universe: built-in bodies get the
 *     registry list (`registryVars`, §3.7 — flow-context refs don't resolve
 *     there), declarative bodies get the inherited inputs → task context →
 *     upstream nodes → trigger payload groups, filtered as you type;
 *     picking one inserts its raw `{{...}}` ref at the cursor;
 *   • existing `{{...}}` refs anywhere in the text are highlighted inline and
 *     color-coded by root — `{{input.*}}` blue (logical), `{{nodes.*}}`
 *     violet (physical, wiring-dependent), other roots neutral;
 *   • refs the live linter can't resolve are underlined (tooltip says why) —
 *     validated where they're typed, not at Save. Built-in bodies additionally
 *     lint every token against the template's registry (`registryVarProblems`)
 *     through the same underline affordance.
 *
 * The stored value stays the plain prompt string — the editor round-trips it
 * (paragraphs ⇄ newlines), so nothing in the runtime or the save format
 * changes. A `lockedText` renders the engine's rules as read-only rows of
 * the same input (outside the doc — unpersisted, non-deletable). The Tiptap
 * wiring lives in `hooks/`, the popup in `components/`.
 */
import { useMemo } from "react";
import { EditorContent } from "@tiptap/react";
import { Lock } from "lucide-react";
import { useVariablePopup } from '../hooks/useVariablePopup';
import { usePromptEditor } from '../hooks/usePromptEditor';
import { VariablePopup } from './VariablePopup';
import {
  registryVarGroup,
  registryVarProblems,
  type RegistryVar,
  type VarGroup,
} from '../../../../../variables';

export function PromptEditor({
  value,
  groups,
  registryVars,
  onChange,
  className,
  invalidRefs,
  lockedText,
  ariaLabel,
}: {
  value: string;
  /** the grouped variable vocabulary (variables.ts) — declarative bodies */
  groups: VarGroup[];
  /** the template's registry variables (§3.7) — present = a built-in body:
   *  the "@" popover offers EXACTLY these instead of the flow-context
   *  groups, and every `{{token}}` in the body lints against them */
  registryVars?: RegistryVar[];
  onChange: (text: string) => void;
  className?: string;
  /** ref (inner text) → the linter's problem — underlined inline */
  invalidRefs?: Record<string, string>;
  /** the engine's locked rules — attached under the editable body as
   *  read-only rows of the same input; not part of the doc, so they can't
   *  be deleted or stored (built-ins only) */
  lockedText?: string;
  ariaLabel?: string;
}) {
  // the vocabulary switches with the variable universe: the registry list
  // (one flat group) replaces the flow-context groups entirely — the
  // suggestion extension reads it through a ref, so no re-mount
  const effectiveGroups = useMemo(
    () => (registryVars?.length ? [registryVarGroup(registryVars)] : groups),
    [registryVars, groups],
  );
  // built-in bodies: unregistered tokens join the linter's refs — the same
  // underline + tooltip, no second mechanism
  const registryProblems = useMemo(
    () => (registryVars?.length ? registryVarProblems(value, registryVars) : {}),
    [registryVars, value],
  );
  const mergedInvalidRefs = useMemo(
    () => ({ ...invalidRefs, ...registryProblems }),
    [invalidRefs, registryProblems],
  );

  const {
    extension,
    popup,
    items,
    query,
    highlight,
    onInsert,
    onHover,
  } = useVariablePopup(effectiveGroups);

  const editor = usePromptEditor({
    value,
    onChange,
    className,
    invalidRefs: mergedInvalidRefs,
    suggestionExtension: extension,
    ariaLabel,
  });

  const lockedLines = (lockedText ?? "")
    .split("\n")
    .filter((line) => line.trim());

  return (
    <div className="relative">
      <EditorContent editor={editor} />
      {lockedLines.length > 0 && (
        // reads as the bottom half of the same input — but it's rendered
        // outside the Tiptap doc, so it's non-editable and never persisted
        <div
          className="rounded-b-lg border border-t-0 border-border bg-muted/40 px-3 py-2 select-none"
          aria-label="Engine rules — locked, appended on every run"
        >
          <p className="flex items-center gap-1 text-[10.5px] font-medium text-muted-foreground m-0 mb-1.5">
            <Lock size={10} /> Engine rules (locked)
          </p>
          {lockedLines.map((line, i) => (
            <div key={i} className="flex items-start gap-1.5">
              <Lock size={10} className="mt-[3px] shrink-0 text-muted-foreground/60" />
              <span className="font-mono text-[12px] leading-relaxed text-muted-foreground">
                {line}
              </span>
            </div>
          ))}
        </div>
      )}
      {popup && (
        <VariablePopup
          position={popup}
          items={items}
          query={query}
          highlight={highlight}
          onInsert={onInsert}
          onHover={onHover}
        />
      )}
    </div>
  );
}
