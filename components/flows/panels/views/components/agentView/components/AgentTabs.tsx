'use client';

import { Sparkles } from 'lucide-react';
import { EmptyHint } from '@/components/shared/EmptyHint';
import { ControlledTabs } from '@/components/shared/ControlledTabs';
import { TabsContent } from '@/components/ui/tabs';
import type { Node } from '@/types/flow';
import { AGENT_VIEW_TAB } from '../constants/tabs';
import { PANEL_TABS_LIST_CLASS } from '../../../../constants/tabs';
import type { AgentViewModel } from '../hooks/useAgentView';
import { kindTabLabel } from '../utils/tabLabels';
import { tabIcon } from '../utils/tabIcons';
import { GenericArtifact } from '../../../../artifacts/components/GenericArtifact';
import { rendererForKind } from '../../../../artifacts/artifactRenderers';
import type { ActionPayload } from '../../../../context';
import AgentOutput from './AgentOutput';

/** The single line-variant tab strip: output, then one tab per other artifact
 *  kind the node actually carries — no vertical stack. */
export default function AgentTabs({
  node,
  action,
  model,
}: {
  node: Node;
  action: (a: string, b?: ActionPayload) => void;
  model: AgentViewModel;
}) {
  const emptyOutput = model.showEmptyOutput ? <EmptyHint icon={Sparkles}>No output yet.</EmptyHint> : null;
  const OutputIcon = tabIcon(AGENT_VIEW_TAB.OUTPUT);
  const tabs = [
    { value: AGENT_VIEW_TAB.OUTPUT, label: 'Output', icon: OutputIcon },
    ...model.otherKinds.map(kind => ({
      value: kind,
      label: kindTabLabel(kind),
      icon: tabIcon(kind),
    })),
  ];

  if (!model.hasTabs) return emptyOutput;

  return (
    <ControlledTabs
      items={tabs}
      value={model.activeTab}
      onValueChange={model.onTabChange}
      ariaLabel="Agent views"
      variant="line"
      className="gap-0"
      listClassName={PANEL_TABS_LIST_CLASS}
      hideList={tabs.length <= 1}
    >
      <TabsContent value={AGENT_VIEW_TAB.OUTPUT} className="px-5 pt-4 pb-4">
        {model.current ? (
          <AgentOutput
            outputKind={model.outputKind}
            outputArts={model.outputArts}
            current={model.current}
            onSelectOutput={model.onSelectOutput}
          />
        ) : (
          emptyOutput
        )}
      </TabsContent>
      {model.otherKinds.map(kind => (
        <TabsContent key={kind} value={kind} className="px-5 pt-4 pb-4">
          <GenericArtifact
            node={node}
            kind={kind}
            empty={`No ${kindTabLabel(kind)} artifact yet.`}
            renderer={rendererForKind(kind)}
            action={action}
          />
        </TabsContent>
      ))}
    </ControlledTabs>
  );
}
