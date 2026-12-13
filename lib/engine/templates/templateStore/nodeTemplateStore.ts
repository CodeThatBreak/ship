import 'server-only';

import type { Prisma } from '@prisma/client';
import { db } from '../../../db/app';
import { NodeTemplateRow } from '../../../db/rows';
import { jsonInput, parseRow, parseRows } from '@/lib/db/ormRowHelpers';
import { isDeclarativeKind } from '../../nodes/declarativeRegistry/utils/isDeclarativeKind';
import { parseDeclarativeConfig } from '../../nodes/declarativeConfigParser';
import { NotFoundError } from '../../../errors';
import { DeclarativeNodeKind, KINDED_NODE_TEMPLATE_KINDS, NODE_KIND_LABELS } from './constants/nodeKinds';
import { SlugAllocator } from './slugAllocator';

/**
 * Declarative node-template (catalog) CRUD: listing/palette slices, create,
 * identical-def reuse, ensure (YAML import), library promotion, update and
 * delete. Extracted verbatim from `TemplateStore` (T33); the facade
 * delegates here. Key allocation goes through the injected SlugAllocator.
 */
export class NodeTemplateStore {
  constructor(private readonly slugAllocator: SlugAllocator) {}

  async createNodeTemplateFromRequest(input: {
    key?: string;
    name?: string;
    kind?: string;
    icon?: string | null;
    description?: string | null;
    config?: Record<string, unknown>;
  }): Promise<NodeTemplateRow> {
    const kind = (input.kind ?? 'agent').trim();
    let name = (input.name ?? '').trim();
    let description = input.description ?? null;
    if (!name) {
      const label = NODE_KIND_LABELS[kind as DeclarativeNodeKind] ?? 'Custom node';
      description ??= `Blank ${kind} node. Connect it, then author it in the drawer`;
      for (let n = 1; ; n++) {
        const candidate = n === 1 ? label : `${label} ${n}`;
        const slug = this.slugAllocator.slugify(candidate);
        if (!(await this.nodeTemplateByKey(slug))) {
          name = candidate;
          break;
        }
      }
    }
    return this.createNodeTemplate({
      key: input.key,
      name,
      kind,
      icon: input.icon ?? null,
      description,
      config: input.config ?? {},
    });
  }

  async listNodeTemplates(): Promise<NodeTemplateRow[]> {
    return parseRows(
      NodeTemplateRow,
      await db.prisma.nodeTemplate.findMany({ orderBy: [{ isBuiltin: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }] }),
      'nodeTemplate.listNodeTemplates'
    );
  }

