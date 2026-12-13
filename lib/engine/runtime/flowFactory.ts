import 'server-only';

import { db } from '../../db/app';
import { LARGE_TRANSACTION_BUDGET } from '../../db/constants/dbTimeouts';
import { Prisma } from '@prisma/client';
import { Task } from '../../db/rows';
import { NotFoundError, ValidationError } from '../../errors';
import { NODE_STATUS } from '../constants/nodeStatus';
import { FLOW_STATUS } from '@/constants/flow';
import { nodeRegistry } from '../nodes/registry';
import { hasAutoEntryPosition } from './flowFactory/utils/entryPositionStart';
import { worktreeManager } from './worktreeLifecycle';
import { sandboxManager } from './sandboxes/sandboxRuntime';
import { deleteFlowChildRows } from './flowFactory/utils/flowChildDeletes';
import { parseRow } from '@/lib/db/ormRowHelpers';
import type { NodeStore } from './nodeStore';
import type { RemovalTarget } from './worktreeLifecycle/types/removalTarget';
import {
  InvalidStartContractError,
  parseStartContract,
  validateAgainstContract,
} from '@/modules/startContract/utils';
import { NO_TASK_TYPE, SDLC_TEMPLATE_ID, templateStore } from '../templates/templateStore';
import type { FlowFactoryHost } from './flowEngineHost';
import { resolveRunMode } from '../utils/runMode';
import type { CreateFlowOptions } from './types/flowFactory';
import { moduleLogger } from '../../logging/logger';

const logger = moduleLogger('flow-factory');

/** Flow creation and template-triggered starts. */
export class FlowFactory {
  private static readonly REPO_DELIVERY_KEY = 'repo';
  private static readonly EXEC_MODE_DELIVERY_KEY = 'execution_mode';
  private static readonly EXEC_MODE_DELIVERY_ALIAS = 'harness';
  private static readonly EXEC_MODE_VALUES = ['local', 'cloud'] as const;

  constructor(
    private readonly host: FlowFactoryHost,
    private readonly nodeStore: NodeStore
  ) {}

  /** Delete a flow tree: cancel active nodes, journal + background-drop the worktrees, delete the child tables in FK-safe order. */
  async deleteFlow(id: string): Promise<void> {
    const flow = await db.prisma.flow.findUnique({ where: { id }, select: { id: true } });
    if (!flow) throw new NotFoundError('flow', id);
    const ids = [id];
    for (const fid of ids) {
      const active = await db.prisma.node.findMany({
        where: { flowId: fid, status: { in: [NODE_STATUS.RUNNING, NODE_STATUS.WAITING] } },
        select: { nodeKey: true },
      });
      for (const n of active) {
        await this.cancelNodeOf(fid, n.nodeKey);
      }
    }
    // journal the worktree removals BEFORE the rows die: the binding lives on
    // the flow row, and the durable record is what the background removal (and
    // the startup sweep, on a crash) executes against
    const removalTargets: RemovalTarget[] = [];
    for (const fid of ids) {
      const target = await worktreeManager.journalFlowWorktreeRemoval(fid, { reason: 'flow deleted' });
      if (target) removalTargets.push(target);
      // sandbox containers die with the flow: destroyed here, before the
      // rows die (the destroy paths resolve the flow's stale rows)
      await sandboxManager.destroyFlowSandboxes(fid, { reason: 'flow deleted' });
    }
    // durable waits die with the rows: cancelNode moved every running/waiting
    // node out of `waiting` (clearing wait_until), and the child-table delete
    // below removes the node rows entirely
    await db.transaction(
      async tx => {
        for (const fid of ids) {
          await deleteFlowChildRows(tx, fid);
        }
        await tx.flow.deleteMany({ where: { id: { in: ids } } });
      },
      undefined,
      LARGE_TRANSACTION_BUDGET
    );
    // post-commit, detached: git deleting a full checkout can take minutes —
    // the response does not wait for it; the journaled records keep it
    // crash-safe (the startup sweep resumes any survivor)
    worktreeManager.runJournaledRemovals(removalTargets);
  }

  private cancelNodeOf(flowId: string, nodeKey: string): Promise<void> {
    return this.host.cancelNode(flowId, nodeKey);
  }

