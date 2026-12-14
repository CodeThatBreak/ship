import 'server-only';

import type { Prisma } from '@prisma/client';
import { FLOW_STATUS } from '@/constants/flow';
import { db } from '../../../db/app';
import { LARGE_TRANSACTION_BUDGET } from '../../../db/constants/dbTimeouts';
import { jsonInput } from '@/lib/db/ormRowHelpers';
import { hookStore } from '../../runtime/hookStore';
import { ConflictError, NotFoundError, ValidationError } from '../../../errors';
import type { TemplateEdgeInput, TemplateInput, TemplateNodeInput } from '../../types/template';
import type { DraftNodeTemplateInput } from './types/templateStore';
import { TemplateGraphReader } from './templateGraphReader';
import { NodeTemplateStore } from './nodeTemplateStore';
import { TemplateLintService } from './templateLintService';
import { TriggerNormalizer } from './triggerNormalizer';

/**
 * Template graph writes: create/update/delete (meta + node instances +
 * edges), the atomic editor save with pending draft node templates, and
 * position-only updates. Validation runs through the lint service; trigger
 * side effects (hook + schedule timer) sync here. Extracted verbatim from
 * `TemplateStore` (T33) — the facade delegates here.
 */
export class TemplateGraphWriter {
  private readonly updateTemplate: (
    templateId: string,
    patch: Partial<TemplateInput>,
    tx?: Prisma.TransactionClient
  ) => Promise<void>;

  constructor(
    private readonly graphReader: TemplateGraphReader,
    private readonly nodeTemplateStore: NodeTemplateStore,
    private readonly lintService: TemplateLintService,
    private readonly triggers: TriggerNormalizer,
    updateTemplate?: (
      templateId: string,
      patch: Partial<TemplateInput>,
      tx?: Prisma.TransactionClient
    ) => Promise<void>
  ) {
    // saveWithDrafts writes through the facade's update (preserving the
    // pre-split `this.update` seam tests/consumers spy on); standalone use
    // falls back to this writer's own update.
    this.updateTemplate = updateTemplate ?? ((id, patch, tx) => this.update(id, patch, tx));
  }

  /** Create a template (meta + node instances + edges). Validates the graph.
   *  `opts.skipLint`: the StepFlowManager's auto-wrap path only — it writes a
   *  single-node template from an EXISTING catalog row with copied config
   *  (cross-node refs etc. are meaningless in the child's context family;
   *  the node's own refs resolve as fan-out step variables at child runtime). */
  async create(
    input: TemplateInput,
    opts: { isBuiltin?: boolean; id?: string; skipLint?: boolean } = {},
    tx?: Prisma.TransactionClient
  ): Promise<string> {
    const { nodes, edges, trigger } = await this.lintService.validated(input, { skipLint: opts.skipLint === true }, tx);
    const id = opts.id ?? db.uid('tpl_');
    const ts = new Date();
    await db.transaction(async exec => {
      await exec.flowTemplate.createMany({
        data: {
          id,
          name: input.name?.trim() || 'Untitled flow',
          description: input.description ?? null,
          version: 1,
          isBuiltin: Boolean(opts.isBuiltin),
          trigger: jsonInput(trigger),
          createdAt: ts,
          updatedAt: ts,
        },
        skipDuplicates: true,
      });
      await this.writeNodesAndEdges(id, nodes, edges, {}, exec);
      await this.syncTriggers(id, trigger, exec);
    }, tx, LARGE_TRANSACTION_BUDGET);
    return id;
  }

