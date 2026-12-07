'use client';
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
 * changes. The engine's locked rules render outside the editor, as the
 * collapsible block PromptSectionField puts under it. The Tiptap wiring
 * lives in `hooks/`, the popup in `components/`.
 */
import { useMemo } from 'react';
import { EditorContent } from '@tiptap/react';

import { useVariablePopup } from '../hooks/useVariablePopup';
import { usePromptEditor } from '../hooks/usePromptEditor';
import { VariablePopup } from './VariablePopup';
import { registryVarGroup, registryVarProblems } from '../../../../../variables/registry';
import type { RegistryVar, VarGroup } from '../../../../../variables/types';

export function PromptEditor({
  value,
  groups,
  registryVars,
  onChange,
  className,
  invalidRefs,
  ariaLabel,
}: {
  value: string;
  /** the grouped variable vocabulary (variables/types.ts) — declarative bodies */
  groups: VarGroup[];
  /** the template's registry variables (§3.7) — present = a built-in body:
   *  the "@" popover offers EXACTLY these instead of the flow-context
   *  groups, and every `{{token}}` in the body lints against them */
  registryVars?: RegistryVar[];
  onChange: (text: string) => void;
  className?: string;
  /** ref (inner text) → the linter's problem — underlined inline */
  invalidRefs?: Record<string, string>;
  ariaLabel?: string;
}) {
  // the vocabulary switches with the variable universe: the registry list
  // (one flat group) replaces the flow-context groups entirely — the
  // suggestion extension reads it through a ref, so no re-mount
  const effectiveGroups = useMemo(
    () => (registryVars?.length ? [registryVarGroup(registryVars)] : groups),
    [registryVars, groups]
  );
  // built-in bodies: unregistered tokens join the linter's refs — the same
  // underline + tooltip, no second mechanism
  const registryProblems = useMemo(
    () => (registryVars?.length ? registryVarProblems(value, registryVars) : {}),
    [registryVars, value]
  );
  const mergedInvalidRefs = useMemo(() => ({ ...invalidRefs, ...registryProblems }), [invalidRefs, registryProblems]);

  const { extension, popup, items, query, highlight, onInsert, onHover } = useVariablePopup(effectiveGroups);

  const editor = usePromptEditor({
    value,
    onChange,
    className,
    invalidRefs: mergedInvalidRefs,
    suggestionExtension: extension,
    ariaLabel,
  });

  return (
    <div className="relative">
      <EditorContent editor={editor} />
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