  /**
   * Create a flow from a template: the flow row, the node snapshots and the
   * graph snapshot in one transaction, then the start decision — an
   * `autoStart` delivery (webhook/schedule) always runs the walk; otherwise
   * the walk runs only when an ENTRY-position node (no incoming `next`
   * edges) is auto or debounced-comments (pipeline-external-watch.md J1; the
   * resolve listener's UI-create half, resolve-external-branch.md B1) —
   * all-manual entry templates wait for the user.
   */
  async create(
    taskId: string,
    repoUrl: string,
    name?: string,
    opts: CreateFlowOptions = {},
    tx?: Prisma.TransactionClient
  ): Promise<string> {
    const taskRow = await db.prisma.task.findUnique({ where: { id: taskId } });
    if (!taskRow) throw new NotFoundError('task', taskId);
    const task = parseRow(Task, taskRow, `task ${taskId}`);
    const repo = opts.repoId ? await db.repoById(opts.repoId) : undefined;
    if (repo) repoUrl = repo.cloudUrl;
    const executionMode = opts.executionMode != null ? resolveRunMode(opts.executionMode) : 'cloud';
    if (executionMode === 'local' && !repo?.localPath) {
      throw new ValidationError('Local mode requires a repo registered on the Settings page with a local path.');
    }
    const templateId = opts.templateId ?? SDLC_TEMPLATE_ID;
    const graph = await templateStore.graph(templateId);
    if (!graph) throw new NotFoundError('flow template', templateId);
    const declaredType = typeof graph.flowTrigger.taskType === 'string' ? graph.flowTrigger.taskType : null;
    if (declaredType && task.type !== declaredType) {
      throw new ValidationError(
        `task ${task.key} is a "${task.type}" task but template "${(await templateStore.flowTemplate(templateId))?.name ?? templateId}" ` +
          `declares "${declaredType}" task context. Pick a ${declaredType} task or change the template's task type`
      );
    }

    const id = db.uid('flow_');
    const ts = db.now();
    await db.transaction(async exec => {
      await exec.flow.create({
        data: {
          id,
          taskId,
          name: name ?? `${task.key} flow`,
          status: FLOW_STATUS.ACTIVE,
          repoUrl,
          repoId: repo?.id ?? null,
          executionMode,
          templateId: graph.templateId,
          triggerPayload: opts.triggerPayload != null ? (opts.triggerPayload as never) : Prisma.DbNull,
          createdAt: new Date(ts),
          updatedAt: new Date(ts),
        },
      });
      await this.nodeStore.insertSnapshots(id, graph, { provisionWebhookHooks: true, ts }, exec);
      await templateStore.persistFlowGraphSnapshot(id, graph, exec);
    }, tx, LARGE_TRANSACTION_BUDGET);
    if (opts.autoStart) {
      this.dispatchStart(id);
    } else if (hasAutoEntryPosition(graph)) {
      // entry-position auto-start (pipeline-external-watch.md J1; the
      // resolve listener's UI-create half, resolve-external-branch.md B1):
      // a template whose entry nodes are auto or debounced-comments starts
      // the walk at creation — webhook/schedule deliveries keep the
      // explicit `autoStart` short-circuit above
      this.dispatchStart(id);
    }
    return id;
  }

  /**
   * Kick the journaled flow start (T06) without leaving a bare `void`
   * rejection: the walk itself now runs under its `flow_start` job claim
   * (failures requeue for the sweep, then surface as a failed job), so
   * the only rejection left here is the intent enqueue failing — surface
   * that on the flow instead of stranding its entry nodes `pending`
   * with no trace.
   */
  private dispatchStart(id: string): void {
    void this.host.start(id).catch(async (e: unknown) => {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error({ err: e, flowId: id }, 'flow start intent failed to journal');
      await db
        .emitEvent(id, null, 'error', `flow start failed to journal: ${msg}. Entry nodes were not started`)
        .catch(() => {});
    });
  }

