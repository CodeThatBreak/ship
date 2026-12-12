'use client';
/**
 * The node configurator's Prompt tab: every prompt-carrying config field of
 * the node, edited as the full prompt surface (body / output contract /
 * assembled preview) via PromptSectionField — instead of one textarea buried
 * in the Config tab. Built-ins show the built-in body filled into the prompt
 * input itself, with the engine's locked rules riding inline as non-deletable
 * rows and the output contract from the contract's `prompt` sections;
 * declarative kinds edit their free-standing prompt (no split yet).
 */
import { useEffect } from 'react';
import { Skeleton } from '../../../../ui/skeleton';
import type { NodeContract } from '../../../types';
import { promptEditorKeys, writeConfig, excludedDataBlockIdsOf } from '../../../configFieldLogic';
import { PromptSectionField, type PromptTemplateSection } from './prompt/PromptSectionField';
import { useDebouncedCallback } from '@/hooks/useDebouncedCallback';
import type { EditorNode, EditorNodePatch } from '../../../types';
import type { VarGroup } from '../../../variables/types';
import { BUILTIN_CONFIG_KIND } from '../../../constants/configFieldGroups';
import { isPipelineWatchMode } from '@/modules/pipelineConfig/pipelineMode';

/** Typing in the prompt body writes the config this often post-quiet — the
 *  draft change re-keys the node's /api/contracts fetch, so per-keystroke
 *  writes would refetch the contract chaotically (and re-key the linter). */
export const PROMPT_WRITE_DEBOUNCE_MS = 500;

export function PromptTab({
  node,
  contract,
  varGroups,
  invalidRefs,
  onChange,
  registerPendingFlush,
}: {
  node: EditorNode;
  contract: NodeContract | null;
  /** the grouped variable vocabulary — the prompt editor's @ popover */
  varGroups: VarGroup[];
  /** live-linted refs → the linter's problem (underlined where typed) */
  invalidRefs?: Record<string, string>;
  onChange: (patch: EditorNodePatch) => void;
  /** structural Save flushes trailing prompt writes before snapshotting */
  registerPendingFlush?: (flush: () => void) => () => void;
}) {
  const { invoke: onBodyChange, flush } = useDebouncedCallback(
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

  if (!contract) {
    return (
      <div className="grid gap-2" aria-hidden>
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-48 w-full rounded-lg" />
      </div>
    );
  }
  const defaults = (contract.config?.defaults ?? {}) as Record<string, unknown>;
  // the effective config the node runs with (the same values the config form
  // edits): the catalog defaults under the instance's overrides
  const effectiveConfig = { ...defaults, ...node.config };
  const configKind = node.catalogKey ?? node.catalogName?.toLowerCase() ?? '';
  const pipelineWatchMode =
    node.isBuiltin && configKind === BUILTIN_CONFIG_KIND.PIPELINE && isPipelineWatchMode(effectiveConfig);
  // the run-data blocks the node's config omits — the Prompt tab marks them
  // on the data blocks it renders (run-data-selection.md §3.5)
  const excludedDataBlocks = excludedDataBlockIdsOf(effectiveConfig);
  const fields = (contract.config?.fields ?? []).filter(f => promptEditorKeys.has(f.key));
  if (!fields.length) {
    return <p className="text-muted-foreground text-[13px]">This node has no prompt.</p>;
  }
  const section: PromptTemplateSection | undefined = node.isBuiltin ? contract.prompt?.[0] : undefined;
  const decisionSource = String(node.config?.source ?? defaults.source ?? '');
  const gatedOff = (key: string) => contract.kind === 'decision' && key === 'question' && decisionSource !== 'agent';

  return (
    <div className="grid gap-4">
      {pipelineWatchMode && (
        <p
          role="note"
          className="rounded-md border border-border bg-muted/40 px-3 py-2 text-[12px] text-muted-foreground m-0"
        >
          Watch Mode is on. Fix prompts are saved for later, but no fix agent will run.
        </p>
      )}
      {fields.map(f => {
        if (gatedOff(f.key)) {
          return (
            <p key={f.key} className="text-[12px] text-muted-foreground m-0">
              The decision&apos;s source is &quot;{decisionSource || 'expression'}&quot;. No agent prompt to
              configure. Switch the source to &quot;agent&quot; in the Config tab.
            </p>
          );
        }
        return (
          <PromptSectionField
            key={`${node.key}:${f.key}`}
            field={f}
            value={node.config?.[f.key]}
            defaultValue={defaults[f.key]}
            section={section}
            varGroups={varGroups}
            invalidRefs={invalidRefs}
            excludedDataBlocks={excludedDataBlocks}
            onBodyChange={(v, extra) => onBodyChange(f.key, v, extra)}
          />
        );
      })}
    </div>
  );
}
