import 'server-only';

import { NODE_KEYS } from '../../engine/constants/nodeKeys';
import type { FlowTemplateEdgeSeed, FlowTemplateNodeSeed } from './types/templateSeedTypes';

/**
 * The built-in SDLC loop template graph (plan → build → pipeline → review →
 * resolve, resolve → pipeline loop conditioned on pushed code). Seeded
 * verbatim from the pre-split `TemplateSeeder.seed()`; KEEP IN SYNC with
 * `prisma/migrations/20261116100000_builtin_template_seed/`.
 */
  export const SDLC_TEMPLATE_NODES: readonly FlowTemplateNodeSeed[] = [
    {
      nodeKey: NODE_KEYS.PLAN,
      nodeTemplateId: `nt_${NODE_KEYS.PLAN}`,
      trigger: { type: 'manual', wait_for_approval: true },
    },
    {
      nodeKey: NODE_KEYS.BUILD,
      nodeTemplateId: `nt_${NODE_KEYS.BUILD}`,
      trigger: { type: 'auto', wait_for_approval: true },
    },
    {
      nodeKey: NODE_KEYS.PIPELINE,
      nodeTemplateId: `nt_${NODE_KEYS.PIPELINE}`,
      trigger: { type: 'auto', wait_for: 'pipeline' },
    },
    { nodeKey: NODE_KEYS.REVIEW, nodeTemplateId: `nt_${NODE_KEYS.REVIEW}`, trigger: { type: 'auto' } },
    {
      nodeKey: NODE_KEYS.RESOLVE,
      nodeTemplateId: `nt_${NODE_KEYS.RESOLVE}`,
      trigger: { type: 'debounced', minutes: 10, wait_for: 'comments' },
    },
  ];

  export const SDLC_TEMPLATE_EDGES: readonly FlowTemplateEdgeSeed[] = [
    { from: NODE_KEYS.PLAN, to: NODE_KEYS.BUILD, kind: 'next', condition: null },
    { from: NODE_KEYS.BUILD, to: NODE_KEYS.PIPELINE, kind: 'next', condition: null },
    { from: NODE_KEYS.PIPELINE, to: NODE_KEYS.REVIEW, kind: 'next', condition: null },
    { from: NODE_KEYS.REVIEW, to: NODE_KEYS.RESOLVE, kind: 'next', condition: null },
    {
      from: NODE_KEYS.RESOLVE,
      to: NODE_KEYS.PIPELINE,
      kind: 'loop',
      condition: 'nodes.resolve.output.pushed = true',
    },
  ];
