import 'server-only';

import type { EdgeKind, NodeTemplateKind, Prisma, PrismaClient } from '@prisma/client';

/**
 * Seed-data shapes for `TemplateSeeder` (T33): the built-in catalog, the
 * SDLC template graph and the starter templates. Data lives in the sibling
 * `lib/db/seeds/*.ts` modules; the seeder is a thin orchestrator.
 */
export type NodeTemplateSeed = {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly icon: string;
};

export type StarterNodeSeed = NodeTemplateSeed & {
  readonly kind: NodeTemplateKind;
  readonly config: Prisma.InputJsonValue;
};

export type FlowTemplateNodeSeed = {
  readonly nodeKey: string;
  readonly nodeTemplateId: string;
  readonly trigger: Prisma.InputJsonValue;
};

export type FlowTemplateEdgeSeed = {
  readonly from: string;
  readonly to: string;
  readonly kind: EdgeKind;
  readonly condition: string | null;
};

export type StarterTemplateNodeSeed = {
  readonly key: string;
  readonly nodeTemplateId: string;
  readonly trigger: Prisma.InputJsonValue;
  readonly config: Prisma.InputJsonValue;
  readonly inputMap: Prisma.InputJsonValue;
  readonly label?: string;
};

export type StarterTemplateEdgeSeed = {
  readonly from: string;
  readonly to: string;
  readonly kind: EdgeKind;
  readonly label: string | null;
  readonly condition?: string | null;
};

export type StarterTemplateSeed = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly trigger: Prisma.InputJsonValue;
  readonly nodes: readonly StarterTemplateNodeSeed[];
  readonly edges: readonly StarterTemplateEdgeSeed[];
};

/** Type-only executor so callers can type the seed transaction without importing Prisma. */
export type TemplateSeedExecutor = PrismaClient | Prisma.TransactionClient;
