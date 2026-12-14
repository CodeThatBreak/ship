import 'server-only';

import type { PrismaClient } from '@prisma/client';
import { db } from '../db/app';
import { Database } from '../db/database';
import { EventStore, MessageStore, RepoStore, SettingsStore } from '../db/stores/storeExports';
import { NodeSupport } from '../engine/nodes/shared/nodeSupport';
import { NodeStore } from '../engine/runtime/nodeStore';
import { NodeAttemptRegistry } from '../engine/runtime/nodeAttemptRegistry';
import { ContractPipeline } from '../engine/runtime/contractPipeline';
import { TransitionAuthority } from '../engine/runtime/transitions/nodeTransitions';
import { TransitionEvents } from '../engine/runtime/transitions/transitionEvents';
import { FlowLifecycleAuthority } from '../engine/runtime/flowLifecycle/flowLifecycleAuthority';
import { TriggerGateway } from '../engine/runtime/triggers/triggerGateway';
import { ToolRegistry } from '../engine/agentTools/toolRegistry';
import { ReadFlowStateTool } from '../engine/agentTools/tools/readFlowStateTool';
import { ClaimChecklistProgressTool } from '../engine/agentTools/tools/claimChecklistProgressTool';
import { ReportFailureTool } from '../engine/agentTools/tools/reportFailureTool';
import { CreateChangeRequestTool } from '../engine/agentTools/tools/createChangeRequestTool';
import { SandboxExecTool } from '../engine/agentTools/tools/sandboxExecTool';
import { SandboxLogsTool } from '../engine/agentTools/tools/sandboxLogsTool';
import { SandboxHttpTool } from '../engine/agentTools/tools/sandboxHttpTool';
import { AgentToolService } from '../engine/agentTools/agentToolService';
import { SandboxManager } from '../engine/runtime/sandboxes/sandboxManager';
import { FactStore } from '../engine/facts/factStore';
import { branchStore } from '../engine/nodes/kinds/build/branchStore';
import { planSteps } from '../engine/runtime/planStepStore';

/**
 * Composition root (decision Q9 — lands incrementally through step 09).
 *
 * Request-scoped, cheap, stateless: every service is constructor-injected
 * here, holding only its dependencies — all truth lives in Postgres
 * (Invariant 2), so two instances can never disagree. Routes, loaders and
 * server components migrate to `createContainer(prisma)` as their step
 * touches them.
 *
 * The DB client is the ONLY singleton (`lib/db/prismaClient.ts`).
 */
export const createContainer = (prisma: PrismaClient) => {
  // One `Database` facade per container: it owns the stores that need
  // constructor-injected collaborators beyond the client itself
  // (GitLab/Jira instance stores take the sealed-secret store). The
  // remaining stores are stateless over the facade and constructed here.
  const database = new Database(prisma);
  return {
    stores: {
      events: new EventStore(database),
      gitlabInstances: database.gitlabInstances,
      jiraInstances: database.jiraInstances,
      messages: new MessageStore(database),
      repos: new RepoStore(database),
      settings: new SettingsStore(database),
    },
    prisma,
    database,
    engine: engineParts,
  };
};

export type Container = ReturnType<typeof createContainer>;

/** The engine-cluster parts (step 02+): the transition authority's collaborators. */
export interface EngineParts {
  nodeSupport: NodeSupport;
  nodeStore: NodeStore;
  attemptRegistry: NodeAttemptRegistry;
  contracts: ContractPipeline;
  transitions: TransitionAuthority;
  /** the flow-status CAS authority (flow-lifecycle plan §1.1): completion +
   *  re-open; the transition authority's re-open door rides it (INV-F3) */
  lifecycle: FlowLifecycleAuthority;
  events: TransitionEvents;
  /** the trigger claim door (step 06, Invariant 11) */
  triggers: TriggerGateway;
  /** the agent self-repair surface (step 08, Invariant 10) */
  agentTools: AgentToolService;
  /** the tool registry behind `agentTools` (exposed for tests) */
  agentToolRegistry: ToolRegistry;
  /** the sandbox_exec tool behind `agentTools` (exposed for tests) */
  sandboxExecTool: SandboxExecTool;
  /** the sandbox_logs tool behind `agentTools` (exposed for tests) */
  sandboxLogsTool: SandboxLogsTool;
  /** the sandbox_http tool behind `agentTools` (exposed for tests) */
  sandboxHttpTool: SandboxHttpTool;
  /** the node ↔ sandbox facade — the UI's sandbox reads (log drawer) resolve
   *  through the same instance the tools use */
  sandboxManager: SandboxManager;
  /** the typed fact vocabulary (task 06, design §4.1): persists facts into
   *  the existing homes and resolves fact lookups */
  facts: FactStore;
}

