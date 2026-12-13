import 'server-only';

import { z } from 'zod';
import { FLOW_ACTION } from '@/constants/flow';

const planStepSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1),
  detail: z.string().optional(),
  files: z.array(z.string()).optional(),
});

export const flowActionBodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal(FLOW_ACTION.UPDATE_PLAN_STEPS),
    steps: z.array(planStepSchema),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.SET_PLAN_STEP),
    stepId: z.string().min(1),
    status: z.enum(['pending', 'done']),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.PIPELINE),
    nodeKey: z.string().min(1).optional(),
    model: z.string().optional(),
    pipelineId: z.coerce.number().optional(),
    branch: z.string().min(1).optional(),
    message: z.string().optional(),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.RESOLVE),
    model: z.string().optional(),
    branch: z.string().min(1).optional(),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.REVIEW),
    model: z.string().optional(),
    branch: z.string().min(1).optional(),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.RETRY),
    nodeKey: z.string().min(1),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.CANCEL),
    nodeKey: z.string().min(1),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.RUN_NODE),
    nodeKey: z.string().min(1),
    prompt: z.string().optional(),
    model: z.string().optional(),
    input: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.PREVIEW_SANDBOX),
    nodeKey: z.string().min(1),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.TEARDOWN_SANDBOX),
    nodeKey: z.string().min(1),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.APPROVE_NODE),
    nodeKey: z.string().min(1),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.SET_NODE_CONFIG),
    nodeKey: z.string().min(1),
    config: z.record(z.string(), z.unknown()),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.CHOOSE_NODE),
    nodeKey: z.string().min(1),
    chosen: z.array(z.string()),
    rationale: z.string().optional(),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.REFRESH_DIFF),
    artifactId: z.string().min(1),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.CREATE_CHANGE_REQUEST),
    nodeKey: z.string().min(1),
    branch: z.string().optional(),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.RETRIGGER_PIPELINE),
    nodeKey: z.string().min(1),
  }),
  z.object({
    action: z.literal(FLOW_ACTION.FINISH),
  }),
]);

export type FlowActionBody = z.infer<typeof flowActionBodySchema>;
