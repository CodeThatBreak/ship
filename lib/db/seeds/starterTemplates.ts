import 'server-only';

import type { StarterTemplateSeed } from './types/templateSeedTypes';

/**
 * The three built-in starter flow templates (docs generation, release notes
 * + notify, Sentry triage, A11y fixer) with their node instances and edges.
 * Seeded verbatim from the pre-split `TemplateSeeder.seed()`.
 */
export const STARTER_TEMPLATES: readonly StarterTemplateSeed[] = [
  {
    id: 'tpl_docs_generation',
    name: 'Docs generation',
    description:
      'Summarize shipped work on a task into a docs page in the repo. Starter: agent to script with input mapping.',
    trigger: { type: 'manual' },
    nodes: [
      { key: 'summarize', nodeTemplateId: 'nt_st_summarize', trigger: { type: 'auto' }, config: {}, inputMap: {} },
      {
        key: 'write_doc',
        nodeTemplateId: 'nt_st_write_doc',
        trigger: { type: 'auto' },
        config: {},
        inputMap: { doc: 'nodes.summarize.output.markdown' },
      },
    ],
    edges: [{ from: 'summarize', to: 'write_doc', kind: 'next', label: null }],
  },
  {
    id: 'tpl_release_notify',
    name: 'Release notes + notify',
    description:
      'Draft release notes from a task, decide whether to ship them, and notify a webhook. Starter: agent to decision (manual) to http.',
    trigger: { type: 'manual' },
    nodes: [
      {
        key: 'release_notes',
        nodeTemplateId: 'nt_st_release_notes',
        trigger: { type: 'auto' },
        config: {},
        inputMap: {},
      },
      {
        key: 'ship_decision',
        nodeTemplateId: 'nt_st_ship_decision',
        trigger: { type: 'auto' },
        config: {},
        inputMap: {},
      },
      { key: 'notify', nodeTemplateId: 'nt_st_notify', trigger: { type: 'auto' }, config: {}, inputMap: {} },
    ],
    edges: [
      { from: 'release_notes', to: 'ship_decision', kind: 'next', label: null },
      { from: 'ship_decision', to: 'notify', kind: 'next', label: 'send' },
    ],
  },
  {
    id: 'tpl_sentry_triage',
    name: 'Sentry triage',
    description:
      'Inbound-webhook triage: agent triages a Sentry issue, an agent-proposes / approval-disposes decision branches fix/ignore, Slack gets notified. Duplicate to bind a task type + repo.',
    trigger: { type: 'webhook', filter: "payload.event = 'issue.created'" },
    nodes: [
      {
        key: 'triage',
        nodeTemplateId: 'nt_st_triage',
        trigger: { type: 'auto' },
        config: {},
        inputMap: { summary: 'trigger.payload.issue.title', stack: 'trigger.payload.issue.stacktrace' },
      },
      // the declarative decision's approval hold (agent proposes, user
      // disposes) — the canonical gate shape (the legacy `type: "approval"`
      // behaved like auto + hold)
      {
        key: 'worth_fixing',
        nodeTemplateId: 'nt_st_worth_fixing',
        trigger: { type: 'auto', wait_for_approval: true },
        config: {},
        inputMap: {},
      },
      { key: 'open_pr', nodeTemplateId: 'nt_st_open_pr', trigger: { type: 'auto' }, config: {}, inputMap: {} },
      { key: 'notify', nodeTemplateId: 'nt_st_triage_notify', trigger: { type: 'auto' }, config: {}, inputMap: {} },
    ],
    edges: [
      { from: 'triage', to: 'worth_fixing', kind: 'next', label: null },
      { from: 'worth_fixing', to: 'open_pr', kind: 'next', label: 'fix' },
      { from: 'triage', to: 'notify', kind: 'next', label: null },
    ],
  },
  {
    id: 'tpl_a11y_fixer',
    name: 'A11y fixer',
    description:
      'Fix accessibility issues from a Jira ticket via the a11y-agent workflow, gate the change against the local coverage gate, then run the standard pipeline, review and resolve loop.',
    trigger: { type: 'manual', taskType: 'jira' },
    nodes: [
      { key: 'a11y_fix', nodeTemplateId: 'nt_st_a11y_fix', trigger: { type: 'auto', wait_for_approval: true }, config: {}, inputMap: {} },
      {
        key: 'coverage_gate',
        nodeTemplateId: 'nt_st_coverage_gate',
        trigger: { type: 'auto' },
        config: {},
        inputMap: {},
        label: 'Coverage gate',
      },
      {
        key: 'fix_coverage',
        nodeTemplateId: 'nt_st_fix_coverage',
        trigger: { type: 'auto' },
        config: {},
        inputMap: {},
        label: 'Fix coverage failures',
      },
      {
        key: 'pipeline',
        nodeTemplateId: 'nt_pipeline',
        trigger: { type: 'auto', wait_for: 'pipeline' },
        config: {},
        inputMap: {},
      },
      {
        key: 'review',
        nodeTemplateId: 'nt_review',
        trigger: { type: 'auto' },
        config: {
          excluded_data_blocks: ['taskContext', 'diff'],
          prompt_body:
            'Run the code-review agent: read `.cursor/agents/code-review` and review this\n' +
            'merge request following it.',
        },
        inputMap: {},
      },
      {
        key: 'resolve',
        nodeTemplateId: 'nt_resolve',
        trigger: { type: 'debounced', minutes: 10, wait_for: 'comments' },
        config: {},
        inputMap: {},
      },
    ],
    edges: [
      { from: 'a11y_fix', to: 'coverage_gate', kind: 'next', label: null },
      {
        from: 'coverage_gate',
        to: 'fix_coverage',
        kind: 'next',
        label: null,
        condition: 'nodes.coverage_gate.output.passed = false',
      },
      {
        from: 'coverage_gate',
        to: 'pipeline',
        kind: 'next',
        label: null,
        condition: 'nodes.coverage_gate.output.passed = true',
      },
      { from: 'fix_coverage', to: 'pipeline', kind: 'next', label: null },
      { from: 'pipeline', to: 'review', kind: 'next', label: null },
      { from: 'review', to: 'resolve', kind: 'next', label: null },
      {
        from: 'resolve',
        to: 'pipeline',
        kind: 'loop',
        label: null,
        condition: 'nodes.resolve.output.pushed = true',
      },
    ],
  },
];