  /**
   * Update a template. Node/edge arrays, when present, replace the existing
   * ones wholesale (the editor sends its full draft); otherwise only the
   * meta fields are touched. Running flows keep the graph snapshot taken at
   * creation; only node config/joinMode on their node rows were frozen then
   * (structural template edits are blocked while flows are active).
   */
  async update(templateId: string, patch: Partial<TemplateInput>, tx?: Prisma.TransactionClient): Promise<void> {
    const tpl = await this.graphReader.flowTemplate(templateId, tx);
    if (!tpl) throw new NotFoundError('template', templateId);
    await this.assertEditable(templateId, tx);
    if (patch.name !== undefined || patch.description !== undefined || patch.trigger !== undefined) {
      await (tx ?? db.prisma).flowTemplate.update({
        where: { id: templateId },
        data: {
          name: patch.name?.trim() || tpl.name,
          description: patch.description !== undefined ? patch.description : tpl.description,
          trigger:
            patch.trigger !== undefined ? jsonInput(this.triggers.flowTrigger(patch.trigger)) : jsonInput(tpl.trigger),
          updatedAt: new Date(),
        },
      });
    }
    if (patch.nodes !== undefined && patch.edges !== undefined) {
      const { nodes, edges } = await this.lintService.validated(
        { name: patch.name, nodes: patch.nodes, edges: patch.edges },
        {},
        tx
      );
      await this.assertNotRunning(templateId, tx);
      await this.writeNodesAndEdges(templateId, nodes, edges, { replace: true }, tx);
    } else if (patch.nodes !== undefined || patch.edges !== undefined) {
      throw new ValidationError('nodes and edges must be replaced together');
    }
    // flow-trigger side data — the template's inbound hook (always) and the
    // schedule timer (schedule trigger) — whenever the trigger was touched
    if (patch.trigger !== undefined) {
      await this.syncTriggers(templateId, this.triggers.flowTrigger(patch.trigger), tx);
    }
  }

  /** Editor save with pending draft node templates — one atomic transaction (CR-050). */
  async saveWithDrafts(
    templateId: string,
    patch: Partial<TemplateInput> & {
      nodes?: TemplateNodeInput[];
      edges?: TemplateEdgeInput[];
      newNodeTemplates?: DraftNodeTemplateInput[];
    }
  ): Promise<void> {
    const drafts = Array.isArray(patch.newNodeTemplates) ? patch.newNodeTemplates : [];
    if (
      !drafts.length &&
      patch.nodes?.some(n => typeof n.nodeTemplateId === 'string' && n.nodeTemplateId.startsWith('draft:'))
    ) {
      throw new ValidationError('a node references an unsaved node template. Send it in newNodeTemplates');
    }
    await db.transaction(async exec => {
      const remapped = { ...patch };
      delete remapped.newNodeTemplates;
      if (drafts.length) {
        if (!remapped.nodes) {
          throw new ValidationError('newNodeTemplates requires the nodes array (a full graph save)');
        }
        remapped.nodes = await this.remapDraftNodeTemplates(templateId, remapped.nodes, drafts, exec);
      }
      await this.updateTemplate(templateId, remapped, exec);
    }, undefined, LARGE_TRANSACTION_BUDGET);
  }

  private async remapDraftNodeTemplates(
    templateId: string,
    nodes: TemplateNodeInput[],
    drafts: DraftNodeTemplateInput[],
    tx?: Prisma.TransactionClient
  ): Promise<TemplateNodeInput[]> {
    const byDraftId = new Map<string, string>();
    for (const d of drafts) {
      const draftId = typeof d?.draftId === 'string' ? d.draftId : '';
      if (!draftId.startsWith('draft:')) {
        throw new ValidationError('newNodeTemplates entry is missing its draftId');
      }
      if (byDraftId.has(draftId)) continue;
      const { id: rowId } = await this.nodeTemplateStore.createOrReuseNodeTemplate(
        {
          name: (d.name ?? '').trim() || 'Untitled node',
          kind: d.kind ?? 'agent',
          icon: d.icon ?? null,
          description: d.description ?? null,
          config: d.config ?? {},
        },
        { templateId },
        tx
      );
      byDraftId.set(draftId, rowId);
    }
    return nodes.map(n => {
      const ntId = typeof n.nodeTemplateId === 'string' ? n.nodeTemplateId : '';
      if (!ntId.startsWith('draft:')) return n;
      const rowId = byDraftId.get(ntId);
      if (!rowId) {
        throw new ValidationError(
          `node "${n.key}" references unsaved node template "${ntId}". It wasn't included in newNodeTemplates`
        );
      }
      return { ...n, nodeTemplateId: rowId };
    });
  }

