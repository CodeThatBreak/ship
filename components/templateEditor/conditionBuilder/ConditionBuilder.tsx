'use client';
/**
 * The structured condition editor: chip rows of `[field] is [value]` in one
 * bordered group, joined by an `and`/`or` toggle word, compiled to JSONata.
 * Under the group the ExpressionPanel shows the compiled expression and its
 * live result; "Edit raw" escapes to the raw box, and an expression that
 * doesn't decompose into rows opens there directly. The value passed up
 * stays the raw JSONata string. Draft state lives in `use-condition-state`,
 * the row and raw-mode views in their sibling files.
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../../ui/button';
import { lintJsonata } from '@/lib/jsonata';
import { compileCondition, type ConditionRow } from '../conditionGrammar';
import type { VarGroup } from '../variables/types';
import { DEFAULT_EMPTY_CONDITION_HINT, EMPTY_CONDITION_HINTS } from './constants';
import { CombinatorToggle } from './CombinatorToggle';
import { ConditionRowEditor } from './ConditionRowEditor';
import { ConditionRawEditor } from './ConditionRawEditor';
import { ExpressionPanel } from './ExpressionPanel';
import { useConditionState } from './hooks/useConditionState';
import { useExpressionPreview } from './hooks/useExpressionPreview';
import type { PreviewScope } from './types';

/** How long the "Condition removed — Undo" line stays around. */
const UNDO_WINDOW_MS = 6000;

export function ConditionBuilder({
  value,
  onChange,
  varGroups,
  templateId,
  scope = 'context',
  placeholder,
  disabled,
}: {
  /** the raw JSONata condition (null / "" = none) */
  value: string | null;
  onChange: (raw: string | null) => void;
  /** JSONata-stripped groups (asJsonataGroups) — the variable pickers' lists */
  varGroups?: VarGroup[];
  templateId?: string;
  scope?: PreviewScope;
  placeholder?: string;
  disabled?: boolean;
}) {
  const {
    rows,
    combinator,
    mode,
    rawDraft,
    rawDecomposed,
    patchRow,
    removeRow,
    addCondition,
    insertRow,
    changeCombinator,
    editRawDraft,
    commitRaw,
    switchToRaw,
    buildVisually,
  } = useConditionState({ value, onChange });

  const compiled = useMemo(() => compileCondition(rows, combinator), [rows, combinator]);
  // the builder mode's preview — raw mode's ExpressionInput fetches its own
  // (the outer hook is inert on null, no duplicate requests)
  const { state: preview, retry: retryPreview } = useExpressionPreview(mode === 'builder' ? compiled : null, {
    templateId,
    scope,
  });
  // client-side compile check on what the builder emits (instant — the
  // preview's server round trip only carries the value). An empty compile
  // means no condition — linting "" would itself be a JSONata error (S0207,
  // "unexpected end of expression"), so it emits nothing instead of noise.
  const compiledLint = useMemo(() => {
    if (mode !== 'builder') return null;
    return compiled ? lintJsonata(compiled) : null;
  }, [mode, compiled]);

  const toggleCombinator = () => changeCombinator(combinator === 'and' ? 'or' : 'and');
  const emptyHint = EMPTY_CONDITION_HINTS[scope] ?? DEFAULT_EMPTY_CONDITION_HINT;

  // the last removal, kept briefly so it can be undone inline
  const [lastRemoved, setLastRemoved] = useState<{
    row: ConditionRow;
    index: number;
  } | null>(null);
  useEffect(() => {
    if (!lastRemoved) return;
    const t = setTimeout(() => setLastRemoved(null), UNDO_WINDOW_MS);
    return () => clearTimeout(t);
  }, [lastRemoved]);
  const handleRemove = (index: number, row: ConditionRow) => {
    setLastRemoved({ row, index });
    removeRow(index);
  };
  const undoRemove = () => {
    if (!lastRemoved) return;
    insertRow(lastRemoved.index, lastRemoved.row);
    setLastRemoved(null);
  };

  if (disabled) {
    return value?.trim() ? (
      <code className="block rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 font-mono text-[11.5px] break-all">
        {value}
      </code>
    ) : (
      <p className="text-[12px] text-muted-foreground m-0">{emptyHint}</p>
    );
  }

  if (mode === 'raw') {
    return (
      <ConditionRawEditor
        rawDraft={rawDraft ?? ''}
        rawDecomposed={rawDecomposed}
        varGroups={varGroups}
        templateId={templateId}
        scope={scope}
        placeholder={placeholder}
        onEdit={editRawDraft}
        onCommit={commitRaw}
        onBuildVisually={buildVisually}
      />
    );
  }

  return (
    <div className="grid gap-2">
      <div className="grid items-start gap-1.5 rounded-xl border border-border bg-muted/20 p-2">
        {!rows.some(r => r.path.trim()) && !value?.trim() && placeholder && (
          <p className="text-[11px] text-muted-foreground m-0">{emptyHint}</p>
        )}
        {rows.map((r, i) => (
          <Fragment key={r.id}>
            {i > 0 && <CombinatorToggle combinator={combinator} onToggle={toggleCombinator} />}
            <ConditionRowEditor
              row={r}
              index={i}
              templateId={templateId}
              scope={scope}
              onPatch={patchRow}
              onRemove={handleRemove}
            />
          </Fragment>
        ))}
        <Button
          variant="outline"
          size="sm"
          className="border-dashed hover:border-foreground w-fit"
          onClick={addCondition}
        >
          <Plus size={12} /> Add condition
        </Button>
      </div>
      <ExpressionPanel
        expression={mode === 'builder' ? compiled : null}
        state={preview}
        retry={retryPreview}
        lint={compiledLint}
        onEditRaw={switchToRaw}
      />
      {lastRemoved && (
        <p className="flex items-center gap-2 text-[11.5px] text-muted-foreground m-0">
          Condition removed
          <Button variant="link" size="xs" className="h-auto px-0 text-info" onClick={undoRemove}>
            Undo
          </Button>
        </p>
      )}
    </div>
  );
}
