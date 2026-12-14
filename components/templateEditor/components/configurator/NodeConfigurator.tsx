'use client';
import { useCallback, useMemo } from 'react';
import { cn } from '@/lib/utils';
import { ControlledTabs } from '@/components/shared/ControlledTabs';
import { ScrollArea } from '../../../ui/scroll-area';
import { TabsContent } from '../../../ui/tabs';
import type { EditorNode, EditorNodePatch } from '../../types';
import { NEXT_EDGE_KIND, useUpstreamGroups, type IncomingLink } from './hooks/useUpstreamGroups';
import { useNodeContractView } from './hooks/useNodeContractView';
import { CONFIGURATOR_TAB, TAB_LABELS, useConfiguratorTabs } from './hooks/useConfiguratorTabs';
import { buildVarGroups } from '../../variables/groupBuilders';
import { InputsTab } from './components/InputsTab';
import { PromptTab } from './components/PromptTab';
import { VerificationTab } from './components/VerificationTab';
import { TriggerTab } from './components/TriggerTab';
import { ConfigTab } from './components/ConfigTab';
import { StartContractEditor } from './components/contract/components/StartContractEditor';
import { ContractView } from './components/contract/ContractView';
import { ConfiguratorNotices } from './components/ConfiguratorNotices';

export type { IncomingLink, UpstreamGroup } from './hooks/useUpstreamGroups';

/**
 * Shared node configuration body. Prompt-carrying nodes open on Prompt;
 * other nodes open on Settings. Run, Inputs, and Data contract remain
 * available without adding controls to the primary editing path.
 */
