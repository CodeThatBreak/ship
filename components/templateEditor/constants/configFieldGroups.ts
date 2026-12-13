import { NODE_KIND } from '@/constants/nodeKind';

/** Built-in catalog keys that expose Settings fields. */
export const BUILTIN_CONFIG_KIND = {
  PLAN: 'plan',
  BUILD: 'build',
  PIPELINE: 'pipeline',
  REVIEW: 'review',
  RESOLVE: 'resolve',
} as const;

export const CONFIG_FIELD_GROUP = {
  EXECUTION: 'execution',
  MODEL: 'model',
  OUTPUT: 'output',
  EFFECTS: 'effects',
  TOOLS: 'tools',
  DECISION: 'decision',
  DATA_FLOW: 'dataFlow',
  REQUEST: 'request',
  RESPONSE: 'response',
  SCRIPT: 'script',
  ENVIRONMENT: 'environment',
  SANDBOX: 'sandbox',
  VERIFICATION: 'verification',
  GIT: 'git',
  MERGE_REQUEST: 'mergeRequest',
  CI_BEHAVIOR: 'ciBehavior',
  RETRIES: 'retries',
  REVIEW_OUTPUT: 'reviewOutput',
  ADDITIONAL: 'additional',
} as const;

export type ConfigFieldGroupId = (typeof CONFIG_FIELD_GROUP)[keyof typeof CONFIG_FIELD_GROUP];

export const CONFIG_FIELD_GROUP_LABELS: Record<ConfigFieldGroupId, string> = {
  [CONFIG_FIELD_GROUP.EXECUTION]: 'Execution',
  [CONFIG_FIELD_GROUP.MODEL]: 'Model',
  [CONFIG_FIELD_GROUP.OUTPUT]: 'Output',
  [CONFIG_FIELD_GROUP.EFFECTS]: 'After completion',
  [CONFIG_FIELD_GROUP.TOOLS]: 'Tools & access',
  [CONFIG_FIELD_GROUP.DECISION]: 'Decision logic',
  [CONFIG_FIELD_GROUP.DATA_FLOW]: 'Data flow',
  [CONFIG_FIELD_GROUP.REQUEST]: 'Request',
  [CONFIG_FIELD_GROUP.RESPONSE]: 'Response',
  [CONFIG_FIELD_GROUP.SCRIPT]: 'Script & runtime',
  [CONFIG_FIELD_GROUP.ENVIRONMENT]: 'Environment',
  [CONFIG_FIELD_GROUP.SANDBOX]: 'Sandbox & app',
  [CONFIG_FIELD_GROUP.VERIFICATION]: 'Verification',
  [CONFIG_FIELD_GROUP.GIT]: 'Git behavior',
  [CONFIG_FIELD_GROUP.MERGE_REQUEST]: 'Merge request',
  [CONFIG_FIELD_GROUP.CI_BEHAVIOR]: 'CI behavior',
  [CONFIG_FIELD_GROUP.RETRIES]: 'Retries',
  [CONFIG_FIELD_GROUP.REVIEW_OUTPUT]: 'Review output',
  [CONFIG_FIELD_GROUP.ADDITIONAL]: 'Additional settings',
};

export interface ConfigFieldGroupDefinition {
  id: ConfigFieldGroupId;
  keys: readonly string[];
}

/** The verify kind's verification knobs — edited on the drawer's dedicated
 *  Verification tab; the Settings tab hides the same keys. */
export const VERIFICATION_FIELD_KEYS: readonly string[] = [
  'verify_mode',
  'verify_command',
  'verify_model',
  'verify_prompt_body',
  'output_schema',
];

