/** The deployment card's facts: the allocated sandbox resolved
 *  snapshot-first (the row's persisted spec + live status — the truth once a
 *  row exists), then the run's lifecycle facts (which survive the snapshot
 *  poll being off and outlive teardown), then the node's configured facts +
 *  the engine's default limits (the pre-deploy "will deploy as" values). */
import type { Node } from '@/types/flow';
import { SANDBOX_CPUS_DEFAULT, SANDBOX_MEMORY_MB_DEFAULT, SANDBOX_STATUS } from '../constants/sandbox';
import { DEFAULT_RUN_COMMAND } from '../constants/verify';
import type { DeploymentFacts, SandboxDeploymentSource } from '../types/deployment';
import type { SandboxFacts } from '../types/verifyRun';
import { configRecordOf, numberOrNull, stringOf } from './eventValues';

const deployedOf = (facts: SandboxFacts, sandbox: SandboxDeploymentSource | null): boolean => {
  if (sandbox != null && sandbox.status != null) return true;
  if (facts.provisionedAt != null) return true;
  return facts.baseUrl != null;
};

const urlOf = (facts: SandboxFacts, sandbox: SandboxDeploymentSource | null, node: Node): string | null => {
  if (sandbox?.baseUrl != null) return sandbox.baseUrl;
  if (facts.baseUrl != null) return facts.baseUrl;
  if (node.output != null && typeof node.output.baseUrl === 'string') return node.output.baseUrl;
  return null;
};

const imageOf = (facts: SandboxFacts, sandbox: SandboxDeploymentSource | null, cfg: Record<string, unknown>) => {
  if (sandbox?.spec?.image != null) return sandbox.spec.image;
  if (facts.image != null) return facts.image;
  return stringOf(cfg.image);
};

const containerOf = (facts: SandboxFacts, sandbox: SandboxDeploymentSource | null) => {
  if (sandbox?.containerName != null) return sandbox.containerName;
  return facts.container;
};

const containerPortOf = (sandbox: SandboxDeploymentSource | null, cfg: Record<string, unknown>) => {
  if (sandbox?.spec?.containerPort != null) return sandbox.spec.containerPort;
  return numberOrNull(cfg.app_port);
};

const runCommandOf = (cfg: Record<string, unknown>): string => stringOf(cfg.run_command) ?? DEFAULT_RUN_COMMAND;

const startedAtOf = (facts: SandboxFacts, sandbox: SandboxDeploymentSource | null) => {
  if (sandbox?.provisionStartedAt != null) return sandbox.provisionStartedAt;
  return facts.provisionedAt;
};

export const deploymentFactsOf = (args: {
  node: Node;
  facts: SandboxFacts;
  sandbox: SandboxDeploymentSource | null;
}): DeploymentFacts => {
  const { node, facts, sandbox } = args;
  const cfg = configRecordOf(node);
  return {
    deployed: deployedOf(facts, sandbox),
    // reachable only while the row says the app answered healthy — after
    // teardown the URL is history (the output's `baseUrl` at verify time)
    urlLive: sandbox?.status === SANDBOX_STATUS.RUNNING && sandbox.baseUrl != null,
    url: urlOf(facts, sandbox, node),
    image: imageOf(facts, sandbox, cfg),
    container: containerOf(facts, sandbox),
    containerPort: containerPortOf(sandbox, cfg),
    cpus: sandbox?.spec?.cpus ?? SANDBOX_CPUS_DEFAULT,
    memoryMb: sandbox?.spec?.memoryMb ?? SANDBOX_MEMORY_MB_DEFAULT,
    runCommand: runCommandOf(cfg),
    phase: sandbox?.phase ?? null,
    startedAt: startedAtOf(facts, sandbox),
    error: sandbox?.error ?? null,
  };
};
