import 'server-only';

import type { Prisma, PrismaClient } from '@prisma/client';
import { SDLC_TEMPLATE_ID, NODE_KEYS } from '../engine/constants/nodeKeys';
import { BUILTIN_NODE_TEMPLATES } from './seeds/builtinNodeTemplates';
import { SDLC_TEMPLATE_EDGES, SDLC_TEMPLATE_NODES } from './seeds/sdlcTemplate';
import { STARTER_NODE_TEMPLATES } from './seeds/starterNodeTemplates';
import { STARTER_TEMPLATES } from './seeds/starterTemplates';

/**
 * Idempotent built-in node and flow template seed (the sqlite-era migration
 * user_version 1, now run explicitly — tests call it from
 * `tests/helpers/testDatabase.ts`, the app from the composition root).
 * Runs inside one Prisma transaction.
 *
 * KEEP IN SYNC with `prisma/migrations/20261116100000_builtin_template_seed/`
 * — that migration seeds the same catalog on every `prisma migrate deploy`
 * (dev/prod bootstrap); this class re-seeds truncated test databases.
 *
 * Idempotency contract: every insert targets a deterministic id and never
 * overwrites an existing row — `upsert` with an **empty** `update` (or
 * `createMany({ skipDuplicates: true })`) leaves user-edited rows untouched.
 *
 * T33 split: the seed DATA lives in `lib/db/seeds/*.ts` (built-in node
 * templates, the SDLC graph, starter node templates + starter templates);
 * this class is the thin orchestrator that writes it in the original order.
 */
