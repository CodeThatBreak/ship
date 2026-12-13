'use client';
import { Container, Rocket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CodeBlockCopyButton } from '@/components/ui/code-block';
import { SANDBOX_PHASE_LABEL, type SandboxPhase } from '../constants/verify';
import type { DeploymentFacts } from '../types/verifyRun';
import { SandboxStatusChip } from './SandboxStatusChip';

/** One label/value fact in the deployment grid. */
const Fact = ({ label, value, mono = true }: { label: string; value: string | null; mono?: boolean }) => {
  if (value == null) return null;
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className={`m-0 truncate text-[12.5px] text-foreground/90 ${mono ? 'font-mono' : ''}`} title={value}>
        {value}
      </dd>
    </div>
  );
};

const memoryLabelOf = (memoryMb: number): string =>
  memoryMb >= 1024 && memoryMb % 1024 === 0 ? `${memoryMb / 1024} GB` : `${memoryMb} MB`;

const clockOf = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleTimeString();
};

/** The deployment card: what deploying will run — and, once running, the
 *  live app URL (open it to verify the app yourself), the container, and the
 *  allocated CPU/memory limits. Before deploy the facts are the node's
 *  configured image/port/command plus the engine's default limits; after
 *  deploy the sandbox row's persisted spec snapshot replaces them; after
 *  teardown the URL reads as history. The Deploy action shows while the
 *  node is pending and undeployed (any trigger — manual nodes need it, auto
 *  nodes gain an explicit start-now affordance; the engine typed-skips a
 *  start whose upstream joins have not finished, leaving the node intact). */
export function VerifyDeployment({
  facts,
  status,
  deployable,
  deployPending,
  onDeploy,
}: {
  facts: DeploymentFacts;
  /** the sandbox row's live status (null = no row yet) */
  status: string | null;
  /** the node is pending and not yet deployed — manual start is available
   *  (the engine rejects a pre-join start with a typed skip, node untouched) */
  deployable: boolean;
  deployPending: boolean;
  onDeploy: () => void;
}) {
  const phaseLabel =
    facts.phase != null && facts.phase in SANDBOX_PHASE_LABEL ? SANDBOX_PHASE_LABEL[facts.phase as SandboxPhase] : null;

  return (
    <Card className="p-3.5 mb-3.5">
      <div className="flex items-center gap-1.5 mb-2.5 text-[11.5px] font-medium text-muted-foreground uppercase tracking-[0.8px]">
        <Container size={12} /> Deployment
        <span className="flex-1" />
        <SandboxStatusChip status={status} />
      </div>

      {facts.url != null && (
        <div className="mb-3">
          <p className="text-[11px] text-muted-foreground m-0 mb-0.5">
            {facts.urlLive ? 'Live at — open it to verify the app yourself' : 'Ran at'}
          </p>
          <p className="flex items-start gap-1 m-0">
            {facts.urlLive ? (
              <a
                href={facts.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 break-all font-mono text-[12.5px] text-info hover:underline"
              >
                {facts.url}
              </a>
            ) : (
              <span className="min-w-0 break-all font-mono text-[12.5px] text-foreground/85">{facts.url}</span>
            )}
            <CodeBlockCopyButton value={facts.url} aria-label="Copy app URL" className="shrink-0" />
          </p>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 m-0">
        <Fact label="Image" value={facts.image} />
        <Fact label="Container" value={facts.container} />
        <Fact label="CPU allocated" value={`${facts.cpus} CPU${facts.cpus === 1 ? '' : 's'}`} />
        <Fact label="Memory allocated" value={memoryLabelOf(facts.memoryMb)} />
        <Fact label="App port (container)" value={facts.containerPort != null ? String(facts.containerPort) : null} />
        <Fact label="Deploy started" value={facts.startedAt != null ? clockOf(facts.startedAt) : null} />
        <Fact label="Start command" value={facts.runCommand} />
      </dl>

      {phaseLabel != null && <p className="mt-2.5 mb-0 text-[11.5px] text-info m-0">Deploying · {phaseLabel}…</p>}

      {deployable && !facts.deployed && (
        <div className="mt-3 pt-3 border-t border-border/60 flex items-center gap-2">
          <Button size="sm" disabled={deployPending} onClick={onDeploy}>
            <Rocket size={13} /> Deploy
          </Button>
          <span className="text-[11.5px] text-muted-foreground">
            Starts the Docker sandbox now; the app URL appears here while it runs.
          </span>
        </div>
      )}
    </Card>
  );
}
