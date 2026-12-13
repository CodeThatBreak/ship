import 'server-only';

import type { StarterNodeSeed } from './types/templateSeedTypes';

/**
 * Declarative catalog rows the starter templates reference (agent / decision
 * / http / script). Seeded verbatim from the pre-split
 * `TemplateSeeder.seed()`; configs mirror `docs/flow-templates/*.yaml`.
 */
export const STARTER_NODE_TEMPLATES: readonly StarterNodeSeed[] = [
  {
    id: 'nt_st_summarize',
    key: 'docs_summary',
    kind: 'agent',
    name: 'Docs summarize',
    icon: 'agent',
    description: 'Plan-mode agent that summarizes shipped work into markdown',
    config: {
      mode: 'plan',
      output: 'markdown',
      prompt:
        'Summarize the shipped work on task {{task.key}}. {{task.summary}}.\n' +
        'Read the repo at {{repo.local_path}} and cover: user-facing changes,\n' +
        'configuration options, and gotchas. Write it as markdown.',
    },
  },
  {
    id: 'nt_st_write_doc',
    key: 'docs_write',
    kind: 'script',
    name: 'Docs write',
    icon: 'Terminal',
    description: "Shell script that saves the mapped `doc` field into the repo's docs/",
    config: {
      runtime: 'shell',
      script: 'cat > docs/devflow-summary.md\nprintf \'{"written":true}\' > "$DEVFLOW_OUTPUT"',
      cwd: 'repo',
      output_schema: {
        type: 'object',
        required: ['written'],
        properties: { written: { type: 'boolean' } },
      },
    },
  },
  {
    id: 'nt_st_release_notes',
    key: 'release_notes',
    kind: 'agent',
    name: 'Release notes draft',
    icon: 'agent',
    description: 'Plan-mode agent that drafts release notes from the task',
    config: {
      mode: 'plan',
      output: 'markdown',
      prompt:
        'Draft release notes for task {{task.key}} ({{task.summary}}).\n' +
        'Lead with user impact, then notable behavior changes and migrations. Under 200 words.',
    },
  },
  {
    id: 'nt_st_ship_decision',
    key: 'ship_decision',
    kind: 'decision',
    name: 'Ship decision',
    icon: 'Split',
    description: 'Manual choice: send the draft out or drop it',
    config: {
      source: 'manual',
      choices: [
        { label: 'send', description: 'Good enough. Notify the webhook' },
        { label: 'drop', description: 'Not ready. Skip the notify' },
      ],
    },
  },
  {
    id: 'nt_st_notify',
    key: 'notify_slack',
    kind: 'http',
    name: 'Notify webhook',
    icon: 'Send',
    description: 'Outbound HTTP notification ({{secrets.SLACK_WEBHOOK}} resolves at run time)',
    config: {
      url: '{{secrets.SLACK_WEBHOOK}}',
      method: 'POST',
      secret_refs: ['SLACK_WEBHOOK'],
      body: 'Release notes:\n\n{{nodes.release_notes.output.markdown}}',
    },
  },
  {
    id: 'nt_st_triage',
    key: 'triage_agent',
    kind: 'agent',
    name: 'Sentry triage',
    icon: 'agent',
    description: 'Plan-mode agent that triages a Sentry issue into structured JSON',
    config: {
      mode: 'plan',
      output: 'json',
      prompt:
        'Triage this Sentry issue: {{trigger.payload.issue.title}}\n\nStacktrace:\n{{trigger.payload.issue.stacktrace}}\n' +
        'Task context: {{task.key}}. {{task.summary}}\n\n' +
        'Scan the codebase for the likely cause, then output JSON: {severity, summary, suggested_fix}.',
      output_schema: {
        type: 'object',
        required: ['severity', 'summary'],
        properties: {
          severity: { type: 'string', enum: ['low', 'med', 'high'] },
          summary: { type: 'string' },
          suggested_fix: { type: 'string' },
        },
      },
    },
  },
  {
    id: 'nt_st_worth_fixing',
    key: 'worth_fixing',
    kind: 'decision',
    name: 'Worth fixing?',
    icon: 'Split',
    description: 'Agent proposes; with the approval gate on the user disposes',
    config: {
      source: 'agent',
      question: 'Given the triage result, is this issue worth an automated fix PR?',
      choices: [
        { label: 'fix', description: 'Real user-facing bug with a plausible localized fix' },
        { label: 'ignore', description: 'Noise, duplicate, or too risky to auto-fix' },
      ],
    },
  },
  {
    id: 'nt_st_open_pr',
    key: 'open_pr',
    kind: 'agent',
    name: 'Open fix PR',
    icon: 'Bot',
    description: 'Agent-mode run with repo access that fixes the triaged issue',
    config: {
      mode: 'agent',
      prompt: 'Fix the issue: {{nodes.triage.output.suggested_fix}}. Issue {{task.key}}.',
    },
  },
  {
    id: 'nt_st_triage_notify',
    key: 'triage_notify',
    kind: 'http',
    name: 'Notify webhook',
    icon: 'Send',
    description: 'Outbound notification with the triage summary (secrets resolve at run time)',
    config: {
      url: '{{secrets.SLACK_WEBHOOK}}',
      method: 'POST',
      secret_refs: ['SLACK_WEBHOOK'],
      body: '{ "text": "Triaged {{task.key}}: {{nodes.triage.output.summary}}" }',
    },
  },
  {
    id: 'nt_st_a11y_fix',
    key: 'a11y_fix',
    kind: 'agent',
    name: 'A11y fix',
    icon: 'Bot',
    description: 'Agent-mode run that fixes accessibility issues from a Jira ticket via the a11y-agent workflow',
    config: {
      mode: 'agent',
      output: 'json',
      mcp_sources: ['all'],
      agent_tools: ['create_change_request'],
      retry_budget: 1,
      produces: ['branch', 'diff'],
      effects: { afterApproval: ['create_change_request'] },
      prompt:
        'You are working on task "{{task.key}}. {{task.summary}}".\n\n' +
        'Instructions:\n' +
        '- Analyze Jira ticket {{task.key}}. Prefer atlassian-mcp `jira_get_issue`; ' +
        'if MCP is unavailable, ask the user to paste the ticket description in chat.\n' +
        '- Act as a11y-agent. Read `.cursor/spr-agents/a11y-agent/a11y-agent.md`, then follow\n' +
        '`.cursor/spr-agents/a11y-agent/workflows/a11y-fix-from-ticket.md` end to end\n' +
        "- After you've made the changes, verify that the pre-commit hooks pass, " +
        "there's no type error and commit.",
      output_schema: {
        type: 'object',
        required: ['branch', 'branchName'],
        properties: {
          branch: { type: 'string' },
          branchName: { type: 'string' },
        },
      },
      output_schema_ts: '{ branch: string, branchName: string }',
    },
  },
  {
    id: 'nt_st_coverage_gate',
    key: 'coverage_gate',
    kind: 'script',
    name: 'Coverage gate',
    icon: 'Terminal',
    description:
      "Local coverage-report gate (.gitlab-ci.yml equivalent): publishes {passed, failures}. Never fails the node, the graph routes on it",
    config: {
      runtime: 'node',
      cwd: 'workspace',
      timeout_ms: 3_600_000,
      env: ['TARGET_BRANCH'],
      script: [
        "const { execFileSync } = require('node:child_process');",
        "const fs = require('node:fs');",
        "const path = require('node:path');",
        '',
        "const LOG_FILE = './coverage-data/local-coverage-run.log';",
        'const TAIL_LINES = 60;',
        'const FAILURE_CAP = 8000;',
        '',
        'const run = (cmd, args, extraEnv = {}) => {',
        '  try {',
        "    return { ok: true, out: execFileSync(cmd, args, {",
        "      encoding: 'utf8',",
        '      maxBuffer: 64 * 1024 * 1024,',
        '      env: { ...process.env, ...extraEnv },',
        '    }) };',
        '  } catch (e) {',
        "    const out = e && typeof e === 'object' ? `${e.stdout ?? ''}${e.stderr ?? ''}` : String(e);",
        '    return { ok: false, out };',
        '  }',
        '};',
        '',
        '// Diff base: explicit TARGET_BRANCH wins, otherwise the merge-base with',
        '// origin/main — the same SHA the CI job passes as',
        '// $CI_MERGE_REQUEST_DIFF_BASE_SHA.',
        "let targetBranch = process.env.TARGET_BRANCH || '';",
        'if (!targetBranch) {',
        "  const mergeBase = run('git', ['merge-base', 'HEAD', 'origin/main']);",
        '  if (!mergeBase.ok) {',
        '    return {',
        '      passed: false,',
        '      failures:',
        "        'Could not resolve the merge-base with origin/main. ' +",
        '        "Run \'git fetch origin main\' first, or set TARGET_BRANCH explicitly.",',
        '    };',
        '  }',
        '  targetBranch = mergeBase.out.trim();',
        '}',
        '',
        '// The pipeline script (packages/internal-scripts/testCoverage/',
        '// testCoverage.sh) deliberately ignores jest\'s exit code — test',
        '// pass/fail is gated by the separate test job in CI. So we capture',
        '// everything and detect jest failures from the summary ourselves.',
        'fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });',
        "const coverage = run('yarn', ['test-coverage'], { TARGET_BRANCH: targetBranch });",
        'fs.writeFileSync(LOG_FILE, coverage.out);',
        '',
        "const lines = coverage.out.split('\\n');",
        "const testsLine = lines.filter((line) => /^Tests:/.test(line)).pop() ?? '';",
        "const testsFailed = testsLine.includes(' failed');",
        'const passed = coverage.ok && !testsFailed;',
        "if (passed) return { passed: true, failures: '' };",
        '',
        '// Failure details: compliance failures are printed with the 🚨 marker',
        '// by calculateCoveragePercentage; without one, keep the output tail.',
        "let failures = '';",
        "const marker = lines.findIndex((line) => line.includes('🚨'));",
        'failures = (marker >= 0 ? lines.slice(marker, marker + TAIL_LINES) : lines.slice(-TAIL_LINES)).join(\'\\n\');',
        'if (testsFailed) {',
        "  const failing = lines.filter((line) => /^(FAIL|Tests:|Snapshots:)/.test(line)).join('\\n');",
        "  failures += `\\n\\nFailing tests:\\n${failing || `(no failure lines found; see ${LOG_FILE})`}`;",
        '}',
        "return { passed: false, failures: failures.slice(0, FAILURE_CAP) };",
      ].join('\n'),
      output_schema: {
        type: 'object',
        required: ['passed', 'failures'],
        properties: {
          passed: { type: 'boolean' },
          failures: { type: 'string' },
        },
      },
      output_schema_ts: '{ passed: boolean, failures: string }',
    },
  },
  {
    id: 'nt_st_fix_coverage',
    key: 'fix_coverage',
    kind: 'agent',
    name: 'Fix coverage failures',
    icon: 'Bot',
    description: 'Agent-mode run that fixes the coverage-gate failures on the MR branch',
    config: {
      mode: 'agent',
      mcp_sources: ['all'],
      retry_budget: 1,
      produces: ['branch', 'diff'],
      prompt:
        'You are working on task "{{task.key}}. {{task.summary}}".\n\n' +
        'The local coverage gate failed on branch {{flow.mr_branch}}. Fix the failures\n' +
        '(failing tests and/or changed-file coverage compliance) on that branch.\n\n' +
        'Failing output from the coverage gate:\n' +
        '{{nodes.coverage_gate.output.failures}}\n\n' +
        'The full run log is at `./coverage-data/local-coverage-run.log` in the repo.\n' +
        'read it if the excerpt above is not enough. Do not create a new change request:\n' +
        'commit the fixes to the current branch. Verify the pre-commit hooks pass and\n' +
        'there are no type errors before committing.',
    },
  },
];
