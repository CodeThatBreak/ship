import 'server-only';

import type { Prisma } from '@prisma/client';
import type { NodeDefinition } from '../shared/nodeSharedExports';
import { PlanNode } from '../kinds/plan/planExports';
import { BuildNode } from '../kinds/build/buildExports';
import { PipelineNode } from '../kinds/pipeline/pipelineExports';
import { ReviewNode } from '../kinds/review/reviewExports';
import { ResolveNode } from '../kinds/resolve/resolveExports';
import { StartNode } from '../kinds/start/startExports';
import { wiredDeclarativeResolver } from '../utils/declarativeResolverWire';

/**
 * The registry-level def shape: generics erased *honestly* (unknown /
 * Record<string, unknown>) instead of `any` (§T5/F10). `run()` implementations
 * treat input loosely across this boundary — defs `parseInput()` internally —
 * so the erasure is sound at every registry call site.
 */
type AnyNodeDef = NodeDefinition<unknown, Record<string, unknown>>;

/**
 * The single source of truth for the workflow graph.
 *
 * Adding a new node type:
 *   1. Create a folder for the node (schema.ts + <name>-node.ts + index.ts).
 *   2. Add one entry to `registerBuiltins()` below.
 *
 * Everything else — node rows at flow creation, graph edges/layout, retry,
 * chat routing, recovery, prompt templates, UI labels — derives from here.
 */
export class NodeRegistry {
  private readonly registry = new Map<string, AnyNodeDef>();
  private builtinsRegistered = false;

  register(def: AnyNodeDef): void {
    this.ensureBuiltins();
    if (this.registry.has(def.key)) throw new Error(`duplicate node key: ${def.key}`);
    this.registry.set(def.key, def);
  }

  /**
   * The built-ins register on FIRST ACCESS, not at construction — the kinds'
   * module tree is cyclic with this one (a def imports `promptLibrary`,
   * which imports the registry), so eager construction at module-init time
   * dead-zones on whichever module the import graph happens to reach first.
   * First access is always after every module body has evaluated.
   */
  private ensureBuiltins(): void {
    if (this.builtinsRegistered) return;
    this.builtinsRegistered = true;
    this.register(new StartNode());
    this.register(new PlanNode());
    this.register(new BuildNode());
    this.register(new PipelineNode());
    this.register(new ReviewNode());
    this.register(new ResolveNode());
  }

  /** Get a node definition by key, or throw. */
  get(key: string): AnyNodeDef {
    this.ensureBuiltins();
    const def = this.registry.get(key);
    if (!def) throw new Error(`unknown node key: ${key}`);
    return def;
  }

  /** Get a node definition by key, or undefined. */
  maybe(key: string): AnyNodeDef | undefined {
    this.ensureBuiltins();
    return this.registry.get(key);
  }

  /**
   * Resolve by def key — built-ins by registry key, declarative kinds (agent, …)
   * by their `node_templates` row id, hydrating a runtime instance on demand.
   * `inst` is the template instance key (node_key) for declarative defs.
   */
  async resolve(key: string, inst?: string, tx?: Prisma.TransactionClient): Promise<AnyNodeDef> {
    this.ensureBuiltins();
    const builtin = this.registry.get(key);
    if (builtin) return builtin;
    // `tx` threads into the declarative row read on a cache miss: resolving
    // inside a caller's transaction must not issue a pool read (T26/DF-02).
    const def = await wiredDeclarativeResolver()?.(key, inst, tx);
    if (def) return def;
    throw new Error(`unknown node type: ${key}`);
  }

  has(key: string): boolean {
    this.ensureBuiltins();
    return this.registry.has(key);
  }

  /** All node definitions in graph order (ascending `order`). */
  all(): AnyNodeDef[] {
    this.ensureBuiltins();
    return [...this.registry.values()].sort((a, b) => a.order - b.order);
  }

  /** Node keys in graph order — used for display + node-row creation. */
  order(): string[] {
    this.ensureBuiltins();
    return this.all().map(d => d.key);
  }

  /**
   * Graph edges as [from, to, kind] tuples, derived from each node's `edges`.
   * Used by the workflow graph UI.
   */
  edges(): [string, string, 'next' | 'loop'][] {
    this.ensureBuiltins();
    const out: [string, string, 'next' | 'loop'][] = [];
    for (const def of this.registry.values()) {
      for (const [target, kind] of def.edges) {
        out.push([def.key, target, kind]);
      }
    }
    return out;
  }

  /** Node metadata for the UI: key → { label }. */
  meta(): Record<string, { label: string }> {
    this.ensureBuiltins();
    const out: Record<string, { label: string }> = {};
    for (const def of this.registry.values()) {
      out[def.key] = { label: def.label };
    }
    return out;
  }

  /** The registry key of the node kind that opens a flow (the entry/start kind). */
  entryKey(): string | null {
    this.ensureBuiltins();
    return this.all().find(d => d.isEntry)?.key ?? null;
  }
}
