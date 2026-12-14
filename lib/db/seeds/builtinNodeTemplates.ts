import 'server-only';

import { NODE_KEYS } from '../../engine/constants/nodeKeys';
import type { NodeTemplateSeed } from './types/templateSeedTypes';

/**
 * Built-in node-template catalog rows (kind `builtin`), seeded verbatim from
 * the pre-split `TemplateSeeder.seed()`. KEEP IN SYNC with
 * `prisma/migrations/20261116100000_builtin_template_seed/`.
 */
export const BUILTIN_NODE_TEMPLATES: readonly NodeTemplateSeed[] = [
  // id, key, name, description, icon
  {
    id: 'nt_start',
    key: NODE_KEYS.START,
    name: 'Start',
    description: "The template's entry node. Carries the branch trigger, then finishes immediately",
    icon: 'Play',
  },
  {
    id: 'nt_plan',
    key: NODE_KEYS.PLAN,
    name: 'Plan',
    description: 'Plan the implementation on a planning agent',
    icon: 'Compass',
  },
  {
    id: 'nt_build',
    key: NODE_KEYS.BUILD,
    name: 'Build',
    description: 'Implement the approved plan on an agent',
    icon: 'Hammer',
  },
  {
    id: 'nt_pipeline',
    key: NODE_KEYS.PIPELINE,
    name: 'Pipeline',
    description: 'Wait for a green CI pipeline, fixing failures',
    icon: 'Gauge',
  },
  {
    id: 'nt_review',
    key: NODE_KEYS.REVIEW,
    name: 'Review',
    description: 'AI review of the MR diff',
    icon: 'ScanSearch',
  },
  {
    id: 'nt_resolve',
    key: NODE_KEYS.RESOLVE,
    name: 'Resolve',
    description: 'Address open MR comments',
    icon: 'CheckCheck',
  },
];