export class TemplateSeeder {
  async seed(tx: PrismaClient | Prisma.TransactionClient): Promise<void> {
    const now = new Date();

    // ── Built-in node templates ─────────────────────────────────────────────
    for (const node of BUILTIN_NODE_TEMPLATES) {
      await tx.nodeTemplate.upsert({
        where: { id: node.id },
        create: {
          id: node.id,
          key: node.key,
          name: node.name,
          kind: 'builtin',
          version: 1,
          description: node.description,
          icon: node.icon,
          config: {},
          isBuiltin: true,
          createdAt: now,
          updatedAt: now,
        },
        // Empty update IS the contract: an existing row (possibly user-edited)
        // is left untouched on every re-seed.
        update: {},
      });
    }

    const sdlcTemplate = await tx.flowTemplate.findUnique({
      where: { id: SDLC_TEMPLATE_ID },
      select: { id: true },
    });
    if (!sdlcTemplate) {
      await tx.flowTemplate.create({
        data: {
          id: SDLC_TEMPLATE_ID,
          name: 'SDLC loop',
          description: 'The built-in software development loop: plan, build, pipeline, review, resolve.',
          version: 1,
          isBuiltin: true,
          trigger: { type: 'manual' },
          createdAt: now,
          updatedAt: now,
        },
      });
      await tx.flowTemplateNode.createMany({
        data: SDLC_TEMPLATE_NODES.map(node => ({
          id: `ftn_${node.nodeKey}`,
          templateId: SDLC_TEMPLATE_ID,
          nodeKey: node.nodeKey,
          nodeTemplateId: node.nodeTemplateId,
          label: null,
          trigger: node.trigger,
          joinMode: 'all',
          config: {},
          inputMap: {},
          createdAt: now,
          updatedAt: now,
        })),
      });
      await tx.flowTemplateEdge.createMany({
        data: SDLC_TEMPLATE_EDGES.map(edge => ({
          id: `fte_${edge.from}_${edge.to}`,
          templateId: SDLC_TEMPLATE_ID,
          fromKey: edge.from,
          toKey: edge.to,
          kind: edge.kind,
          label: null,
          condition: edge.condition,
          createdAt: now,
          updatedAt: now,
        })),
        // Matches the raw `ON CONFLICT DO NOTHING` (no target): skips on any
        // unique violation — the `id` PK and the
        // (template_id, from_key, to_key, label) unique both exist in the schema.
        skipDuplicates: true,
      });
    } else {
      // migrate older seedings: the display-only `resolve → review` loop edge
      // becomes the real re-entry `resolve → pipeline` edge (conditioned on
      // the resolve output contract). Idempotent: deterministic edge ids, and
      // existing running flows keep their snapshotted graph semantics.
      await tx.flowTemplateEdge.deleteMany({
        where: {
          id: `fte_${NODE_KEYS.RESOLVE}_${NODE_KEYS.REVIEW}`,
          templateId: SDLC_TEMPLATE_ID,
          fromKey: NODE_KEYS.RESOLVE,
          kind: 'loop',
        },
      });
      await tx.flowTemplateEdge.createMany({
        // Single-row `ON CONFLICT DO NOTHING` (no target) equivalent:
        // `skipDuplicates` skips on any unique violation, exactly like the raw
        // statement did (an `upsert` keyed only on `id` would instead throw on
        // a composite-unique conflict).
        data: [
          {
            id: `fte_${NODE_KEYS.RESOLVE}_${NODE_KEYS.PIPELINE}`,
            templateId: SDLC_TEMPLATE_ID,
            fromKey: NODE_KEYS.RESOLVE,
            toKey: NODE_KEYS.PIPELINE,
            kind: 'loop',
            label: null,
            condition: 'nodes.resolve.output.pushed = true',
            createdAt: now,
            updatedAt: now,
          },
        ],
        skipDuplicates: true,
      });
    }

    // ── Starter templates ───────────────────────────────────────────────────
    // Declarative catalog rows the starters reference (is_builtin=false — the
    // user may edit/duplicate them like any authored node), then the built-in
    // flow templates. Idempotent: deterministic ids +
    // skipDuplicates/upsert-with-empty-update; configs mirror the
    // docs/flow-templates/*.yaml fixtures so export/import round-trips.
    for (const node of STARTER_NODE_TEMPLATES) {
      await tx.nodeTemplate.upsert({
        where: { id: node.id },
        create: {
          id: node.id,
          key: node.key,
          name: node.name,
          kind: node.kind,
          version: 1,
          description: node.description,
          icon: node.icon,
          config: node.config,
          isBuiltin: false,
          createdAt: now,
          updatedAt: now,
        },
        // Empty update IS the contract: an existing row (possibly user-edited)
        // is left untouched on every re-seed.
        update: {},
      });
    }

    for (const template of STARTER_TEMPLATES) {
      const existing = await tx.flowTemplate.findUnique({
        where: { id: template.id },
        select: { id: true },
      });
      if (existing) continue;
      await tx.flowTemplate.create({
        data: {
          id: template.id,
          name: template.name,
          description: template.description,
          version: 1,
          isBuiltin: true,
          trigger: template.trigger,
          createdAt: now,
          updatedAt: now,
        },
      });
      await tx.flowTemplateNode.createMany({
        data: template.nodes.map(node => ({
          id: `ftn_${template.id.slice(4)}_${node.key}`,
          templateId: template.id,
          nodeKey: node.key,
          nodeTemplateId: node.nodeTemplateId,
          label: node.label ?? null,
          trigger: node.trigger,
          joinMode: 'all',
          config: node.config,
          inputMap: node.inputMap,
          x: null,
          y: null,
          createdAt: now,
          updatedAt: now,
        })),
      });
      await tx.flowTemplateEdge.createMany({
        data: template.edges.map(edge => ({
          id: `fte_${template.id.slice(4)}_${edge.from}_${edge.to}${edge.label ? `_${edge.label}` : ''}`,
          templateId: template.id,
          fromKey: edge.from,
          toKey: edge.to,
          kind: edge.kind,
          label: edge.label,
          condition: edge.condition ?? null,
          createdAt: now,
          updatedAt: now,
        })),
        // Same `ON CONFLICT DO NOTHING` (no target) semantics as the raw
        // statement — see the SDLC edges block above for the constraint note.
        skipDuplicates: true,
      });
    }
  }
}
