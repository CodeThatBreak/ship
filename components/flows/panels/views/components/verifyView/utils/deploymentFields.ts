/** The deployment card's field derivations: the URL field (live link vs
 *  historical code), the fact rows, the phase/deploying labels. */
import { DATA_LIST_FIELD_TYPE } from '@/components/shared/dataList/constants';
import type { DataListField } from '@/components/shared/dataList/types';
import { SANDBOX_PHASE_LABEL, type SandboxPhase } from '../constants/verify';
import type { DeploymentFacts } from '../types/deployment';
import { clockTimeOf, memoryLabelOf } from './formatVerify';

/** The provisioning sub-phase's display label — null for unknown phases. */
export const phaseLabelOf = (phase: string | null): string | null => {
  if (phase == null) return null;
  if (!(phase in SANDBOX_PHASE_LABEL)) return null;
  return SANDBOX_PHASE_LABEL[phase as SandboxPhase];
};

const liveUrlFieldOf = (url: string): DataListField => ({
  label: 'Running at',
  type: DATA_LIST_FIELD_TYPE.LINK,
  value: url,
  href: url,
  external: true,
  truncate: false,
  copyable: true,
  copyLabel: 'Copy app URL',
  span: 'full',
});

const historicalUrlFieldOf = (url: string): DataListField => ({
  label: 'Ran at',
  type: DATA_LIST_FIELD_TYPE.CODE,
  value: url,
  truncate: false,
  copyable: true,
  copyLabel: 'Copy app URL',
  span: 'full',
});

const urlFieldOf = (facts: DeploymentFacts): DataListField | null => {
  if (facts.url == null) return null;
  if (facts.urlLive) return liveUrlFieldOf(facts.url);
  return historicalUrlFieldOf(facts.url);
};

const startedAtLabelOf = (facts: DeploymentFacts): string | null => {
  if (facts.startedAt == null) return null;
  const clock = clockTimeOf(facts.startedAt);
  if (clock.length > 0) return clock;
  return facts.startedAt;
};

const cpuLabelOf = (cpus: number): string => {
  if (cpus === 1) return '1 CPU';
  return `${cpus} CPUs`;
};

export const deploymentFieldsOf = (facts: DeploymentFacts): DataListField[] => {
  const urlField = urlFieldOf(facts);
  const fields: DataListField[] = [
    { label: 'Image', type: DATA_LIST_FIELD_TYPE.CODE, value: facts.image },
    { label: 'Container', type: DATA_LIST_FIELD_TYPE.CODE, value: facts.container },
    { label: 'CPU allocated', value: cpuLabelOf(facts.cpus) },
    { label: 'Memory allocated', value: memoryLabelOf(facts.memoryMb) },
    {
      label: 'App port (container)',
      value: facts.containerPort != null ? String(facts.containerPort) : null,
    },
    { label: 'Deploy started', value: startedAtLabelOf(facts) },
    { label: 'Start command', type: DATA_LIST_FIELD_TYPE.CODE, value: facts.runCommand, span: 'full' },
  ];
  const errorField: DataListField | null =
    facts.error != null ? { label: 'Sandbox error', value: facts.error, span: 'full' } : null;
  const withError = errorField == null ? fields : [...fields, errorField];
  if (urlField == null) return withError;
  return [urlField, ...withError];
};

/** The deploying button's label across the click latch / phase / stop states. */
export const deployingLabelOf = (args: {
  phaseLabel: string | null;
  deploySubmitted: boolean;
  previewLive: boolean;
}): string => {
  if (args.phaseLabel != null) return `Deploying · ${args.phaseLabel}…`;
  if (args.deploySubmitted) return 'Deploying…';
  if (!args.previewLive) return 'Deploying…';
  return 'Stopping preview…';
};