export function NodeConfiguratorBody({
  node,
  onChange,
  incoming,
  locked,
  taskFields,
  triggerFields,
  invalidRefs,
  templateId,
  problems,
  registerPendingFlush,
  readOnly = false,
}: {
  node: EditorNode;
  onChange: (patch: EditorNodePatch) => void;
  /** Incoming edges + sources (visual builder) — drives the variable groups
   *  (the connected upstream nodes' published outputs). */
  incoming?: IncomingLink[];
  /** Node has no edges at all — shows a connect hint above the form; the
   *  prompt/knobs stay editable (task context variables remain available). */
  locked?: boolean;
  /** The template's declared task type's contextFields (Phase 3) — the
   *  {{task.*}} vocabulary offered on EVERY node (base context, no wiring). */
  taskFields?: { key: string; label: string; type: string; required?: boolean }[];
  /** The template's start node's contract fields (Phase 3) — the
   *  {{trigger.payload.*}} vocabulary (what the flow starts with). */
  triggerFields?: { key: string; label?: string; type?: string }[];
  /** Live-linted refs for THIS node (Phase 3): ref → the linter's problem.
   *  The prompt editor underlines the invalid ones where they're typed. */
  invalidRefs?: Record<string, string>;
  /** The owning template's id (Phase 5) — powers the expression editors'
   *  live preview (the value evaluated against the most recent run). */
  templateId?: string;
  /** The static linter's problems for THIS node (Phase 5) — shown as a list
   *  above the tabs (the prompt fields underline their refs inline too). */
  problems?: string[];
  registerPendingFlush?: (flush: () => void) => () => void;
  /** Built-in templates: configurator fields are view-only (CR-134). */
  readOnly?: boolean;
}) {
  const emitChange = useCallback(
    (patch: EditorNodePatch) => {
      if (readOnly) return;
      onChange(patch);
    },
    [readOnly, onChange]
  );
  const { contractQuery, contract } = useNodeContractView(node);

  // the upstream variables (friendly names, grouped by source node) — shared
  // by the Inputs tab (the mapping rows' source picker), the Config tab (the
  // per-field Variables picker) and the Contract tab (inherited input)
  const groups = useUpstreamGroups(incoming);
  // the next-edge parents' vocabulary as plain sources — only `next` edges
  // inherit (loop edges re-trigger, they publish nothing into the input)
  const upstreamSources = useMemo(
    () =>
      groups
        .filter(g => g.edge.kind === NEXT_EDGE_KIND)
        .map(g => ({
          key: g.source.key,
          label: g.label,
          fields: g.fields.map(f => ({ name: f.name, type: f.type })),
        })),
    [groups]
  );
  // the full picker vocabulary (Phase 3 + 4): my inputs (the inherited merge
  // overlaid with the node's inputMap) → task context → upstream nodes →
  // trigger payload — one shape for every variable surface
  const varGroups = useMemo(
    () =>
      buildVarGroups({
        taskFields: taskFields ?? [],
        triggerFields: triggerFields ?? [],
        upstream: upstreamSources,
        inputMap: (node?.inputMap ?? {}) as Record<string, unknown>,
      }),
    [upstreamSources, taskFields, triggerFields, node?.inputMap]
  );
  // only `next` edges inherit — the isolation hint keys on them
  const hasUpstream = groups.some(g => g.edge.kind === NEXT_EDGE_KIND);

  const { tab, setTab, tabs } = useConfiguratorTabs({ node, contract });
  const tabItems = tabs.map(value => ({
    value,
    label: TAB_LABELS[value],
  }));

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <ConfiguratorNotices
        locked={Boolean(locked)}
        problems={problems}
        contractError={contractQuery.isError}
        onRetryContract={() => void contractQuery.refetch()}
      />
      {/* tabs */}
      <ControlledTabs
        items={tabItems}
        value={tab}
        onValueChange={setTab}
        ariaLabel="Node configuration sections"
        variant="line"
        className="flex flex-col min-h-0 flex-1 gap-0"
        listClassName="h-10 w-full justify-start overflow-x-auto rounded-none border-b border-border bg-popover [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        triggerClassName="h-full flex-none rounded-none px-2.5 py-2 text-[12px] font-medium text-muted-foreground sm:px-3 sm:text-[12.5px]"
      >
        <ScrollArea className="flex-1">
          <fieldset
            disabled={readOnly}
            className={cn(
              'min-w-0 border-0 p-0 m-0 px-5 pb-8 disabled:opacity-100',
              tab === CONFIGURATOR_TAB.CONFIG ? 'pt-0' : 'pt-5'
            )}
          >
            <TabsContent value={CONFIGURATOR_TAB.TRIGGER}>
              <TriggerTab node={node} onChange={emitChange} />
            </TabsContent>
            <TabsContent value={CONFIGURATOR_TAB.INPUTS}>
              <InputsTab
                key={node.key}
                node={node}
                upstream={upstreamSources}
                taskFields={taskFields}
                triggerFields={triggerFields}
                templateId={templateId}
                onChange={emitChange}
              />
            </TabsContent>
            <TabsContent value={CONFIGURATOR_TAB.PROMPT}>
              <PromptTab
                node={node}
                contract={contract}
                varGroups={varGroups}
                invalidRefs={invalidRefs}
                onChange={emitChange}
                registerPendingFlush={registerPendingFlush}
              />
            </TabsContent>
            <TabsContent value={CONFIGURATOR_TAB.VERIFICATION}>
              <VerificationTab
                node={node}
                contract={contract}
                varGroups={varGroups}
                invalidRefs={invalidRefs}
                templateId={templateId}
                onChange={emitChange}
                registerPendingFlush={registerPendingFlush}
              />
            </TabsContent>
            <TabsContent value={CONFIGURATOR_TAB.CONFIG}>
              <ConfigTab
                node={node}
                onChange={emitChange}
                contract={contract}
                varGroups={varGroups}
                hasUpstream={hasUpstream}
                invalidRefs={invalidRefs}
                templateId={templateId}
              />
            </TabsContent>
            <TabsContent value={CONFIGURATOR_TAB.OUTPUT}>
              <StartContractEditor key={node.key} node={node} onChange={emitChange} />
            </TabsContent>
            <TabsContent value={CONFIGURATOR_TAB.CONTRACT}>
              <ContractView contract={contract} node={node} groups={groups} />
            </TabsContent>
          </fieldset>
        </ScrollArea>
      </ControlledTabs>
    </div>
  );
}