  /**
   * The palette's node-template slices, split by locality: `library` = global
   * declarative rows (the shared Library, `templateId IS NULL`),
   * `templateLocal` = rows owned by the given template (the canvas creator's
   * rows) — an absent templateId means no local slice. Built-ins are excluded
   * from both (the palette renders them from the full catalog listing).
   */
  async listNodeTemplatesForPalette(templateId?: string): Promise<{
    library: NodeTemplateRow[];
    templateLocal: NodeTemplateRow[];
  }> {
    const paletteWhere = (owner: string | null) => ({ isBuiltin: false, templateId: owner });
    return {
      library: parseRows(
        NodeTemplateRow,
        await db.prisma.nodeTemplate.findMany({
          where: paletteWhere(null),
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        'nodeTemplate.listNodeTemplatesForPalette'
      ),
      templateLocal:
        templateId !== undefined
          ? parseRows(
              NodeTemplateRow,
              await db.prisma.nodeTemplate.findMany({
                where: paletteWhere(templateId),
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
              }),
              'nodeTemplate.listNodeTemplatesForPalette'
            )
          : [],
    };
  }

  async nodeTemplate(id: string, tx?: Prisma.TransactionClient): Promise<NodeTemplateRow | undefined> {
    const row = await (tx ?? db.prisma).nodeTemplate.findUnique({ where: { id } });
    return row ? parseRow(NodeTemplateRow, row, 'nodeTemplate.nodeTemplate') : undefined;
  }

  async nodeTemplateByKey(key: string, tx?: Prisma.TransactionClient): Promise<NodeTemplateRow | undefined> {
    const row = await (tx ?? db.prisma).nodeTemplate.findFirst({ where: { key } });
    return row ? parseRow(NodeTemplateRow, row, 'nodeTemplate.nodeTemplateByKey') : undefined;
  }

  /**
   * Create a declarative (user-defined) node template (agent / decision /
   * http / script). `opts.templateId` scopes the row to that template —
   * the canvas creator's "This template" rows, invisible to other templates'
   * palettes; without it the row lands in the global Library as before.
   */
  async createNodeTemplate(
    input: {
      key?: string;
      name: string;
      kind: string;
      icon?: string | null;
      description?: string | null;
      config: Record<string, unknown>;
    },
    opts: { templateId?: string } = {},
    tx?: Prisma.TransactionClient
  ): Promise<NodeTemplateRow> {
    const client = tx ?? db.prisma;
    const kind = (input.kind ?? '').trim();
    if (!isDeclarativeKind(kind)) {
      throw new Error(`unsupported node kind "${kind}". Declarative kinds: ${KINDED_NODE_TEMPLATE_KINDS.join(', ')}`);
    }
    const name = input.name.trim();
    if (!name) throw new Error('name is required');
    // key uniqueness: a template-local create suffixes the slug (…_local,
    // …_local2, …) when any row already owns it — UNIQUE(key, version) is
    // table-wide and global rows hold keys too; a global create keeps the
    // strict single-owner rule.
    const slug = this.slugAllocator.slugify(input.key?.trim() || name);
    const key = opts.templateId !== undefined ? await this.slugAllocator.freeKeyVariant(slug, tx) : slug;
    if (await this.nodeTemplateByKey(key, tx)) {
      throw new Error(`node template key "${key}" already exists`);
    }
    // a declarative key must not shadow a built-in component (the registry
    // resolves built-ins first)
    if (await client.nodeTemplate.findFirst({ where: { key, isBuiltin: true }, select: { key: true } })) {
      throw new Error(`"${key}" is a built-in node key. Pick another name`);
    }
    // validate the declarative definition up front (same schema the runtime hydrates)
    const config = parseDeclarativeConfig(kind, input.config ?? {}, name);
    const id = db.uid('nt_');
    const ts = new Date();
    await client.nodeTemplate.createMany({
      data: {
        id,
        key,
        name,
        kind,
        version: 1,
        description: input.description ?? null,
        icon: input.icon ?? null,
        config: jsonInput(config),
        isBuiltin: false,
        templateId: opts.templateId ?? null,
        createdAt: ts,
        updatedAt: ts,
      },
      skipDuplicates: true,
    });
    return this.requireNodeTemplate(id, tx);
  }

  private async requireNodeTemplate(id: string, tx?: Prisma.TransactionClient): Promise<NodeTemplateRow> {
    const row = await this.nodeTemplate(id, tx);
    if (!row) throw new NotFoundError('node template', id);
    return row;
  }

  /**
   * Persist a draft declarative node template at Save time (Phase 2): the
   * editor's palette places `draft:` instances with nothing server-side until
   * the user commits — this is where the rows are born. An identical
   * persisted def (same key + kind + config) is reused, so identical custom
   * nodes stay one row across templates (locality-aware); otherwise a new row
   * is created scoped to the given template, and a taken key
   * versions the display name ("Agent node 2") instead of dead-ending the
   * save. Returns the row id + whether this call created it (the API route
   * rolls back rows it created when the surrounding save fails).
   */
  async createOrReuseNodeTemplate(
    input: {
      name: string;
      kind: string;
      icon?: string | null;
      description?: string | null;
      config: Record<string, unknown>;
    },
    opts: { templateId: string },
    tx?: Prisma.TransactionClient
  ): Promise<{ id: string; created: boolean }> {
    const client = tx ?? db.prisma;
    const name = input.name.trim();
    if (!name) throw new Error('name is required');
    const kind = (input.kind ?? '').trim();
    if (!(KINDED_NODE_TEMPLATE_KINDS as readonly string[]).includes(kind)) {
      throw new Error(`unsupported node kind "${kind}". Declarative kinds: ${KINDED_NODE_TEMPLATE_KINDS.join(', ')}`);
    }
    // validate + normalize once (createNodeTemplate parses again — cheap, and
    // it keeps the create path single-sourced)
    const config = parseDeclarativeConfig(kind, input.config ?? {}, name);
    // identical-def reuse, locality-aware: a global Library row hosting the
    // same definition is reused (an identical custom node stays one Library
    // row across templates), as is an identical row already local to THIS
    // template (suffixed keys included — the base slug may be taken by
    // another def). Rows local to other templates always get a fresh copy
    // scoped to this template.
    const slug = this.slugAllocator.slugify(name);
    const identical = parseRows(
      NodeTemplateRow,
      await (tx ?? db.prisma).nodeTemplate.findMany({
        where: {
          isBuiltin: false,
          AND: [
            { OR: [{ key: slug }, { key: { startsWith: `${slug}_local` } }] },
            { OR: [{ templateId: null }, { templateId: opts.templateId }] },
          ],
        },
      }),
      'nodeTemplate.createOrReuseNodeTemplate'
    ).find(r => r.kind === kind && JSON.stringify(r.config ?? {}) === JSON.stringify(config));
    if (identical) return { id: identical.id, created: false };
    try {
      return {
        id: (
          await this.createNodeTemplate(
            { name, kind, icon: input.icon, description: input.description, config },
            { templateId: opts.templateId },
            client
          )
        ).id,
        created: true,
      };
    } catch (e: unknown) {
      // a persisted row already owns the slug — version the name instead of
      // failing the whole save on a catalog collision
      if (!/already exists/.test(e instanceof Error ? e.message : String(e))) throw e;
      for (let n = 2; ; n++) {
        try {
          return {
            id: (
              await this.createNodeTemplate(
                { name: `${name} ${n}`, kind, icon: input.icon, description: input.description, config },
                { templateId: opts.templateId },
                client
              )
            ).id,
            created: true,
          };
        } catch (e2: unknown) {
          if (n >= 50 || !/already exists/.test(e2 instanceof Error ? e2.message : String(e2))) throw e2;
        }
      }
    }
  }

  /**
   * Add to Library — promote a template-local declarative row to a global
   * one, so every template's builder lists it under "Library". Idempotent:
   * an already-global row returns as-is. When another row already owns the
   * key, this row's key is suffixed (…_local, …_local2, …) so
   * UNIQUE(key, version) holds — references point at the row id, so promoted
   * instances keep working untouched.
   */
  async addToLibrary(id: string): Promise<NodeTemplateRow> {
    const row = await this.nodeTemplate(id);
    if (!row) throw new Error('node template not found');
    if (row.isBuiltin) throw new Error('built-in node templates are read-only');
    if (row.templateId == null) return row; // already in the Library — no-op
    // another row holding this key (a global Library row, or a sibling
    // template's local row) blocks the promotion — make room via a variant
    const owner = await this.nodeTemplateByKey(row.key);
    const key = owner && owner.id !== row.id ? await this.slugAllocator.freeKeyVariant(row.key) : row.key;
    await db.prisma.nodeTemplate.update({
      where: { id },
      data: { templateId: null, key, updatedAt: new Date() },
    });
    return this.requireNodeTemplate(id);
  }

  /** Update a declarative node template (never built-ins). */
  async updateNodeTemplate(
    id: string,
    patch: {
      name?: string;
      description?: string | null;
      icon?: string | null;
      config?: Record<string, unknown>;
    }
  ): Promise<NodeTemplateRow> {
    const row = await this.nodeTemplate(id);
    if (!row) throw new Error('node template not found');
    if (row.isBuiltin) throw new Error('built-in node templates are read-only');
    const config =
      patch.config !== undefined
        ? parseDeclarativeConfig(row.kind, patch.config, patch.name?.trim() || row.name)
        : (row.config ?? {});
    await db.prisma.nodeTemplate.update({
      where: { id },
      data: {
        name: patch.name?.trim() || row.name,
        description: patch.description !== undefined ? patch.description : row.description,
        icon: patch.icon !== undefined ? patch.icon : row.icon,
        config: jsonInput(config),
        updatedAt: new Date(),
      },
    });
    return this.requireNodeTemplate(id);
  }

  /**
   * Find-or-create a declarative node template — the YAML import path:
   * a re-imported definition reuses its existing row (same kind + identical
   * config); a changed definition becomes a new version of the same key.
   */
  async ensureNodeTemplate(
    input: {
      key?: string;
      name: string;
      kind: string;
      icon?: string | null;
      config: Record<string, unknown>;
    },
    tx?: Prisma.TransactionClient
  ): Promise<{ id: string; created: boolean }> {
    const client = tx ?? db.prisma;
    const kind = (input.kind ?? '').trim();
    if (!isDeclarativeKind(kind)) {
      throw new Error(`unsupported node kind "${kind}"`);
    }
    const name = input.name.trim();
    if (!name) throw new Error('name is required');
    const key = this.slugAllocator.slugify(input.key?.trim() || name);
    if (await client.nodeTemplate.findFirst({ where: { key, isBuiltin: true }, select: { key: true } })) {
      throw new Error(`"${key}" is a built-in node key. Pick another name`);
    }
    // normalize the config once so "identical" comparisons compare parsed forms
    const normalized = parseDeclarativeConfig(kind, input.config ?? {}, name);
    const candidates = parseRows(
      NodeTemplateRow,
      await (tx ?? db.prisma).nodeTemplate.findMany({ where: { key, isBuiltin: false } }),
      'nodeTemplate.ensureNodeTemplate'
    );
    const identical = candidates.find(
      r => r.kind === kind && JSON.stringify(r.config ?? {}) === JSON.stringify(normalized)
    );
    if (identical) return { id: identical.id, created: false };
    const version = candidates.reduce((m, r) => Math.max(m, r.version), 0) + 1;
    const id = db.uid('nt_');
    const ts = new Date();
    await client.nodeTemplate.createMany({
      data: {
        id,
        key,
        name,
        kind,
        version,
        description: null,
        icon: input.icon ?? null,
        config: jsonInput(normalized),
        isBuiltin: false,
        createdAt: ts,
        updatedAt: ts,
      },
      skipDuplicates: true,
    });
    return { id, created: true };
  }

  /** Delete a declarative node template when no template instance references it. */
  async deleteNodeTemplate(id: string): Promise<void> {
    const row = await this.nodeTemplate(id);
    if (!row) throw new Error('node template not found');
    if (row.isBuiltin) throw new Error('built-in node templates are read-only');
    const used = await db.prisma.flowTemplateNode.count({ where: { nodeTemplateId: id } });
    if (used > 0) throw new Error(`this node template is used by ${used} template node${used > 1 ? 's' : ''}`);
    await db.prisma.nodeTemplate.delete({ where: { id } });
  }
}
