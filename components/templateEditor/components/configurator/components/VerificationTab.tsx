'use client';
/**
 * The verify node's dedicated tab: the verification knobs (mode, command,
 * model, brief, output schema) with the verification brief edited as the full
 * prompt surface — the @ variables popover, the template's registry
 * variables, and the engine's locked verifier rules + verdict contract from
 * the contract's prompt section. The tab replaces the VERIFICATION group the
 * Settings tab used to bury.
 */
import { useEffect } from 'react';
import type { EditorNode, EditorNodePatch, NodeContract } from '../../../types';
import { writeConfig } from '../../../configFieldLogic';
import { VERIFICATION_FIELD_KEYS } from '../../../constants/configFieldGroups';
import { DeclarativeConfigFields } from './fields/DeclarativeConfigFields';
import { PROMPT_WRITE_DEBOUNCE_MS } from './PromptTab';
import { useDebouncedCallback } from '@/hooks/useDebouncedCallback';
import type { VarGroup } from '../../../variables/types';

/** The tab's field keys as the editor consumes them. */
const ONLY_FIELDS: ReadonlySet<string> = new Set(VERIFICATION_FIELD_KEYS);

export function VerificationTab({
  node,
  contract,
  varGroups,
  invalidRefs,
  templateId,
  onChange,
  registerPendingFlush,
}: {
  node: EditorNode;
  contract: NodeContract | null;
  /** the grouped variable vocabulary — the prompt editor's @ popover */
  varGroups: VarGroup[];
  /** live-linted refs → the linter's problem (underlined where typed) */
  invalidRefs?: Record<string, string>;
  /** the owning template's id — the expression editors' live preview */
  templateId?: string;
  onChange: (patch: EditorNodePatch) => void;
  /** structural Save flushes trailing writes before snapshotting */
  registerPendingFlush?: (flush: () => void) => () => void;
}) {
  // the same per-keystroke posture as the Prompt tab: the draft change re-keys
  // the node's /api/contracts fetch, so field writes debounce post-quiet and
  // apply as functional patches against the latest draft (no lost updates)
  const { invoke: onFieldChange, flush } = useDebouncedCallback(
    (fieldKey: string, v: unknown, extra?: Record<string, unknown>) =>
      onChange(n => ({
        config: writeConfig(n.config, fieldKey, v, extra),
      })),
    PROMPT_WRITE_DEBOUNCE_MS
  );

  useEffect(() => {
    if (!registerPendingFlush) return;
    return registerPendingFlush(flush);
  }, [flush, registerPendingFlush]);

  return (
    <DeclarativeConfigFields
      key={`${node.key}:${node.nodeTemplateId}`}
      kind={node.kind ?? ''}
      config={node.config ?? {}}
      contract={contract}
      varGroups={varGroups}
      invalidRefs={invalidRefs}
      templateId={templateId}
      onlyFields={ONLY_FIELDS}
      flat
      promptSection={contract?.prompt?.[0]}
      onFieldChange={onFieldChange}
      bleedSections
      onConfigChange={config => onChange({ config })}
    />
  );
}