  async startFromTemplate(templateId: string, payload: unknown, opts: { taskId?: string } = {}): Promise<string> {
    const t = await templateStore.flowTemplate(templateId);
    if (!t) throw new NotFoundError('template', templateId);
    const trigger = (await templateStore.graph(templateId))?.flowTrigger ?? {};
    const taskType = typeof trigger.taskType === 'string' ? trigger.taskType : NO_TASK_TYPE;
    const body =
      payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
    const deliveryRepoRaw: unknown = body[FlowFactory.REPO_DELIVERY_KEY];
    const deliveryRepo = typeof deliveryRepoRaw === 'string' ? deliveryRepoRaw.trim() : '';
    const rawMode =
      typeof body[FlowFactory.EXEC_MODE_DELIVERY_KEY] === 'string'
        ? (body[FlowFactory.EXEC_MODE_DELIVERY_KEY] as string).trim().toLowerCase()
        : typeof body[FlowFactory.EXEC_MODE_DELIVERY_ALIAS] === 'string'
          ? (body[FlowFactory.EXEC_MODE_DELIVERY_ALIAS] as string).trim().toLowerCase()
          : '';
    const deliveryMode = (FlowFactory.EXEC_MODE_VALUES as readonly string[]).includes(rawMode)
      ? (rawMode as 'local' | 'cloud')
      : undefined;
    let repoId = typeof trigger.repoId === 'string' ? trigger.repoId : '';
    if (deliveryRepo) {
      const deliveryRepoRow =
        (await db.repoById(deliveryRepo)) ??
        (await db.repoByCloudUrl(deliveryRepo)) ??
        (await db.listRepos()).find(r => r.name === deliveryRepo);
      if (!deliveryRepoRow) {
        throw new Error(
          `the delivery's "${FlowFactory.REPO_DELIVERY_KEY}" doesn't match a registered repo.` +
            `use the repo's id, URL or name`
        );
      }
      repoId = deliveryRepoRow.id;
    }
    if (!repoId) {
      throw new Error(
        `template "${t.name}" has no repo binding. Schedule fires and webhook ` +
          `deliveries auto-create flows, so either bind a repo in the template ` +
          `editor's flow settings or pass "${FlowFactory.REPO_DELIVERY_KEY}" in the payload`
      );
    }
    let taskId = typeof opts.taskId === 'string' ? opts.taskId.trim() : '';
    if (taskId) {
      const existing = await db.prisma.task.findUnique({ where: { id: taskId }, select: { type: true } });
      if (!existing) throw new NotFoundError('task', taskId);
      if (existing.type !== taskType) {
        throw new Error(
          `task is a "${existing.type}" task but template "${t.name}" declares "${taskType}" task context. Pick a ${taskType} task or change the template's task type`
        );
      }
    } else if (typeof trigger.taskKey === 'string' && trigger.taskKey.trim()) {
      // a schedule-pinned template: every auto-start (schedule fire, webhook
      // delivery) runs on the pinned task — resolved by key against the
      // declared type, never silently falling back to the latest task
      const pinnedKey = trigger.taskKey.trim();
      const pinned = await db.prisma.task.findFirst({
        where: { type: taskType, key: pinnedKey },
        select: { id: true },
      });
      if (!pinned) {
        throw new Error(
          `template "${t.name}" is pinned to ${taskType} task ${pinnedKey} but no imported task with that key exists. Import it on the task import screen first or clear the pinned task in the template's flow settings`
        );
      }
      taskId = pinned.id;
    } else {
      const latest = await db.prisma.task.findFirst({
        where: { type: taskType },
        orderBy: { syncedAt: 'desc' },
        select: { id: true },
      });
      if (!latest) {
        throw new Error(
          `template "${t.name}" runs on ${taskType} tasks but none are imported yet. Import one on the task import screen first`
        );
      }
      taskId = latest.id;
    }
    const taskRow = await db.prisma.task.findUnique({ where: { id: taskId } });
    if (!taskRow) throw new NotFoundError('task', taskId);
    const task = parseRow(Task, taskRow, `task ${taskId}`);
    const repo = await db.repoById(repoId);
    if (!repo) {
      throw new ValidationError("the template's bound repo no longer exists. Rebind in the template editor");
    }
    const startSpec = (await templateStore.graph(templateId))?.nodes.find(n => n.defKey === nodeRegistry.entryKey());
    // a malformed declared contract fails flow creation loudly (T28) —
    // mapped to this layer's ValidationError instead of leaking the typed
    // contract error raw
    let contractFields: ReturnType<typeof parseStartContract>;
    try {
      contractFields = startSpec ? parseStartContract(startSpec.config) : [];
    } catch (e: unknown) {
      if (e instanceof InvalidStartContractError) {
        throw new ValidationError(`the "${t.name}" template's start contract is invalid. ${e.message}`);
      }
      throw e;
    }
    if (contractFields.length) {
      const contractPayload: Record<string, unknown> = { ...body };
      delete contractPayload[FlowFactory.REPO_DELIVERY_KEY];
      delete contractPayload[FlowFactory.EXEC_MODE_DELIVERY_KEY];
      delete contractPayload[FlowFactory.EXEC_MODE_DELIVERY_ALIAS];
      const v = validateAgainstContract(contractFields, contractPayload);
      if (!v.ok) {
        throw new ValidationError(`payload doesn't match the "${t.name}" start contract. ${v.error}`);
      }
    }
    const id = await this.create(taskId, repo.cloudUrl, `${t.name} · ${new Date().toISOString()}`, {
      repoId,
      executionMode: deliveryMode ?? (repo.localPath ? 'local' : 'cloud'),
      templateId,
      triggerPayload: payload,
      autoStart: true,
    });
    await db.emitEvent(
      id,
      null,
      'lifecycle',
      `flow auto-created from the "${t.name}" template by a trigger. ${taskType} task ${task.key}`
    );
    return id;
  }
}