/** Related settings, ordered by the way authors configure each node kind. */
export const CONFIG_FIELD_GROUP_DEFINITIONS: Record<string, readonly ConfigFieldGroupDefinition[]> = {
  [NODE_KIND.AGENT]: [
    {
      id: CONFIG_FIELD_GROUP.EXECUTION,
      keys: ['mode', 'base_ref', 'retry_budget'],
    },
    { id: CONFIG_FIELD_GROUP.MODEL, keys: ['model'] },
    { id: CONFIG_FIELD_GROUP.OUTPUT, keys: ['output', 'output_schema'] },
    { id: CONFIG_FIELD_GROUP.EFFECTS, keys: ['effects'] },
    {
      id: CONFIG_FIELD_GROUP.TOOLS,
      keys: ['agent_tools', 'secret_refs', 'mcp_sources'],
    },
  ],
  [NODE_KIND.DECISION]: [
    { id: CONFIG_FIELD_GROUP.DECISION, keys: ['source', 'choices'] },
    { id: CONFIG_FIELD_GROUP.DATA_FLOW, keys: ['pass'] },
    { id: CONFIG_FIELD_GROUP.TOOLS, keys: ['mcp_sources'] },
    { id: CONFIG_FIELD_GROUP.EFFECTS, keys: ['effects'] },
  ],
  [NODE_KIND.HTTP]: [
    {
      id: CONFIG_FIELD_GROUP.REQUEST,
      keys: ['method', 'url', 'headers', 'body', 'timeout_ms'],
    },
    { id: CONFIG_FIELD_GROUP.TOOLS, keys: ['secret_refs'] },
    { id: CONFIG_FIELD_GROUP.RESPONSE, keys: ['response_map'] },
    { id: CONFIG_FIELD_GROUP.EFFECTS, keys: ['effects'] },
  ],
  [NODE_KIND.SCRIPT]: [
    {
      id: CONFIG_FIELD_GROUP.SCRIPT,
      keys: ['runtime', 'script', 'cwd', 'timeout_ms'],
    },
    { id: CONFIG_FIELD_GROUP.ENVIRONMENT, keys: ['env'] },
    { id: CONFIG_FIELD_GROUP.OUTPUT, keys: ['output_schema'] },
    { id: CONFIG_FIELD_GROUP.EFFECTS, keys: ['effects'] },
  ],
  [NODE_KIND.VERIFY]: [
    {
      id: CONFIG_FIELD_GROUP.SANDBOX,
      keys: ['image', 'install_command', 'run_command', 'app_port', 'health_path', 'health_timeout_ms', 'timeout_ms'],
    },
    { id: CONFIG_FIELD_GROUP.VERIFICATION, keys: VERIFICATION_FIELD_KEYS },
    { id: CONFIG_FIELD_GROUP.ENVIRONMENT, keys: ['env'] },
    { id: CONFIG_FIELD_GROUP.RETRIES, keys: ['max_fix_attempts'] },
    { id: CONFIG_FIELD_GROUP.EFFECTS, keys: ['effects'] },
  ],
  [BUILTIN_CONFIG_KIND.PLAN]: [{ id: CONFIG_FIELD_GROUP.TOOLS, keys: ['mcp_sources'] }],
  [BUILTIN_CONFIG_KIND.BUILD]: [
    { id: CONFIG_FIELD_GROUP.GIT, keys: ['branch_pattern'] },
    { id: CONFIG_FIELD_GROUP.RETRIES, keys: ['max_commit_fix_attempts'] },
    { id: CONFIG_FIELD_GROUP.TOOLS, keys: ['mcp_sources'] },
    { id: CONFIG_FIELD_GROUP.MERGE_REQUEST, keys: ['mr_labels'] },
  ],
  [BUILTIN_CONFIG_KIND.PIPELINE]: [
    {
      id: CONFIG_FIELD_GROUP.CI_BEHAVIOR,
      keys: ['max_fix_attempts', 'poll_interval_sec', 'play_manual_jobs', 'auto_trigger_pipeline', 'gate_timeout_min'],
    },
  ],
  [BUILTIN_CONFIG_KIND.REVIEW]: [
    {
      id: CONFIG_FIELD_GROUP.REVIEW_OUTPUT,
      keys: ['max_comments', 'comment_style'],
    },
    { id: CONFIG_FIELD_GROUP.TOOLS, keys: ['mcp_sources'] },
  ],
  [BUILTIN_CONFIG_KIND.RESOLVE]: [
    { id: CONFIG_FIELD_GROUP.EXECUTION, keys: ['quiet_minutes'] },
    { id: CONFIG_FIELD_GROUP.TOOLS, keys: ['mcp_sources'] },
  ],
};
