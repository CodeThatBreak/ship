'use client';
import { Container } from 'lucide-react';
import { DataList } from '@/components/shared/dataList/DataList';
import { Card } from '@/components/ui/card';
import { SANDBOX_STATUS } from '../../constants/sandbox';
import { useDeployLatch } from '../../hooks/useDeployLatch';
import type { DeployAction, DeploymentFacts } from '../../types/deployment';
import { deployingLabelOf, deploymentFieldsOf, phaseLabelOf } from '../../utils/deploymentFields';
import { DeploymentHeaderButton } from './DeploymentHeaderButton';
import { SandboxStatusChip } from '../SandboxStatusChip';

export type { DeployAction };

/** The deployment card: what deploying will run — and, once running, the
 *  live app URL (open it to verify the app yourself), the container, and the
 *  allocated CPU/memory limits. Before deploy the facts are the node's
 *  configured image/port/command plus the engine's default limits; after
 *  deploy the sandbox row's persisted spec snapshot replaces them; after
 *  teardown the URL reads as history. */
export function VerifyDeployment({
  facts,
  status,
  deployAction,
  previewLive,
  deployPending,
  onDeploy,
  onStopPreview,
}: {
  facts: DeploymentFacts;
  /** the sandbox row's live status (null = no row yet) */
  status: string | null;
  deployAction: DeployAction | null;
  /** a preview sandbox is provisioning/running beside a non-running node */
  previewLive: boolean;
  deployPending: boolean;
  onDeploy: () => void;
  onStopPreview: () => void;
}) {
  const phaseLabel = phaseLabelOf(facts.phase);
  const settled = facts.urlLive || (previewLive && phaseLabel == null && status === SANDBOX_STATUS.RUNNING);
  const { deploySubmitted, handleDeploy } = useDeployLatch({ settled, onDeploy });
  const deploying = phaseLabel != null || deployPending || deploySubmitted;

  return (
    <Card className="p-3.5 mb-3.5">
      <div className="flex items-center gap-1.5 mb-2.5 text-[11.5px] font-medium text-muted-foreground uppercase tracking-[0.8px]">
        <Container size={12} /> Deployment
        <span className="flex-1" />
        <DeploymentHeaderButton
          deploying={deploying}
          deployingLabel={deployingLabelOf({ phaseLabel, deploySubmitted, previewLive })}
          previewLive={previewLive}
          deployAction={deployAction}
          urlLive={facts.urlLive}
          onDeploy={handleDeploy}
          onStopPreview={onStopPreview}
        />
        <SandboxStatusChip status={status} />
      </div>

      <DataList fields={deploymentFieldsOf(facts)} columns={2} />
    </Card>
  );
}