  /** Delete a template (built-ins are protected; in-use templates are locked). */
  async delete(templateId: string): Promise<void> {
    await this.assertEditable(templateId);
    const used = await db.prisma.flow.count({ where: { templateId } });
    if (used > 0) {
      throw new ConflictError(`this template is used by ${used} flow${used > 1 ? 's' : ''}. Delete the flows first`);
    }
    await db.transaction(async exec => {
      await exec.flowTemplateNode.deleteMany({ where: { templateId } });
      await exec.flowTemplateEdge.deleteMany({ where: { templateId } });
      // Template-local node templates (the canvas creator's rows): gone with
      // their template — but only when no OTHER template's node still
      // references one (belt-and-braces: Add to Library promotes without
      // touching references, so a promoted row must survive here). Runs BEFORE
      // the flow_templates delete (the FK is enforced); a stray external
      // reference detaches the row to the shared Library instead of blocking
      // the delete forever.
      const locals = await exec.nodeTemplate.findMany({
        where: { templateId, isBuiltin: false },
        select: { id: true },
      });
      for (const l of locals) {
        const usedElsewhere = await exec.flowTemplateNode.count({
          where: { nodeTemplateId: l.id, templateId: { not: templateId } },
        });
        if (usedElsewhere === 0) await exec.nodeTemplate.deleteMany({ where: { id: l.id } });
        else await exec.nodeTemplate.updateMany({ where: { id: l.id }, data: { templateId: null } });
      }
      // the flow-trigger hook goes with the template, inside the same
      // transaction: a failed delete must not leave a live template whose
      // webhook was silently removed. removeTemplate also clears the hook's
      // legacy hook_deliveries (FK RESTRICT — same as the flow-deletion path).
      await hookStore.removeTemplate(templateId, exec);
      await exec.flowTemplate.deleteMany({ where: { id: templateId } });
    }, undefined, LARGE_TRANSACTION_BUDGET);
  }

  /** Built-in seeded templates (the SDLC loop) can be duplicated, not edited. */
  async assertEditable(templateId: string, tx?: Prisma.TransactionClient): Promise<void> {
    const t = await this.graphReader.flowTemplate(templateId, tx);
    if (!t) throw new NotFoundError('template', templateId);
    if (t.isBuiltin) {
      throw new ValidationError('the built-in template is read-only. Duplicate it to make changes');
    }
  }

  /** Structural edits are refused while flows are active on this template. */
  private async assertNotRunning(templateId: string, tx?: Prisma.TransactionClient): Promise<void> {
    const active = await (tx ?? db.prisma).flow.count({ where: { templateId, status: FLOW_STATUS.ACTIVE } });
    if (active > 0) {
      throw new ConflictError(
        `${active} flow${active > 1 ? 's are' : ' is'} active on this template. Cancel/finish them before restructuring`
      );
    }
  }

  /**
   * Position-only update (Phase 5 visual builder): drag re-layout syncs x/y
   * without touching the graph. Positions are display metadata — no validated()
   * walk, no assertNotRunning (the flow's graph snapshot is fixed at creation).
   */
  async updatePositions(templateId: string, positions: Record<string, { x: number; y: number }>): Promise<void> {
    if (!(await this.graphReader.flowTemplate(templateId))) throw new NotFoundError('template', templateId);
    await this.assertEditable(templateId);
    const entries = Object.entries(positions).filter(
      kv => kv[0] && Number.isFinite(kv[1]?.x) && Number.isFinite(kv[1]?.y)
    );
    if (!entries.length) return;
    const known = await db.prisma.flowTemplateNode.findMany({ where: { templateId }, select: { nodeKey: true } });
    const keys = new Set(known.map(k => k.nodeKey));
    const ts = new Date();
    for (const [key, pos] of entries) {
      if (!keys.has(key)) continue; // don't create rows for stray keys
      await db.prisma.flowTemplateNode.updateMany({
        where: { templateId, nodeKey: key },
        data: { x: pos.x, y: pos.y, updatedAt: ts },
      });
    }
    await db.prisma.flowTemplate.updateMany({ where: { id: templateId }, data: { updatedAt: ts } });
  }