/**
 * The engine wiring (step 02, decision Q9): one place constructs
 * `NodeSupport`, `NodeStore`, `NodeAttemptRegistry` and the
 * `TransitionAuthority` — the former module/process singletons become
 * constructor-injected from here.
 *
 * The shared `engineParts` instance is deliberately NOT process-pinned:
 * every part is stateless or DB-fenced, so per-module-graph copies cannot
 * disagree (the authority's writes are conditional UPDATEs against the same
 * rows). The one in-memory map — the attempt registry — no longer carries
 * a liveness role (step 03 replaced it with durable leases); it is a
 * per-process cache of currently-held attempt tokens only. Modules not yet
 * container-owned (node-kind helpers) import `engineParts` until their step
 * rewires them.
 */
export const createEngineParts = (): EngineParts => {
  const nodeStore = new NodeStore();
  const attemptRegistry = new NodeAttemptRegistry();
  const events = new TransitionEvents();
  const contracts = new ContractPipeline();
  // the flow-status authority (flow-lifecycle plan §1.1) is built BEFORE the
  // transition authority — the choke point re-opens through it (INV-F3).
  // T07: its conditional pending fence reads join satisfaction through the
  // engine — a call-time import, same anti-cycle reason as the approval
  // policy below (the flowEngine singleton is built over these parts).
  const lifecycle = new FlowLifecycleAuthority(db, {
    hasStartablePendingNode: async flowId => {
      const { flowEngine } = await import('../engine/flowEngine');
      return flowEngine.hasStartablePendingNode(flowId);
    },
  });
  const transitions = new TransitionAuthority(attemptRegistry, events, contracts, lifecycle);
  // the central approval gate (node-trigger-approval-split-plan §3.1): every
  // node outcome consults it. Both dependencies are call-time imports — the
  // policy's graph read would cycle the boot graph as a static import (the
  // CreateChangeRequestTool precedent).
  const approvalPolicy: import('../engine/runtime/triggers/nodeApprovalPolicy').NodeApprovalPolicy = {
    requiresApproval: async (flowId, nodeKey) => {
      const { GraphNodeApprovalPolicy } = await import('../engine/runtime/triggers/graphNodeApprovalPolicy');
      const { templateStore } = await import('../engine/templates/templateStore');
      return new GraphNodeApprovalPolicy({ graphForFlow: id => templateStore.graphForFlow(id) }).requiresApproval(
        flowId,
        nodeKey
      );
    },
  };
  const nodeSupport = new NodeSupport(transitions, approvalPolicy);
  const triggers = new TriggerGateway(transitions, events);
  // step 08 (Invariant 10): the agent self-repair surface — built-in tool
  // executors registered here; per-kind capability lives on the defs.
  const agentToolRegistry = new ToolRegistry();
  agentToolRegistry.register(new ReadFlowStateTool(nodeStore, planSteps, nodeSupport));
  agentToolRegistry.register(new ClaimChecklistProgressTool(planSteps, db));
  agentToolRegistry.register(new ReportFailureTool(transitions, db));
  // task 13 (C4): the agent's create-MR tool runs the SAME verb the
  // declarative effects dispatch — the verb-run seam is injected with a
  // call-time import because verbWiring's module init dereferences the
  // engine pins (a static import here would cycle the boot graph)
  agentToolRegistry.register(
    new CreateChangeRequestTool(async (verb, ctx) => {
      const { verbRegistry } = await import('../engine/runtime/effects/verbs/verbWiring');
      return verbRegistry.run(verb, ctx);
    })
  );
  // verify-sandbox-node plan Task 3.3: the sandbox trio — a FRESH manager is
  // constructed here (not the sandboxRuntime pin) so every engineParts build —
  // including each test's — gets its own instance; the manager is stateless
  // (all truth lives in the `sandboxes` rows), so copies cannot disagree
  const sandboxManager = new SandboxManager();
  const sandboxExecTool = new SandboxExecTool(sandboxManager);
  const sandboxLogsTool = new SandboxLogsTool(sandboxManager);
  const sandboxHttpTool = new SandboxHttpTool(sandboxManager);
  agentToolRegistry.register(sandboxExecTool);
  agentToolRegistry.register(sandboxLogsTool);
  agentToolRegistry.register(sandboxHttpTool);
  const agentTools = new AgentToolService(nodeSupport, transitions, agentToolRegistry);
  // task 06 (design §4.1): the fact vocabulary over the existing homes —
  // branch rows, diff artifacts, flow MR columns
  const facts = new FactStore(nodeSupport, branchStore);
  return {
    nodeSupport,
    nodeStore,
    attemptRegistry,
    contracts,
    transitions,
    lifecycle,
    events,
    triggers,
    agentTools,
    agentToolRegistry,
    sandboxExecTool,
    sandboxLogsTool,
    sandboxHttpTool,
    sandboxManager,
    facts,
  };
};

export const engineParts = createEngineParts();

/**
 * The shared `NodeSupport` instance — node-kind helpers import it directly
 * until their step threads construction through the container (steps 05+).
 */
export const nodeSupport = engineParts.nodeSupport;
