'use client';
import { useEffect, useRef, useState } from 'react';
import { Container, Loader2, Rocket, Square } from 'lucide-react';
import { DATA_LIST_FIELD_TYPE } from '@/components/shared/dataList/constants';
import { DataList } from '@/components/shared/dataList/DataList';
import type { DataListField } from '@/components/shared/dataList/types';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SANDBOX_STATUS } from '../constants/sandbox';
import { SANDBOX_PHASE_LABEL, type SandboxPhase } from '../constants/verify';
import { useAnimatedWidth } from '../hooks/useAnimatedWidth';
import type { DeploymentFacts } from '../types/verifyRun';
import { SandboxStatusChip } from './SandboxStatusChip';

/** How long the clicked-Deploy latch holds the spinner when the engine has
 *  not yet signalled provisioning (the sandbox/event polls lag the click by
 *  seconds; without the latch the Deploy button flickers back in between). */
const DEPLOY_SUBMITTED_LATCH_MS = 10_000;

const memoryLabelOf = (memoryMb: number): string =>
  memoryMb >= 1024 && memoryMb % 1024 === 0 ? `${memoryMb / 1024} GB` : `${memoryMb} MB`;

const clockOf = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleTimeString();
};

/** The card's manual-deploy affordance: a preview Deploy whenever no run
 *  owns the sandbox (the engine typed-skips a pre-join preview, node
 *  intact). Null hides the header button (a live preview shows Stop
 *  instead; while deploying it collapses to a spinner). */
export type DeployAction = { label: string; hint: string };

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
  const phaseLabel =
    facts.phase != null && facts.phase in SANDBOX_PHASE_LABEL ? SANDBOX_PHASE_LABEL[facts.phase as SandboxPhase] : null;

  const urlField: DataListField | null =
    facts.url == null
      ? null
      : facts.urlLive
        ? {
            label: 'Running at',
            type: DATA_LIST_FIELD_TYPE.LINK,
            value: facts.url,
            href: facts.url,
            external: true,
            truncate: false,
            copyable: true,
            copyLabel: 'Copy app URL',
            span: 'full',
          }
        : {
            label: 'Ran at',
            type: DATA_LIST_FIELD_TYPE.CODE,
            value: facts.url,
            truncate: false,
            copyable: true,
            copyLabel: 'Copy app URL',
            span: 'full',
          };

  const fields: DataListField[] = [
    ...(urlField != null ? [urlField] : []),
    { label: 'Image', type: DATA_LIST_FIELD_TYPE.CODE, value: facts.image },
    { label: 'Container', type: DATA_LIST_FIELD_TYPE.CODE, value: facts.container },
    { label: 'CPU allocated', value: `${facts.cpus} CPU${facts.cpus === 1 ? '' : 's'}` },
    { label: 'Memory allocated', value: memoryLabelOf(facts.memoryMb) },
    {
      label: 'App port (container)',
      value: facts.containerPort != null ? String(facts.containerPort) : null,
    },
    { label: 'Deploy started', value: facts.startedAt != null ? clockOf(facts.startedAt) : null },
    { label: 'Start command', type: DATA_LIST_FIELD_TYPE.CODE, value: facts.runCommand, span: 'full' },
  ];

  // The click latch: `deployPending` only covers the mutation flight, and
  // the engine's provisioning signal (phase/status) lands seconds later via
  // poll — hold the deploying button from the click until the engine takes
  // over (phase), settles running, or the latch times out (failed deploy:
  // the Deploy button returns rather than spinning forever).
  const [deploySubmitted, setDeploySubmitted] = useState(false);
  const settled = facts.urlLive || (previewLive && phaseLabel == null && status === SANDBOX_STATUS.RUNNING);
  useEffect(() => {
    if (!deploySubmitted) return;
    if (settled) {
      setDeploySubmitted(false);
      return;
    }
    const timer = setTimeout(() => setDeploySubmitted(false), DEPLOY_SUBMITTED_LATCH_MS);
    return () => clearTimeout(timer);
  }, [deploySubmitted, settled]);

  const deploying = phaseLabel != null || deployPending || deploySubmitted;
  const deployingLabel =
    phaseLabel != null
      ? `Deploying · ${phaseLabel}…`
      : deploySubmitted || !previewLive
        ? 'Deploying…'
        : 'Stopping preview…';
  const handleDeploy = () => {
    setDeploySubmitted(true);
    onDeploy();
  };

  // One persistent header button across Deploy / Deploying… / phase /
  // Stop preview states, so its width animates (FLIP) instead of jumping
  // when the label changes.
  const headerButtonRef = useRef<HTMLButtonElement>(null);
  const headerAction = deploying
    ? {
        label: deployingLabel,
        icon: <Loader2 size={13} className="animate-spin" />,
        variant: 'default' as const,
        disabled: true,
        onClick: undefined,
        title: deployingLabel,
      }
    : previewLive
      ? {
          label: 'Stop preview',
          icon: <Square size={12} />,
          variant: 'outline' as const,
          disabled: false,
          onClick: onStopPreview,
          title: 'Preview sandbox — the verification record is unchanged. Stop it when done inspecting.',
        }
      : deployAction != null && !facts.urlLive
        ? {
            label: deployAction.label,
            icon: <Rocket size={13} />,
            variant: 'default' as const,
            disabled: false,
            onClick: handleDeploy,
            title: deployAction.hint,
          }
        : null;
  useAnimatedWidth(headerButtonRef, headerAction?.label ?? '');

  return (
    <Card className="p-3.5 mb-3.5">
      <div className="flex items-center gap-1.5 mb-2.5 text-[11.5px] font-medium text-muted-foreground uppercase tracking-[0.8px]">
        <Container size={12} /> Deployment
        <span className="flex-1" />
        {headerAction != null && (
          <Button
            ref={headerButtonRef}
            size="sm"
            variant={headerAction.variant}
            disabled={headerAction.disabled}
            onClick={headerAction.onClick}
            title={headerAction.title}
            aria-label={deploying ? headerAction.label : undefined}
          >
            {headerAction.icon} {headerAction.label}
          </Button>
        )}
        <SandboxStatusChip status={status} />
      </div>

      <DataList fields={fields} columns={2} />
    </Card>
  );
}