  /** Write node instances and edges for a template id (optionally replacing). */
  private async writeNodesAndEdges(
    templateId: string,
    nodes: TemplateNodeInput[],
    edges: TemplateEdgeInput[],
    opts: { replace?: boolean } = {},
    tx?: Prisma.TransactionClient
  ): Promise<void> {
    const write = async (exec: Prisma.TransactionClient) => {
      if (opts.replace) {
        await exec.flowTemplateNode.deleteMany({ where: { templateId } });
        await exec.flowTemplateEdge.deleteMany({ where: { templateId } });
      }
      const ts = new Date();
      if (nodes.length) {
        await exec.flowTemplateNode.createMany({
          data: nodes.map(n => ({
            id: db.uid('ftn_'),
            templateId,
            nodeKey: n.key.trim(),
            nodeTemplateId: n.nodeTemplateId,
            label: n.label ?? null,
            trigger: jsonInput(this.triggers.nodeTrigger(n.trigger)),
            joinMode: n.joinMode === 'any' ? 'any' : 'all',
            config: jsonInput(n.config && Object.keys(n.config).length ? n.config : {}),
            inputMap: jsonInput(n.inputMap && Object.keys(n.inputMap).length ? n.inputMap : {}),
            x: n.x ?? null,
            y: n.y ?? null,
            createdAt: ts,
            updatedAt: ts,
          })),
          skipDuplicates: true,
        });
      }
      if (edges.length) {
        await exec.flowTemplateEdge.createMany({
          data: edges.map(e => ({
            id: db.uid('fte_'),
            templateId,
            fromKey: e.from,
            toKey: e.to,
            kind: e.kind ?? 'next',
            label: e.label ?? null,
            condition: e.condition ?? null,
            createdAt: ts,
            updatedAt: ts,
          })),
          skipDuplicates: true,
        });
      }
      await exec.flowTemplate.update({ where: { id: templateId }, data: { updatedAt: ts } });
    };
    await db.transaction(write, tx, LARGE_TRANSACTION_BUDGET);
  }

  /**
   * Flow-trigger side effects (Phase 4): the template's inbound hook endpoint
   * (always provisioned — webhook deliveries never depend on the trigger
   * type) and the schedule timer for a `schedule` trigger (`schedule_next_at`,
   * armed on first save and never reset while the trigger stays schedule —
   * the poller bumps it after every fire). Callers pass the normalized
   * trigger.
   */
  private async syncTriggers(
    templateId: string,
    trigger: Record<string, unknown>,
    tx?: Prisma.TransactionClient
  ): Promise<void> {
    await hookStore.syncTemplate(templateId, tx);
    if (trigger.type === 'schedule') {
      const intervalMin =
        typeof trigger.interval_min === 'number' && trigger.interval_min > 0 ? trigger.interval_min : 60;
      const cur = await (tx ?? db.prisma).flowTemplate.findUnique({
        where: { id: templateId },
        select: { scheduleNextAt: true },
      });
      if (cur && !cur.scheduleNextAt) {
        await (tx ?? db.prisma).flowTemplate.update({
          where: { id: templateId },
          data: { scheduleNextAt: new Date(Date.now() + intervalMin * 60_000) },
        });
      }
    } else {
      await (tx ?? db.prisma).flowTemplate.updateMany({ where: { id: templateId }, data: { scheduleNextAt: null } });
    }
  }
}
