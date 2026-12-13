import 'server-only';

import { z } from 'zod';

const templateNodeSchema = z.object({
  key: z.string().min(1),
  nodeTemplateId: z.string().min(1),
  label: z.string().nullable().optional(),
  trigger: z.record(z.string(), z.unknown()).optional(),
  joinMode: z.string().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  inputMap: z.record(z.string(), z.unknown()).optional(),
  x: z.number().nullable().optional(),
  y: z.number().nullable().optional(),
});

const templateEdgeSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  kind: z.enum(['next', 'loop']).optional(),
  label: z.string().nullable().optional(),
  condition: z.string().nullable().optional(),
});

const draftNodeTemplateSchema = z.object({
  draftId: z.string().optional(),
  name: z.string().optional(),
  kind: z.string().optional(),
  icon: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
});

/** PATCH /api/templates/[id] payload: meta patch, wholesale graph save, or positions-only drag sync. */
export const templatePatchBodySchema = z.object({
  name: z.string().optional(),
  description: z.string().nullable().optional(),
  trigger: z.record(z.string(), z.unknown()).optional(),
  nodes: z.array(templateNodeSchema).optional(),
  edges: z.array(templateEdgeSchema).optional(),
  positions: z.record(z.string(), z.object({ x: z.number(), y: z.number() })).optional(),
  newNodeTemplates: z.array(draftNodeTemplateSchema).optional(),
});

export type TemplatePatchBody = z.infer<typeof templatePatchBodySchema>;
